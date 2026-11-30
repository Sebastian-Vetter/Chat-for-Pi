import {
  getDocument,
  PDFWorker,
  type PDFDocumentProxy,
  type PDFDocumentLoadingTask,
} from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { isPdf, PDF_LIMITS } from './pdf-policy';

// Only these bundled files can be fetched, never URLs or paths supplied by a PDF.
const resources = import.meta.glob<string>(
  ['/node_modules/pdfjs-dist/{standard_fonts,cmaps}/*', '/node_modules/pdfjs-dist/LICENSE'],
  {
    eager: true,
    query: '?url&no-inline',
    import: 'default',
  },
);
const assets = new Map(
  Object.entries(resources).map(([path, url]) => [path.split('/').slice(-2).join('/'), url]),
);
class LocalPdfData {
  async fetch({ kind, filename }: { kind: string; filename: string }) {
    const directory =
      kind === 'standardFontDataUrl' ? 'standard_fonts' : kind === 'cMapUrl' ? 'cmaps' : undefined;
    const asset = directory && assets.get(`${directory}/${filename}`);
    if (!asset || /[\\/]/.test(filename)) throw new Error('Unsupported PDF data resource');
    const url = new URL(asset, location.href);
    if (url.origin !== location.origin) throw new Error('PDF resources must be local');
    const response = await fetch(url, { credentials: 'same-origin', redirect: 'error' });
    if (!response.ok) throw new Error('PDF resource unavailable');
    return new Uint8Array(await response.arrayBuffer());
  }
}
export interface PdfSession {
  pdf: PDFDocumentProxy;
  destroy: () => void;
}
export async function openPdf(data: Uint8Array, signal: AbortSignal): Promise<PdfSession> {
  if (signal.aborted) throw new Error('PDF preview cancelled');
  if (data.length > PDF_LIMITS.bytes || !isPdf(data))
    throw new Error('Invalid PDF or file exceeds 8 MiB');
  const port = new Worker(workerUrl, { type: 'module', name: 'Local PDF preview' });
  let worker: PDFWorker | undefined;
  let task: PDFDocumentLoadingTask | undefined;
  try {
    worker = PDFWorker.create({ port });
    task = getDocument({
      data: data.slice(),
      worker,
      BinaryDataFactory: LocalPdfData,
      useWorkerFetch: false,
      useWasm: false,
      useSystemFonts: false,
      disableFontFace: true,
      enableXfa: false,
      disableWorkerRendering: true,
      isOffscreenCanvasSupported: false,
      isImageDecoderSupported: false,
      maxImageSize: PDF_LIMITS.imagePixels,
      canvasMaxAreaInBytes: PDF_LIMITS.pixels * 4,
      stopAtErrors: true,
      verbosity: 0,
    });
  } catch (error) {
    worker?.destroy();
    port.terminate();
    throw error;
  }
  const loading = task;
  let destroyed = false;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    signal.removeEventListener('abort', destroy);
    void loading.destroy().catch(() => {});
    worker?.destroy();
    port.terminate();
  }
  signal.addEventListener('abort', destroy, { once: true });
  try {
    const pdf = await loading.promise;
    if (signal.aborted) throw new Error('PDF preview cancelled');
    if (!Number.isInteger(pdf.numPages) || pdf.numPages < 1 || pdf.numPages > PDF_LIMITS.pages)
      throw new Error('PDF previews are limited to 500 pages');
    return { pdf, destroy };
  } catch (error) {
    destroy();
    throw error;
  }
}
