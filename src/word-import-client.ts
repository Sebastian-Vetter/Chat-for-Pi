import { WORD_IMPORT_LIMITS } from './word-import-policy';

// A real, disposable worker: no main-thread fallback for untrusted archive/XML parsing.
export function convertWord(data: Uint8Array, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Word import cancelled'));
      return;
    }
    if (data.length < 22 || data.length > WORD_IMPORT_LIMITS.bytes) {
      reject(new Error('Invalid DOCX or file exceeds 8 MiB'));
      return;
    }
    let worker: Worker;
    try {
      worker = new Worker(new URL('./word-import.worker.ts', import.meta.url), {
        type: 'module',
        name: 'Local Word import',
      });
    } catch {
      reject(new Error('Local Word import requires browser module workers'));
      return;
    }
    let settled = false;
    const finish = (error?: Error, markdown?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.terminate();
      if (error) reject(error);
      else resolve(markdown!);
    };
    const abort = () => finish(new Error('Word import cancelled'));
    const timer = setTimeout(
      () => finish(new Error('Word import timed out; the original is unchanged')),
      WORD_IMPORT_LIMITS.timeout,
    );
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = (event) => {
      const { error, markdown } = event.data ?? {};
      if (typeof error === 'string') finish(new Error(error));
      else if (
        typeof markdown !== 'string' ||
        markdown.includes('\0') ||
        new TextEncoder().encode(markdown).length > WORD_IMPORT_LIMITS.output
      )
        finish(new Error('Invalid Word conversion result'));
      else finish(undefined, markdown);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      finish(new Error('Local Word conversion failed; download the original instead'));
    };
    worker.onmessageerror = () => finish(new Error('Could not read the Word conversion result'));
    try {
      const copy = data.slice();
      worker.postMessage(copy, [copy.buffer]);
    } catch {
      finish(new Error('Could not start Word conversion'));
    }
  });
}
