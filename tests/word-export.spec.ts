import { test, expect } from '@playwright/test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { wordArchive } from '../server/word-archive-fixture';
import { EndpointGateway } from '../server/endpoint';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');

test('Word export works through the authenticated endpoint without weakening its CSP', async ({
  page,
  request,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-chat-word-endpoint-'));
  const source = '# Endpoint document\n\n**Offline export**';
  await writeFile(join(root, 'notes.md'), source);
  const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
  const title = `Endpoint Word ${randomUUID()}`;
  await request.patch(`/api/chats/${chat.id}`, { data: { title } });
  const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
  const token = 'word-endpoint-fixture-'.padEnd(43, 'x');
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
        body: `data: ${JSON.stringify({ ...snapshot, messages: [{ role: 'toolResult', toolName: 'show_file', text: 'Displayed', artifact: { version: 1, kind: 'file', title: 'Endpoint Word', path: 'notes.md', hash: hash(source) } }] })}\n\n`,
      }),
    );
    await page.goto(origin);
    await page.getByLabel('Installation token', { exact: true }).fill(token);
    await page.getByRole('button', { name: 'Sign in to server', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Message Pi', exact: true })).toBeVisible();
    await page.locator('.chat-select').filter({ hasText: title }).click();
    await page.getByRole('button', { name: 'Open preview' }).click();
    const dialog = page.getByRole('dialog', { name: 'Endpoint Word', exact: true });
    const downloading = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Export Word (.docx)', exact: true }).click();
    const download = await downloading;
    expect(
      wordArchive(await readFile((await download.path())!)).get('word/document.xml'),
    ).toContain('Endpoint document');
    expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe(source);
    await dialog.getByRole('button', { name: 'Close preview' }).click();
  } finally {
    await gateway.stop();
    await request.delete(`/api/chats/${chat.id}`);
    await rm(root, { recursive: true, force: true });
  }
});

for (const width of [1280, 390])
  test(`Word export downloads the click-time draft without writes, uploads or lost typing at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const root = await mkdtemp(join(tmpdir(), 'pi-chat-word-browser-'));
    const original = '# Original source';
    await writeFile(join(root, 'notes.md'), original);
    const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
    const title = `Word fixture ${randomUUID()}`;
    await request.patch(`/api/chats/${chat.id}`, { data: { title } });
    const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
    let writes = 0,
      external = 0;
    await page.route(`**/api/chats/${chat.id}/files`, (route) => {
      if (route.request().postDataJSON().operation === 'write') writes++;
      return route.continue();
    });
    await page.route('https://word-no-fetch.invalid/**', (route) => {
      external++;
      return route.abort();
    });
    await page.route(`**/api/chats/${chat.id}/events`, (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({ ...snapshot, messages: [{ role: 'toolResult', toolName: 'show_file', text: 'Displayed', artifact: { version: 1, kind: 'file', title: 'Word notes', path: 'notes.md', hash: hash(original) } }] })}\n\n`,
      }),
    );
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    await page.route('**/*word-export*', async (route) => {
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
      const dialog = page.getByRole('dialog', { name: 'Word notes', exact: true });
      await dialog.getByRole('button', { name: 'Write', exact: true }).click();
      const input = dialog.getByRole('textbox', { name: 'Document content' });
      const draft =
        '# Exported draft\n\n**Bold content** and café 😀.\n\n| A | B |\n| --- | --- |\n| One | Two |\n\n![Picture](https://word-no-fetch.invalid/image.png)\n\n[Link](https://word-no-fetch.invalid/link)';
      await input.fill(draft);
      const downloading = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Export Word (.docx)', exact: true }).click();
      await started;
      await expect(
        dialog.getByRole('button', { name: 'Exporting Word…', exact: true }),
      ).toBeDisabled();
      await input.fill('# Typed during export');
      release();
      const download = await downloading;
      expect(download.suggestedFilename()).toBe('notes.docx');
      const entries = wordArchive(await readFile((await download.path())!));
      const xml = entries.get('word/document.xml')!;
      expect(xml).toContain('Exported draft');
      expect(xml).toContain('Bold content');
      expect(xml).toContain('café 😀');
      expect(xml).toContain('<w:tbl');
      expect(xml).not.toContain('Typed during export');
      expect([...entries.values()].join('\n')).not.toContain(root);
      for (const [name, value] of entries)
        if (name.endsWith('.rels')) expect(value).not.toContain('TargetMode="External"');
      expect(external).toBe(0);
      expect(writes).toBe(0);
      expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe(original);
      await expect(input).toHaveValue('# Typed during export');
      await expect(dialog.getByRole('status')).toHaveText('Unsaved changes');
      await expect(dialog.getByRole('button', { name: 'Save file', exact: true })).toBeEnabled();
      await input.fill('invalid\u000btext');
      await dialog.getByRole('button', { name: 'Export Word (.docx)', exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText('valid UTF-8/XML');
      await expect(input).toHaveValue('invalid\u000btext');
      await expect(
        dialog.getByRole('button', { name: 'Export Word (.docx)', exact: true }),
      ).toBeEnabled();
      page.once('dialog', (value) => value.accept());
      await dialog.getByRole('button', { name: 'Close preview' }).click();
    } finally {
      release();
      await request.delete(`/api/chats/${chat.id}`);
      await rm(root, { recursive: true, force: true });
    }
  });

test('shared Readers can export received document text to Word without gaining write access', async ({
  page,
}) => {
  const source = '# Reader document\n\n**Visible text**';
  let writes = 0;
  await page.route('**/api/shared/sessions', (route) =>
    route.fulfill({
      json: {
        owner: { id: 'local', name: 'Local', publicKey: 'fixture' },
        owned: [],
        joined: [{ id: 'word-reader', title: 'Word project', ownerId: 'owner' }],
      },
    }),
  );
  await page.route('**/api/shared/joined/word-reader/rpc', (route) => {
    const { operation } = route.request().postDataJSON();
    if (operation === 'snapshot')
      return route.fulfill({
        json: {
          id: 'remote',
          title: 'Word project',
          owner: { id: 'owner', name: 'Alice' },
          role: 'reader',
          messages: [
            {
              role: 'toolResult',
              toolName: 'show_file',
              text: 'Displayed',
              artifact: {
                version: 1,
                kind: 'file',
                title: 'Reader notes',
                path: 'notes.md',
                hash: hash(source),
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
        json: { data: Buffer.from(source).toString('base64'), hash: hash(source) },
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
    .getByRole('button', { name: /^Word project/ })
    .click();
  await page.getByRole('button', { name: 'Open preview' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reader notes', exact: true });
  await expect(dialog.getByRole('button', { name: 'Save file', exact: true })).toHaveCount(0);
  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export Word (.docx)', exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('notes.docx');
  expect(wordArchive(await readFile((await download.path())!)).get('word/document.xml')).toContain(
    'Reader document',
  );
  expect(writes).toBe(0);
  await dialog.getByRole('button', { name: 'Close preview' }).click();
});
