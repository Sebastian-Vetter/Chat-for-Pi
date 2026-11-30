import test from 'node:test';
import assert from 'node:assert/strict';
import { PDF_LIMITS, isPdf, pdfDimensions, pdfText, readPdfText } from '../src/pdf-policy.js';
import { pdfFixture } from './pdf-fixture.js';

test('PDF signature, render dimensions and extracted text are bounded', () => {
  assert.equal(isPdf(pdfFixture()), true);
  for (const data of ['', 'not PDF', ' %PDF-1.7'])
    assert.equal(isPdf(new TextEncoder().encode(data)), false);
  for (const [w, h, fit, density] of [
    [300, 200, 600, 2],
    [1e6, 1e6, 900, 2],
    [1e6, 1, 100000, 10],
    [0.1, 0.1, 600, 1],
  ]) {
    const size = pdfDimensions(w, h, fit, density);
    assert.ok(size.width <= PDF_LIMITS.side && size.height <= PDF_LIMITS.side);
    assert.ok(size.width * size.height <= PDF_LIMITS.pixels);
    assert.ok(size.scale > 0);
  }
  assert.throws(() => pdfDimensions(Infinity, 1, 100, 1));
  assert.throws(() => pdfDimensions(1, 0, 100, 1));
  assert.throws(() => pdfDimensions(1e308, 1e308, 100, 1));
  assert.equal(
    pdfText([{ str: 'First', hasEOL: true }, { str: 'Second' }, {}]).text,
    'First\nSecond',
  );
  const text = pdfText([{ str: 'x'.repeat(30000) }]);
  assert.equal(text.truncated, true);
  assert.equal(text.text.length, PDF_LIMITS.text);
});
test('PDF text extraction cancels its stream at the character limit', async () => {
  let cancelled = false,
    chunks = 0;
  const stream = new ReadableStream<{ items: unknown[] }>({
    pull(controller) {
      chunks++;
      controller.enqueue({ items: [{ str: 'x'.repeat(12000) }] });
    },
    cancel() {
      cancelled = true;
    },
  });
  const result = await readPdfText(stream.getReader());
  assert.equal(result.text.length, PDF_LIMITS.text);
  assert.equal(result.truncated, true);
  assert.equal(cancelled, true);
  assert.ok(chunks <= 3);
});
