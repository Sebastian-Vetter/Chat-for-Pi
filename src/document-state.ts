export interface DocumentDraft {
  text: string;
  base: string;
  hash: string | null;
}
const drafts = new Map<string, DocumentDraft>();
const warnBeforeReload = (event: BeforeUnloadEvent) => {
  event.preventDefault();
  event.returnValue = '';
};
export function documentDraft(key: string) {
  const value = drafts.get(key);
  return value ? { ...value } : undefined;
}
export function keepDocumentDraft(key: string, value?: DocumentDraft) {
  drafts.delete(key);
  if (value && value.text.length <= 200000 && value.base.length <= 200000)
    drafts.set(key, { ...value });
  while (
    drafts.size > 10 ||
    [...drafts.values()].reduce((size, draft) => size + draft.text.length + draft.base.length, 0) >
      1000000
  )
    drafts.delete(drafts.keys().next().value!);
  if (typeof window !== 'undefined') {
    window.removeEventListener('beforeunload', warnBeforeReload);
    if (drafts.size) window.addEventListener('beforeunload', warnBeforeReload);
  }
}
/** One bounded changed block; no quadratic diff on untrusted text. */
export function documentChange(before: string, after: string) {
  const a = before.match(/[^\n]*\n|[^\n]+$/g) ?? [],
    b = after.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let first = 0,
    last = 0;
  while (first < a.length && first < b.length && a[first] === b[first]) first++;
  while (
    last < a.length - first &&
    last < b.length - first &&
    a[a.length - last - 1] === b[b.length - last - 1]
  )
    last++;
  return {
    prefix: a.slice(0, first).join(''),
    before: a.slice(first, a.length - last).join(''),
    after: b.slice(first, b.length - last).join(''),
    suffix: last ? a.slice(a.length - last).join('') : '',
  };
}
export type DocumentFormat = 'bold' | 'italic' | 'heading' | 'list' | 'link' | 'code' | 'table';
export function formatDocument(text: string, start: number, end: number, format: DocumentFormat) {
  const selected = text.slice(start, end);
  let insert = '',
    offset = 0,
    length = 0;
  if (format === 'bold' || format === 'italic' || format === 'code') {
    const mark = format === 'bold' ? '**' : format === 'italic' ? '*' : '`';
    insert = mark + (selected || 'text') + mark;
    offset = mark.length;
    length = selected.length || 4;
  } else if (format === 'heading' || format === 'list') {
    start = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
    const block = text.slice(start, end) || 'text';
    insert = block
      .split('\n')
      .map((line) => (format === 'heading' ? '## ' : '- ') + line)
      .join('\n');
    offset = 0;
    length = insert.length;
  } else if (format === 'link') {
    insert = `[${selected || 'link text'}](https://example.com)`;
    offset = (selected.length || 9) + 3;
    length = 'https://example.com'.length;
  } else {
    insert = '\n| Column | Value |\n| --- | --- |\n| Item | Text |\n';
    length = insert.length;
  }
  return {
    text: text.slice(0, start) + insert + text.slice(end),
    start: start + offset,
    end: start + offset + length,
  };
}
export function contentDraftId(text: string) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return (value >>> 0).toString(16);
}
