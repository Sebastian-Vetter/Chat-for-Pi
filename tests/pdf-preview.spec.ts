import { test, expect } from '@playwright/test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pdfFixture } from '../server/pdf-fixture';
import { EndpointGateway } from '../server/endpoint';
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

for (const width of [1280, 390])
  test(`PDF previews render local pages without activating scripts or links at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const root = await mkdtemp(join(tmpdir(), 'pi-chat-pdf-'));
    const bytes = pdfFixture();
    const files = {
      'report.PDF': bytes,
      'broken.pdf': new TextEncoder().encode('%PDF-1.7\nbroken'),
      'not-pdf.pdf': new TextEncoder().encode('plain text, not PDF'),
      'large.pdf': pdfFixture(501),
      'stale.pdf': bytes,
    };
    for (const [name, data] of Object.entries(files)) await writeFile(join(root, name), data);
    const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
    const title = `PDF fixture ${randomUUID()}`;
    await request.patch(`/api/chats/${chat.id}`, { data: { title } });
    const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
    let external = 0,
      closed = 0,
      reads = 0,
      writes = 0;
    page.on('worker', (worker) => {
      if (worker.url().includes('pdf.worker'))
        worker.on('close', () => {
          closed++;
        });
    });
    await page.route('https://pdf-no-fetch.invalid/**', (route) => {
      external++;
      return route.abort();
    });
    await page.route(`**/api/chats/${chat.id}/files`, (route) => {
      const { operation } = route.request().postDataJSON();
      if (operation === 'read') reads++;
      if (operation === 'write') writes++;
      return route.continue();
    });
    await page.route(`**/api/chats/${chat.id}/events`, (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({ ...snapshot, messages: Object.entries(files).map(([name, data]) => ({ role: 'toolResult', toolName: 'show_file', text: 'Shown', artifact: { version: 1, kind: 'file', title: name, path: name, hash: name === 'stale.pdf' ? '0'.repeat(64) : hash(data) } })) })}\n\n`,
      }),
    );
    try {
      await page.goto('/');
      if (width < 700)
        await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      await page.locator('.chat-select').filter({ hasText: title }).click();
      const card = page.getByRole('article', { name: 'Artifact: report.PDF', exact: true });
      await card.getByRole('button', { name: 'Open preview' }).click();
      let dialog = page.getByRole('dialog', { name: 'report.PDF', exact: true });
      await expect(dialog.getByRole('status')).toHaveText('Page 1 of 2');
      const canvas = dialog.locator('canvas');
      await expect(canvas).toBeVisible();
      const shape = await canvas.evaluate((node) => {
        const area = node as HTMLCanvasElement;
        const data = area.getContext('2d')!.getImageData(0, 0, area.width, area.height).data;
        let dark = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i] < 180 && data[i + 3]) dark++;
        return { pixels: area.width * area.height, side: Math.max(area.width, area.height), dark };
      });
      expect(shape.pixels).toBeLessThanOrEqual(2000000);
      expect(shape.side).toBeLessThanOrEqual(4096);
      expect(shape.dark).toBeGreaterThan(20);
      await dialog.getByText('Page text', { exact: true }).click();
      await expect(dialog.locator('.pdf-text pre')).toContainText('PDF page 1');
      await dialog.getByRole('button', { name: 'Next page' }).click();
      await expect(dialog.getByRole('status')).toHaveText('Page 2 of 2');
      await expect(dialog.getByRole('button', { name: 'Next page' })).toBeDisabled();
      await dialog.getByRole('spinbutton', { name: 'PDF page', exact: true }).fill('1');
      await expect(dialog.getByRole('status')).toHaveText('Page 1 of 2');
      await expect(dialog.getByRole('button', { name: 'Save file', exact: true })).toHaveCount(0);
      await expect(
        dialog.locator('.pdf-viewer a, .pdf-viewer iframe, .pdf-viewer object, .pdf-viewer embed'),
      ).toHaveCount(0);
      expect(
        await page.evaluate(() => (window as unknown as { __pdfExecuted?: boolean }).__pdfExecuted),
      ).toBeUndefined();
      expect(external).toBe(0);
      expect(writes).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      await expect.poll(() => closed).toBeGreaterThan(0);
      const previousReads = reads;
      await card.getByRole('button', { name: 'Open preview' }).click();
      await expect(dialog.getByRole('status')).toHaveText('Page 1 of 2');
      expect(reads).toBe(previousReads);
      const downloading = page.waitForEvent('download');
      await dialog.getByRole('link', { name: 'Download file' }).click();
      expect(await readFile((await (await downloading).path())!)).toEqual(Buffer.from(bytes));
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      for (const name of ['broken.pdf', 'large.pdf']) {
        await page
          .getByRole('article', { name: `Artifact: ${name}`, exact: true })
          .getByRole('button', { name: 'Open preview' })
          .click();
        dialog = page.getByRole('dialog', { name, exact: true });
        await expect(dialog.getByRole('alert')).toContainText('download-only');
        await expect(dialog.getByRole('link', { name: 'Download file' })).toBeVisible();
        await dialog.getByRole('button', { name: 'Close preview' }).click();
      }
      await page
        .getByRole('article', { name: 'Artifact: not-pdf.pdf', exact: true })
        .getByRole('button', { name: 'Open preview' })
        .click();
      dialog = page.getByRole('dialog', { name: 'not-pdf.pdf', exact: true });
      await expect(dialog.getByText(/This format is download-only/)).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Write', exact: true })).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      const stale = page.getByRole('article', { name: 'Artifact: stale.pdf', exact: true });
      await stale.getByRole('button', { name: 'Open preview' }).click();
      await expect(stale.getByRole('alert')).toContainText('File changed since it was shown');
      expect(await readFile(join(root, 'report.PDF'))).toEqual(Buffer.from(bytes));
    } finally {
      await request.delete(`/api/chats/${chat.id}`);
      await rm(root, { recursive: true, force: true });
    }
  });

test('PDF canvas preview works under the authenticated endpoint CSP', async ({ page, request }) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-chat-pdf-endpoint-'));
  const bytes = pdfFixture();
  await writeFile(join(root, 'report.pdf'), bytes);
  const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
  const title = `Endpoint PDF ${randomUUID()}`;
  await request.patch(`/api/chats/${chat.id}`, { data: { title } });
  const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
  const token = 'pdf-endpoint-fixture-'.padEnd(43, 'x');
  const gateway = new EndpointGateway({
    config: { origin: 'http://127.0.0.1:0', token, port: 0, enabled: true },
    upstream: 'http://127.0.0.1:13002',
  });
  try {
    await gateway.start();
    const origin = gateway.status().origin!;
    await page.route(`${origin}/api/chats/${chat.id}/events`, (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({ ...snapshot, messages: [{ role: 'toolResult', toolName: 'show_file', text: 'Shown', artifact: { version: 1, kind: 'file', title: 'Endpoint PDF', path: 'report.pdf', hash: hash(bytes) } }] })}\n\n`,
      }),
    );
    await page.goto(origin);
    await page.getByLabel('Installation token', { exact: true }).fill(token);
    await page.getByRole('button', { name: 'Sign in to server', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Message Pi', exact: true })).toBeVisible();
    await page.locator('.chat-select').filter({ hasText: title }).click();
    await page.getByRole('button', { name: 'Open preview' }).click();
    const dialog = page.getByRole('dialog', { name: 'Endpoint PDF', exact: true });
    await expect(dialog.getByRole('status')).toHaveText('Page 1 of 2');
    await expect(dialog.locator('canvas')).toBeVisible();
    await dialog.getByText('Page text', { exact: true }).click();
    await expect(dialog.locator('.pdf-text pre')).toContainText('PDF page 1');
    await dialog.getByRole('button', { name: 'Close preview' }).click();
  } finally {
    await gateway.stop();
    await request.delete(`/api/chats/${chat.id}`);
    await rm(root, { recursive: true, force: true });
  }
});

test('shared Readers can view PDFs and timed-out workers are terminated without writes', async ({
  page,
}) => {
  const bytes = pdfFixture();
  let writes = 0,
    closed = 0;
  page.on('worker', (worker) => {
    if (worker.url().includes('pdf.worker'))
      worker.on('close', () => {
        closed++;
      });
  });
  await page.route('**/api/shared/sessions', (route) =>
    route.fulfill({
      json: {
        owner: { id: 'local', name: 'Local', publicKey: 'fixture' },
        owned: [],
        joined: [{ id: 'pdf-reader', title: 'PDF project', ownerId: 'owner' }],
      },
    }),
  );
  await page.route('**/api/shared/joined/pdf-reader/rpc', (route) => {
    const { operation } = route.request().postDataJSON();
    if (operation === 'snapshot')
      return route.fulfill({
        json: {
          id: 'remote',
          title: 'PDF project',
          owner: { id: 'owner', name: 'Alice' },
          role: 'reader',
          messages: [
            {
              role: 'toolResult',
              toolName: 'show_file',
              text: 'Shown',
              artifact: {
                version: 1,
                kind: 'file',
                title: 'Reader PDF',
                path: 'report.pdf',
                hash: hash(bytes),
              },
            },
          ],
          queue: [],
          queuePaused: false,
          busy: false,
        },
      });
    if (operation === 'read')
      return route.fulfill({
        json: { data: Buffer.from(bytes).toString('base64'), hash: hash(bytes) },
      });
    if (operation === 'write') {
      writes++;
      return route.fulfill({ status: 403, json: { error: 'Read-only participant' } });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Shared', exact: true }).click();
  await page
    .locator('.shared-session-list')
    .getByRole('button', { name: /^PDF project/ })
    .click();
  await page.getByRole('button', { name: 'Open preview' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reader PDF', exact: true });
  await expect(dialog.getByRole('status')).toHaveText('Page 1 of 2');
  await expect(dialog.getByRole('button', { name: 'Save file', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Next page' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Page 2 of 2');
  await dialog.getByRole('button', { name: 'Close preview' }).click();
  await expect.poll(() => closed).toBe(1);
  await page.clock.install();
  await page.context().route('**/pdf.worker*.mjs', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: '/* Deliberately stalled test worker. */',
    }),
  );
  const starting = page.waitForEvent('worker');
  await page.getByRole('button', { name: 'Open preview' }).click();
  await starting;
  await page.clock.fastForward(16000);
  await expect(dialog.getByRole('alert')).toContainText('PDF loading timed out');
  await expect.poll(() => closed).toBe(2);
  await dialog.getByRole('button', { name: 'Close preview' }).click();
  await page.context().unroute('**/pdf.worker*.mjs');
  await page.getByRole('button', { name: 'Open preview' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Page 1 of 2');
  expect(writes).toBe(0);
  await dialog.getByRole('button', { name: 'Close preview' }).click();
});
