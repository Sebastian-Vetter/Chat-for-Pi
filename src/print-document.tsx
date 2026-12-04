import { renderToStaticMarkup } from 'react-dom/server';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import DocumentMarkdown from './DocumentMarkdown';

const PRINT_CSS = `
@page { margin: 18mm; }
* { box-sizing: border-box; }
body { margin: 0; color: #111; background: #fff; font: 11pt/1.55 system-ui, sans-serif; overflow-wrap: anywhere; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; break-after: avoid; }
h1 { font-size: 23pt; } h2 { font-size: 18pt; } h3 { font-size: 14pt; }
p, ul, ol, pre, blockquote, table { margin: 0 0 10pt; }
pre, code { font-family: ui-monospace, monospace; font-size: 9pt; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; padding: 8pt; border: 1px solid #ddd; }
blockquote { margin-left: 0; padding-left: 12pt; border-left: 2pt solid #aaa; }
table { border-collapse: collapse; width: 100%; table-layout: fixed; }
th, td { border: 1px solid #bbb; padding: 5pt; text-align: left; vertical-align: top; }
thead { display: table-header-group; } tr { break-inside: avoid; }
a { color: inherit; text-decoration: underline; }
input[type=checkbox] { accent-color: #333; }
`;

export function printMarkup(text: string, markdown: boolean, path: string) {
  if (new TextEncoder().encode(text).length > 200000 || text.includes('\0'))
    throw new Error('Print export is limited to 200 KB of text without NUL characters');
  text = text.replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
  if (markdown) {
    type Node = { type: string; children?: Node[] };
    const root = unified().use(remarkParse).use(remarkGfm).parse(text) as Node;
    const pending = [{ node: root, depth: 0 }];
    let count = 0;
    while (pending.length) {
      const item = pending.pop()!;
      if (++count > 10000 || item.depth > 32)
        throw new Error('Markdown is too complex to print (10,000 nodes / 32 levels maximum)');
      for (const node of item.node.children ?? []) pending.push({ node, depth: item.depth + 1 });
    }
  } else if (text.split('\n').length > 5000)
    throw new Error('Plain-text printing is limited to 5,000 lines');
  const title =
    (path.split(/[\\/]/).at(-1) || 'Document')
      .replace(/\.(?:md|markdown|mdown|txt)$/i, '')
      .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
      .slice(0, 160) || 'Document';
  return (
    '<!doctype html>' +
    renderToStaticMarkup(
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta
            httpEquiv="Content-Security-Policy"
            content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'none'; font-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'"
          />
          <title>{title}</title>
          <style>{PRINT_CSS}</style>
        </head>
        <body>
          <main data-document-print="true">
            {markdown ? (
              <DocumentMarkdown content={text} />
            ) : (
              <pre>
                <code>{text}</code>
              </pre>
            )}
          </main>
        </body>
      </html>,
    )
  );
}

let activeFrame: HTMLIFrameElement | undefined;
/** Request the browser's native print UI; never claim a PDF was saved. */
export async function printDocument(
  text: string,
  markdown: boolean,
  path: string,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw new Error('Print preview cancelled');
  if (activeFrame?.isConnected)
    throw new Error('Close the current print dialog before requesting another preview');
  const markup = printMarkup(text, markdown, path);
  const frame = document.createElement('iframe');
  frame.title = 'Document print preview';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0;';
  activeFrame = frame;
  return new Promise<void>((resolve, reject) => {
    let settled = false,
      requested = false,
      started = false;
    let retentionTimer: number | undefined;
    const loadingTimer = window.setTimeout(
      () => fail(new Error('Print preview could not load; your document is unchanged')),
      15000,
    );
    function cleanup() {
      window.clearTimeout(loadingTimer);
      window.clearTimeout(retentionTimer);
      signal?.removeEventListener('abort', abort);
      frame.remove();
      if (activeFrame === frame) activeFrame = undefined;
    }
    function fail(error: unknown) {
      cleanup();
      if (!settled) {
        settled = true;
        reject(error);
      }
    }
    function abort() {
      if (!requested) fail(new Error('Print preview cancelled'));
    }
    signal?.addEventListener('abort', abort, { once: true });
    frame.onerror = () => fail(new Error('Browser blocked the print preview'));
    frame.onload = () => {
      if (started || settled) return;
      started = true;
      void (async () => {
        try {
          const view = frame.contentWindow,
            doc = frame.contentDocument;
          if (!view || !doc?.querySelector('[data-document-print]'))
            throw new Error('Browser blocked the print preview');
          await doc.fonts?.ready;
          if (settled || signal?.aborted || !frame.isConnected) {
            abort();
            return;
          }
          window.clearTimeout(loadingTimer);
          view.addEventListener('afterprint', cleanup, { once: true });
          // Safari may return before its dialog closes; retain the frame until afterprint.
          retentionTimer = window.setTimeout(cleanup, 5 * 60 * 1000);
          requested = true;
          view.print();
          if (!settled) {
            settled = true;
            resolve();
          }
        } catch (error) {
          fail(error);
        }
      })();
    };
    try {
      frame.srcdoc = markup;
      document.body.append(frame);
    } catch (error) {
      fail(error);
    }
  });
}
