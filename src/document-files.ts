import { api } from './api';

export interface DocumentTarget {
  id: string;
  remote: boolean;
  shared?: boolean;
  writable?: boolean;
}
export interface DocumentFile {
  data: string;
  hash: string | null;
}
export function documentRequest<T>(
  target: DocumentTarget,
  operation: string,
  data: Record<string, unknown> = {},
) {
  return api<T>(
    target.remote
      ? `/shared/joined/${target.id}/rpc`
      : target.shared
        ? `/shared/sessions/${target.id}/files`
        : `/chats/${target.id}/files`,
    {
      method: 'POST',
      body: JSON.stringify(target.remote ? { operation, data } : { operation, ...data }),
    },
  ).then((result) => {
    if (typeof window !== 'undefined' && ['upload', 'write', 'remove'].includes(operation)) {
      window.dispatchEvent(new CustomEvent('pi-chat-files-changed', { detail: target }));
    }
    return result;
  });
}
export function decodeDocument(data: string): string | undefined {
  try {
    if (data.length > 266668) return;
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    if (bytes.length > 200000) return;
    const text = new TextDecoder('utf8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (!text.includes('\0')) return text;
  } catch {
    /* Binary/large files stay download-only. */
  }
}
export function encodeDocument(text: string): string {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > 200000 || text.includes('\0'))
    throw new Error('Documents are limited to 200 KB of UTF-8 text without NUL characters');
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
