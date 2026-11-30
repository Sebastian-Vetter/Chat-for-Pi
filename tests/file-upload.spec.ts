import { test, expect } from '@playwright/test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { docxFixture } from '../server/word-import-fixture';
import { EndpointGateway } from '../server/endpoint';

for (const width of [1280, 390])
  test(`workspace upload requires confirmation, preserves originals and previews Word at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const root = await mkdtemp(join(tmpdir(), 'pi-chat-file-upload-'));
    await writeFile(join(root, 'existing.docx'), 'Original must stay');
    const bytes = docxFixture();
    const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
    const title = `Upload ${randomUUID()}`;
    await request.patch(`/api/chats/${chat.id}`, { data: { title } });
    let uploads = 0,
      prompts = 0;
    await page.route(`**/api/chats/${chat.id}/files`, (route) => {
      if (route.request().postDataJSON().operation === 'upload') uploads++;
      return route.continue();
    });
    await page.route('**/api/chats/*/message', (route) => {
      prompts++;
      return route.abort();
    });
    try {
      await page.goto('/');
      if (width < 700)
        await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      await page.locator('.chat-select').filter({ hasText: title }).click();
      await page
        .getByRole('textbox', { name: 'Message Pi', exact: true })
        .fill('Keep this prompt draft');
      await page.getByRole('button', { name: 'Upload file', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Upload file to workspace', exact: true });
      await dialog.getByLabel('Choose upload file', { exact: true }).setInputFiles({
        name: 'existing.docx',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from(bytes),
      });
      expect(uploads).toBe(0);
      await expect(dialog.getByLabel('Upload destination path', { exact: true })).toHaveValue(
        'existing.docx',
      );
      await dialog.getByRole('button', { name: 'Upload to workspace', exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText(
        'File changed; reload before replacing it',
      );
      expect(await readFile(join(root, 'existing.docx'), 'utf8')).toBe('Original must stay');
      await dialog.getByLabel('Upload destination path', { exact: true }).fill('../escape.docx');
      await dialog.getByRole('button', { name: 'Upload to workspace', exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText('Invalid shared file path');
      await dialog
        .getByLabel('Upload destination path', { exact: true })
        .fill('documents/imported.docx');
      await dialog.getByRole('button', { name: 'Upload to workspace', exact: true }).click();
      await expect(dialog.getByRole('status')).toContainText('Uploaded: documents/imported.docx');
      expect(await readFile(join(root, 'documents/imported.docx'))).toEqual(Buffer.from(bytes));
      await dialog.getByRole('button', { name: 'Open preview', exact: true }).click();
      const preview = page.getByRole('dialog', { name: 'imported.docx', exact: true });
      await preview.getByRole('button', { name: 'Convert Word to Markdown', exact: true }).click();
      await expect(
        preview.getByRole('heading', { name: 'Imported heading', exact: true }),
      ).toBeVisible();
      await preview.getByRole('button', { name: 'Close preview', exact: true }).click();
      await dialog.getByRole('button', { name: 'Close upload', exact: true }).click();
      await expect(page.getByRole('textbox', { name: 'Message Pi', exact: true })).toHaveValue(
        'Keep this prompt draft',
      );
      expect(prompts).toBe(0);
      expect(uploads).toBe(3);
      await page.getByRole('button', { name: 'Upload file', exact: true }).click();
      await dialog.getByLabel('Choose upload file', { exact: true }).setInputFiles({
        name: 'large.bin',
        mimeType: 'application/octet-stream',
        buffer: Buffer.alloc(8 * 1024 * 1024 + 1),
      });
      await expect(dialog.getByRole('alert')).toContainText('Maximum file size is 8 MiB');
      await expect(
        dialog.getByRole('button', { name: 'Upload to workspace', exact: true }),
      ).toBeDisabled();
      await dialog.getByRole('button', { name: 'Close upload', exact: true }).click();
      expect(uploads).toBe(3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    } finally {
      await request.delete(`/api/chats/${chat.id}`);
      await rm(root, { recursive: true, force: true });
    }
  });

test('authenticated endpoint uploads binary files above the normal JSON limit without weakening CSP', async ({
  page,
  request,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-chat-upload-endpoint-'));
  const bytes = Buffer.alloc(2 * 1024 * 1024, 201);
  const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
  const title = `Endpoint upload ${randomUUID()}`;
  await request.patch(`/api/chats/${chat.id}`, { data: { title } });
  const token = 'upload-endpoint-fixture-'.padEnd(43, 'x');
  const gateway = new EndpointGateway({
    config: { origin: 'http://127.0.0.1:0', token, port: 0, enabled: true },
    upstream: 'http://127.0.0.1:13002',
  });
  try {
    await gateway.start();
    await page.goto(gateway.status().origin!);
    await page.getByLabel('Installation token', { exact: true }).fill(token);
    await page.getByRole('button', { name: 'Sign in to server', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Message Pi', exact: true })).toBeVisible();
    await page.locator('.chat-select').filter({ hasText: title }).click();
    await page.getByRole('button', { name: 'Upload file', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Upload file to workspace', exact: true });
    await dialog
      .getByLabel('Choose upload file', { exact: true })
      .setInputFiles({ name: 'binary.bin', mimeType: 'application/octet-stream', buffer: bytes });
    await dialog.getByRole('button', { name: 'Upload to workspace', exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText('Uploaded: binary.bin');
    expect(await readFile(join(root, 'binary.bin'))).toEqual(bytes);
    await dialog.getByRole('button', { name: 'Close upload', exact: true }).click();
  } finally {
    await gateway.stop();
    await request.delete(`/api/chats/${chat.id}`);
    await rm(root, { recursive: true, force: true });
  }
});

test('upload can start a new conversation without sending a provider prompt', async ({
  page,
  request,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-chat-upload-new-'));
  let id: string | undefined;
  try {
    await page.goto('/');
    await page
      .getByRole('button', { name: /New chat/ })
      .first()
      .click();
    await page.locator('.workspace-button').click();
    await page.getByLabel('Working directory', { exact: true }).fill(root);
    await page.getByRole('button', { name: 'Use workspace', exact: true }).click();
    await page.getByRole('textbox', { name: 'Message Pi', exact: true }).fill('Unsent prompt');
    const creating = page.waitForResponse(
      (response) => response.url().endsWith('/api/chats') && response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Upload file', exact: true }).click();
    id = (await (await creating).json()).id;
    const dialog = page.getByRole('dialog', { name: 'Upload file to workspace', exact: true });
    await expect(dialog).toBeVisible();
    await dialog
      .getByLabel('Choose upload file', { exact: true })
      .setInputFiles({ name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) });
    await dialog.getByRole('button', { name: 'Upload to workspace', exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText('Uploaded: empty.txt');
    await dialog.getByRole('button', { name: 'Close upload', exact: true }).click();
    expect(await readFile(join(root, 'empty.txt'), 'utf8')).toBe('');
    await expect(page.getByRole('textbox', { name: 'Message Pi', exact: true })).toHaveValue(
      'Unsent prompt',
    );
    const snapshot = await (await request.get(`/api/chats/${id}`)).json();
    expect(snapshot.messages).toEqual([]);
    expect(snapshot.busy).toBe(false);
  } finally {
    if (id) await request.delete(`/api/chats/${id}`);
    await rm(root, { recursive: true, force: true });
  }
});
