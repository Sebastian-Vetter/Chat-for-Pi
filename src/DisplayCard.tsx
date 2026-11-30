import { useEffect, useRef, useState } from 'react';
import { Download, FileText, X } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api } from './api';
import { displayArtifact } from './artifact-types';
import { sharedRequest } from './SharedFiles';
import './display.css';

export interface DisplayTarget {
  id: string;
  remote: boolean;
  shared?: boolean;
}
function SafeMarkdown({ content }: { content: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      components={{
        img: ({ alt }) => <span>[Image: {alt || 'image'} — external images are not loaded]</span>,
        a: ({ children, ...props }) => (
          <a {...props} target="_blank" rel="noreferrer">
            {children}
          </a>
        ),
      }}
    >
      {content}
    </Markdown>
  );
}
function imageType(path: string, bytes: Uint8Array) {
  const extension = path.split('.').at(-1)?.toLowerCase();
  if (extension === 'png' && bytes.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10')
    return 'image/png';
  if (
    ['jpg', 'jpeg'].includes(extension ?? '') &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255
  )
    return 'image/jpeg';
  if (extension === 'gif' && new TextDecoder().decode(bytes.slice(0, 6)).match(/^GIF8[79]a$/))
    return 'image/gif';
  if (
    extension === 'webp' &&
    new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' &&
    new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP'
  )
    return 'image/webp';
}
export default function DisplayCard({ value, target }: { value: unknown; target?: DisplayTarget }) {
  const artifact = displayArtifact(value);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ text?: string; image?: string; download: string }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const urls = useRef<string[]>([]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  if (!artifact) return null;
  async function show() {
    if (!artifact) return;
    setError('');
    if (artifact.kind !== 'file' || preview) {
      setOpen(true);
      return;
    }
    if (!target) {
      setError('Open this file from its project.');
      return;
    }
    setLoading(true);
    try {
      const result = await (target.remote || target.shared
        ? sharedRequest<{ data: string; hash: string }>(target, 'read', { path: artifact.path })
        : api<{ data: string; hash: string }>(`/chats/${target.id}/files`, {
            method: 'POST',
            body: JSON.stringify({ operation: 'read', path: artifact.path }),
          }));
      if (result.hash !== artifact.hash)
        throw new Error('File changed since it was shown. Ask Pi to show the current version.');
      const bytes = Uint8Array.from(atob(result.data), (c) => c.charCodeAt(0));
      if (bytes.length > 8 * 1024 * 1024) throw new Error('File exceeds 8 MiB');
      if (!alive.current) return;
      const mime = imageType(artifact.path, bytes);
      const url = URL.createObjectURL(
        new Blob([bytes], { type: mime ?? 'application/octet-stream' }),
      );
      urls.current.push(url);
      let text: string | undefined;
      if (!mime && bytes.length <= 200000) {
        try {
          const decoded = new TextDecoder('utf8', { fatal: true }).decode(bytes);
          if (!decoded.includes('\0')) text = decoded;
        } catch {
          /* Binary files remain download-only. */
        }
      }
      setPreview({ download: url, image: mime ? url : undefined, text });
      setOpen(true);
    } catch (error) {
      if (alive.current) setError(String(error));
    } finally {
      if (alive.current) setLoading(false);
    }
  }
  return (
    <article className="display-card" aria-label={`Artifact: ${artifact.title}`}>
      <div className="display-card-heading">
        <FileText size={16} aria-hidden="true" />
        <strong>{artifact.title}</strong>
        <span>
          {artifact.kind === 'file' ? 'File' : artifact.kind === 'code' ? 'Code' : 'Markdown'}
        </span>
      </div>
      {artifact.kind === 'file' ? (
        <p>{artifact.path}</p>
      ) : (
        <div className="display-card-excerpt">{artifact.content.slice(0, 180)}</div>
      )}
      <button className="secondary-button" disabled={loading} onClick={() => void show()}>
        {loading ? 'Loading…' : 'Open preview'}
      </button>
      {error && <p role="alert">{error}</p>}
      {open && (
        <dialog
          ref={dialog}
          className="workspace-dialog display-dialog"
          aria-label={artifact.title}
          onCancel={(event) => {
            event.preventDefault();
            setOpen(false);
          }}
        >
          <div className="dialog-heading">
            <h2>{artifact.title}</h2>
            <button
              className="icon-button"
              aria-label="Close preview"
              onClick={() => setOpen(false)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="display-preview">
            {artifact.kind === 'markdown' ? (
              <SafeMarkdown content={artifact.content} />
            ) : artifact.kind === 'code' ? (
              <pre>
                <code>{artifact.content}</code>
              </pre>
            ) : preview?.image ? (
              <img src={preview.image} alt={artifact.title} />
            ) : preview?.text !== undefined ? (
              artifact.kind === 'file' && /\.(?:md|markdown|mdown)$/i.test(artifact.path) ? (
                <SafeMarkdown content={preview.text} />
              ) : (
                <pre>{preview.text}</pre>
              )
            ) : (
              <p>
                This format is download-only. PDF and Word editing are not included in this preview.
              </p>
            )}
          </div>
          {artifact.kind === 'file' && preview && (
            <a
              className="secondary-button"
              href={preview.download}
              download={artifact.path.split('/').at(-1)}
            >
              <Download size={14} aria-hidden="true" />
              Download file
            </a>
          )}
        </dialog>
      )}
    </article>
  );
}
