import {
  Document,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  Packer,
  HeadingLevel,
  LevelFormat,
  WidthType,
  AlignmentType,
  type IParagraphOptions,
  type IRunOptions,
  type INumberingOptions,
} from 'docx';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';

interface Node {
  type: string;
  value?: string;
  children?: Node[];
  depth?: number;
  ordered?: boolean;
  start?: number;
  checked?: boolean | null;
  url?: string;
  alt?: string;
  identifier?: string;
  align?: ('left' | 'right' | 'center' | null)[];
}
const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export function wordFilename(path: string) {
  let name = (path.split(/[\\/]/).at(-1) || 'document')
    .replace(/\.[a-z0-9]{1,10}$/i, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '');
  const characters = Array.from(name).slice(0, 100);
  while (new TextEncoder().encode(characters.join('')).length > 180) characters.pop();
  name = characters.join('');
  if (!name || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = 'document';
  return name + '.docx';
}

/** Offline, declarative OOXML only: no HTML conversion, images, external relationships or macros. */
export async function exportWord(
  text: string,
  markdown: boolean,
  filename = 'document.docx',
): Promise<Blob> {
  if (
    new TextEncoder().encode(text).length > 200000 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u.test(text)
  )
    throw new Error(
      'Word export requires valid UTF-8/XML text up to 200 KB without unsupported control characters',
    );
  text = text.replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
  const numbering: INumberingOptions['config'][number][] = [];
  const definitions = new Map<string, string>();
  let paragraphCount = 0,
    runCount = 0;
  function run(options: IRunOptions) {
    if (++runCount > 20000) throw new Error('Document is too complex for Word export');
    return new TextRun(options);
  }
  function lines(value: string, style: IRunOptions = {}): TextRun[] {
    return value
      .split('\n')
      .flatMap((line, i) => [
        ...(i ? [run({ ...style, break: 1 })] : []),
        run({ ...style, text: line }),
      ]);
  }
  function paragraph(children: TextRun[], options: IParagraphOptions = {}) {
    if (++paragraphCount > 5000) throw new Error('Word export is limited to 5,000 paragraphs');
    return new Paragraph({ spacing: { after: 120 }, ...options, children });
  }
  function inline(nodes: Node[], style: IRunOptions = {}): TextRun[] {
    return nodes.flatMap((node) => {
      if (node.type === 'text') return lines(node.value ?? '', style);
      if (node.type === 'break') return [run({ ...style, break: 1 })];
      if (node.type === 'inlineCode')
        return lines(node.value ?? '', { ...style, font: 'Courier New' });
      if (node.type === 'strong') return inline(node.children ?? [], { ...style, bold: true });
      if (node.type === 'emphasis') return inline(node.children ?? [], { ...style, italics: true });
      if (node.type === 'delete') return inline(node.children ?? [], { ...style, strike: true });
      if (node.type === 'image' || node.type === 'imageReference')
        return lines(`[Image: ${node.alt || 'image'} — not embedded]`, style);
      if (node.type === 'html') return lines('[HTML omitted]', style);
      if (node.type === 'link' || node.type === 'linkReference') {
        const url = node.url ?? definitions.get(node.identifier ?? '');
        const label = inline(node.children ?? [], style);
        return url && /^(https?:\/\/|mailto:|#)/i.test(url) && !/[\u0000-\u0020\u007f]/.test(url)
          ? [...label, ...lines(` (${url})`, style)]
          : label;
      }
      if (node.type === 'footnoteReference') return lines(`[${node.identifier ?? 'note'}]`, style);
      return node.children ? inline(node.children, style) : lines(node.value ?? '', style);
    });
  }
  function blocks(nodes: Node[], indent = 0, depth = 0): (Paragraph | Table)[] {
    return nodes.flatMap<Paragraph | Table>((node) => {
      const options: IParagraphOptions = indent ? { indent: { left: indent } } : {};
      if (node.type === 'paragraph') return [paragraph(inline(node.children ?? []), options)];
      if (node.type === 'heading') {
        const heading = [
          HeadingLevel.HEADING_1,
          HeadingLevel.HEADING_2,
          HeadingLevel.HEADING_3,
          HeadingLevel.HEADING_4,
          HeadingLevel.HEADING_5,
          HeadingLevel.HEADING_6,
        ][Math.min(5, Math.max(0, (node.depth ?? 1) - 1))];
        return [paragraph(inline(node.children ?? []), { ...options, heading, keepNext: true })];
      }
      if (node.type === 'code')
        return (node.value ?? '').split('\n').map((line) =>
          paragraph(lines(line, { font: 'Courier New', size: 20 }), {
            ...options,
            spacing: { after: 0 },
          }),
        );
      if (node.type === 'blockquote') return blocks(node.children ?? [], indent + 360, depth);
      if (node.type === 'list') {
        const reference = `ordered-${numbering.length}`;
        if (node.ordered)
          numbering.push({
            reference,
            levels: [
              {
                level: 0,
                format: LevelFormat.DECIMAL,
                text: '%1.',
                start: node.start ?? 1,
                style: { paragraph: { indent: { left: indent + 360, hanging: 180 } } },
              },
            ],
          });
        return (node.children ?? []).flatMap((item) => {
          const children = item.children ?? [],
            first = children[0]?.type === 'paragraph' ? children[0] : undefined;
          const marker = item.checked === true ? '[x] ' : item.checked === false ? '[ ] ' : '';
          return [
            paragraph([...lines(marker), ...inline(first?.children ?? [])], {
              indent: { left: indent + 360, hanging: 180 },
              ...(node.ordered
                ? { numbering: { reference, level: 0 } }
                : { bullet: { level: Math.min(depth, 8) } }),
            }),
            ...blocks(children.slice(first ? 1 : 0), indent + 360, depth + 1),
          ];
        });
      }
      if (node.type === 'table') {
        const rows = node.children ?? [];
        if (
          rows.reduce((n, row) => n + (row.children?.length ?? 0), 0) > 2000 ||
          rows.some((row) => (row.children?.length ?? 0) > 30)
        )
          throw new Error('Word tables are limited to 2,000 cells and 30 columns');
        return [
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: rows.map(
              (row, i) =>
                new TableRow({
                  tableHeader: i === 0,
                  children: (row.children ?? []).map(
                    (cell, column) =>
                      new TableCell({
                        shading: i === 0 ? { fill: 'EDF0E8' } : undefined,
                        children: [
                          paragraph(inline(cell.children ?? [], { bold: i === 0 }), {
                            alignment:
                              node.align?.[column] === 'center'
                                ? AlignmentType.CENTER
                                : node.align?.[column] === 'right'
                                  ? AlignmentType.RIGHT
                                  : AlignmentType.LEFT,
                          }),
                        ],
                      }),
                  ),
                }),
            ),
          }),
        ];
      }
      if (node.type === 'thematicBreak') return [paragraph(lines('— — —'), options)];
      if (node.type === 'html') return [paragraph(lines('[HTML omitted]'), options)];
      if (node.type === 'definition') return [];
      if (node.type === 'footnoteDefinition')
        return [
          paragraph(lines(`[${node.identifier ?? 'note'}]`), options),
          ...blocks(node.children ?? [], indent + 360, depth),
        ];
      return node.children
        ? blocks(node.children, indent, depth)
        : [paragraph(lines(node.value ?? ''), options)];
    });
  }
  let children: (Paragraph | Table)[];
  if (markdown) {
    const root = unified().use(remarkParse).use(remarkGfm).parse(text) as Node;
    const pending = [{ node: root, depth: 0 }];
    let count = 0;
    while (pending.length) {
      const item = pending.pop()!;
      if (++count > 10000 || item.depth > 32)
        throw new Error(
          'Markdown is too complex for Word export (10,000 nodes / 32 levels maximum)',
        );
      if (item.node.type === 'definition' && item.node.identifier && item.node.url)
        definitions.set(item.node.identifier, item.node.url);
      for (const node of item.node.children ?? []) pending.push({ node, depth: item.depth + 1 });
    }
    children = blocks(root.children ?? []);
  } else children = text.split('\n').map((line) => paragraph(lines(line, { font: 'Courier New' })));
  const document = new Document({
    creator: 'Chat for Pi',
    title: wordFilename(filename).slice(0, -5),
    description: 'Local Markdown/text export; no embedded images or active content.',
    numbering: { config: numbering },
    sections: [{ children: children.length ? children : [paragraph([])] }],
  });
  const blob = await Packer.toBlob(document);
  if (blob.size > 8 * 1024 * 1024) throw new Error('Word export exceeds 8 MiB');
  return blob.type === MIME ? blob : new Blob([blob], { type: MIME });
}
