import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Paperclip, X } from 'lucide-react';
import { documentRequest, type DocumentTarget } from './document-files';
import DisplayCard from './DisplayCard';

export interface UploadTarget {
  target: DocumentTarget;
  workspace: string;
}
function fileData(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected file'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(file);
  });
}
export default function FileUpload({
  prepare,
  disabled,
}: {
  prepare: () => Promise<UploadTarget>;
  disabled?: boolean;
}) {
  const [location, setLocation] = useState<UploadTarget>();
  const [file, setFile] = useState<File>();
  const [path, setPath] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploaded, setUploaded] = useState<{ path: string; hash: string }>();
  const modal = useRef<HTMLDialogElement>(null),
    alive = useRef(true),
    locked = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (location) modal.current?.showModal();
  }, [location]);
  async function open() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const next = await prepare();
      if (alive.current) {
        setFile(undefined);
        setPath('');
        setUploaded(undefined);
        setLocation(next);
      }
    } catch (error) {
      if (alive.current) setError(String(error));
    } finally {
      locked.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function upload() {
    if (!location || !file || uploaded || locked.current) return;
    const destination = path.trim();
    if (!destination) {
      setError('Choose a workspace-relative destination');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('Maximum file size is 8 MiB');
      return;
    }
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const data = await fileData(file);
      if (!alive.current) return;
      const result = await documentRequest<{ hash: string }>(location.target, 'upload', {
        path: destination,
        data,
        hash: null,
      });
      if (alive.current) {
        setUploaded({ path: destination, hash: result.hash });
        setFile(undefined);
      }
    } catch (error) {
      if (alive.current)
        setError(
          `${String(error)}. No automatic retry. If the connection failed, check the destination before trying again.`,
        );
    } finally {
      locked.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function close() {
    if (!locked.current) setLocation(undefined);
  }
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label="Upload file"
        title="Upload file to workspace"
        disabled={disabled || busy}
        onClick={() => void open()}
      >
        <Paperclip size={16} aria-hidden="true" />
      </button>
      {!location && error && (
        <span role="alert" className="document-error">
          {error}
        </span>
      )}
      {location &&
        createPortal(
          <dialog
            ref={modal}
            className="workspace-dialog display-dialog"
            aria-label="Upload file to workspace"
            onCancel={(event) => {
              event.preventDefault();
              close();
            }}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <div className="dialog-heading">
              <h2>Upload file</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Close upload"
                disabled={busy}
                onClick={close}
              >
                <X size={16} />
              </button>
            </div>
            <p className="document-hint">
              Workspace: <code>{location.workspace}</code>
            </p>
            <p className="document-hint">
              Choose one file up to 8 MiB. Upload creates a new workspace file only after you
              confirm; existing files are never replaced. It does not send a prompt or automatically
              send file content to an AI provider. Workspace tools can read the uploaded file later.
            </p>
            {!uploaded && (
              <>
                <label className="document-path">
                  Choose file
                  <input
                    type="file"
                    aria-label="Choose upload file"
                    disabled={busy}
                    onChange={(event) => {
                      const selected = event.target.files?.[0];
                      setError('');
                      setFile(selected);
                      setPath(selected?.name ?? '');
                      if (selected && selected.size > 8 * 1024 * 1024)
                        setError('Maximum file size is 8 MiB');
                    }}
                  />
                </label>
                <label className="document-path">
                  Destination path
                  <input
                    aria-label="Upload destination path"
                    value={path}
                    disabled={busy}
                    maxLength={1000}
                    placeholder="documents/report.docx"
                    onChange={(event) => setPath(event.target.value)}
                  />
                </label>
                {file && (
                  <p className="document-hint">
                    {file.name} · {file.size.toLocaleString()} bytes
                  </p>
                )}
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy || !file || file.size > 8 * 1024 * 1024 || !path.trim()}
                  onClick={() => void upload()}
                >
                  {busy ? 'Uploading…' : 'Upload to workspace'}
                </button>
              </>
            )}
            {busy && (
              <p role="status" className="document-hint">
                Preparing upload…
              </p>
            )}
            {error && (
              <p role="alert" className="document-error">
                {error}
              </p>
            )}
            {uploaded && (
              <>
                <p role="status" className="document-hint">
                  Uploaded: {uploaded.path}. Workspace file created; no prompt sent.
                </p>
                <DisplayCard
                  target={location.target}
                  value={{
                    version: 1,
                    kind: 'file',
                    title: uploaded.path.split('/').at(-1),
                    path: uploaded.path,
                    hash: uploaded.hash,
                  }}
                />
                <p className="document-hint">
                  This shortcut is temporary, not a persisted chat message. The file stays in the
                  workspace; ask Pi to show its path again later.
                </p>
              </>
            )}
          </dialog>,
          document.body,
        )}
    </>
  );
}
