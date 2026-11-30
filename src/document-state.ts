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
