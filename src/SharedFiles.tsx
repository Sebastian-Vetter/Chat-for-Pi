import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  Download,
  File,
  Folder,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  documentRequest,
  decodeDocument,
  type DocumentFile,
  type DocumentTarget,
} from './document-files';
import DocumentEditor from './DocumentEditor';
import PdfViewer from './PdfViewer';
import WordImport from './WordImport';
import { isPdf } from './pdf-policy';

export type FileTarget = DocumentTarget;
function fileRequest<T>(target: FileTarget, operation: string, data: Record<string, unknown> = {}) {
  return documentRequest<T>({ ...target, shared: target.shared ?? true }, operation, data);
}
export function sharedRequest<T>(
  target: FileTarget,
  operation: string,
  data: Record<string, unknown> = {},
) {
  return documentRequest<T>({ ...target, shared: true }, operation, data);
}
interface Entry {
  name: string;
  directory: boolean;
  size: number;
}
type FileData = DocumentFile;
function bytes(data: string) {
  return Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
}
function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(blob);
  });
}
function download(path: string, data: string) {
  const url = URL.createObjectURL(new Blob([bytes(data)]));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = path.split('/').at(-1) ?? 'file';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Editor({
  path,
  value,
  writable,
  target,
  close,
  changed,
}: {
  path: string;
  value: FileData;
  writable: boolean;
  target: FileTarget;
  close: () => void;
  changed: () => void;
}) {
  const shared = target.remote || target.shared !== false;
  const dialog = useRef<HTMLDialogElement>(null);
  const [original, setOriginal] = useState(value);
  const data = useMemo(() => bytes(value.data), [value.data]);
  const pdfPath = /\.pdf$/i.test(path);
  const wordPath = /\.docx$/i.test(path);
  const documentFormat = pdfPath || /\.(?:docx?|docm|dotx?|dotm)$/i.test(path);
  const decoded = documentFormat ? undefined : decodeDocument(value.data);
  const [copy, setCopy] = useState<{ path: string; file: DocumentFile }>();
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function dismiss() {
    if (
      !dirty ||
      window.confirm('Close without saving? Your draft stays in this browser tab until reload.')
    )
      close();
  }
  return (
    <dialog
      ref={dialog}
      className="workspace-dialog shared-editor display-dialog"
      aria-label={`${shared ? 'Shared' : 'Workspace'} file ${path}`}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <div className="dialog-heading">
        <h2>{path}</h2>
        <button
          className="icon-button"
          aria-label={shared ? 'Close shared file' : 'Close workspace file'}
          onClick={dismiss}
        >
          <X size={16} />
        </button>
      </div>
      {wordPath ? (
        <WordImport
          target={{ ...target, shared: target.shared ?? true, writable }}
          path={path}
          data={data}
          sourceHash={value.hash ?? 'new'}
          copy={copy}
          changed={(next) => {
            setCopy(next);
            if (next.path) changed();
          }}
          dirtyChanged={setDirty}
        />
      ) : pdfPath && isPdf(data) ? (
        <div className="display-preview">
          <PdfViewer data={data} />
        </div>
      ) : decoded === undefined ? (
        <p>
          Binary or large file. Download to view it locally (8 MiB maximum; text editing up to 200
          KB).
        </p>
      ) : (
        <DocumentEditor
          target={{ ...target, shared: target.shared ?? true }}
          path={path}
          initial={value}
          writable={writable}
          markdown={/\.(?:md|markdown|mdown)$/i.test(path)}
          label={shared ? 'Shared file content' : 'Workspace file content'}
          dirtyChanged={setDirty}
          saved={(_path, file) => {
            setOriginal(file);
            changed();
          }}
        />
      )}
      {error && <p role="alert">{error}</p>}
      <div className="shared-actions">
        <button className="secondary-button" onClick={() => download(path, original.data)}>
          <Download size={14} />
          Download
        </button>
        {writable && original.hash !== null && (
          <button
            className="secondary-button"
            disabled={saving || dirty}
            onClick={async () => {
              if (
                !window.confirm(
                  `Delete ${path} from the ${shared ? 'shared project' : 'workspace'}?`,
                )
              )
                return;
              setSaving(true);
              try {
                await fileRequest(target, 'remove', { path, hash: original.hash });
                changed();
                close();
              } catch (error) {
                setError(String(error));
                setSaving(false);
              }
            }}
          >
            <Trash2 size={14} />
            Delete file
          </button>
        )}
      </div>
    </dialog>
  );
}

export default function SharedFiles({
  target,
  writable,
}: {
  target: FileTarget;
  writable: boolean;
}) {
  const shared = target.remote || target.shared !== false;
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<{ path: string; value: FileData }>();
  useEffect(() => {
    function changed(event: Event) {
      const detail = (event as CustomEvent<DocumentTarget>).detail;
      if (
        detail.id === target.id &&
        detail.remote === target.remote &&
        (detail.shared ?? false) === (target.shared ?? true)
      )
        setRevision((value) => value + 1);
    }
    window.addEventListener('pi-chat-files-changed', changed);
    return () => window.removeEventListener('pi-chat-files-changed', changed);
  }, [target.id, target.remote, target.shared]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false,
      loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      try {
        const next = await fileRequest<Entry[]>(target, 'list', { path });
        if (!cancelled) {
          setEntries(next);
          setError('');
        }
      } catch (error) {
        if (!cancelled) setError(String(error));
      } finally {
        loading = false;
      }
    }
    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [target.id, target.remote, target.shared, path, open, revision]);
  const child = (name: string) => (path ? `${path}/${name}` : name);
  return (
    <section className="shared-files" aria-label={shared ? 'Shared files' : 'Workspace files'}>
      <button
        className="shared-files-toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Folder size={14} />
        Files<span>{open ? '−' : '+'}</span>
      </button>
      {open && (
        <>
          <div className="shared-file-tools">
            <button
              className="icon-button"
              aria-label={shared ? 'Parent shared folder' : 'Parent workspace folder'}
              disabled={!path}
              onClick={() => setPath(path.split('/').slice(0, -1).join('/'))}
            >
              <ChevronLeft size={14} />
            </button>
            <span title={path}>{path || (shared ? 'Project' : 'Workspace')}</span>
            <button
              className="icon-button"
              aria-label={shared ? 'Refresh shared files' : 'Refresh workspace files'}
              onClick={() => setRevision((value) => value + 1)}
            >
              <RefreshCw size={13} />
            </button>
            {writable && (
              <>
                <button
                  className="icon-button"
                  aria-label={shared ? 'New shared file' : 'New workspace file'}
                  onClick={() => {
                    const name = window.prompt('New file path, relative to this folder');
                    if (name) setEditing({ path: child(name), value: { data: '', hash: null } });
                  }}
                >
                  <Plus size={14} />
                </button>
                <label className="shared-upload" title="Upload file (8 MiB maximum)">
                  <Upload size={14} />
                  <input
                    type="file"
                    aria-label={shared ? 'Upload shared file' : 'Upload workspace file'}
                    onChange={async (event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      if (!file) return;
                      try {
                        if (file.size > 8 * 1024 * 1024)
                          throw new Error('Maximum file size is 8 MiB');
                        await fileRequest(target, shared ? 'write' : 'upload', {
                          path: child(file.name),
                          data: await base64(file),
                          hash: null,
                        });
                        setRevision((value) => value + 1);
                      } catch (error) {
                        setError(String(error));
                      }
                    }}
                  />
                </label>
              </>
            )}
          </div>
          {error && (
            <p className="shared-error" role="alert">
              {error}
            </p>
          )}
          <div className="shared-file-list">
            {entries.length ? (
              entries.map((entry) => (
                <button
                  key={entry.name}
                  title={entry.name}
                  onClick={async () => {
                    if (entry.directory) {
                      setPath(child(entry.name));
                      return;
                    }
                    try {
                      const value = await fileRequest<FileData>(target, 'read', {
                        path: child(entry.name),
                      });
                      setEditing({ path: child(entry.name), value });
                    } catch (error) {
                      setError(String(error));
                    }
                  }}
                >
                  {entry.directory ? <Folder size={13} /> : <File size={13} />}
                  <span>{entry.name}</span>
                </button>
              ))
            ) : (
              <p>No files yet.</p>
            )}
          </div>
        </>
      )}
      {editing && (
        <Editor
          key={editing.path}
          path={editing.path}
          value={editing.value}
          writable={writable}
          target={target}
          close={() => setEditing(undefined)}
          changed={() => setRevision((value) => value + 1)}
        />
      )}
    </section>
  );
}
