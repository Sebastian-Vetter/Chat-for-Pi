import { test, expect, type Page } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
async function drop(page: Page, selector: string, files: { name: string; text: string }[]) {
  const transfer = await page.evaluateHandle((items) => {
    const data = new DataTransfer();
    for (const file of items) data.items.add(new File([file.text], file.name));
    return data;
  }, files);
  await page.locator(selector).dispatchEvent('dragenter', { dataTransfer: transfer });
  await page.locator(selector).dispatchEvent('dragover', { dataTransfer: transfer });
  await page.locator(selector).dispatchEvent('drop', { dataTransfer: transfer });
  await transfer.dispose();
}
for (const width of [1280, 390])
  test(`dropped files wait for Send, survive failed prompts and preserve newer typing at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const root = await mkdtemp(join(tmpdir(), 'pi-chat-prompt-files-'));
    const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
    const title = `Attachments ${randomUUID()}`;
    await request.patch(`/api/chats/${chat.id}`, { data: { title } });
    const uploads: string[] = [],
      texts: string[] = [];
    let releaseUpload = () => {},
      uploadStarted = () => {},
      releaseMessage = () => {},
      messageStarted = () => {};
    const uploading = new Promise<void>((resolve) => {
        uploadStarted = resolve;
      }),
      uploadGate = new Promise<void>((resolve) => {
        releaseUpload = resolve;
      });
    const messaging = new Promise<void>((resolve) => {
        messageStarted = resolve;
      }),
      messageGate = new Promise<void>((resolve) => {
        releaseMessage = resolve;
      });
    await page.route(`**/api/chats/${chat.id}/files`, async (route) => {
      const body = route.request().postDataJSON();
      if (body.operation !== 'upload') return route.continue();
      uploads.push(body.path);
      const response = await route.fetch();
      if (uploads.length === 1) {
        uploadStarted();
        await uploadGate;
      }
      await route.fulfill({ response });
    });
    await page.route(`**/api/chats/${chat.id}/messages`, async (route) => {
      texts.push(route.request().postDataJSON().text);
      if (texts.length === 1)
        return route.fulfill({
          status: 409,
          json: { error: 'Queue changed; your prompt was not accepted' },
        });
      messageStarted();
      await messageGate;
      return route.fulfill({ status: 202, json: { ok: true } });
    });
    try {
      await page.goto('/');
      if (width < 700)
        await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      await page.locator('.chat-select').filter({ hasText: title }).click();
      const input = page.getByRole('textbox', { name: 'Message Pi', exact: true });
      await input.fill('Summarize my files');
      await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeEnabled();
      await drop(page, '.composer', [
        { name: 'notes.md', text: '# Source\nHello' },
        { name: 'remove.txt', text: 'Not sent' },
      ]);
      const attachments = page.getByRole('region', { name: 'Prompt attachments', exact: true });
      await expect(attachments.getByRole('listitem')).toHaveCount(2);
      expect(uploads).toEqual([]);
      expect(texts).toEqual([]);
      await attachments
        .getByRole('button', { name: 'Remove attachment remove.txt', exact: true })
        .click();
      await page
        .getByLabel('Choose prompt attachments', { exact: true })
        .setInputFiles({ name: 'data.csv', mimeType: 'text/csv', buffer: Buffer.from('A,B\n1,2') });
      await expect(attachments.getByRole('listitem')).toHaveCount(2);
      expect(uploads).toEqual([]);
      await page.screenshot({ path: test.info().outputPath('prompt-attachments.png') });
      await page.getByRole('button', { name: 'Send message', exact: true }).click();
      await uploading;
      await input.fill('Typed during upload');
      releaseUpload();
      await expect(page.getByRole('alert')).toContainText('Queue changed');
      expect(uploads.length).toBe(2);
      expect(texts[0]).toContain('Summarize my files');
      await expect(input).toHaveValue('Typed during upload');
      for (const path of uploads) expect(texts[0]).toContain(JSON.stringify(path));
      expect(await readFile(join(root, uploads[0]), 'utf8')).toBe('# Source\nHello');
      expect(await readFile(join(root, uploads[1]), 'utf8')).toBe('A,B\n1,2');
      await expect(attachments.getByText('Uploaded', { exact: true })).toHaveCount(2);
      await page.getByRole('button', { name: 'Send message', exact: true }).click();
      await messaging;
      await input.fill('Newer unsent prompt');
      releaseMessage();
      await expect(attachments).toHaveCount(0);
      await expect(input).toHaveValue('Newer unsent prompt');
      expect(uploads.length).toBe(2);
      expect(texts[1]).toContain('Typed during upload');
      if (width < 700)
        await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      const manager = page.getByRole('region', { name: 'Workspace files', exact: true });
      const instructions = await page
        .getByRole('region', { name: 'Conversation instructions', exact: true })
        .boundingBox();
      const managerBox = await manager.boundingBox();
      expect(managerBox!.y).toBeGreaterThanOrEqual(instructions!.y + instructions!.height - 1);
      await manager.locator('.shared-files-toggle').click();
      await manager.getByRole('button', { name: 'uploads', exact: true }).click();
      await manager.getByRole('button', { name: uploads[0].split('/')[1], exact: true }).click();
      await manager
        .getByRole('button', { name: uploads[0].split('/').at(-1)!, exact: true })
        .click();
      await expect(
        page.getByRole('textbox', { name: 'Workspace file content', exact: true }),
      ).toHaveValue('# Source\nHello');
      await page.getByRole('button', { name: 'Close workspace file', exact: true }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    } finally {
      releaseUpload();
      releaseMessage();
      await request.delete(`/api/chats/${chat.id}`, { data: {} });
      await rm(root, { recursive: true, force: true });
    }
  });

test('ambiguous attachment uploads never retry automatically or submit a prompt', async ({
  page,
  request,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-chat-prompt-file-failure-'));
  const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
  const title = `Upload failure ${randomUUID()}`;
  await request.patch(`/api/chats/${chat.id}`, { data: { title } });
  let uploads = 0,
    prompts = 0;
  await page.route(`**/api/chats/${chat.id}/files`, (route) => {
    if (route.request().postDataJSON().operation === 'upload') {
      uploads++;
      return route.abort();
    }
    return route.continue();
  });
  await page.route(`**/api/chats/${chat.id}/messages`, (route) => {
    prompts++;
    return route.fulfill({ json: {} });
  });
  try {
    await page.goto('/');
    await page.locator('.chat-select').filter({ hasText: title }).click();
    await expect(page.getByRole('button', { name: 'Upload file', exact: true })).toBeEnabled();
    await drop(page, '.composer', [{ name: 'file.txt', text: 'Data' }]);
    await page.getByRole('textbox', { name: 'Message Pi', exact: true }).fill('Read the file');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(
      page.getByRole('region', { name: 'Prompt attachments', exact: true }),
    ).toContainText('Check upload');
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('No automatic upload retry');
    expect(uploads).toBe(1);
    expect(prompts).toBe(0);
    await page.getByRole('button', { name: 'Remove attachment file.txt', exact: true }).click();
  } finally {
    await request.delete(`/api/chats/${chat.id}`, { data: {} });
    await rm(root, { recursive: true, force: true });
  }
});

test('shared Writers send file paths after scoped uploads; Readers cannot attach', async ({
  page,
}) => {
  let role: 'reader' | 'writer' = 'writer';
  const uploads: { path: string; data: string; hash: null }[] = [],
    texts: string[] = [];
  await page.route('**/api/shared/sessions', (route) =>
    route.fulfill({
      json: {
        owner: { id: 'local', name: 'Local', publicKey: 'fixture' },
        owned: [],
        joined: [{ id: 'prompt-files', title: 'Attachment project', ownerId: 'owner' }],
      },
    }),
  );
  await page.route('**/api/shared/joined/prompt-files/rpc', (route) => {
    const body = route.request().postDataJSON();
    if (body.operation === 'snapshot')
      return route.fulfill({
        json: {
          id: 'remote',
          title: 'Attachment project',
          owner: { id: 'owner', name: 'Alice' },
          role,
          messages: [],
          queue: [],
          queuePaused: false,
          queuesEnabled: true,
          busy: false,
        },
      });
    if (body.operation === 'write') {
      uploads.push(body.data);
      return route.fulfill({ json: { hash: '0'.repeat(64) } });
    }
    if (body.operation === 'message') {
      texts.push(body.data.text);
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Shared', exact: true }).click();
  await page
    .locator('.shared-session-list')
    .getByRole('button', { name: /^Attachment project/ })
    .click();
  await drop(page, '.shared-remote-composer', [{ name: 'shared.txt', text: 'Shared input' }]);
  expect(uploads.length).toBe(0);
  await page
    .getByRole('textbox', { name: 'Message shared session', exact: true })
    .fill('Read my shared file');
  await page.getByRole('button', { name: 'Send to shared session', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Prompt attachments', exact: true })).toHaveCount(
    0,
  );
  expect(uploads.length).toBe(1);
  expect(uploads[0].hash).toBe(null);
  expect(Buffer.from(uploads[0].data, 'base64').toString()).toBe('Shared input');
  expect(texts[0]).toContain(JSON.stringify(uploads[0].path));
  role = 'reader';
  await expect(
    page.getByRole('textbox', { name: 'Message shared session', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Attach files to prompt', exact: true }),
  ).toHaveCount(0);
});

test('new-chat attachments migrate to the created conversation and upload before its first prompt', async ({
  page,
  request,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-chat-prompt-files-new-'));
  let id: string | undefined,
    submitted = '';
  await page.route('**/api/chats/*/messages', (route) => {
    submitted = route.request().postDataJSON().text;
    return route.fulfill({ status: 202, json: { ok: true } });
  });
  try {
    await page.goto('/');
    await page
      .getByRole('button', { name: /New chat/ })
      .first()
      .click();
    await page.locator('.workspace-button').click();
    await page.getByLabel('Working directory', { exact: true }).fill(root);
    await page.getByRole('button', { name: 'Use workspace', exact: true }).click();
    await drop(page, '.composer', [{ name: 'new.txt', text: 'First attached content' }]);
    const input = page.getByRole('textbox', { name: 'Message Pi', exact: true });
    await input.fill('Read the attachment');
    const creating = page.waitForResponse(
      (response) => response.url().endsWith('/api/chats') && response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    id = (await (await creating).json()).id;
    await expect(page.getByRole('region', { name: 'Prompt attachments', exact: true })).toHaveCount(
      0,
    );
    await expect(input).toHaveValue('');
    expect(submitted).toContain('Read the attachment');
    const path = JSON.parse(submitted.split('\n').at(-1)!);
    expect(await readFile(join(root, path), 'utf8')).toBe('First attached content');
  } finally {
    if (id) await request.delete(`/api/chats/${id}`, { data: {} });
    await rm(root, { recursive: true, force: true });
  }
});

test('shared revocation during a batch prevents later uploads and prompt submission', async ({
  page,
}) => {
  let role = 'writer',
    writes = 0,
    prompts = 0;
  await page.route('**/api/shared/sessions', (route) =>
    route.fulfill({
      json: {
        owner: { id: 'local', name: 'Local', publicKey: 'fixture' },
        owned: [],
        joined: [{ id: 'revoke-files', title: 'Revoke attachment project', ownerId: 'owner' }],
      },
    }),
  );
  await page.route('**/api/shared/joined/revoke-files/rpc', (route) => {
    const body = route.request().postDataJSON();
    if (body.operation === 'snapshot')
      return route.fulfill({
        json: {
          id: 'remote',
          title: 'Revoke attachment project',
          owner: { id: 'owner', name: 'Alice' },
          role,
          messages: [],
          queue: [],
          queuePaused: false,
          queuesEnabled: true,
          busy: false,
        },
      });
    if (body.operation === 'write') {
      writes++;
      if (writes === 1) {
        role = 'reader';
        return route.fulfill({ json: { hash: '0'.repeat(64) } });
      }
      return route.fulfill({ status: 403, json: { error: 'Read-only participant' } });
    }
    if (body.operation === 'message') {
      prompts++;
      return route.fulfill({ status: 403, json: { error: 'Read-only participant' } });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Shared', exact: true }).click();
  await page
    .locator('.shared-session-list')
    .getByRole('button', { name: /^Revoke attachment project/ })
    .click();
  await drop(page, '.shared-remote-composer', [
    { name: 'first.txt', text: 'First' },
    { name: 'second.txt', text: 'Second' },
  ]);
  await page
    .getByRole('textbox', { name: 'Message shared session', exact: true })
    .fill('Use both files');
  await page.getByRole('button', { name: 'Send to shared session', exact: true }).click();
  const attachments = page.getByRole('region', { name: 'Prompt attachments', exact: true });
  await expect(attachments.getByText('Uploaded', { exact: true })).toHaveCount(1);
  await expect(attachments.getByText('Check upload', { exact: true })).toHaveCount(1);
  expect(writes).toBe(2);
  expect(prompts).toBe(0);
  await expect(
    page.getByRole('textbox', { name: 'Message shared session', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove attachment first.txt', exact: true }).click();
  await page.getByRole('button', { name: 'Remove attachment second.txt', exact: true }).click();
});
