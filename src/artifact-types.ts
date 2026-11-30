export type DisplayArtifact =
  | { version: 1; kind: 'markdown' | 'code'; title: string; content: string }
  | { version: 1; kind: 'file'; title: string; path: string; hash: string }
  | {
      version: 1;
      kind: 'document-edit';
      title: string;
      path: string;
      hash: string;
      before: string;
      after: string;
    };

/** Validate persisted/untrusted tool details before exposing or rendering them. */
export function displayArtifact(value: unknown): DisplayArtifact | undefined {
  if (!value || typeof value !== 'object') return;
  const v = value as Record<string, unknown>;
  if (v.version !== 1 || typeof v.title !== 'string' || !v.title.trim() || v.title.length > 160)
    return;
  if (
    (v.kind === 'markdown' || v.kind === 'code') &&
    typeof v.content === 'string' &&
    v.content.length <= 20000
  )
    return { version: 1, kind: v.kind, title: v.title, content: v.content };
  if (
    (v.kind === 'file' || v.kind === 'document-edit') &&
    typeof v.path === 'string' &&
    v.path.length > 0 &&
    v.path.length <= 1000 &&
    !/[\\:\0]/.test(v.path) &&
    !v.path.split('/').some((p) => !p || p === '.' || p === '..') &&
    typeof v.hash === 'string' &&
    /^[a-f0-9]{64}$/.test(v.hash)
  ) {
    if (v.kind === 'file')
      return { version: 1, kind: 'file', title: v.title, path: v.path, hash: v.hash };
    if (
      typeof v.before === 'string' &&
      typeof v.after === 'string' &&
      v.before !== v.after &&
      v.before.length + v.after.length <= 20000 &&
      !v.before.includes('\0') &&
      !v.after.includes('\0')
    )
      return {
        version: 1,
        kind: 'document-edit',
        title: v.title,
        path: v.path,
        hash: v.hash,
        before: v.before,
        after: v.after,
      };
  }
}
