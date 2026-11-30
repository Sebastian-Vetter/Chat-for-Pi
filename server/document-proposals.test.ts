import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { ExtensionToolContext } from '@earendil-works/pi-coding-agent';
import { ChatStore } from './store.js';
import { Approvals } from './approvals.js';
import { SharedFiles } from './shared-files.js';
import { displayTools } from './display-tools.js';
import { displayArtifact } from '../src/artifact-types.js';
import { documentChange } from '../src/document-state.js';
const context = {} as ExtensionToolContext;

test('edit proposals capture the exact version without writing, preserve BOM/CRLF and reject stale, invalid and escaping inputs', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-proposal-'));
  const store = new ChatStore(join(root, 'data'));
  const record = store.create(root);
  const approvals = new Approvals(
    () => {},
    () => {},
  );
  try {
    const original = '\ufeff# Original\r\n';
    writeFileSync(join(root, 'notes.md'), original);
    symlinkSync('/etc/hosts', join(root, 'linked'));
    const tool = displayTools(record, approvals).find(
      (tool) => tool.name === 'propose_document_edit',
    )!;
    const hash = new SharedFiles(root).read('notes.md').hash;
    const input = { path: 'notes.md', title: 'Revise notes', hash, replacement: '# Revised\n' };
    const result = await tool.execute('proposal', input, undefined, undefined, context);
    const artifact = displayArtifact((result.details as { artifact: unknown }).artifact);
    assert.equal(artifact?.kind, 'document-edit');
    if (artifact?.kind !== 'document-edit') throw new Error('Missing proposal');
    assert.equal(artifact.before, original);
    assert.equal(artifact.after, '\ufeff# Revised\r\n');
    assert.equal(readFileSync(join(root, 'notes.md'), 'utf8'), original);
    for (const update of [
      { path: '../escape' },
      { path: 'linked' },
      { hash: '0'.repeat(64) },
      { replacement: '# Original\n' },
      { replacement: 'a\0b' },
      { replacement: 'x'.repeat(20001) },
    ])
      await assert.rejects(
        tool.execute('bad', { ...input, ...update }, undefined, undefined, context),
      );
    writeFileSync(join(root, 'notes.md'), Buffer.from([255]));
    await assert.rejects(
      tool.execute(
        'binary',
        { ...input, hash: new SharedFiles(root).read('notes.md').hash },
        undefined,
        undefined,
        context,
      ),
      /UTF-8/,
    );
    assert.equal(displayArtifact({ ...artifact, before: 'x'.repeat(20001) }), undefined);
    assert.equal(displayArtifact({ ...artifact, after: artifact.before }), undefined);
    assert.equal(displayArtifact({ ...artifact, after: '\0' }), undefined);
    for (const [before, after] of [
      ['a\nb\nc\n', 'a\nnew\nc\n'],
      ['', 'hello'],
      ['hello', ''],
      ['same', 'same'],
      ['a\r\nb', 'a\r\nc'],
    ]) {
      const change = documentChange(before, after);
      assert.equal(change.prefix + change.before + change.suffix, before);
      assert.equal(change.prefix + change.after + change.suffix, after);
    }
  } finally {
    approvals.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});

test('shared edit-proposal publication needs a fresh owner approval and rechecks the version after waiting', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-proposal-share-'));
  const store = new ChatStore(join(root, 'data'));
  const record = store.create(root, true);
  const approvals = new Approvals(
    () => {},
    () => {},
  );
  try {
    writeFileSync(join(root, 'notes.md'), 'Private source');
    const hash = new SharedFiles(root).read('notes.md').hash;
    const tool = displayTools(record, approvals).find(
      (tool) => tool.name === 'propose_document_edit',
    )!;
    const input = { path: 'notes.md', title: 'Revise notes', hash, replacement: 'New text' };
    const denied = tool.execute('denied', input, undefined, undefined, context);
    assert.equal(approvals.list(record.id)[0].tool, 'propose_document_edit');
    approvals.decide(record.id, approvals.list(record.id)[0].id, false);
    await assert.rejects(denied, /rejected/);
    const accepted = tool.execute('accepted', input, undefined, undefined, context);
    approvals.decide(record.id, approvals.list(record.id)[0].id, true);
    assert.equal(
      displayArtifact(((await accepted).details as { artifact: unknown }).artifact)?.kind,
      'document-edit',
    );
    assert.equal(readFileSync(join(root, 'notes.md'), 'utf8'), 'Private source');
    const stale = tool.execute('stale', input, undefined, undefined, context);
    writeFileSync(join(root, 'notes.md'), 'Changed while reviewing');
    approvals.decide(record.id, approvals.list(record.id)[0].id, true);
    await assert.rejects(stale, /File changed/);
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      tool.execute('cancelled', input, controller.signal, undefined, context),
      /cancelled/,
    );
    assert.equal(readFileSync(join(root, 'notes.md'), 'utf8'), 'Changed while reviewing');
  } finally {
    approvals.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});
