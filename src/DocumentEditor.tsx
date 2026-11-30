import { useEffect, useRef, useState } from 'react';
import DocumentMarkdown from './DocumentMarkdown';
import DocumentExports from './DocumentExports';
import {
  decodeDocument,
  documentRequest,
  encodeDocument,
  type DocumentFile,
  type DocumentTarget,
} from './document-files';
import {
  contentDraftId,
  documentDraft,
  formatDocument,
  keepDocumentDraft,
  type DocumentFormat,
} from './document-state';
import './display.css';

export default function DocumentEditor({
  target,
  path,
  initial,
  writable,
  markdown,
  label = 'Document content',
  dirtyChanged,
  saved,
  initialView = 'write',
  draftId,
  suggestedPath,
}: {
  target: DocumentTarget;
  path?: string;
  initial: DocumentFile;
  writable: boolean;
  markdown: boolean;
  label?: string;
  dirtyChanged: (dirty: boolean) => void;
  saved: (path: string, file: DocumentFile) => void;
  initialView?: 'write' | 'preview';
  draftId?: string;
  suggestedPath?: string;
}) {
  const raw = decodeDocument(initial.data) ?? '';
  const normalized = raw.replace(/\r\n/g, '\n');
  const eol = useRef(raw.includes('\r\n') ? '\r\n' : '\n');
  const [text, setText] = useState(normalized);
  const [base, setBase] = useState(normalized);
  const [hash, setHash] = useState(initial.hash);
  const [filePath, setFilePath] = useState(path ?? '');
  const [newPath, setNewPath] = useState(suggestedPath ?? '');
  const [view, setView] = useState<'write' | 'preview'>(initialView);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [external, setExternal] = useState<{ hash: string | null; text?: string }>();
  const key = `${target.remote ? 'remote' : 'local'}:${target.id}:${draftId ?? path ?? `content:${contentDraftId(initial.data)}`}`;
  const [recovery, setRecovery] = useState(() => documentDraft(key));
  const input = useRef<HTMLTextAreaElement>(null);
  const past = useRef<string[]>([]),
    future = useRef<string[]>([]);
  const dirty = text !== base;
  const basis = useRef(hash);
  basis.current = hash;
  const generation = useRef(0);
  const editVersion = useRef(0);
  const alive = useRef(true);
  const busy = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      generation.current++;
    };
  }, []);
  useEffect(() => {
    dirtyChanged(dirty);
    if (dirty) keepDocumentDraft(key, { text, base, hash });
    else if (!recovery) keepDocumentDraft(key);
  }, [text, base, hash, key, dirty, recovery, dirtyChanged]);
  async function read() {
    if (!filePath || busy.current) return;
    const version = generation.current;
    try {
      const file = await documentRequest<DocumentFile>(target, 'read', { path: filePath });
      if (!alive.current || generation.current !== version) return;
      setBlocked(false);
      setError('');
      setExternal(
        file.hash === basis.current
          ? undefined
          : { hash: file.hash, text: decodeDocument(file.data)?.replace(/\r\n/g, '\n') },
      );
    } catch (error) {
      if (alive.current && generation.current === version) {
        setError(String(error));
        setBlocked(basis.current !== null);
      }
    }
  }
  useEffect(() => {
    if (!filePath || hash === null) return;
    let loading = false;
    const check = async () => {
      if (loading || document.hidden) return;
      loading = true;
      try {
        await read();
      } finally {
        loading = false;
      }
    };
    const timer = setInterval(() => void check(), 5000);
    return () => clearInterval(timer);
  }, [target.id, target.remote, target.shared, filePath, hash]);
  function change(value: string) {
    if (value === text) return;
    editVersion.current++;
    past.current.push(text);
    while (
      past.current.length > 40 ||
      (past.current.length > 1 &&
        past.current.reduce((size, item) => size + item.length, 0) > 1000000)
    )
      past.current.shift();
    future.current = [];
    setText(value);
    setRecovery(undefined);
  }
  function undo(redo = false) {
    const from = redo ? future.current : past.current,
      to = redo ? past.current : future.current;
    const value = from.pop();
    if (value !== undefined) {
      editVersion.current++;
      to.push(text);
      setText(value);
    }
  }
  function format(kind: DocumentFormat) {
    if (!writable) return;
    const next = formatDocument(
      text,
      input.current?.selectionStart ?? text.length,
      input.current?.selectionEnd ?? text.length,
      kind,
    );
    change(next.text);
    setView('write');
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(next.start, next.end);
    });
  }
  async function save() {
    if (!writable || busy.current || external || blocked || (!dirty && filePath && hash !== null))
      return;
    const destination = filePath || newPath.trim();
    if (!destination) {
      setError('Choose a new workspace-relative file path');
      return;
    }
    const submitted = text;
    try {
      const data = encodeDocument(
        eol.current === '\r\n' ? submitted.replace(/\n/g, '\r\n') : submitted,
      );
      busy.current = true;
      generation.current++;
      setSaving(true);
      const result = await documentRequest<{ hash: string }>(target, 'write', {
        path: destination,
        data,
        hash,
      });
      if (!alive.current) return;
      keepDocumentDraft(key);
      setBase(submitted);
      setHash(result.hash);
      basis.current = result.hash;
      setFilePath(destination);
      setRecovery(undefined);
      setExternal(undefined);
      setError('');
      saved(destination, { data, hash: result.hash });
    } catch (error) {
      if (alive.current) {
        setError(String(error));
      }
    } finally {
      busy.current = false;
      generation.current++;
      if (alive.current) setSaving(false);
    }
  }
  async function loadCurrent() {
    if (
      !filePath ||
      busy.current ||
      (dirty &&
        !window.confirm(
          'Replace your unsaved text with the current file? Download your draft first if you want to keep a copy.',
        ))
    )
      return;
    const version = ++generation.current;
    const edits = editVersion.current;
    try {
      const file = await documentRequest<DocumentFile>(target, 'read', { path: filePath });
      const decoded = decodeDocument(file.data);
      if (decoded === undefined)
        throw new Error('Current file is binary or exceeds 200 KB; your draft is kept');
      if (!alive.current || generation.current !== version) return;
      if (editVersion.current !== edits)
        throw new Error('Text changed while loading; your current draft is kept');
      eol.current = decoded.includes('\r\n') ? '\r\n' : '\n';
      const latest = decoded.replace(/\r\n/g, '\n');
      change(latest);
      setBase(latest);
      setHash(file.hash);
      basis.current = file.hash;
      setExternal(undefined);
      setBlocked(false);
      setError('');
      setRecovery(undefined);
      keepDocumentDraft(key);
      saved(filePath, file);
    } catch (error) {
      if (alive.current) setError(String(error));
    }
  }
  function downloadDraft() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = (filePath || 'document.md').split('/').at(-1) + '.draft.txt';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section
      className="document-editor"
      aria-label="Document editor"
      onKeyDown={(event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const key = event.key.toLowerCase();
        if (key === 's') {
          event.preventDefault();
          event.stopPropagation();
          void save();
        }
        if (
          writable &&
          view === 'write' &&
          event.target === input.current &&
          ['b', 'i', 'z', 'y'].includes(key)
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (key === 'b' || key === 'i') format(key === 'b' ? 'bold' : 'italic');
          else undo(key === 'y' || event.shiftKey);
        }
      }}
    >
      <div className="document-toolbar">
        <div role="group" aria-label="Document view">
          <button
            className="secondary-button"
            aria-pressed={view === 'write'}
            onClick={() => setView('write')}
          >
            Write
          </button>
          <button
            className="secondary-button"
            aria-pressed={view === 'preview'}
            onClick={() => setView('preview')}
          >
            Preview
          </button>
        </div>
        {writable && markdown && (
          <details className="document-format">
            <summary>Format</summary>
            <div role="group" aria-label="Markdown formatting">
              {(['bold', 'italic', 'heading', 'list', 'link', 'code', 'table'] as const).map(
                (kind) => (
                  <button key={kind} className="secondary-button" onClick={() => format(kind)}>
                    {kind[0].toUpperCase() + kind.slice(1)}
                  </button>
                ),
              )}
              <button
                className="secondary-button"
                onClick={() => undo()}
                disabled={!past.current.length}
              >
                Undo
              </button>
              <button
                className="secondary-button"
                onClick={() => undo(true)}
                disabled={!future.current.length}
              >
                Redo
              </button>
            </div>
          </details>
        )}
        <span role="status">
          {saving
            ? 'Saving…'
            : dirty
              ? 'Unsaved changes'
              : filePath && hash !== null
                ? 'Saved'
                : 'Not saved to a file'}
        </span>
      </div>
      {recovery && (
        <div className="document-notice">
          <p>An unsaved draft is available in this browser tab.</p>
          <button
            className="secondary-button"
            onClick={() => {
              if (dirty && !window.confirm('Replace this text with the earlier draft?')) return;
              change(recovery.text);
              setBase(recovery.base);
              setHash(recovery.hash);
              basis.current = recovery.hash;
              if (initial.hash !== recovery.hash)
                setExternal({ hash: initial.hash, text: normalized });
              setRecovery(undefined);
            }}
          >
            Restore draft
          </button>
          <button
            className="secondary-button"
            onClick={() => {
              setRecovery(undefined);
              keepDocumentDraft(key);
            }}
          >
            Discard stored draft
          </button>
        </div>
      )}
      {external && (
        <div className="document-notice" role="alert">
          <p>
            The file changed outside this editor. Your text is kept; saving is blocked until you
            load and merge the current version.
          </p>
          <details>
            <summary>Compare with current file</summary>
            <div className="document-compare">
              <div>
                <h3>Your text</h3>
                <pre>{text}</pre>
              </div>
              <div>
                <h3>Current file</h3>
                <pre>{external.text ?? 'Binary or large file — download it from Files.'}</pre>
              </div>
            </div>
          </details>
        </div>
      )}
      {view === 'write' ? (
        <textarea
          ref={input}
          className="document-input"
          aria-label={label}
          value={text}
          readOnly={!writable}
          onChange={(event) => change(event.target.value)}
          spellCheck={markdown}
        />
      ) : (
        <div className="display-preview document-preview">
          {markdown ? (
            <DocumentMarkdown content={text} />
          ) : (
            <pre>
              <code>{text}</code>
            </pre>
          )}
        </div>
      )}
      {!writable && (
        <p className="document-hint">Read-only. Your existing draft can still be downloaded.</p>
      )}
      {error && (
        <p role="alert" className="document-error">
          {error}
        </p>
      )}
      {writable && !filePath && (
        <label className="document-path">
          New file path
          <input
            aria-label="New file path"
            value={newPath}
            onChange={(event) => setNewPath(event.target.value)}
            placeholder={markdown ? 'documents/report.md' : 'documents/example.txt'}
            maxLength={1000}
          />
        </label>
      )}
      <div className="document-actions">
        {writable && (
          <button
            className="secondary-button"
            disabled={saving || blocked || !!external || (!dirty && !!filePath && hash !== null)}
            onClick={() => void save()}
          >
            {filePath ? 'Save file' : 'Save as file'}
          </button>
        )}
        <button className="secondary-button" onClick={downloadDraft}>
          Download draft
        </button>
        {filePath && (
          <>
            <button className="secondary-button" disabled={saving} onClick={() => void read()}>
              Check for changes
            </button>
            <button
              className="secondary-button"
              disabled={saving}
              onClick={() => void loadCurrent()}
            >
              Load current file
            </button>
          </>
        )}
      </div>
      <DocumentExports
        text={text}
        markdown={markdown}
        path={filePath || newPath || 'document.md'}
      />
      <p className="document-hint">
        Drafts stay only in this browser tab's memory until reload. No automatic file writes or
        cloud uploads.
      </p>
    </section>
  );
}
