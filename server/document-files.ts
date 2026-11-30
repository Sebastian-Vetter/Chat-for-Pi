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
