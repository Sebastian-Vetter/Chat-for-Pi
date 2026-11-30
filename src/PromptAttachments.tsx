import { useRef, useState, useSyncExternalStore, type DragEvent } from 'react';
import { Paperclip, X } from 'lucide-react';
import {
  promptFiles,
  stagePromptFiles,
  removePromptFile,
  subscribePromptFiles,
} from './prompt-files';

export function usePromptFiles(key: string) {
  return useSyncExternalStore(subscribePromptFiles, () => promptFiles(key));
}
export function useFileDrop(key: string, disabled: boolean, error: (message: string) => void) {
  const [dragging, setDragging] = useState(false),
    depth = useRef(0);
  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files');
  return {
    dragging,
    handlers: {
      onDragEnter(event: DragEvent) {
        if (!hasFiles(event)) return;
        event.preventDefault();
        if (!disabled) {
          depth.current++;
          setDragging(true);
        }
      },
      onDragOver(event: DragEvent) {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
      },
      onDragLeave(event: DragEvent) {
        if (!hasFiles(event)) return;
        event.preventDefault();
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setDragging(false);
      },
      onDrop(event: DragEvent) {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        depth.current = 0;
        setDragging(false);
        if (disabled) {
          error('Wait for the current submission before attaching files');
          return;
        }
        if (
          Array.from(event.dataTransfer.items).some(
            (item) => item.webkitGetAsEntry?.()?.isDirectory,
          )
        ) {
          error('Drop individual files, not folders');
          return;
        }
        try {
          stagePromptFiles(key, Array.from(event.dataTransfer.files));
          error('');
        } catch (reason) {
          error(reason instanceof Error ? reason.message : 'Could not attach files');
        }
      },
    },
  };
}
export function AttachFilesButton({
  contextKey,
  disabled,
  error,
}: {
  contextKey: string;
  disabled: boolean;
  error: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label="Attach files to prompt"
        title="Attach files to prompt"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <Paperclip size={16} aria-hidden="true" />
      </button>
      <input
        ref={input}
        hidden
        type="file"
        multiple
        aria-label="Choose prompt attachments"
        disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          try {
            stagePromptFiles(contextKey, files);
            error('');
          } catch (reason) {
            error(reason instanceof Error ? reason.message : 'Could not attach files');
          }
        }}
      />
    </>
  );
}
export default function PromptAttachments({
  contextKey,
  disabled,
}: {
  contextKey: string;
  disabled: boolean;
}) {
  const files = usePromptFiles(contextKey);
  if (!files.length) return null;
  return (
    <section className="prompt-attachments" aria-label="Prompt attachments">
      <ul>
        {files.map((file) => (
          <li key={file.id} title={file.path}>
            <span className="prompt-file-name">{file.name}</span>
            <small>
              {file.state === 'uploaded'
                ? 'Uploaded'
                : file.state === 'uncertain'
                  ? disabled
                    ? 'Uploading…'
                    : 'Check upload'
                  : 'Ready to upload'}
            </small>
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove attachment ${file.name}`}
              disabled={disabled}
              onClick={() => removePromptFile(contextKey, file.id)}
            >
              <X size={12} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <details className="prompt-file-paths">
        <summary>Workspace paths</summary>
        {files.map((file) => (
          <code key={file.id}>{file.path}</code>
        ))}
      </details>
      <p>
        Send uploads these files into this workspace, then includes their paths with your prompt.
        Staged files stay in this tab only. Removing an uploaded attachment does not delete its
        workspace copy.
      </p>
    </section>
  );
}
