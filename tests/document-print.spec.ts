import { test, expect, type Page } from '@playwright/test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { EndpointGateway } from '../server/endpoint';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
interface Probe {
  calls: { title: string; text: string; html: string; sandbox: string; csp: string }[];
  failNext: boolean;
}
async function installProbe(page: Page) {
  await page.addInitScript(() => {
    const host = window as unknown as { printProbe: Probe };
    host.printProbe = { calls: [], failNext: false };
    const append = Element.prototype.append;
    Element.prototype.append = function (this: Element, ...nodes: (Node | string)[]) {
      for (const frame of nodes) {
        if (!(frame instanceof HTMLIFrameElement) || frame.title !== 'Document print preview')
          continue;
        frame.addEventListener(
          'load',
          () => {
            const view = frame.contentWindow;
            if (!view) return;
            view.print = () => {
              if (host.printProbe.failNext) {
                host.printProbe.failNext = false;
                throw new Error('Printing unavailable in this browser');
              }
              const doc = frame.contentDocument!;
              host.printProbe.calls.push({
                title: doc.title,
                text: doc.querySelector('main')!.textContent!,
                html: doc.querySelector('main')!.innerHTML,
                sandbox: frame.getAttribute('sandbox')!,
                csp: doc
                  .querySelector('meta[http-equiv="Content-Security-Policy"]')!
                  .getAttribute('content')!,
              });
              view.dispatchEvent(new Event('afterprint'));
            };
          },
          { capture: true },
        );
      }
      append.apply(this, nodes);
    };
  });
}
const probe = (page: Page) =>
  page.evaluate(() => (window as unknown as { printProbe: Probe }).printProbe);

for (const width of [1280, 390])
  test(`print/PDF requests capture drafts, isolate content and recover from print errors at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await installProbe(page);
    const root = await mkdtemp(join(tmpdir(), 'pi-chat-print-'));
    const original = '# Original';
    await writeFile(join(root, 'notes.md'), original);
    const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
    const title = `Print fixture ${randomUUID()}`;
    await request.patch(`/api/chats/${chat.id}`, { data: { title } });
    const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
    let writes = 0,
      external = 0;
    await page.route(`**/api/chats/${chat.id}/files`, (route) => {
      if (route.request().postDataJSON().operation === 'write') writes++;
      return route.continue();
    });
    await page.route('https://print-no-fetch.invalid/**', (route) => {
      external++;
      return route.abort();
    });
    await page.route(`**/api/chats/${chat.id}/events`, (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({ ...snapshot, messages: [{ role: 'toolResult', toolName: 'show_file', text: 'Shown', artifact: { version: 1, kind: 'file', title: 'Print notes', path: 'notes.md', hash: hash(original) } }] })}\n\n`,
      }),
    );
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/*print-document*', async (route) => {
      entered();
      await gate;
      await route.continue();
    });
    try {
      await page.goto('/');
      if (width < 700)
        await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      await page.locator('.chat-select').filter({ hasText: title }).click();
      await page.getByRole('button', { name: 'Open preview' }).click();
      const dialog = page.getByRole('dialog', { name: 'Print notes', exact: true });
      await dialog.getByRole('button', { name: 'Write', exact: true }).click();
      const input = dialog.getByRole('textbox', { name: 'Document content' });
      await input.fill(
        '# Captured heading\n\n**Bold** café 😀\n\n![Private image](https://print-no-fetch.invalid/image.png)\n\n<script src="https://print-no-fetch.invalid/run.js">window.evil=1</script>',
      );
      const pageTitle = await page.title();
      await dialog.getByRole('button', { name: 'Print / Save as PDF', exact: true }).click();
      await started;
      await expect(
        dialog.getByRole('button', { name: 'Preparing print…', exact: true }),
      ).toBeDisabled();
      await input.fill('# Typed while preparing');
      release();
      await expect.poll(async () => (await probe(page)).calls.length).toBe(1);
      const printed = (await probe(page)).calls[0];
      expect(printed.title).toBe('notes');
      expect(printed.text).toContain('Captured heading');
      expect(printed.text).not.toContain('Typed while preparing');
      expect(printed.html).toContain('<strong>Bold</strong>');
      expect(printed.html).not.toMatch(/<(img|script|iframe)\b/i);
      expect(printed.sandbox).toContain('allow-modals');
      expect(printed.sandbox).not.toContain('allow-scripts');
      expect(printed.csp).toContain("default-src 'none'");
      expect(external).toBe(0);
      expect(writes).toBe(0);
      expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe(original);
      await expect(input).toHaveValue('# Typed while preparing');
      await expect(dialog.getByRole('status')).toHaveText('Unsaved changes');
      await expect(page.locator('iframe[title="Document print preview"]')).toHaveCount(0);
      expect(await page.title()).toBe(pageTitle);
      await expect(dialog.getByText(/no PDF save is confirmed/)).toBeVisible();
      await page.evaluate(() => {
        (window as unknown as { printProbe: Probe }).printProbe.failNext = true;
      });
      await dialog.getByRole('button', { name: 'Print / Save as PDF', exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText('Printing unavailable');
      await expect(input).toHaveValue('# Typed while preparing');
      await expect(page.locator('iframe[title="Document print preview"]')).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Print / Save as PDF', exact: true }).click();
      await expect.poll(async () => (await probe(page)).calls.length).toBe(2);
      await expect(dialog.getByRole('alert')).toHaveCount(0);
      page.once('dialog', (value) => value.accept());
      await dialog.getByRole('button', { name: 'Close preview' }).click();
    } finally {
      release();
      await request.delete(`/api/chats/${chat.id}`);
      await rm(root, { recursive: true, force: true });
    }
  });

test('shared Readers can print received text without write access', async ({ page }) => {
  await installProbe(page);
  const text = '# Reader print';
  let writes = 0;
  await page.route('**/api/shared/sessions', (route) =>
    route.fulfill({
      json: {
        owner: { id: 'local', name: 'Local', publicKey: 'fixture' },
        owned: [],
        joined: [{ id: 'print-reader', title: 'Print project', ownerId: 'owner' }],
      },
    }),
  );
  await page.route('**/api/shared/joined/print-reader/rpc', (route) => {
    const { operation } = route.request().postDataJSON();
    if (operation === 'snapshot')
      return route.fulfill({
        json: {
          id: 'remote',
          title: 'Print project',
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
                title: 'Reader print',
                path: 'notes.md',
                hash: hash(text),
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
        json: { data: Buffer.from(text).toString('base64'), hash: hash(text) },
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
    .getByRole('button', { name: /^Print project/ })
    .click();
  await page.getByRole('button', { name: 'Open preview' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reader print', exact: true });
  await expect(dialog.getByRole('button', { name: 'Save file', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Print / Save as PDF', exact: true }).click();
  await expect.poll(async () => (await probe(page)).calls.length).toBe(1);
  expect((await probe(page)).calls[0].text).toContain('Reader print');
  expect(writes).toBe(0);
  await dialog.getByRole('button', { name: 'Close preview' }).click();
});

test('print/PDF requests work through the authenticated endpoint CSP', async ({
  page,
  request,
}) => {
  await installProbe(page);
  const root = await mkdtemp(join(tmpdir(), 'pi-chat-print-endpoint-'));
  const text = '# Endpoint print\n\n**Safe local snapshot**';
  await writeFile(join(root, 'notes.md'), text);
  const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
  const title = `Print endpoint ${randomUUID()}`;
  await request.patch(`/api/chats/${chat.id}`, { data: { title } });
  const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
  const token = 'print-endpoint-fixture-'.padEnd(43, 'x');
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
        body: `data: ${JSON.stringify({ ...snapshot, messages: [{ role: 'toolResult', toolName: 'show_file', text: 'Shown', artifact: { version: 1, kind: 'file', title: 'Endpoint print', path: 'notes.md', hash: hash(text) } }] })}\n\n`,
      }),
    );
    await page.goto(origin);
    await page.getByLabel('Installation token', { exact: true }).fill(token);
    await page.getByRole('button', { name: 'Sign in to server', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Message Pi', exact: true })).toBeVisible();
    await page.locator('.chat-select').filter({ hasText: title }).click();
    await page.getByRole('button', { name: 'Open preview' }).click();
    const dialog = page.getByRole('dialog', { name: 'Endpoint print', exact: true });
    await dialog.getByRole('button', { name: 'Print / Save as PDF', exact: true }).click();
    await expect.poll(async () => (await probe(page)).calls.length).toBe(1);
    expect((await probe(page)).calls[0].text).toContain('Endpoint print');
    await expect(page.locator('iframe[title="Document print preview"]')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close preview' }).click();
  } finally {
    await gateway.stop();
    await request.delete(`/api/chats/${chat.id}`);
    await rm(root, { recursive: true, force: true });
  }
});
