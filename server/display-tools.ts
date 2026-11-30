import { Type } from 'typebox';
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import { isAbsolute, relative, resolve } from 'node:path';
import type { ChatRecord } from './store.js';
import type { Approvals } from './approvals.js';
import { SharedFiles } from './shared-files.js';
import { displayArtifact, type DisplayArtifact } from '../src/artifact-types.js';
import { decodeDocument } from '../src/document-files.js';

export function displayTools(record: ChatRecord, approvals: Approvals): ToolDefinition[] {
  function result(artifact: DisplayArtifact) {
    return {
      content: [
        {
          type: 'text' as const,
          text:
            artifact.kind === 'document-edit'
              ? `Proposed ${artifact.title}. No file was changed. A human must review and explicitly apply it in chat.`
              : `Displayed ${artifact.title} in chat. The viewer can open it without another prompt.${artifact.kind === 'file' ? ` File SHA-256: ${artifact.hash}` : ''}`,
        },
      ],
      details: { artifact },
    };
  }
  return [
    {
      name: 'show_content',
      label: 'Show content',
      description:
        'Display a titled Markdown document (including tables) or plain code in a persistent chat card. Maximum 20,000 characters. No scripts, embedded web apps or automatic external image loads.',
      promptSnippet: 'Display formatted Markdown, tables or code directly in chat',
      parameters: Type.Object({
        title: Type.String({ minLength: 1, maxLength: 160 }),
        format: Type.Union([Type.Literal('markdown'), Type.Literal('code')]),
        content: Type.String({ maxLength: 20000 }),
      }),
      execute: async (_id, params, signal) => {
        if (signal?.aborted) throw new Error('Execution cancelled');
        const input = params as { format: string; title: string; content: string };
        const artifact = displayArtifact({
          version: 1,
          kind: input.format,
          title: input.title,
          content: input.content,
        });
        if (!artifact) throw new Error('Invalid display content');
        return result(artifact);
      },
    },
    {
      name: 'show_file',
      label: 'Show file',
      description:
        'Show an existing workspace file in chat with explicit preview/download. Files stay in the workspace and are checked for changes on opening. Up to 8 MiB, no symlinks or paths outside the workspace. Sharing a file requires owner approval in shared conversations.',
      promptSnippet: 'Show an existing workspace file as a preview/download card',
      parameters: Type.Object({
        path: Type.String({ minLength: 1, maxLength: 1000 }),
        title: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
      }),
      execute: async (_id, params, signal) => {
        if (signal?.aborted) throw new Error('Execution cancelled');
        const input = structuredClone(params) as { path: string; title?: string };
        const raw = input.path.replace(/^@/, '');
        const path = isAbsolute(raw) ? relative(record.cwd, resolve(raw)) : raw;
        const files = new SharedFiles(record.cwd);
        files.path(path);
        // Publishing a reference to shared readers is itself an intentional disclosure.
        if (record.shared)
          await approvals.guard({ ...record, approvalMode: true }, 'show_file', { path }, signal);
        if (signal?.aborted) throw new Error('Execution cancelled');
        const value = files.read(path);
        const artifact = displayArtifact({
          version: 1,
          kind: 'file',
          path,
          title: input.title ?? path.split('/').at(-1),
          hash: value.hash,
        });
        if (!artifact) throw new Error('Invalid file display');
        return result(artifact);
      },
    },
    {
      name: 'propose_document_edit',
      label: 'Propose document edit',
      description:
        'Propose a complete UTF-8 Markdown/text replacement without writing anything. First read the file and use show_file to obtain its SHA-256 hash. Supply that hash and the replacement; stale versions are rejected. A human reviews the captured before/after and explicitly applies it. Combined before/after limit: 20,000 characters. Preserve existing BOM/CRLF. Shared publication requires fresh owner approval. This does not replace ordinary file-tool approval policy.',
      promptSnippet: 'Propose reviewable document changes without modifying the file',
      parameters: Type.Object({
        path: Type.String({ minLength: 1, maxLength: 1000 }),
        hash: Type.String({ pattern: '^[a-f0-9]{64}$' }),
        title: Type.String({ minLength: 1, maxLength: 160 }),
        replacement: Type.String({ maxLength: 20000 }),
      }),
      execute: async (_id, params, signal) => {
        const input = structuredClone(params) as {
          path: string;
          hash: string;
          title: string;
          replacement: string;
        };
        if (signal?.aborted) throw new Error('Execution cancelled');
        if (
          typeof input.replacement !== 'string' ||
          input.replacement.length > 20000 ||
          input.replacement.includes('\0')
        )
          throw new Error('Invalid replacement text');
        const raw = input.path.replace(/^@/, '');
        const path = isAbsolute(raw) ? relative(record.cwd, resolve(raw)) : raw;
        const files = new SharedFiles(record.cwd);
        files.path(path);
        if (record.shared)
          await approvals.guard(
            { ...record, approvalMode: true },
            'propose_document_edit',
            { path, hash: input.hash, replacement: input.replacement },
            signal,
          );
        if (signal?.aborted) throw new Error('Execution cancelled');
        const file = files.read(path);
        if (file.hash !== input.hash)
          throw new Error(
            'File changed; read it again and obtain a fresh show_file hash before proposing changes',
          );
        const before = decodeDocument(file.data);
        if (before === undefined)
          throw new Error('Document proposals require UTF-8 text without NUL bytes, up to 200 KB');
        let after = input.replacement.replace(/\r\n/g, '\n');
        if (before.includes('\r\n')) after = after.replace(/\n/g, '\r\n');
        if (before.startsWith('\ufeff') && !after.startsWith('\ufeff')) after = '\ufeff' + after;
        const artifact = displayArtifact({
          version: 1,
          kind: 'document-edit',
          title: input.title,
          path,
          hash: file.hash,
          before,
          after,
        });
        if (!artifact)
          throw new Error(
            'Proposal must change the file and contain at most 20,000 combined before/after characters',
          );
        return result(artifact);
      },
    },
  ];
}
