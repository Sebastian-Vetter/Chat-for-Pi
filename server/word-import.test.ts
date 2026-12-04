import test from 'node:test';
import assert from 'node:assert/strict';
import { importDocx } from '../src/word-import.js';
import { exportWord } from '../src/word-export.js';
import { WORD_IMPORT_LIMITS } from '../src/word-import-policy.js';
import { docxFixture, wordParagraph, WORD_NS } from './word-import-fixture.js';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';

test('Word import converts body content locally, including Word exports, without imported HTML/media or relationship loads', async (t) => {
  t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Word import must be offline');
  });
  const body =
    '<w:p><w:pPr><w:pStyle w:val="CustomHeading"/></w:pPr><w:r><w:t>Heading</w:t></w:r></w:p>' +
    '<w:p><w:r><w:rPr><w:b/><w:i/><w:strike/></w:rPr><w:t>Formatted</w:t></w:r><w:r><w:tab/><w:t>&lt;script&gt;literal&lt;/script&gt; café 😀</w:t><w:br/><w:t>[Link](https://bad.invalid) ![Image](https://bad.invalid/i)</w:t></w:r><w:hyperlink><w:r><w:t>https://bad.invalid/link</w:t></w:r></w:hyperlink><w:r><w:drawing/></w:r><w:del><w:r><w:delText>Deleted</w:delText></w:r></w:del><w:r><w:rPr><w:vanish/></w:rPr><w:t>Hidden</w:t></w:r><w:ins><w:r><w:t>Inserted</w:t></w:r></w:ins></w:p>' +
    '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Ordered</w:t></w:r></w:p>' +
    '<w:tbl><w:tr><w:tc>' +
    wordParagraph('Name') +
    '</w:tc><w:tc>' +
    wordParagraph('Value') +
    '</w:tc></w:tr><w:tr><w:tc>' +
    wordParagraph('A|B') +
    '</w:tc><w:tc>' +
    wordParagraph('42') +
    '</w:tc></w:tr></w:tbl>';
  const styles = `<w:styles xmlns:w="${WORD_NS}"><w:style w:styleId="CustomHeading"><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style></w:styles>`;
  const numbering = `<w:numbering xmlns:w="${WORD_NS}"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  for (const level of [0, 6] as const) {
    const bytes = docxFixture(
      body,
      {
        'word/styles.xml': styles,
        'word/numbering.xml': numbering,
        'word/media/image.png': 'not decoded',
        'word/_rels/document.xml.rels':
          '<external target="https://hidden-target.invalid/tracker"/>',
      },
      level,
    );
    const original = bytes.slice(),
      result = importDocx(bytes);
    assert.deepEqual(bytes, original);
    for (const content of [
      '## Heading',
      '**',
      '*',
      '~~Formatted~~',
      'café 😀',
      'Inserted',
      '1. Ordered',
      '| Name | Value |',
      'A\\|B',
      'Image omitted',
    ])
      assert.ok(result.includes(content), content);
    for (const hidden of ['Deleted', 'Hidden']) assert.equal(result.includes(hidden), false);
    const ast = unified().use(remarkParse).use(remarkGfm).parse(result);
    const visit = (node: { type: string; children?: unknown[] }) => {
      assert.ok(!['html', 'image'].includes(node.type), node.type);
      for (const child of node.children ?? []) visit(child as typeof node);
    };
    visit(ast);
    assert.equal(result.includes('hidden-target.invalid'), false);
  }
  const exported = await exportWord(
    '# Heading\n\n**Bold** and *italic*.\n\n1. First\n2. Second\n\n| Key | Value |\n| --- | --- |\n| A | 42 |',
    true,
    'source.md',
  );
  const imported = importDocx(new Uint8Array(await exported.arrayBuffer()));
  for (const text of ['# Heading', '**Bold**', '*italic*', '1. First', '| **Key** | **Value** |'])
    assert.ok(imported.includes(text), text);
  const strict = `http://purl.oclc.org/ooxml/wordprocessingml/main`;
  assert.match(
    importDocx(
      docxFixture('', {
        'word/document.xml': `<x:document xmlns:x="${strict}"><x:body><x:p><x:r><x:t>Strict namespaces</x:t></x:r></x:p></x:body></x:document>`,
      }),
    ),
    /Strict namespaces/,
  );
});

test('Word import rejects unsafe archives, declarations, malformed XML and excessive complexity before returning content', () => {
  for (const bytes of [
    new Uint8Array(),
    new TextEncoder().encode('not a ZIP'),
    new Uint8Array(WORD_IMPORT_LIMITS.bytes + 1),
  ])
    assert.throws(() => importDocx(bytes), /archive/);
  const unsafe: Record<string, string | Uint8Array>[] = [
    { '../escape': 'ignored' },
    { 'word/vbaProject.bin': 'macro' },
    { 'word/activeX/active.xml': 'active' },
    { 'word/embeddings/object.bin': 'object' },
    { 'WORD/DOCUMENT.XML': 'duplicate case' },
    {
      'word/document.xml':
        '<!DOCTYPE test [<!ENTITY x SYSTEM "https://bad.invalid/entity">]><test>&x;</test>',
    },
    { 'word/document.xml': '<?external run?><x/>' },
    { 'word/document.xml': '<invalid><broken></invalid>' },
    {
      'word/document.xml': '<w:document xmlns:w="https://not-word.invalid"><w:body/></w:document>',
    },
    {
      'word/document.xml': `<w:document xmlns:w="${WORD_NS}"><w:body>${'<w:sdt>'.repeat(40)}${'</w:sdt>'.repeat(40)}</w:body></w:document>`,
    },
    { 'word/document.xml': new Uint8Array([0xff, 0xfe, 0x61]) },
    { 'word/styles.xml': '<!DOCTYPE x><x/>' },
    {
      '[Content_Types].xml':
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>',
    },
    {
      '_rels/.rels':
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="https://bad.invalid/word/document.xml" TargetMode="External"/></Relationships>',
    },
  ];
  for (const overrides of unsafe) assert.throws(() => importDocx(docxFixture('', overrides)));
  assert.throws(() => importDocx(docxFixture(wordParagraph('x'.repeat(1000001)))), /size limit/);
  assert.throws(() => importDocx(docxFixture(wordParagraph('#'.repeat(100001)))), /200 KB/);
  assert.throws(() => importDocx(docxFixture('<w:p/>'.repeat(5001))), /paragraphs/);
  assert.throws(
    () => importDocx(docxFixture('<w:p>' + '<w:r/>'.repeat(20001) + '</w:p>')),
    /complexity/,
  );
  assert.throws(
    () =>
      importDocx(
        docxFixture(
          '<w:tbl><w:tr>' +
            ('<w:tc>' + wordParagraph('A') + '</w:tc>').repeat(31) +
            '</w:tr></w:tbl>',
        ),
      ),
    /30 columns/,
  );
  assert.throws(
    () =>
      importDocx(
        docxFixture(
          '<w:tbl>' +
            ('<w:tr><w:tc>' + wordParagraph('A') + '</w:tc></w:tr>').repeat(2001) +
            '</w:tbl>',
        ),
      ),
    /table cells/,
  );
  assert.throws(
    () =>
      importDocx(
        docxFixture(
          '',
          Object.fromEntries(
            Array.from({ length: 512 }, (_, index) => [`ignored/${index}`, 'ignored']),
          ),
        ),
      ),
    /archive/,
  );
  assert.throws(
    () =>
      importDocx(
        docxFixture(
          '<w:p><w:pPr><w:numPr><w:ilvl w:val="9"/><w:numId w:val="1"/></w:numPr></w:pPr></w:p>',
        ),
      ),
    /list nesting/,
  );
  assert.throws(
    () => importDocx(docxFixture('<w:tbl><w:tr><w:tc><w:tbl/></w:tc></w:tr></w:tbl>')),
    /Nested/,
  );
});

test('Word ZIP preflight rejects forged expanded sizes, CRCs, encryption and inconsistent directories', () => {
  const fixture = docxFixture();
  const directory = Buffer.from(fixture).indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  for (const change of [
    (view: DataView) => {
      view.setUint32(directory + 24, 1, true);
      view.setUint32(22, 1, true);
    },
    (view: DataView) => {
      view.setUint32(directory + 24, 1000001, true);
      view.setUint32(22, 1000001, true);
    },
    (view: DataView) => {
      view.setUint32(directory + 16, 0, true);
      view.setUint32(14, 0, true);
    },
    (view: DataView) => {
      view.setUint16(directory + 8, 1, true);
    },
    (view: DataView) => {
      view.setUint16(fixture.length - 22 + 10, 65535, true);
    },
    (view: DataView) => {
      view.setUint32(directory + 42, 0xffffffff, true);
    },
  ]) {
    const bytes = fixture.slice();
    change(new DataView(bytes.buffer));
    assert.throws(() => importDocx(bytes));
  }
});
