import { useEffect, useRef, useState } from 'react';
import DocumentEditor from './DocumentEditor';
import licenseUrl from './word-import-NOTICES.txt?url&no-inline';
import { encodeDocument, type DocumentFile, type DocumentTarget } from './document-files';

export default function WordImport({
  target,
  path,
  data,
  sourceHash,
  copy,
  changed,
  dirtyChanged,
}: {
  target: DocumentTarget;
  path: string;
  data: Uint8Array;
  sourceHash: string;
  copy?: { path: string; file: DocumentFile };
  changed: (copy: { path: string; file: DocumentFile }) => void;
  dirtyChanged: (dirty: boolean) => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pending = useRef<AbortController | undefined>(undefined),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      pending.current?.abort();
    };
  }, []);
  async function convert() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const { convertWord } = await import('./word-import-client');
      if (!alive.current || controller.signal.aborted) return;
      const markdown = await convertWord(data, controller.signal);
      if (alive.current)
        changed({ path: '', file: { data: encodeDocument(markdown), hash: null } });
    } catch (error) {
      if (alive.current) setError(error instanceof Error ? error.message : 'Word import failed');
    } finally {
      pending.current = undefined;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <section className="word-import" aria-label="Word import">
      <p className="document-hint">
        Convert the document body to Markdown locally, then review it. Headings, emphasis, basic
        lists and tables are supported; layout, headers/footers, notes and advanced features are not
        preserved. Images become placeholders, hyperlink targets are ignored (visible URLs may
        auto-link in Markdown), and field results are static. Insertions are included; deleted text
        and directly hidden runs are omitted. No uploads or automatic file writes. The original Word
        file stays unchanged.
      </p>
      {!copy && (
        <button className="secondary-button" disabled={busy} onClick={() => void convert()}>
          {busy ? 'Converting Word…' : 'Convert Word to Markdown'}
        </button>
      )}
      <p className="document-hint">
        <a href={licenseUrl} target="_blank" rel="noopener noreferrer">
          Conversion licenses
        </a>
      </p>
      {busy && (
        <p role="status" className="document-hint">
          Converting locally…
        </p>
      )}
      {error && (
        <p role="alert" className="document-error">
          {error}. Download the original if this document is unsupported.
        </p>
      )}
      {copy && (
        <>
          <p className="document-hint">
            Review the converted content. Save as a new Markdown file explicitly; existing files are
            never overwritten by the initial import. The first table row becomes its Markdown
            header.
          </p>
          {copy.path && (
            <p className="document-hint">
              Markdown copy: <code>{copy.path}</code>
            </p>
          )}
          <DocumentEditor
            target={target}
            path={copy.path || undefined}
            initial={copy.file}
            writable={!target.remote || target.writable === true}
            markdown
            initialView="preview"
            suggestedPath={path.replace(/\.docx$/i, '.md')}
            draftId={`word-import:${path}:${sourceHash}`}
            dirtyChanged={dirtyChanged}
            saved={(path, file) => changed({ path, file })}
          />
        </>
      )}
    </section>
  );
}
