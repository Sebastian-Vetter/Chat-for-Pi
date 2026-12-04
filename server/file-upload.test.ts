import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { withFileMutationQueue } from '@earendil-works/pi-coding-agent';
import { SharedFiles } from './shared-files.js';
import { privateFileUpload } from './document-files.js';

test('workspace uploads preserve arbitrary bytes, enforce create-only bounds and serialize against SDK writes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-upload-'));
  const files = new SharedFiles(root);
  try {
    const data = Buffer.from([0, 255, 1, 200]);
    const body = { path: 'uploads/file.bin', data: data.toString('base64'), hash: null };
    await privateFileUpload(files, body);
    assert.deepEqual(readFileSync(join(root, body.path)), data);
    await assert.rejects(privateFileUpload(files, body), /changed/);
    for (const hash of [undefined, '0'.repeat(64), false])
      assert.throws(() => privateFileUpload(files, { ...body, hash }));
    for (const data of ['bad=', 'YQ', Buffer.alloc(8 * 1024 * 1024 + 1).toString('base64')])
      assert.throws(() => privateFileUpload(files, { ...body, data }));
    symlinkSync('/etc/hosts', join(root, 'linked'));
    for (const path of ['../escape', '/tmp/escape', 'linked'])
      await assert.rejects(privateFileUpload(files, { ...body, path }));
    await privateFileUpload(files, { path: 'empty.bin', data: '', hash: null });
    assert.equal(readFileSync(join(root, 'empty.bin')).length, 0);
    const max = Buffer.alloc(8 * 1024 * 1024, 201);
    await privateFileUpload(files, { path: 'max.bin', data: max.toString('base64'), hash: null });
    assert.deepEqual(readFileSync(join(root, 'max.bin')), max);
    let release!: () => void, entered!: () => void;
    const waiting = new Promise<void>((resolve) => {
        release = resolve;
      }),
      inside = new Promise<void>((resolve) => {
        entered = resolve;
      });
    const ai = withFileMutationQueue(join(root, 'queued.bin'), async () => {
      entered();
      await waiting;
      writeFileSync(join(root, 'queued.bin'), 'Created by Pi');
    });
    await inside;
    const upload = assert.rejects(
      privateFileUpload(files, { ...body, path: 'queued.bin' }),
      /changed/,
    );
    release();
    await ai;
    await upload;
    assert.equal(readFileSync(join(root, 'queued.bin'), 'utf8'), 'Created by Pi');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
