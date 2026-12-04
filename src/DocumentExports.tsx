import { useEffect, useRef, useState } from 'react';

export default function DocumentExports({
  text,
  markdown,
  path,
}: {
  text: string;
  markdown: boolean;
  path: string;
}) {
  const [busy, setBusy] = useState<'word' | 'pdf'>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pending = useRef(false),
    alive = useRef(true);
  const printing = useRef<AbortController | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      printing.current?.abort();
    };
  }, []);
  async function download(format: 'word' | 'pdf') {
    if (pending.current) return;
    const captured = { text, markdown, path };
    pending.current = true;
    setBusy(format);
    setError('');
    setNotice('');
    try {
      if (format === 'pdf') {
        const { printDocument } = await import('./print-document');
        if (!alive.current) return;
        const controller = new AbortController();
        printing.current = controller;
        await printDocument(captured.text, captured.markdown, captured.path, controller.signal);
        if (alive.current)
          setNotice(
            'Print requested. Choose Save as PDF in the browser dialog; no PDF save is confirmed. Workspace unchanged.',
          );
        return;
      }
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
      if (alive.current) setBusy(undefined);
    }
  }
  return (
    <div className="document-exports">
      <button
        className="secondary-button"
        disabled={!!busy}
        aria-busy={busy === 'word'}
        onClick={() => void download('word')}
      >
        {busy === 'word' ? 'Exporting Word…' : 'Export Word (.docx)'}
      </button>
      <button
        className="secondary-button"
        disabled={!!busy}
        aria-busy={busy === 'pdf'}
        onClick={() => void download('pdf')}
      >
        {busy === 'pdf' ? 'Preparing print…' : 'Print / Save as PDF'}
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
