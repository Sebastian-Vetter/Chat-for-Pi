import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withFileMutationQueue } from '@earendil-works/pi-coding-agent';
import { SharedFiles } from './shared-files.js';
import { privateFileRemove } from './document-files.js';

test('private workspace browsing is rooted and file deletion requires a current hash after waiting for SDK mutations', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-workspace-files-'));
  try {
    writeFileSync(join(root, 'notes.txt'), 'original');
    writeFileSync(join(root, 'AGENTS.md'), 'instructions');
    symlinkSync('/etc/hosts', join(root, 'linked'));
    const files = new SharedFiles(root);
    assert.deepEqual(
      files.list().map((entry) => entry.name),
      ['AGENTS.md', 'notes.txt'],
    );
    for (const path of ['../', '/etc', 'linked']) assert.throws(() => files.list(path));
    for (const body of [
      { path: 'notes.txt', hash: null },
      { path: '', hash: '0'.repeat(64) },
      { path: 'notes.txt', hash: false },
    ])
      assert.throws(() => privateFileRemove(files, body));
    const hash = files.read('notes.txt').hash;
    assert.throws(() => privateFileRemove(files, { path: '../notes.txt', hash }));
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
      }),
      inside = new Promise<void>((resolve) => {
        entered = resolve;
      });
    const writing = withFileMutationQueue(join(root, 'notes.txt'), async () => {
      entered();
      await gate;
      writeFileSync(join(root, 'notes.txt'), 'newer content');
    });
    await inside;
    const deleting = assert.rejects(
      privateFileRemove(files, { path: 'notes.txt', hash }),
      /changed/,
    );
    release();
    await writing;
    await deleting;
    assert.equal(readFileSync(join(root, 'notes.txt'), 'utf8'), 'newer content');
    await privateFileRemove(files, { path: 'notes.txt', hash: files.read('notes.txt').hash });
    assert.equal(existsSync(join(root, 'notes.txt')), false);
    assert.equal(readFileSync(join(root, 'AGENTS.md'), 'utf8'), 'instructions');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
