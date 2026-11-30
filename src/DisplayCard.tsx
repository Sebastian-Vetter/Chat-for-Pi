import { useEffect, useRef, useState } from 'react';
import { Download, FileText, X } from 'lucide-react';
import DocumentMarkdown from './DocumentMarkdown';
import DocumentEditor from './DocumentEditor';
import DocumentProposal from './DocumentProposal';
import PdfViewer from './PdfViewer';
import WordImport from './WordImport';
import { isPdf } from './pdf-policy';
import { contentDraftId } from './document-state';
import {
  documentRequest,
  decodeDocument,
  encodeDocument,
  type DocumentFile,
  type DocumentTarget,
} from './document-files';
import { displayArtifact } from './artifact-types';

import './display.css';

export type DisplayTarget = DocumentTarget;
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
  const [preview, setPreview] = useState<{
    text?: string;
    image?: string;
    pdf?: Uint8Array;
    word?: Uint8Array;
    download: string;
    file: DocumentFile;
  }>();
  const [dirty, setDirty] = useState(false);
  const [savedCopy, setSavedCopy] = useState<{ path: string; file: DocumentFile }>();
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
  if (artifact.kind === 'document-edit')
    return (
      <DocumentProposal
        key={artifact.hash + artifact.path + artifact.after}
        artifact={artifact}
        target={target}
      />
    );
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
      const result = await documentRequest<{ data: string; hash: string }>(target, 'read', {
        path: artifact.path,
      });
      if (result.hash !== artifact.hash)
        throw new Error('File changed since it was shown. Ask Pi to show the current version.');
      const bytes = Uint8Array.from(atob(result.data), (c) => c.charCodeAt(0));
      if (bytes.length > 8 * 1024 * 1024) throw new Error('File exceeds 8 MiB');
      if (!alive.current) return;
      const pdfPath = /\.pdf$/i.test(artifact.path);
      const wordPath = /\.docx$/i.test(artifact.path);
      const wordFormat = /\.(?:docx?|docm|dotx?|dotm)$/i.test(artifact.path);
      const pdf = pdfPath && isPdf(bytes) ? bytes : undefined;
      const mime = imageType(artifact.path, bytes);
      const url = URL.createObjectURL(
        new Blob([bytes], { type: pdf ? 'application/pdf' : (mime ?? 'application/octet-stream') }),
      );
      urls.current.push(url);
      let text: string | undefined;
      if (!wordFormat && !pdfPath && !mime && bytes.length <= 200000) {
        try {
          const decoded = new TextDecoder('utf8', { fatal: true }).decode(bytes);
          if (!decoded.includes('\0')) text = decoded;
        } catch {
          /* Binary files remain download-only. */
        }
      }
      setPreview({
        download: url,
        image: mime ? url : undefined,
        pdf,
        word: wordPath ? bytes : undefined,
        text,
        file: result,
      });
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
            if (
              !dirty ||
              window.confirm(
                'Close without saving? Your draft stays in this browser tab until reload.',
              )
            )
              setOpen(false);
          }}
        >
          <div className="dialog-heading">
            <h2>{artifact.title}</h2>
            <button
              className="icon-button"
              aria-label="Close preview"
              onClick={() => {
                if (
                  !dirty ||
                  window.confirm(
                    'Close without saving? Your draft stays in this browser tab until reload.',
                  )
                )
                  setOpen(false);
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          {target && artifact.kind === 'file' && preview?.word ? (
            <WordImport
              target={target}
              path={artifact.path}
              data={preview.word}
              sourceHash={artifact.hash}
              copy={savedCopy}
              changed={setSavedCopy}
              dirtyChanged={setDirty}
            />
          ) : target &&
            (artifact.kind === 'file'
              ? preview?.text !== undefined
              : !artifact.content.includes('\0')) ? (
            <DocumentEditor
              target={target}
              path={artifact.kind === 'file' ? artifact.path : savedCopy?.path}
              initial={
                artifact.kind === 'file'
                  ? preview!.file
                  : (savedCopy?.file ?? { data: encodeDocument(artifact.content), hash: null })
              }
              writable={!target.remote || target.writable === true}
              markdown={
                artifact.kind === 'markdown' ||
                (artifact.kind === 'file' && /\.(?:md|markdown|mdown)$/i.test(artifact.path))
              }
              initialView="preview"
              draftId={
                artifact.kind === 'file'
                  ? artifact.path
                  : `content:${contentDraftId(artifact.content)}`
              }
              dirtyChanged={setDirty}
              saved={(path, file) => {
                setSavedCopy({ path, file });
                if (artifact.kind === 'file') {
                  const url = URL.createObjectURL(
                    new Blob([Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0))], {
                      type: 'application/octet-stream',
                    }),
                  );
                  urls.current.forEach((value) => URL.revokeObjectURL(value));
                  urls.current = [url];
                  setPreview({ text: decodeDocument(file.data), file, download: url });
                }
              }}
            />
          ) : (
            <div className="display-preview">
              {artifact.kind === 'markdown' ? (
                <DocumentMarkdown content={artifact.content} />
              ) : artifact.kind === 'code' ? (
                <pre>
                  <code>{artifact.content}</code>
                </pre>
              ) : preview?.pdf ? (
                <PdfViewer data={preview.pdf} />
              ) : preview?.image ? (
                <img src={preview.image} alt={artifact.title} />
              ) : preview?.text !== undefined ? (
                artifact.kind === 'file' && /\.(?:md|markdown|mdown)$/i.test(artifact.path) ? (
                  <DocumentMarkdown content={preview.text} />
                ) : (
                  <pre>{preview.text}</pre>
                )
              ) : (
                <p>
                  This format is download-only. Legacy Word and arbitrary PDF editing are not
                  included in this preview.
                </p>
              )}
            </div>
          )}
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
