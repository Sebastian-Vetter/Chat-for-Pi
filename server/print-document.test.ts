import test from 'node:test';
import assert from 'node:assert/strict';
import { printMarkup } from '../src/print-document.js';

test('print markup renders safe Markdown without scripts, images, external styles or workspace metadata', (t) => {
  t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Print must not fetch document resources');
  });
  const html = printMarkup(
    '# Heading\n\n**Bold** café 😀\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![Image](https://print.invalid/image.png)\n\n<script src="https://print.invalid/run.js">evil()</script>\n\n[Unsafe](javascript:evil())\n\n```html\n<script>literal</script>\n```',
    true,
    'private/folder/report.md',
  );
  assert.equal((html.match(/<!doctype/gi) ?? []).length, 1);
  assert.ok(html.includes('<title>report</title>'));
  assert.ok(html.includes('<h1>Heading</h1>'));
  assert.ok(html.includes('<strong>Bold</strong>'));
  assert.ok(html.includes('café 😀'));
  assert.ok(html.includes('<table>'));
  assert.equal(/<(script|img|iframe|link)\b/i.test(html), false);
  assert.equal(html.includes('javascript:'), false);
  assert.equal(/<(?:img|script)[^>]+https:\/\/print\.invalid/.test(html), false);
  assert.equal(html.includes('private/folder'), false);
  assert.ok(html.includes('&lt;script&gt;literal&lt;/script&gt;'));
  assert.ok(html.includes('Content-Security-Policy'));
  assert.ok(html.includes('script-src'));
  assert.ok(html.includes('data-document-print="true"'));
});

test('plain text prints literally, titles are escaped and conversion limits retain a bounded input', () => {
  const html = printMarkup('\ufeff# Literal **text**\r\n<raw>& 😀', false, 'notes.txt');
  assert.ok(html.includes('# Literal **text**'));
  assert.ok(html.includes('&lt;raw&gt;&amp; 😀'));
  assert.equal(html.includes('<h1>'), false);
  assert.ok(printMarkup('', true, 'Document').includes('data-document-print'));
  assert.equal(/<script\b/i.test(printMarkup('safe', false, '<script>')), false);
  for (const text of ['x'.repeat(200001), '😀'.repeat(60000), '\0'])
    assert.throws(() => printMarkup(text, true, 'test'), /200 KB/);
  assert.throws(() => printMarkup('**x** '.repeat(4000), true, 'test'), /too complex/);
  assert.throws(() => printMarkup('> '.repeat(40) + 'deep', true, 'test'), /too complex/);
  assert.throws(() => printMarkup('\n'.repeat(5001), false, 'test'), /5,000 lines/);
});
