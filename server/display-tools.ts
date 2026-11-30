import { Type } from 'typebox';
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import { isAbsolute, relative, resolve } from 'node:path';
import type { ChatRecord } from './store.js';
import type { Approvals } from './approvals.js';
import { SharedFiles } from './shared-files.js';
import { displayArtifact, type DisplayArtifact } from '../src/artifact-types.js';

export function displayTools(record: ChatRecord, approvals: Approvals): ToolDefinition[] {
  function result(artifact: DisplayArtifact) {
    return {
      content: [
        {
          type: 'text' as const,
          text: `Displayed ${artifact.title} in chat. The viewer can open it without another prompt.`,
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
  ];
}
