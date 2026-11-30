import { useEffect, useRef, useState } from 'react';

export default function WordExport({
  text,
  markdown,
  path,
}: {
  text: string;
  markdown: boolean;
  path: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pending = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function download() {
    if (pending.current) return;
    const captured = { text, markdown, path };
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      // Keep conversion dependencies out of startup; this module performs no network/file reads.
      const { exportWord, wordFilename } = await import('./word-export');
      if (!alive.current) return;
      const name = wordFilename(captured.path);
      const blob = await exportWord(captured.text, captured.markdown, name);
      if (!alive.current) return;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Word download prepared from the text captured when clicked. Workspace unchanged.');
    } catch (error) {
      if (alive.current) setError(String(error));
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <div className="document-word-export">
      <button
        className="secondary-button"
        disabled={busy}
        aria-busy={busy}
        onClick={() => void download()}
      >
        {busy ? 'Exporting Word…' : 'Export Word (.docx)'}
      </button>
      <span className="document-hint" aria-live="polite">
        {notice}
      </span>
      {error && (
        <p className="document-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
