import test from 'node:test';
import assert from 'node:assert/strict';
import {
  promptFiles,
  stagePromptFiles,
  removePromptFile,
  clearPromptFiles,
  movePromptFiles,
  promptWithFiles,
} from '../src/prompt-files.js';

test('prompt attachments are bounded tab-memory drafts with safe unique paths, per-chat isolation and no file writes', () => {
  const a = 'fixture-a',
    b = 'fixture-b';
  try {
    stagePromptFiles(a, [
      new File(['hello'], 'notes.md'),
      new File([new Uint8Array([0, 255])], '../quote".bin'),
    ]);
    const files = promptFiles(a);
    assert.equal(files.length, 2);
    assert.equal(promptFiles(b).length, 0);
    assert.ok(
      files.every(
        (file) =>
          file.state === 'staged' && file.path.startsWith('uploads/') && !file.path.includes('..'),
      ),
    );
    assert.equal(files[1].name, 'quote_.bin');
    assert.notEqual(files[0].path, files[1].path);
    assert.throws(
      () =>
        stagePromptFiles(
          a,
          Array.from({ length: 4 }, () => new File(['x'], 'extra.txt')),
        ),
      /at most 5/,
    );
    assert.throws(
      () => stagePromptFiles(a, [new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'big.bin')]),
      /8 MiB/,
    );
    assert.throws(() => stagePromptFiles(a, [new File(['x'], '.')]));
    assert.equal(promptFiles(a).length, 2);
    const prompt = promptWithFiles('Summarize these', files);
    assert.ok(prompt.startsWith('Summarize these\n\n[Attached workspace files'));
    assert.ok(prompt.includes(JSON.stringify(files[0].path)));
    assert.equal(prompt.includes('hello'), false);
    assert.throws(() => promptWithFiles('x'.repeat(100000), files), /100,000/);
    assert.equal(promptWithFiles('unchanged', []), 'unchanged');
    movePromptFiles(a, b);
    assert.equal(promptFiles(a).length, 0);
    assert.equal(promptFiles(b).length, 2);
    removePromptFile(b, files[1].id);
    assert.equal(promptFiles(b).length, 1);
    clearPromptFiles(b, [files[0].id]);
    assert.equal(promptFiles(b).length, 0);
  } finally {
    for (const key of [a, b])
      clearPromptFiles(
        key,
        promptFiles(key).map((file) => file.id),
      );
  }
});
