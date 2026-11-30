import { test, expect } from '@playwright/test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');

test('typing during save or a delayed reload never overwrites the newer local text', async ({
  page,
  request,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-chat-editor-race-'));
  const original = 'Original';
  await writeFile(join(root, 'notes.md'), original);
  const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
  const title = `Editor race ${randomUUID()}`;
  await request.patch(`/api/chats/${chat.id}`, { data: { title } });
  const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
  await page.route(`**/api/chats/${chat.id}/events`, (route) =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: `data: ${JSON.stringify({ ...snapshot, messages: [{ role: 'toolResult', toolName: 'show_file', text: 'Displayed', artifact: { version: 1, kind: 'file', title: 'Race notes', path: 'notes.md', hash: hash(original) } }] })}\n\n`,
    }),
  );
  let hold: 'write' | 'read' | undefined;
  let entered = () => {},
    release = () => {};
  let gate = Promise.resolve();
  const arm = (operation: 'write' | 'read') => {
    hold = operation;
    gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return new Promise<void>((resolve) => {
      entered = resolve;
    });
  };
  await page.route(`**/api/chats/${chat.id}/files`, async (route) => {
    if (route.request().postDataJSON().operation !== hold) return route.continue();
    hold = undefined;
    const response = await route.fetch();
    entered();
    await gate;
    await route.fulfill({ response });
  });
  try {
    await page.goto('/');
    await page.locator('.chat-select').filter({ hasText: title }).click();
    await page.getByRole('button', { name: 'Open preview' }).click();
    const dialog = page.getByRole('dialog', { name: 'Race notes', exact: true });
    await dialog.getByRole('button', { name: 'Write', exact: true }).click();
    const input = dialog.getByRole('textbox', { name: 'Document content' });
    await input.fill('Submitted text');
    const saving = arm('write');
    await dialog.getByRole('button', { name: 'Save file', exact: true }).click();
    await saving;
    await input.fill('Typed during save');
    release();
    await expect(dialog.getByRole('status')).toHaveText('Unsaved changes');
    await expect(dialog.getByRole('button', { name: 'Save file', exact: true })).toBeEnabled();
    await expect(input).toHaveValue('Typed during save');
    expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe('Submitted text');
    await dialog.getByRole('button', { name: 'Save file', exact: true }).click();
    await expect(dialog.getByRole('status')).toHaveText('Saved');
    // Suppress background polling so the held read belongs specifically to Load current file.
    await page.evaluate(() =>
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }),
    );
    await writeFile(join(root, 'notes.md'), 'External update');
    const loading = arm('read');
    await dialog.getByRole('button', { name: 'Load current file' }).click();
    await loading;
    await input.fill('Typed during reload');
    release();
    await expect(dialog.getByRole('alert')).toContainText('Text changed while loading');
    await expect(input).toHaveValue('Typed during reload');
    page.once('dialog', (value) => value.accept());
    await dialog.getByRole('button', { name: 'Close preview' }).click();
  } finally {
    release();
    await request.delete(`/api/chats/${chat.id}`);
    await rm(root, { recursive: true, force: true });
  }
});

for (const width of [1280, 390])
  test(`document editing, draft recovery, AI conflicts and save-as work at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const root = await mkdtemp(join(tmpdir(), 'pi-chat-editor-browser-'));
    const original = '# Original\n\nHello';
    await writeFile(join(root, 'notes.md'), original);
    const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
    const title = `Document fixture ${randomUUID()}`;
    await request.patch(`/api/chats/${chat.id}`, { data: { title } });
    const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
    await page.route(`**/api/chats/${chat.id}/events`, (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({
          ...snapshot,
          messages: [
            {
              role: 'toolResult',
              toolName: 'show_file',
              text: 'Displayed',
              artifact: {
                version: 1,
                kind: 'file',
                title: 'Notes',
                path: 'notes.md',
                hash: hash(original),
              },
            },
            {
              role: 'toolResult',
              toolName: 'show_content',
              text: 'Displayed',
              artifact: {
                version: 1,
                kind: 'markdown',
                title: 'New report',
                content: '# Report\n\nA useful start.',
              },
            },
            {
              role: 'toolResult',
              toolName: 'show_content',
              text: 'Displayed',
              artifact: { version: 1, kind: 'code', title: 'NUL sample', content: 'a\0b' },
            },
          ],
        })}\n\n`,
      }),
    );
    try {
      await page.goto('/');
      if (width < 700)
        await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      await page.locator('.chat-select').filter({ hasText: title }).click();
      const card = page.getByRole('article', { name: 'Artifact: Notes', exact: true });
      await card.getByRole('button', { name: 'Open preview' }).click();
      let dialog = page.getByRole('dialog', { name: 'Notes', exact: true });
      await expect(dialog.getByRole('heading', { name: 'Original', exact: true })).toBeVisible();
      await dialog.getByRole('button', { name: 'Write', exact: true }).click();
      let input = dialog.getByRole('textbox', { name: 'Document content', exact: true });
      await input.fill('Hello');
      await input.evaluate((element) => {
        const area = element as HTMLTextAreaElement;
        area.setSelectionRange(0, area.value.length);
      });
      await input.press('Control+b');
      await expect(input).toHaveValue('**Hello**');
      await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(dialog.locator('.document-preview strong')).toHaveText('Hello');
      await dialog.getByRole('button', { name: 'Save file', exact: true }).click();
      await expect(dialog.getByRole('status')).toHaveText('Saved');
      expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe('**Hello**');
      await dialog.getByRole('button', { name: 'Write', exact: true }).click();
      await input.fill('# My unsaved draft');
      page.once('dialog', (value) => value.dismiss());
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      await expect(dialog).toBeVisible();
      page.once('dialog', (value) => value.accept());
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      await expect(dialog).toHaveCount(0);
      await card.getByRole('button', { name: 'Open preview' }).click();
      dialog = page.getByRole('dialog', { name: 'Notes', exact: true });
      await dialog.getByRole('button', { name: 'Restore draft' }).click();
      await dialog.getByRole('button', { name: 'Write', exact: true }).click();
      input = dialog.getByRole('textbox', { name: 'Document content', exact: true });
      await expect(input).toHaveValue('# My unsaved draft');
      await writeFile(join(root, 'notes.md'), '# AI changed this file');
      await dialog.getByRole('button', { name: 'Check for changes' }).click();
      await expect(dialog.getByRole('alert')).toContainText('file changed outside');
      await expect(input).toHaveValue('# My unsaved draft');
      await expect(dialog.getByRole('button', { name: 'Save file', exact: true })).toBeDisabled();
      await dialog.getByText('Compare with current file', { exact: true }).click();
      await expect(dialog.locator('.document-compare')).toContainText('# AI changed this file');
      const downloading = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Download draft' }).click();
      expect((await downloading).suggestedFilename()).toBe('notes.md.draft.txt');
      page.once('dialog', (value) => value.dismiss());
      await dialog.getByRole('button', { name: 'Load current file' }).click();
      await expect(input).toHaveValue('# My unsaved draft');
      page.once('dialog', (value) => value.accept());
      await dialog.getByRole('button', { name: 'Load current file' }).click();
      await expect(input).toHaveValue('# AI changed this file');
      await expect(dialog.getByRole('button', { name: 'Save file', exact: true })).toBeDisabled();
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      await page
        .getByRole('article', { name: 'Artifact: New report', exact: true })
        .getByRole('button', { name: 'Open preview' })
        .click();
      dialog = page.getByRole('dialog', { name: 'New report', exact: true });
      await dialog.getByRole('textbox', { name: 'New file path' }).fill('documents/report.md');
      await dialog.getByRole('button', { name: 'Save as file', exact: true }).click();
      await expect(dialog.getByRole('status')).toHaveText('Saved');
      expect(await readFile(join(root, 'documents/report.md'), 'utf8')).toBe(
        '# Report\n\nA useful start.',
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await dialog.getByRole('button', { name: 'Close preview' }).click();
      await page
        .getByRole('article', { name: 'Artifact: NUL sample', exact: true })
        .getByRole('button', { name: 'Open preview' })
        .click();
      dialog = page.getByRole('dialog', { name: 'NUL sample', exact: true });
      await expect(dialog.locator('code')).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Save as file', exact: true })).toHaveCount(
        0,
      );
      await dialog.getByRole('button', { name: 'Close preview' }).click();
    } finally {
      await request.delete(`/api/chats/${chat.id}`);
      await rm(root, { recursive: true, force: true });
    }
  });

test('joined document cards honor Reader/Writer changes without losing a local draft', async ({
  page,
}) => {
  let role = 'reader';
  const content = '# Shared document';
  let writes = 0;
  await page.route('**/api/shared/sessions', (route) =>
    route.fulfill({
      json: {
        owner: { id: 'local', name: 'Local', publicKey: 'fixture' },
        owned: [],
        joined: [{ id: 'doc-joined', title: 'Document project', ownerId: 'owner' }],
      },
    }),
  );
  await page.route('**/api/shared/joined/doc-joined/rpc', (route) => {
    const { operation } = route.request().postDataJSON();
    if (operation === 'snapshot')
      return route.fulfill({
        json: {
          id: 'remote',
          title: 'Document project',
          owner: { id: 'owner', name: 'Alice' },
          role,
          messages: [
            {
              role: 'toolResult',
              toolName: 'show_file',
              text: 'Displayed',
              artifact: {
                version: 1,
                kind: 'file',
                title: 'Shared notes',
                path: 'notes.md',
                hash: hash(content),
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
        json: { data: Buffer.from(content).toString('base64'), hash: hash(content) },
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
    .getByRole('button', { name: /^Document project/ })
    .click();
  await page.getByRole('button', { name: 'Open preview' }).click();
  const dialog = page.getByRole('dialog', { name: 'Shared notes', exact: true });
  await dialog.getByRole('button', { name: 'Write', exact: true }).click();
  const input = dialog.getByRole('textbox', { name: 'Document content', exact: true });
  await expect(input).toHaveAttribute('readonly', '');
  await expect(dialog.getByRole('button', { name: 'Save file', exact: true })).toHaveCount(0);
  role = 'writer';
  await expect(input).not.toHaveAttribute('readonly', '');
  await input.fill('Local writer draft');
  role = 'reader';
  await expect(input).toHaveAttribute('readonly', '');
  await expect(input).toHaveValue('Local writer draft');
  await expect(dialog.getByRole('button', { name: 'Save file', exact: true })).toHaveCount(0);
  await input.press('Control+s');
  expect(writes).toBe(0);
  page.once('dialog', (value) => value.accept());
  await dialog.getByRole('button', { name: 'Close preview' }).click();
});
