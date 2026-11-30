import { importDocx } from './word-import';
self.onmessage = (event: MessageEvent<Uint8Array>) => {
  try {
    self.postMessage({ markdown: importDocx(event.data) });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message.slice(0, 300) : 'Word conversion failed',
    });
  }
};
