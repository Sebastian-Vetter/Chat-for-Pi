import { useEffect, useRef, useState } from 'react';
import { FileText, X } from 'lucide-react';
import type { DisplayArtifact } from './artifact-types';
import { documentChange } from './document-state';
import {
  decodeDocument,
  documentRequest,
  encodeDocument,
  type DocumentFile,
  type DocumentTarget,
} from './document-files';

export default function DocumentProposal({
  artifact,
  target,
}: {
  artifact: Extract<DisplayArtifact, { kind: 'document-edit' }>;
  target?: DocumentTarget;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const alive = useRef(true),
    pending = useRef(false);
  const writable = !!target && (!target.remote || target.writable === true);
  const change = documentChange(artifact.before, artifact.after);
  const permission = useRef(writable);
  permission.current = writable;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  async function apply() {
    if (!target || !permission.current || pending.current || applied) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const current = await documentRequest<DocumentFile>(target, 'read', { path: artifact.path });
      if (!alive.current) return;
      if (!permission.current)
        throw new Error('Write access changed; the proposal was not applied');
      if (current.hash !== artifact.hash || decodeDocument(current.data) !== artifact.before)
        throw new Error(
          'File changed since this proposal. Your file was not replaced. Ask Pi for a fresh proposal.',
        );
      await documentRequest(target, 'write', {
        path: artifact.path,
        data: encodeDocument(artifact.after),
        hash: artifact.hash,
      });
      if (alive.current) setApplied(true);
    } catch (error) {
      if (alive.current) setError(String(error));
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <article className="display-card" aria-label={`Artifact: ${artifact.title}`}>
      <div className="display-card-heading">
        <FileText size={16} aria-hidden="true" />
        <strong>{artifact.title}</strong>
        <span>Edit proposal</span>
      </div>
      <p>{artifact.path}</p>
      <p>No automatic file changes. Review the complete replacement before applying.</p>
      <button className="secondary-button" onClick={() => setOpen(true)}>
        Review changes
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="workspace-dialog display-dialog"
          aria-label={artifact.title}
          onCancel={(event) => {
            event.preventDefault();
            if (!pending.current) setOpen(false);
          }}
        >
          <div className="dialog-heading">
            <h2>{artifact.title}</h2>
            <button
              className="icon-button"
              aria-label="Close proposal"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <p className="document-hint">
            {artifact.path} · complete file replacement, checked against the captured SHA-256
            version.
          </p>
          <div className="document-compare">
            <section>
              <h3>Before · captured file</h3>
              <pre tabIndex={0} aria-label="Captured document">
                {change.prefix}
                <mark className="document-removed">{change.before}</mark>
                {change.suffix}
                {!artifact.before && '(empty file)'}
              </pre>
            </section>
            <section>
              <h3>Proposed replacement</h3>
              <pre tabIndex={0} aria-label="Proposed document">
                {change.prefix}
                <mark className="document-added">{change.after}</mark>
                {change.suffix}
                {!artifact.after && '(empty file)'}
              </pre>
            </section>
          </div>
          <p className="document-hint">
            Applying writes this file only. Open editor drafts are not replaced; they will detect
            the file change on their next check. No automatic merge, retry or force overwrite.
          </p>
          {!writable && (
            <p className="document-hint">
              Read-only. Only the owner or a current shared Writer can apply this proposal.
            </p>
          )}
          {error && (
            <p className="document-error" role="alert">
              {error}
            </p>
          )}
          <div className="document-actions">
            {writable && (
              <button
                className="secondary-button"
                disabled={busy || applied}
                onClick={() => void apply()}
              >
                {busy ? 'Applying…' : 'Apply proposal'}
              </button>
            )}
            <button className="secondary-button" disabled={busy} onClick={() => setOpen(false)}>
              {applied ? 'Close' : 'Keep file unchanged'}
            </button>
            <span role="status">
              {applied ? 'Proposal applied' : busy ? 'Checking and applying…' : 'Not applied'}
            </span>
          </div>
          <p className="document-hint">
            This historical proposal is not rewritten after applying. If it becomes stale, ask for a
            new one.
          </p>
        </dialog>
      )}
    </article>
  );
}
