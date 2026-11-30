import { withFileMutationQueue } from '@earendil-works/pi-coding-agent';
import { SharedFiles } from './shared-files.js';

export async function writeDocumentFile(
  files: SharedFiles,
  path: string,
  data: string,
  hash: unknown,
  authorize: () => void = () => {},
) {
  const location = files.path(path);
  return withFileMutationQueue(location, async () => {
    authorize();
    return files.write(path, data, hash);
  });
}
export function privateFileRemove(files: SharedFiles, body: { path?: unknown; hash?: unknown }) {
  if (
    typeof body.path !== 'string' ||
    !body.path ||
    typeof body.hash !== 'string' ||
    !/^[a-f0-9]{64}$/.test(body.hash)
  )
    throw new Error('Choose a file path and its current hash before deleting');
  const path = body.path,
    hash = body.hash;
  return withFileMutationQueue(files.path(path), async () => files.remove(path, hash));
}
export function privateFileUpload(
  files: SharedFiles,
  body: { path?: unknown; data?: unknown; hash?: unknown },
) {
  if (
    typeof body.path !== 'string' ||
    typeof body.data !== 'string' ||
    body.hash !== null ||
    body.data.length > Math.ceil((8 * 1024 * 1024) / 3) * 4
  )
    throw new Error('Choose a new workspace-relative file path and a file up to 8 MiB');
  const bytes = Buffer.from(body.data, 'base64');
  if (bytes.length > 8 * 1024 * 1024 || bytes.toString('base64') !== body.data)
    throw new Error('Uploads require canonical base64 data up to 8 MiB');
  return writeDocumentFile(files, body.path, body.data, null);
}
export function privateDocumentWrite(
  files: SharedFiles,
  body: { path?: unknown; data?: unknown; hash?: unknown },
) {
  if (
    typeof body.path !== 'string' ||
    typeof body.data !== 'string' ||
    body.data.length > 266668 ||
    (body.hash !== null && (typeof body.hash !== 'string' || !/^[a-f0-9]{64}$/.test(body.hash)))
  )
    throw new Error(
      'Choose a document path, canonical base64 text up to 200 KB and the current hash (null for a new file)',
    );
  const bytes = Buffer.from(body.data, 'base64');
  if (bytes.length > 200000 || bytes.toString('base64') !== body.data || bytes.includes(0))
    throw new Error('Documents require canonical base64 UTF-8 text up to 200 KB');
  try {
    new TextDecoder('utf8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Documents require UTF-8 text');
  }
  return writeDocumentFile(files, body.path, body.data, body.hash);
}
