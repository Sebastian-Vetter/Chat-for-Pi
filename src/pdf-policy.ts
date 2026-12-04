export const PDF_LIMITS = {
  bytes: 8 * 1024 * 1024,
  pages: 500,
  pixels: 2000000,
  side: 4096,
  imagePixels: 4000000,
  timeout: 15000,
  text: 20000,
} as const;
export function isPdf(data: Uint8Array) {
  return data.length >= 5 && String.fromCharCode(...data.slice(0, 5)) === '%PDF-';
}
export function pdfDimensions(width: number, height: number, available: number, density: number) {
  if (
    ![width, height].every((value) => Number.isFinite(value) && value > 0) ||
    !Number.isFinite(available) ||
    !Number.isFinite(density)
  )
    throw new Error('Invalid PDF page dimensions');
  const fit = Math.min(Math.max(100, available) / width, 1.5);
  const scale = Math.min(
    fit * Math.min(2, Math.max(1, density)),
    Math.sqrt(PDF_LIMITS.pixels / width / height),
    PDF_LIMITS.side / width,
    PDF_LIMITS.side / height,
  );
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid PDF page scale');
  return {
    scale,
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
    cssWidth: Math.min(width * fit, width * scale),
  };
}
export function pdfText(items: unknown[]) {
  let text = '',
    truncated = false;
  for (const raw of items) {
    const item = raw as { str?: unknown; hasEOL?: unknown };
    if (typeof item?.str !== 'string') continue;
    const remaining = PDF_LIMITS.text - text.length;
    text += item.str.slice(0, remaining) + (item.hasEOL ? '\n' : ' ');
    if (text.length >= PDF_LIMITS.text) {
      text = text.slice(0, PDF_LIMITS.text);
      truncated = true;
      break;
    }
  }
  return { text: text.trim(), truncated };
}
export async function readPdfText(reader: ReadableStreamDefaultReader<{ items: unknown[] }>) {
  let text = '',
    truncated = false;
  try {
    while (text.length < PDF_LIMITS.text) {
      const next = await reader.read();
      if (next.done) break;
      const chunk = pdfText(next.value.items);
      const part = (text ? '\n' : '') + chunk.text;
      const remaining = PDF_LIMITS.text - text.length;
      text += part.slice(0, remaining);
      if (chunk.truncated || part.length >= remaining) {
        truncated = true;
        break;
      }
    }
    return { text, truncated };
  } finally {
    void reader.cancel().catch(() => {});
  }
}
