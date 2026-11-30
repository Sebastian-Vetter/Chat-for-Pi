import { test, expect } from '@playwright/test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

for (const width of [1280, 390])
  test(`workspace Files sits below AGENTS.md and refreshes upload/edit/delete without polling at ${width}px`, async ({
    page,
    request,
  }) => {
    const root = await mkdtemp(join(tmpdir(), 'pi-chat-file-manager-'));
    await writeFile(join(root, 'AGENTS.md'), 'Use this workspace.');
    await writeFile(join(root, 'notes.txt'), 'Initial notes');
    const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
    const title = `File manager ${randomUUID()}`;
    await request.patch(`/api/chats/${chat.id}`, { data: { title } });
    try {
      await page.setViewportSize({ width, height: 900 });
      await page.clock.install();
      await page.goto('/');
      if (width < 700)
        await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      await page.locator('.chat-select').filter({ hasText: title }).click();
      if (width < 700)
        await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      const manager = page.getByRole('region', { name: 'Workspace files', exact: true });
      await manager.locator('.shared-files-toggle').click();
      await expect(manager.getByRole('button', { name: 'notes.txt', exact: true })).toBeVisible();
      await page.clock.pauseAt(new Date());
      await manager.getByLabel('Upload workspace file', { exact: true }).setInputFiles({
        name: 'received.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Uploaded content'),
      });
      await expect(
        manager.getByRole('button', { name: 'received.txt', exact: true }),
      ).toBeVisible();
      expect(await readFile(join(root, 'received.txt'), 'utf8')).toBe('Uploaded content');
      await manager.getByRole('button', { name: 'received.txt', exact: true }).click();
      await page
        .getByRole('textbox', { name: 'Workspace file content', exact: true })
        .fill('Edited content');
      await page.getByRole('button', { name: 'Save file', exact: true }).click();
      await expect(page.getByText('Saved', { exact: true })).toBeVisible();
      expect(await readFile(join(root, 'received.txt'), 'utf8')).toBe('Edited content');
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: 'Delete file', exact: true }).click();
      await expect(manager.getByRole('button', { name: 'received.txt', exact: true })).toHaveCount(
        0,
      );
      expect(await readFile(join(root, 'AGENTS.md'), 'utf8')).toBe('Use this workspace.');
      const invalid = await request.post(`/api/chats/${chat.id}/files`, {
        data: { operation: 'list', path: '..' },
      });
      expect(invalid.status()).toBe(400);
      const invalidDelete = await request.post(`/api/chats/${chat.id}/files`, {
        data: { operation: 'remove', path: 'notes.txt', hash: null },
      });
      expect(invalidDelete.status()).toBe(400);
      expect(await readFile(join(root, 'notes.txt'), 'utf8')).toBe('Initial notes');
    } finally {
      await request.delete(`/api/chats/${chat.id}`, { data: {} });
      await rm(root, { recursive: true, force: true });
    }
  });
