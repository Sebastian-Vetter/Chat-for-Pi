import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SessionManager, type ExtensionToolContext } from '@earendil-works/pi-coding-agent';
import { ChatStore } from './store.js';
import { Approvals } from './approvals.js';
import { displayTools } from './display-tools.js';
import { displayMessages } from './agent.js';
import { displayArtifact } from '../src/artifact-types.js';

const context = {} as ExtensionToolContext;
test('display tools persist validated Markdown/file cards without exposing bytes or escaping the workspace', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-display-'));
  const store = new ChatStore(join(root, 'data'));
  const record = store.create(root);
  const approvals = new Approvals(
    () => {},
    () => {},
  );
  try {
    writeFileSync(join(root, 'notes.md'), '# Notes\n\n**Useful**');
    symlinkSync('/etc/hosts', join(root, 'linked'));
    const [show, file, propose] = displayTools(record, approvals);
    const content = await show.execute(
      'content',
      { title: 'Overview', format: 'markdown', content: '| A | B |\n|---|---|\n| 1 | 2 |' },
      undefined,
      undefined,
      context,
    );
    const result = await file.execute(
      'file',
      { path: join(root, 'notes.md') },
      undefined,
      undefined,
      context,
    );
    assert.equal((result.details as { artifact: { path: string } }).artifact.path, 'notes.md');
    assert.equal(JSON.stringify(result).includes('Useful'), false);
    for (const path of ['../outside', '/etc/hosts', 'linked', 'a/../notes.md', '.'])
      await assert.rejects(file.execute('bad', { path }, undefined, undefined, context));
    const proposal = await propose.execute(
      'proposal',
      {
        path: 'notes.md',
        title: 'Improve notes',
        hash: (result.details as { artifact: { hash: string } }).artifact.hash,
        replacement: '# Notes\n\n**Improved**',
      },
      undefined,
      undefined,
      context,
    );
    const session = SessionManager.create(root, join(root, 'sessions'));
    session.appendMessage({ role: 'user', content: 'Show these artifacts', timestamp: Date.now() });
    session.appendMessage({
      role: 'assistant',
      content: [
        { type: 'toolCall', id: 'content', name: 'show_content', arguments: {} },
        { type: 'toolCall', id: 'file', name: 'show_file', arguments: {} },
        { type: 'toolCall', id: 'proposal', name: 'propose_document_edit', arguments: {} },
      ],
      api: 'openai-responses',
      provider: 'openai',
      model: 'fixture',
      stopReason: 'toolUse',
      timestamp: Date.now(),
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    });
    session.appendMessage({
      role: 'toolResult',
      toolCallId: 'content',
      toolName: 'show_content',
      ...content,
      details: JSON.parse(JSON.stringify(content.details)),
      isError: false,
      timestamp: Date.now(),
    });
    session.appendMessage({
      role: 'toolResult',
      toolCallId: 'file',
      toolName: 'show_file',
      ...result,
      details: JSON.parse(JSON.stringify(result.details)),
      isError: false,
      timestamp: Date.now(),
    });
    session.appendMessage({
      role: 'toolResult',
      toolCallId: 'proposal',
      toolName: 'propose_document_edit',
      ...proposal,
      details: JSON.parse(JSON.stringify(proposal.details)),
      isError: false,
      timestamp: Date.now(),
    });
    const messages = displayMessages(
      SessionManager.open(session.getSessionFile()!).buildSessionContext().messages,
    ).filter((message) => message.role === 'toolResult');
    assert.equal(messages[0].artifact?.kind, 'markdown');
    assert.equal(messages[1].artifact?.kind, 'file');
    assert.equal(messages[2].artifact?.kind, 'document-edit');
    assert.equal(
      displayMessages([
        {
          role: 'toolResult',
          toolName: 'show_content',
          content: 'fake',
          details: proposal.details,
        },
      ])[0].artifact,
      undefined,
    );
    assert.equal(
      displayMessages([
        {
          role: 'toolResult',
          toolName: 'propose_document_edit',
          content: 'failed',
          errorMessage: 'failed',
          details: proposal.details,
        },
      ])[0].artifact,
      undefined,
    );
    assert.equal(
      displayArtifact({
        version: 1,
        kind: 'file',
        title: 'Bad',
        path: '../secret',
        hash: 'a'.repeat(64),
      }),
      undefined,
    );
    assert.equal(
      displayArtifact({ version: 1, kind: 'html', title: 'Bad', content: '<script>' }),
      undefined,
    );
    const bad = displayMessages([
      { role: 'toolResult', toolName: 'other', content: 'ok', details: content.details },
    ]);
    assert.equal(bad[0].artifact, undefined);
    await assert.rejects(
      show.execute(
        'large',
        { title: 'Too large', format: 'markdown', content: 'x'.repeat(20001) },
        undefined,
        undefined,
        context,
      ),
    );
  } finally {
    approvals.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});

test('showing files to shared readers requires a fresh owner decision and rejected disclosure never returns a card', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-display-share-'));
  const store = new ChatStore(join(root, 'data'));
  const record = store.create(root, true);
  const approvals = new Approvals(
    () => {},
    () => {},
  );
  try {
    writeFileSync(join(root, 'notes.txt'), 'shared');
    const file = displayTools(record, approvals)[1];
    const denied = file.execute('denied', { path: 'notes.txt' }, undefined, undefined, context);
    const request = approvals.list(record.id)[0];
    assert.equal(request.tool, 'show_file');
    approvals.decide(record.id, request.id, false);
    await assert.rejects(denied, /rejected/);
    const accepted = file.execute('accepted', { path: 'notes.txt' }, undefined, undefined, context);
    approvals.decide(record.id, approvals.list(record.id)[0].id, true);
    assert.equal((await accepted).isError, undefined);
  } finally {
    approvals.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});
