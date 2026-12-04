import { inflateSync } from 'fflate';
import { SaxesParser } from 'saxes';

import { WORD_IMPORT_LIMITS } from './word-import-policy';
const W = new Set([
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main',
]);
const TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const selected = new Set([
  '[Content_Types].xml',
  '_rels/.rels',
  'word/document.xml',
  'word/styles.xml',
  'word/numbering.xml',
]);
const utf8 = new TextDecoder('utf-8', { fatal: true });
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let i = 0; i < 8; i++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});
function crc32(data: Uint8Array) {
  let crc = -1;
  for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}
function archive(bytes: Uint8Array) {
  const fail = () => {
    throw new Error('Unsupported or invalid DOCX ZIP archive');
  };
  if (bytes.length < 22 || bytes.length > WORD_IMPORT_LIMITS.bytes) fail();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x04034b50) fail();
  let end = bytes.length - 22;
  for (; end >= Math.max(0, bytes.length - 65557); end--)
    if (
      view.getUint32(end, true) === 0x06054b50 &&
      end + 22 + view.getUint16(end + 20, true) === bytes.length
    )
      break;
  if (end < Math.max(0, bytes.length - 65557)) fail();
  const count = view.getUint16(end + 10, true),
    central = view.getUint32(end + 16, true),
    centralSize = view.getUint32(end + 12, true);
  if (
    view.getUint16(end + 4, true) ||
    view.getUint16(end + 6, true) ||
    view.getUint16(end + 8, true) !== count ||
    !count ||
    count > WORD_IMPORT_LIMITS.entries ||
    central + centralSize !== end
  )
    fail();
  const names = new Set<string>(),
    files = new Map<string, Uint8Array>();
  let offset = central,
    total = 0;
  // Validate the entire directory before allocating any decompressed content.
  const parts: {
    name: string;
    start: number;
    size: number;
    expanded: number;
    method: number;
    crc: number;
  }[] = [];
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) fail();
    const flags = view.getUint16(offset + 8, true),
      method = view.getUint16(offset + 10, true),
      crc = view.getUint32(offset + 16, true),
      size = view.getUint32(offset + 20, true),
      expanded = view.getUint32(offset + 24, true);
    const length = view.getUint16(offset + 28, true),
      extra = view.getUint16(offset + 30, true),
      comment = view.getUint16(offset + 32, true),
      local = view.getUint32(offset + 42, true);
    if (
      !length ||
      length > 256 ||
      offset + 46 + length + extra + comment > end ||
      view.getUint16(offset + 34, true) ||
      flags & 1 ||
      ![0, 8].includes(method) ||
      size === 0xffffffff ||
      expanded === 0xffffffff ||
      local + 30 > central
    )
      fail();
    const name = utf8.decode(bytes.subarray(offset + 46, offset + 46 + length));
    if (
      names.has(name.toLowerCase()) ||
      /[\\\x00-\x1f]/.test(name) ||
      name.startsWith('/') ||
      name.split('/').some((part) => part === '..' || part === '.') ||
      /(?:vbaproject|activex|embeddings)/i.test(name)
    )
      fail();
    names.add(name.toLowerCase());
    if (
      view.getUint32(local, true) !== 0x04034b50 ||
      view.getUint16(local + 6, true) !== flags ||
      view.getUint16(local + 8, true) !== method
    )
      fail();
    const localLength = view.getUint16(local + 26, true),
      localExtra = view.getUint16(local + 28, true),
      start = local + 30 + localLength + localExtra;
    if (
      start + size > central ||
      utf8.decode(bytes.subarray(local + 30, local + 30 + localLength)) !== name
    )
      fail();
    if (
      !(flags & 8) &&
      (view.getUint32(local + 14, true) !== crc ||
        view.getUint32(local + 18, true) !== size ||
        view.getUint32(local + 22, true) !== expanded)
    )
      fail();
    if (selected.has(name)) {
      total += expanded;
      if (expanded > WORD_IMPORT_LIMITS.xmlPart || total > WORD_IMPORT_LIMITS.xmlTotal)
        throw new Error('Word XML exceeds the import size limit');
      parts.push({ name, start, size, expanded, method, crc });
    }
    offset += 46 + length + extra + comment;
  }
  if (offset !== end) fail();
  for (const part of parts) {
    const compressed = bytes.subarray(part.start, part.start + part.size);
    const data =
      part.method === 0
        ? compressed
        : inflateSync(compressed, { out: new Uint8Array(part.expanded + 1) });
    if (data.length !== part.expanded || crc32(data) !== part.crc) fail();
    files.set(part.name, data);
  }
  if (
    !files.has('[Content_Types].xml') ||
    !files.has('_rels/.rels') ||
    !files.has('word/document.xml')
  )
    fail();
  return files;
}
interface Xml {
  name: string;
  uri: string;
  attrs: Map<string, string>;
  children: (Xml | string)[];
}
function xml(data: Uint8Array): Xml {
  const source = utf8.decode(data);
  if (/<!DOCTYPE|<!ENTITY/i.test(source) || source.includes('\0'))
    throw new Error('DTD and entity declarations are not supported');
  const parser = new SaxesParser({ xmlns: true });
  let root: Xml | undefined,
    nodes = 0;
  const stack: Xml[] = [];
  parser.on('doctype', () => {
    throw new Error('DTD declarations are not supported');
  });
  parser.on('processinginstruction', () => {
    throw new Error('XML processing instructions are not supported');
  });
  parser.on('error', () => {
    throw new Error('Invalid Word XML');
  });
  parser.on('opentag', (tag) => {
    if (
      ++nodes > WORD_IMPORT_LIMITS.nodes ||
      stack.length >= WORD_IMPORT_LIMITS.depth ||
      Object.keys(tag.attributes).length > 64
    )
      throw new Error('Word XML exceeds the complexity limit');
    const node: Xml = {
      name: tag.local,
      uri: tag.uri,
      attrs: new Map(
        Object.values(tag.attributes).map((attr) => [`${attr.uri}|${attr.local}`, attr.value]),
      ),
      children: [],
    };
    if (stack.length) stack[stack.length - 1].children.push(node);
    else root = node;
    stack.push(node);
  });
  const text = (value: string) => {
    if (stack.length) stack[stack.length - 1].children.push(value);
  };
  parser.on('text', text);
  parser.on('cdata', text);
  parser.on('closetag', () => {
    stack.pop();
  });
  parser.write(source).close();
  if (!root || stack.length) throw new Error('Invalid Word XML');
  return root;
}
const elements = (node: Xml) =>
  node.children.filter((child): child is Xml => typeof child !== 'string');
const word = (node: Xml, name: string) => W.has(node.uri) && node.name === name;
const children = (node: Xml, name: string) => elements(node).filter((child) => word(child, name));
const child = (node: Xml, name: string) => children(node, name)[0];
const attr = (node: Xml | undefined, name: string) => {
  if (node)
    for (const uri of W) {
      const value = node.attrs.get(`${uri}|${name}`);
      if (value !== undefined) return value;
    }
  return undefined;
};
const value = (node: Xml, name: string) => attr(child(node, name), 'val');
const escape = (text: string) => text.replace(/[\\`*_[\]{}<>!#|~.+\-:@]/g, '\\$&');
const rawText = (node: Xml): string =>
  node.children.map((item) => (typeof item === 'string' ? item : rawText(item))).join('');
function rootPart(files: Map<string, Uint8Array>, name: string, root: string) {
  const data = files.get(name);
  if (!data) return;
  const parsed = xml(data);
  if (!word(parsed, root)) throw new Error('Unsupported Word XML namespace or root');
  return parsed;
}

/** Content conversion only: never follows relationships, loads media or writes files. */
export function importDocx(bytes: Uint8Array): string {
  const files = archive(bytes);
  const types = xml(files.get('[Content_Types].xml')!);
  if (
    types.uri !== TYPES ||
    types.name !== 'Types' ||
    !elements(types).some(
      (node) =>
        node.uri === TYPES &&
        node.name === 'Override' &&
        node.attrs.get('|PartName') === '/word/document.xml' &&
        node.attrs.get('|ContentType') ===
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
    )
  )
    throw new Error('Only non-macro DOCX documents are supported');
  if (
    rawText(types).includes('macroEnabled') ||
    elements(types).some((node) => /macroenabled|vba/i.test(node.attrs.get('|ContentType') ?? ''))
  )
    throw new Error('Macro-enabled Word documents are not supported');
  const rels = xml(files.get('_rels/.rels')!);
  if (
    rels.uri !== RELS ||
    rels.name !== 'Relationships' ||
    !elements(rels).some(
      (node) =>
        node.uri === RELS &&
        node.name === 'Relationship' &&
        [
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
          'http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument',
        ].includes(node.attrs.get('|Type') ?? '') &&
        ['word/document.xml', '/word/document.xml'].includes(node.attrs.get('|Target') ?? '') &&
        node.attrs.get('|TargetMode') !== 'External',
    )
  )
    throw new Error('Unsupported Word document relationship');
  const document = rootPart(files, 'word/document.xml', 'document')!,
    body = child(document, 'body');
  if (!body) throw new Error('Word document has no body');
  const styleRoot = rootPart(files, 'word/styles.xml', 'styles'),
    numbering = rootPart(files, 'word/numbering.xml', 'numbering');
  const styles = new Map(
    (styleRoot ? children(styleRoot, 'style') : []).map((node) => [
      attr(node, 'styleId') ?? '',
      node,
    ]),
  );
  function heading(properties: Xml | undefined, depth = 0): number | undefined {
    if (!properties || depth > 16) return;
    const outline = value(properties, 'outlineLvl');
    if (outline && /^[0-5]$/.test(outline)) return Number(outline) + 1;
    const id = value(properties, 'pStyle') ?? value(properties, 'basedOn');
    if (!id) return;
    const standard = /^heading\s*([1-6])$/i.exec(id);
    if (standard) return Number(standard[1]);
    const style = styles.get(id);
    if (!style) return;
    const name = /^heading\s*([1-6])$/i.exec(value(style, 'name') ?? '');
    return name
      ? Number(name[1])
      : (heading(child(style, 'pPr'), depth + 1) ?? heading(style, depth + 1));
  }
  const abstract = new Map(
    (numbering ? children(numbering, 'abstractNum') : []).map((node) => [
      attr(node, 'abstractNumId'),
      node,
    ]),
  );
  const nums = new Map(
    (numbering ? children(numbering, 'num') : []).map((node) => [
      attr(node, 'numId'),
      abstract.get(value(node, 'abstractNumId')),
    ]),
  );
  function inline(node: Xml, literal = false): string {
    if (word(node, 'del') || word(node, 'moveFrom') || word(node, 'instrText')) return '';
    if (word(node, 'drawing') || word(node, 'pict'))
      return literal ? ' [Image omitted] ' : escape(' [Image omitted] ');
    if (word(node, 'object')) return literal ? ' [Object omitted] ' : escape(' [Object omitted] ');
    if (!W.has(node.uri)) return /oMath/.test(node.name) ? escape(' [Equation omitted] ') : '';
    if (word(node, 't'))
      return literal ? rawText(node) : escape(rawText(node)).replace(/\r?\n/g, '  \n');
    if (word(node, 'tab')) return '    ';
    if (word(node, 'br') || word(node, 'cr')) return literal ? '\n' : '  \n';
    if (['pPr', 'rPr', 'delText'].includes(node.name)) return '';
    const properties = child(node, 'rPr');
    const enabled = (name: string) => {
      const setting = properties && child(properties, name);
      return setting && !['0', 'false', 'off'].includes((attr(setting, 'val') ?? '').toLowerCase());
    };
    if (word(node, 'r') && enabled('vanish')) return '';
    let text = elements(node)
      .map((item) => inline(item, literal))
      .join('');
    if (!literal && word(node, 'r') && text.trim()) {
      const leading = text.match(/^\s*/)?.[0] ?? '',
        trailing = text.match(/\s*$/)?.[0] ?? '';
      let core = text.trim();
      if (enabled('strike') || enabled('dstrike')) core = `~~${core}~~`;
      if (enabled('i')) core = `*${core}*`;
      if (enabled('b')) core = `**${core}**`;
      text = leading + core + trailing;
    }
    return text;
  }
  let paragraphs = 0,
    cells = 0;
  function paragraph(node: Xml): string {
    if (++paragraphs > WORD_IMPORT_LIMITS.paragraphs) throw new Error('Too many Word paragraphs');
    const properties = child(node, 'pPr'),
      style = properties && value(properties, 'pStyle');
    if (/^(?:code|codeblock)$/i.test(style ?? '')) {
      const text = inline(node, true);
      let longest = 2;
      for (const match of text.matchAll(/`+/g)) longest = Math.max(longest, match[0].length);
      const fence = '`'.repeat(longest + 1);
      return `${fence}\n${text}\n${fence}`;
    }
    const text = inline(node),
      level = heading(properties);
    if (level) return '#'.repeat(level) + ' ' + text.trim();
    const num = properties && child(properties, 'numPr'),
      id = num && value(num, 'numId');
    if (num && id && id !== '0') {
      const level = value(num, 'ilvl') ?? '0';
      if (!/^[0-8]$/.test(level)) throw new Error('Word list nesting exceeds the import limit');
      const definition = nums.get(id),
        format =
          definition && children(definition, 'lvl').find((node) => attr(node, 'ilvl') === level);
      const marker = format && value(format, 'numFmt') !== 'bullet' ? '1.' : '-';
      return (
        '  '.repeat(Number(level)) +
        marker +
        ' ' +
        text.trim().replace(/\n/g, '\n' + '  '.repeat(Number(level) + 1))
      );
    }
    return text.trim();
  }
  function blocks(node: Xml, inCell = false): string[] {
    const result: string[] = [];
    for (const part of elements(node)) {
      if (word(part, 'p')) result.push(paragraph(part));
      else if (word(part, 'tbl')) {
        if (inCell) throw new Error('Nested Word tables are not supported');
        const rows = children(part, 'tr').map((row) =>
          children(row, 'tc').map((cell) => {
            if (++cells > WORD_IMPORT_LIMITS.cells) throw new Error('Too many Word table cells');
            return blocks(cell, true).join(' / ').replace(/\n/g, ' ');
          }),
        );
        const columns = Math.max(0, ...rows.map((row) => row.length));
        if (columns > WORD_IMPORT_LIMITS.columns) throw new Error('Word table exceeds 30 columns');
        if (columns && rows.length) {
          const line = (row: string[]) =>
            '| ' + Array.from({ length: columns }, (_, i) => row[i] ?? '').join(' | ') + ' |';
          result.push(
            [line(rows[0]), line(Array(columns).fill('---')), ...rows.slice(1).map(line)].join(
              '\n',
            ),
          );
        }
      } else if (W.has(part.uri) && ['sdt', 'sdtContent', 'customXml', 'ins'].includes(part.name))
        result.push(...blocks(part, inCell));
    }
    return result;
  }
  const markdown = blocks(body).join('\n\n').trim() + '\n';
  if (
    new TextEncoder().encode(markdown).length > WORD_IMPORT_LIMITS.output ||
    markdown.includes('\0')
  )
    throw new Error('Converted Markdown exceeds 200 KB');
  return markdown;
}
