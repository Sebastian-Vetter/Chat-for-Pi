import { test, expect } from '@playwright/test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');

for (const width of [1280, 390])
  test(`document proposals require review, apply once and reject stale/racing writes at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const root = await mkdtemp(join(tmpdir(), 'pi-chat-proposal-browser-'));
    const before = '# Notes\n\nOld line\nUnchanged tail\n',
      after = '# Notes\n\n**Improved line**\nUnchanged tail\n';
    await writeFile(join(root, 'notes.md'), before);
    await writeFile(join(root, 'race.md'), before);
    const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
    const title = `Proposal fixture ${randomUUID()}`;
    await request.patch(`/api/chats/${chat.id}`, { data: { title } });
    const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
    let writes = 0;
    await page.route(`**/api/chats/${chat.id}/files`, async (route) => {
      const data = route.request().postDataJSON();
      if (data.operation === 'write') {
        writes++;
        if (data.path === 'race.md') await writeFile(join(root, 'race.md'), 'Changed during apply');
      }
      await route.continue();
    });
    await page.route(`**/api/chats/${chat.id}/events`, (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({
          ...snapshot,
          messages: [
            {
              role: 'toolResult',
              toolName: 'propose_document_edit',
              text: 'Proposed',
              artifact: {
                version: 1,
                kind: 'document-edit',
                title: 'Improve notes',
                path: 'notes.md',
                hash: hash(before),
                before,
                after,
              },
            },
            {
              role: 'toolResult',
              toolName: 'propose_document_edit',
              text: 'Proposed',
              artifact: {
                version: 1,
                kind: 'document-edit',
                title: 'Older suggestion',
                path: 'notes.md',
                hash: hash(before),
                before,
                after: 'Outdated replacement',
              },
            },
            {
              role: 'toolResult',
              toolName: 'propose_document_edit',
              text: 'Proposed',
              artifact: {
                version: 1,
                kind: 'document-edit',
                title: 'Racing suggestion',
                path: 'race.md',
                hash: hash(before),
                before,
                after,
              },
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
      const card = page.getByRole('article', { name: 'Artifact: Improve notes', exact: true });
      await card.getByRole('button', { name: 'Review changes' }).click();
      let dialog = page.getByRole('dialog', { name: 'Improve notes', exact: true });
      await expect(dialog.locator('.document-removed')).toHaveText('Old line\n');
      await expect(dialog.locator('.document-added')).toHaveText('**Improved line**\n');
      expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe(before);
      expect(writes).toBe(0);
      await dialog.getByRole('button', { name: 'Keep file unchanged' }).click();
      await expect(dialog).toHaveCount(0);
      await card.getByRole('button', { name: 'Review changes' }).click();
      await dialog.getByRole('button', { name: 'Apply proposal', exact: true }).click();
      await expect(dialog.getByRole('status')).toHaveText('Proposal applied');
      await expect(
        dialog.getByRole('button', { name: 'Apply proposal', exact: true }),
      ).toBeDisabled();
      expect(await readFile(join(root, 'notes.md'), 'utf8')).toBe(after);
      expect(writes).toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await dialog.getByRole('button', { name: 'Close proposal' }).click();
      await card.getByRole('button', { name: 'Review changes' }).click();
      await expect(
        dialog.getByRole('button', { name: 'Apply proposal', exact: true }),
      ).toBeDisabled();
      await dialog.getByRole('button', { name: 'Close proposal' }).click();
      await page
        .getByRole('article', { name: 'Artifact: Older suggestion', exact: true })
        .getByRole('button', { name: 'Review changes' })
        .click();
      dialog = page.getByRole('dialog', { name: 'Older suggestion', exact: true });
      await dialog.getByRole('button', { name: 'Apply proposal', exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText('File changed since this proposal');
      expect(writes).toBe(1);
      await dialog.getByRole('button', { name: 'Keep file unchanged' }).click();
      await page
        .getByRole('article', { name: 'Artifact: Racing suggestion', exact: true })
        .getByRole('button', { name: 'Review changes' })
        .click();
      dialog = page.getByRole('dialog', { name: 'Racing suggestion', exact: true });
      await dialog.getByRole('button', { name: 'Apply proposal', exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText('File changed');
      await expect(dialog.getByRole('status')).toHaveText('Not applied');
      expect(await readFile(join(root, 'race.md'), 'utf8')).toBe('Changed during apply');
      await dialog.getByRole('button', { name: 'Keep file unchanged' }).click();
    } finally {
      await request.delete(`/api/chats/${chat.id}`);
      await rm(root, { recursive: true, force: true });
    }
  });

test('shared Readers can review and a role revoked during apply cannot issue a write', async ({
  page,
}) => {
  let role = 'reader',
    writes = 0;
  let release!: () => void, entered!: () => void;
  const readStarted = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const before = 'Original',
    after = 'Proposed';
  await page.route('**/api/shared/sessions', (route) =>
    route.fulfill({
      json: {
        owner: { id: 'local', name: 'Local', publicKey: 'fixture' },
        owned: [],
        joined: [{ id: 'proposal-joined', title: 'Proposal project', ownerId: 'owner' }],
      },
    }),
  );
  await page.route('**/api/shared/joined/proposal-joined/rpc', async (route) => {
    const { operation } = route.request().postDataJSON();
    if (operation === 'snapshot')
      return route.fulfill({
        json: {
          id: 'remote',
          title: 'Proposal project',
          owner: { id: 'owner', name: 'Alice' },
          role,
          messages: [
            {
              role: 'toolResult',
              toolName: 'propose_document_edit',
              text: 'Proposed',
              artifact: {
                version: 1,
                kind: 'document-edit',
                title: 'Shared revision',
                path: 'notes.md',
                hash: hash(before),
                before,
                after,
              },
            },
          ],
          queue: [],
          queuePaused: false,
          busy: false,
        },
      });
    if (operation === 'read') {
      entered();
      await gate;
      return route.fulfill({
        json: { data: Buffer.from(before).toString('base64'), hash: hash(before) },
      });
    }
    if (operation === 'write') {
      writes++;
      return route.fulfill({ status: 403, json: { error: 'Read-only participant' } });
    }
    return route.fulfill({ json: [] });
  });
  try {
    await page.goto('/');
    await page.getByRole('tab', { name: 'Shared', exact: true }).click();
    await page
      .locator('.shared-session-list')
      .getByRole('button', { name: /^Proposal project/ })
      .click();
    await page.getByRole('button', { name: 'Review changes' }).click();
    const dialog = page.getByRole('dialog', { name: 'Shared revision', exact: true });
    await expect(dialog.getByRole('button', { name: 'Apply proposal', exact: true })).toHaveCount(
      0,
    );
    role = 'writer';
    await expect(dialog.getByRole('button', { name: 'Apply proposal', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Apply proposal', exact: true }).click();
    await readStarted;
    role = 'reader';
    await expect(
      dialog.getByText(
        'Read-only. Only the owner or a current shared Writer can apply this proposal.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Applying…', exact: true })).toHaveCount(0);
    release();
    await expect(dialog.getByRole('alert')).toContainText('Write access changed');
    expect(writes).toBe(0);
    await dialog.getByRole('button', { name: 'Keep file unchanged' }).click();
  } finally {
    release();
  }
});
