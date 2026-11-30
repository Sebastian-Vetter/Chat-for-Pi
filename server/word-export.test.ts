import test from 'node:test';
import assert from 'node:assert/strict';
import { exportWord, wordFilename } from '../src/word-export.js';
import { wordArchive } from './word-archive-fixture.js';

test('local Word export preserves common Markdown structure without active content, external images or relationships', async (t) => {
  t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Word export must stay offline');
  });
  const text =
    '# Heading\n\n**Bold** *italic* ~~removed~~ `code` and café 😀.\n\n3. First\n4. Second\n   - Nested\n\n- [x] Done\n- [ ] Pending\n\n> Quoted\n\n| Name | Value |\n| --- | ---: |\n| A | 42 |\n\n```html\n<script>literal & safe</script>\n```\n\n[Docs](https://example.invalid/docs?a=1&b=2)\n\n![Private diagram](https://image.invalid/private.png)\n\n<script src="https://script.invalid/run.js">evil()</script>\n\n[reference][docs]\n\n[docs]: https://example.invalid/reference\n';
  const blob = await exportWord(text, true, 'report.md');
  assert.equal(
    blob.type,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  const entries = wordArchive(new Uint8Array(await blob.arrayBuffer()));
  const document = entries.get('word/document.xml')!;
  assert.match(document, /Heading1/);
  for (const tag of ['w:b', 'w:i', 'w:strike', 'w:tbl', 'w:tblHeader', 'w:numPr'])
    assert.ok(document.includes('<' + tag), tag);
  for (const content of [
    'café 😀',
    'Quoted',
    'Courier New',
    '[x]',
    '[ ]',
    'Private diagram',
    'not embedded',
    '[HTML omitted]',
    'https://example.invalid/reference',
    '&lt;script&gt;literal &amp; safe&lt;/script&gt;',
  ])
    assert.ok(document.includes(content), content);
  assert.match(entries.get('word/numbering.xml')!, /w:start w:val="3"/);
  assert.equal(document.includes('evil()'), false);
  assert.equal(document.includes('https://image.invalid'), false);
  assert.equal(document.includes('https://script.invalid'), false);
  assert.equal(
    [...entries.keys()].some((name) => /vba|embeddings|media\//i.test(name)),
    false,
  );
  for (const [name, value] of entries)
    if (name.endsWith('.rels')) assert.equal(value.includes('TargetMode="External"'), false, name);
  assert.equal(entries.get('docProps/core.xml')!.includes('Chat for Pi'), true);
});

test('plain text and empty Word exports remain literal; size, XML validity and complexity limits fail safely', async () => {
  const source = '\ufeff# Literal **not bold**\r\n<raw>& café 😀';
  const archive = wordArchive(
    new Uint8Array(await (await exportWord(source, false)).arrayBuffer()),
  );
  const document = archive.get('word/document.xml')!;
  assert.match(document, /# Literal \*\*not bold\*\*/);
  assert.match(document, /&lt;raw&gt;&amp; café 😀/);
  assert.equal(document.includes('Heading1'), false);
  const empty = wordArchive(new Uint8Array(await (await exportWord('', true)).arrayBuffer()));
  assert.ok(empty.get('word/document.xml')!.includes('<w:p'));
  for (const text of ['x'.repeat(200001), '\0', '\u000b', '\ud800', '\uffff'])
    await assert.rejects(exportWord(text, true), /UTF-8\/XML/);
  await assert.rejects(exportWord('\n'.repeat(5001), false), /5,000 paragraphs/);
  await assert.rejects(exportWord('> '.repeat(40) + 'too deep', true), /too complex/);
  await assert.rejects(exportWord('**x** '.repeat(4000), true), /too complex/);
  const wide =
    '| ' +
    Array(31).fill('Column').join(' | ') +
    ' |\n| ' +
    Array(31).fill('---').join(' | ') +
    ' |';
  await assert.rejects(exportWord(wide, true), /30 columns/);
  await assert.rejects(exportWord('😀'.repeat(60000), false), /200 KB/);
  assert.equal(wordFilename('../Reports/Quarterly notes.md'), 'Quarterly notes.docx');
  assert.equal(wordFilename('C:\\docs\\draft.txt'), 'draft.docx');
  assert.equal(wordFilename('CON.txt'), 'document.docx');
  assert.equal(wordFilename('...'), 'document.docx');
  assert.equal(wordFilename('bad:name?.md'), 'bad_name_.docx');
  assert.equal(wordFilename('name\u202e.md'), 'name_.docx');
  assert.ok(new TextEncoder().encode(wordFilename('😀'.repeat(200))).length <= 185);
});
