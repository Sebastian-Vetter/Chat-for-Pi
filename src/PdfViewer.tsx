import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import type { PdfSession } from './pdf-renderer';
import { PDF_LIMITS, pdfDimensions, readPdfText } from './pdf-policy';

export default function PdfViewer({ data }: { data: Uint8Array }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [page, setPage] = useState(1);
  const [width, setWidth] = useState(600);
  const [status, setStatus] = useState('Loading PDF…');
  const [error, setError] = useState('');
  const [text, setText] = useState({ text: '', truncated: false });
  const [ready, setReady] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    container = useRef<HTMLDivElement>(null);
  const session = useRef<PdfSession | undefined>(undefined);
  const queued = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setError('');
    setStatus('Loading PDF…');
    setReady(false);
    setPdf(undefined);
    setPage(1);
    const timer = setTimeout(() => {
      controller.abort();
      if (active) {
        setError('PDF loading timed out. Download the original to view it locally.');
        setStatus('PDF preview unavailable');
      }
    }, PDF_LIMITS.timeout);
    void (async () => {
      try {
        const { openPdf } = await import('./pdf-renderer');
        if (!active || controller.signal.aborted) return;
        const opened = await openPdf(data, controller.signal);
        if (!active || controller.signal.aborted) {
          opened.destroy();
          return;
        }
        session.current = opened;
        setPdf(opened.pdf);
      } catch {
        if (active && !controller.signal.aborted) {
          setError(
            'This PDF could not be opened safely. Encrypted, malformed or unsupported PDFs remain download-only (500-page limit).',
          );
          setStatus('PDF preview unavailable');
        }
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
      session.current?.destroy();
      session.current = undefined;
    };
  }, [data]);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setWidth(Math.max(100, node.clientWidth - 4)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!pdf) return;
    let active = true,
      task: RenderTask | undefined;
    let reader: ReadableStreamDefaultReader<{ items: unknown[] }> | undefined;
    const previous = queued.current;
    setReady(false);
    setText({ text: '', truncated: false });
    setStatus(`Rendering page ${page}…`);
    const timer = setTimeout(() => {
      if (!active) return;
      active = false;
      task?.cancel();
      void reader?.cancel().catch(() => {});
      session.current?.destroy();
      setPdf(undefined);
      setReady(false);
      setError('PDF rendering timed out. Download the original to view it locally.');
      setStatus('PDF preview unavailable');
    }, PDF_LIMITS.timeout);
    const job = (async () => {
      await previous.catch(() => {});
      if (!active) return;
      let documentPage: PDFPageProxy | undefined;
      try {
        documentPage = await pdf.getPage(page);
        if (!active || !canvas.current) return;
        const original = documentPage.getViewport({ scale: 1 });
        const size = pdfDimensions(
          original.width,
          original.height,
          width,
          window.devicePixelRatio || 1,
        );
        const node = canvas.current;
        node.width = size.width;
        node.height = size.height;
        node.style.width = `${size.cssWidth}px`;
        task = documentPage.render({
          canvas: node,
          viewport: documentPage.getViewport({ scale: size.scale }),
          annotationMode: 0,
        });
        await task.promise;
        if (!active) return;
        reader = documentPage.streamTextContent().getReader();
        const content = await readPdfText(reader);
        if (!active) return;
        setText(content);
        setReady(true);
        setStatus(`Page ${page} of ${pdf.numPages}`);
      } catch {
        if (active) {
          setReady(false);
          setError(
            'This page could not be rendered safely. Download the original to view it locally.',
          );
          setStatus('PDF page unavailable');
        }
      } finally {
        documentPage?.cleanup();
        clearTimeout(timer);
      }
    })();
    queued.current = job;
    return () => {
      active = false;
      clearTimeout(timer);
      task?.cancel();
      void reader?.cancel().catch(() => {});
    };
  }, [pdf, page, width]);
  return (
    <section className="pdf-viewer" aria-label="PDF preview">
      {pdf && (
        <div className="document-toolbar">
          <button
            className="secondary-button"
            disabled={page <= 1}
            onClick={() => {
              setError('');
              setPage(page - 1);
            }}
          >
            Previous page
          </button>
          <label>
            Page{' '}
            <input
              type="number"
              aria-label="PDF page"
              min={1}
              max={pdf.numPages}
              value={page}
              onChange={(event) => {
                const next = event.target.valueAsNumber;
                if (Number.isInteger(next) && next >= 1 && next <= pdf.numPages) {
                  setError('');
                  setPage(next);
                }
              }}
            />
          </label>
          <span>of {pdf.numPages}</span>
          <button
            className="secondary-button"
            disabled={page >= pdf.numPages}
            onClick={() => {
              setError('');
              setPage(page + 1);
            }}
          >
            Next page
          </button>
        </div>
      )}
      <p role="status" className="document-hint">
        {status}
      </p>
      {error && (
        <p role="alert" className="document-error">
          {error}
        </p>
      )}
      <div className="pdf-canvas" ref={container}>
        <canvas
          ref={canvas}
          hidden={!ready}
          role="img"
          aria-label={`PDF page ${page}${pdf ? ` of ${pdf.numPages}` : ''}. Open Page text for an accessible text alternative.`}
        />
      </div>
      {ready && (
        <details className="pdf-text">
          <summary>Page text</summary>
          <pre>
            {text.text || 'No extractable text on this page. Scanned pages require external OCR.'}
          </pre>
          {text.truncated && (
            <p className="document-hint">Text preview is limited to 20,000 characters.</p>
          )}
        </details>
      )}
      <p className="document-hint">
        Read-only, local page rendering. PDF scripts, links, forms and attachments are not
        activated. Large images or unsupported features may be omitted; download the original for
        full fidelity.
      </p>
    </section>
  );
}
