import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { withFileMutationQueue } from '@earendil-works/pi-coding-agent';
import { SharedFiles } from './shared-files.js';
import { privateDocumentWrite } from './document-files.js';
import { decodeDocument, encodeDocument } from '../src/document-files.js';
import { documentDraft, keepDocumentDraft, formatDocument } from '../src/document-state.js';

test('document saves create independent text files, reject stale/binary/escaping writes and serialize behind SDK mutations', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-document-'));
  const files = new SharedFiles(root);
  try {
    const body = {
      path: 'notes.md',
      data: Buffer.from('# Original\r\n').toString('base64'),
      hash: null,
    };
    const original = await privateDocumentWrite(files, body);
    assert.equal(readFileSync(join(root, 'notes.md'), 'utf8'), '# Original\r\n');
    await assert.rejects(privateDocumentWrite(files, body), /changed/);
    symlinkSync('/etc/hosts', join(root, 'linked'));
    for (const path of ['../escape', '/tmp/escape', 'linked'])
      await assert.rejects(privateDocumentWrite(files, { ...body, path }));
    for (const data of [
      'not canonical!',
      Buffer.from([255]).toString('base64'),
      Buffer.from('a\0b').toString('base64'),
      Buffer.alloc(200001).toString('base64'),
    ])
      assert.throws(() => privateDocumentWrite(files, { ...body, data }));
    assert.throws(() => privateDocumentWrite(files, { ...body, hash: undefined }));
    let release!: () => void, entered!: () => void;
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ai = withFileMutationQueue(join(root, 'notes.md'), async () => {
      entered();
      await hold;
      writeFileSync(join(root, 'notes.md'), '# AI update\n');
    });
    await inside;
    const saving = assert.rejects(
      privateDocumentWrite(files, {
        ...body,
        data: Buffer.from('Browser edit').toString('base64'),
        hash: original.hash,
      }),
      /changed/,
    );
    release();
    await ai;
    await saving;
    assert.equal(readFileSync(join(root, 'notes.md'), 'utf8'), '# AI update\n');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Markdown formatting, UTF-8 limits, BOM preservation and volatile draft recovery are bounded and deterministic', () => {
  assert.equal(formatDocument('hello', 0, 5, 'bold').text, '**hello**');
  assert.equal(formatDocument('first\nsecond', 0, 12, 'list').text, '- first\n- second');
  assert.equal(formatDocument('\ntext', 0, 0, 'heading').text, '## text\ntext');
  assert.equal(formatDocument('hello', 0, 5, 'link').text, '[hello](https://example.com)');
  const raw = '\ufeff# Unicode café\r\n';
  assert.equal(decodeDocument(encodeDocument(raw)), raw);
  assert.equal(decodeDocument(Buffer.from([255]).toString('base64')), undefined);
  assert.throws(() => encodeDocument('x'.repeat(200001)), /200 KB/);
  assert.throws(() => encodeDocument('\0'), /NUL/);
  keepDocumentDraft('fixture', { text: 'mine', base: 'original', hash: 'hash' });
  assert.equal(documentDraft('fixture')?.text, 'mine');
  keepDocumentDraft('fixture');
  assert.equal(documentDraft('fixture'), undefined);
  for (let i = 0; i < 11; i++)
    keepDocumentDraft('fixture-' + i, { text: 'mine', base: 'original', hash: null });
  assert.equal(documentDraft('fixture-0'), undefined);
  for (let i = 0; i < 11; i++) keepDocumentDraft('fixture-' + i);
});
