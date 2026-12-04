import { test, expect } from '@playwright/test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { docxFixture } from '../server/word-import-fixture';
import { EndpointGateway } from '../server/endpoint';
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

for (const width of [1280, 390])
  test(`Word import is explicit, reviewable and never replaces the original at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const root = await mkdtemp(join(tmpdir(), 'pi-chat-word-import-')),
      bytes = docxFixture();
    const files = {
      'report.DOCX': bytes,
      'broken.docx': new TextEncoder().encode('This is not a valid DOCX archive.'),
      'legacy.doc': new TextEncoder().encode('Legacy Word remains download-only'),
    };
    for (const [name, data] of Object.entries(files)) await writeFile(join(root, name), data);
    await writeFile(join(root, 'report.md'), 'Existing Markdown must stay unchanged');
    const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
    const title = `Word import ${randomUUID()}`;
    await request.patch(`/api/chats/${chat.id}`, { data: { title } });
    const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
    let writes = 0,
      closed = 0,
      external = 0;
    page.on('worker', (worker) => {
      if (worker.url().includes('word-import.worker'))
        worker.on('close', () => {
          closed++;
        });
    });
    await page.route('https://word-no-fetch.invalid/**', (route) => {
      external++;
      return route.abort();
    });
    await page.route(`**/api/chats/${chat.id}/files`, (route) => {
      const body = route.request().postDataJSON();
      if (body.operation === 'write') {
        writes++;
        expect(body.path).not.toBe('report.DOCX');
      }
      return route.continue();
    });
    await page.route(`**/api/chats/${chat.id}/events`, (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({ ...snapshot, messages: Object.entries(files).map(([name, data]) => ({ role: 'toolResult', toolName: 'show_file', text: 'Shown', artifact: { version: 1, kind: 'file', title: name, path: name, hash: hash(data) } })) })}\n\n`,
      }),
    );
    try {
      await page.goto('/');
      if (width < 700)
        await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      await page.locator('.chat-select').filter({ hasText: title }).click();
      const card = page.getByRole('article', { name: 'Artifact: report.DOCX', exact: true });
      await card.getByRole('button', { name: 'Open preview' }).click();
      let dialog = page.getByRole('dialog', { name: 'report.DOCX', exact: true });
      await expect(
        dialog.getByRole('button', { name: 'Convert Word to Markdown', exact: true }),
      ).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Save as file', exact: true })).toHaveCount(
        0,
      );
      expect(writes).toBe(0);
      await dialog.getByRole('button', { name: 'Convert Word to Markdown', exact: true }).click();
      await expect(
        dialog.getByRole('heading', { name: 'Imported heading', exact: true }),
      ).toBeVisible();
      await expect.poll(() => closed).toBe(1);
      expect(writes).toBe(0);
      expect(external).toBe(0);
      await expect(dialog.getByLabel('New file path', { exact: true })).toHaveValue('report.md');
      await dialog.getByRole('button', { name: 'Save as file', exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText(
        'File changed; reload before replacing it',
      );
      expect(await readFile(join(root, 'report.md'), 'utf8')).toBe(
        'Existing Markdown must stay unchanged',
      );
      await dialog.getByRole('button', { name: 'Write', exact: true }).click();
      const input = dialog.getByRole('textbox', { name: 'Document content', exact: true });
      await expect(input).toHaveValue(/^# Imported heading/);
      await input.fill('# Reviewed import\n\nUser changes');
      await dialog.getByLabel('New file path', { exact: true }).fill('reviewed.md');
      await dialog.getByRole('button', { name: 'Save as file', exact: true }).click();
      await expect(dialog.getByRole('status')).toHaveText('Saved');
      expect(await readFile(join(root, 'reviewed.md'), 'utf8')).toBe(
        '# Reviewed import\n\nUser changes',
      );
      expect(await readFile(join(root, 'report.DOCX'))).toEqual(Buffer.from(bytes));
      const downloading = page.waitForEvent('download');
      await dialog.getByRole('link', { name: 'Download file' }).click();
      expect(await readFile((await (await downloading).path())!)).toEqual(Buffer.from(bytes));
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      await card.getByRole('button', { name: 'Open preview' }).click();
      await expect(
        dialog.getByRole('heading', { name: 'Reviewed import', exact: true }),
      ).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: 'Convert Word to Markdown', exact: true }),
      ).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      for (const name of ['broken.docx', 'legacy.doc']) {
        await page
          .getByRole('article', { name: `Artifact: ${name}`, exact: true })
          .getByRole('button', { name: 'Open preview' })
          .click();
        dialog = page.getByRole('dialog', { name, exact: true });
        if (name === 'broken.docx') {
          await dialog
            .getByRole('button', { name: 'Convert Word to Markdown', exact: true })
            .click();
          await expect(dialog.getByRole('alert')).toContainText('invalid DOCX ZIP');
        } else await expect(dialog.getByText(/This format is download-only/)).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Write', exact: true })).toHaveCount(0);
        await dialog.getByRole('button', { name: 'Close preview' }).click();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    } finally {
      await request.delete(`/api/chats/${chat.id}`);
      await rm(root, { recursive: true, force: true });
    }
  });

test('Word import works through the authenticated endpoint without CSP relaxation', async ({
  page,
  request,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-chat-word-import-endpoint-')),
    bytes = docxFixture();
  await writeFile(join(root, 'report.docx'), bytes);
  const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
  const title = `Endpoint Word import ${randomUUID()}`;
  await request.patch(`/api/chats/${chat.id}`, { data: { title } });
  const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
  const token = 'word-import-endpoint-fixture-'.padEnd(43, 'x');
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
        body: `data: ${JSON.stringify({ ...snapshot, messages: [{ role: 'toolResult', toolName: 'show_file', text: 'Shown', artifact: { version: 1, kind: 'file', title: 'Endpoint Word', path: 'report.docx', hash: hash(bytes) } }] })}\n\n`,
      }),
    );
    await page.goto(origin);
    await page.getByLabel('Installation token', { exact: true }).fill(token);
    await page.getByRole('button', { name: 'Sign in to server', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Message Pi', exact: true })).toBeVisible();
    await page.locator('.chat-select').filter({ hasText: title }).click();
    await page.getByRole('button', { name: 'Open preview' }).click();
    const dialog = page.getByRole('dialog', { name: 'Endpoint Word', exact: true });
    await dialog.getByRole('button', { name: 'Convert Word to Markdown', exact: true }).click();
    await expect(
      dialog.getByRole('heading', { name: 'Imported heading', exact: true }),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Close preview' }).click();
  } finally {
    await gateway.stop();
    await request.delete(`/api/chats/${chat.id}`);
    await rm(root, { recursive: true, force: true });
  }
});

test('Readers can convert and download Word text without writes; stalled imports cancel and recover', async ({
  page,
}) => {
  const bytes = docxFixture();
  let writes = 0,
    closed = 0;
  page.on('worker', (worker) => {
    if (worker.url().includes('word-import.worker'))
      worker.on('close', () => {
        closed++;
      });
  });
  await page.route('**/api/shared/sessions', (route) =>
    route.fulfill({
      json: {
        owner: { id: 'local', name: 'Local', publicKey: 'fixture' },
        owned: [],
        joined: [{ id: 'word-import-reader', title: 'Word import project', ownerId: 'owner' }],
      },
    }),
  );
  await page.route('**/api/shared/joined/word-import-reader/rpc', (route) => {
    const { operation } = route.request().postDataJSON();
    if (operation === 'snapshot')
      return route.fulfill({
        json: {
          id: 'remote',
          title: 'Word import project',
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
                title: 'Reader Word',
                path: 'report.docx',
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
    .getByRole('button', { name: /^Word import project/ })
    .click();
  await page.getByRole('button', { name: 'Open preview' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reader Word', exact: true });
  await page.clock.install();
  await page.context().route('**/word-import.worker*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: '/* Deliberately stalled test worker. */',
    }),
  );
  let starting = page.waitForEvent('worker');
  await dialog.getByRole('button', { name: 'Convert Word to Markdown', exact: true }).click();
  await starting;
  await dialog.getByRole('button', { name: 'Close preview' }).click();
  await expect.poll(() => closed).toBe(1);
  await page.getByRole('button', { name: 'Open preview' }).click();
  starting = page.waitForEvent('worker');
  await dialog.getByRole('button', { name: 'Convert Word to Markdown', exact: true }).click();
  await starting;
  await page.clock.fastForward(16000);
  await expect(dialog.getByRole('alert')).toContainText('Word import timed out');
  await expect.poll(() => closed).toBe(2);
  await page.context().unroute('**/word-import.worker*');
  await dialog.getByRole('button', { name: 'Convert Word to Markdown', exact: true }).click();
  await expect(
    dialog.getByRole('heading', { name: 'Imported heading', exact: true }),
  ).toBeVisible();
  await expect.poll(() => closed).toBe(3);
  await expect(dialog.getByRole('button', { name: 'Save as file', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Write', exact: true }).click();
  await expect(
    dialog.getByRole('textbox', { name: 'Document content', exact: true }),
  ).toHaveAttribute('readonly', '');
  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download draft', exact: true }).click();
  expect(await readFile((await (await downloading).path())!, 'utf8')).toContain(
    '# Imported heading',
  );
  expect(writes).toBe(0);
  await dialog.getByRole('button', { name: 'Close preview' }).click();
});
