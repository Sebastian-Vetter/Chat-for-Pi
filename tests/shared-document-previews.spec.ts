import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pdfFixture } from '../server/pdf-fixture';
import { docxFixture } from '../server/word-import-fixture';
const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

for (const width of [1280, 390])
  for (const role of ['reader', 'writer'] as const)
    test(`Shared Files PDF and Word workflows preserve ${role} access at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const pdf = pdfFixture(),
        word = docxFixture();
      const files = new Map<string, Uint8Array>([
        ['report.pdf', pdf],
        ['report.docx', word],
        ['legacy.doc', new TextEncoder().encode('not a text document')],
        ['invalid.pdf', new TextEncoder().encode('not PDF')],
      ]);
      const writes: { path: string; hash: string | null }[] = [],
        removes: { path: string; hash: string }[] = [];
      let currentRole: 'reader' | 'writer' = role;
      await page.route('**/api/shared/sessions', (route) =>
        route.fulfill({
          json: {
            owner: { id: 'local', name: 'Local', publicKey: 'fixture' },
            owned: [],
            joined: [{ id: 'document-files', title: 'Document files', ownerId: 'owner' }],
          },
        }),
      );
      await page.route('**/api/shared/joined/document-files/rpc', (route) => {
        const { operation, data } = route.request().postDataJSON();
        if (operation === 'snapshot')
          return route.fulfill({
            json: {
              id: 'remote',
              title: 'Document files',
              owner: { id: 'owner', name: 'Alice' },
              role: currentRole,
              messages: [],
              queue: [],
              queuePaused: false,
              busy: false,
            },
          });
        if (operation === 'list')
          return route.fulfill({
            json: [...files].map(([name, data]) => ({ name, directory: false, size: data.length })),
          });
        if (operation === 'read') {
          const bytes = files.get(data.path);
          return bytes
            ? route.fulfill({
                json: { data: Buffer.from(bytes).toString('base64'), hash: hash(bytes) },
              })
            : route.fulfill({ status: 404, json: { error: 'File not found' } });
        }
        if (operation === 'write') {
          writes.push({ path: data.path, hash: data.hash });
          if (currentRole !== 'writer')
            return route.fulfill({ status: 403, json: { error: 'Read-only participant' } });
          const previous = files.get(data.path);
          if (data.hash !== (previous ? hash(previous) : null))
            return route.fulfill({
              status: 409,
              json: { error: 'File changed; reload before replacing it' },
            });
          const bytes = Buffer.from(data.data, 'base64');
          files.set(data.path, bytes);
          return route.fulfill({ json: { hash: hash(bytes) } });
        }
        if (operation === 'remove') {
          removes.push(data);
          return route.fulfill({ json: {} });
        }
        return route.fulfill({ json: [] });
      });
      await page.goto('/');
      if (width < 700)
        await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      await page.getByRole('tab', { name: 'Shared', exact: true }).click();
      await page
        .locator('.shared-session-list')
        .getByRole('button', { name: /^Document files/ })
        .click();
      if (width < 700)
        await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      await page.getByRole('button', { name: 'Files +', exact: true }).click();
      const list = page.locator('.shared-file-list');
      await list.getByRole('button', { name: 'report.pdf', exact: true }).click();
      let dialog = page.getByRole('dialog', { name: 'Shared file report.pdf', exact: true });
      await expect(dialog.getByRole('status')).toHaveText('Page 1 of 2');
      await dialog.getByRole('button', { name: 'Next page', exact: true }).click();
      await expect(dialog.getByRole('status')).toHaveText('Page 2 of 2');
      await dialog.getByText('Page text', { exact: true }).click();
      await expect(dialog.locator('.pdf-text pre')).toContainText('PDF page 2');
      await expect(dialog.getByRole('button', { name: 'Save file', exact: true })).toHaveCount(0);
      let downloading = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Download', exact: true }).click();
      expect(await readFile((await (await downloading).path())!)).toEqual(Buffer.from(pdf));
      await dialog.getByRole('button', { name: 'Close shared file', exact: true }).click();
      await list.getByRole('button', { name: 'report.docx', exact: true }).click();
      dialog = page.getByRole('dialog', { name: 'Shared file report.docx', exact: true });
      await dialog.getByRole('button', { name: 'Convert Word to Markdown', exact: true }).click();
      await expect(
        dialog.getByRole('heading', { name: 'Imported heading', exact: true }),
      ).toBeVisible();
      expect(writes).toEqual([]);
      downloading = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Download', exact: true }).click();
      expect(await readFile((await (await downloading).path())!)).toEqual(Buffer.from(word));
      if (role === 'reader') {
        await expect(dialog.getByRole('button', { name: 'Save as file', exact: true })).toHaveCount(
          0,
        );
        await expect(dialog.getByRole('button', { name: 'Delete file', exact: true })).toHaveCount(
          0,
        );
        await dialog.getByRole('button', { name: 'Write', exact: true }).click();
        await expect(
          dialog.getByRole('textbox', { name: 'Document content', exact: true }),
        ).toHaveAttribute('readonly', '');
      } else {
        await expect(dialog.getByLabel('New file path', { exact: true })).toHaveValue('report.md');
        await dialog.getByRole('button', { name: 'Write', exact: true }).click();
        const input = dialog.getByRole('textbox', { name: 'Document content', exact: true });
        await input.fill('# Reviewed shared import');
        await expect(
          dialog.getByRole('button', { name: 'Delete file', exact: true }),
        ).toBeDisabled();
        await dialog.getByRole('button', { name: 'Save as file', exact: true }).click();
        await expect(dialog.getByRole('status')).toHaveText('Saved');
        expect(writes).toEqual([{ path: 'report.md', hash: null }]);
        expect(new TextDecoder().decode(files.get('report.md'))).toBe('# Reviewed shared import');
        expect(files.get('report.docx')).toEqual(word);
        downloading = page.waitForEvent('download');
        await dialog.getByRole('button', { name: 'Download', exact: true }).click();
        expect(await readFile((await (await downloading).path())!)).toEqual(Buffer.from(word));
        // Revocation preserves the loaded copy and takes away mutation controls.
        currentRole = 'reader';
        await expect(dialog.getByRole('button', { name: 'Save file', exact: true })).toHaveCount(0);
        await expect(input).toHaveValue('# Reviewed shared import');
        await expect(input).toHaveAttribute('readonly', '');
        await expect(dialog.getByRole('button', { name: 'Delete file', exact: true })).toHaveCount(
          0,
        );
      }
      await dialog.getByRole('button', { name: 'Close shared file', exact: true }).click();
      for (const name of ['legacy.doc', 'invalid.pdf']) {
        await list.getByRole('button', { name, exact: true }).click();
        dialog = page.getByRole('dialog', { name: `Shared file ${name}`, exact: true });
        await expect(dialog.getByText(/Binary or large file/)).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Write', exact: true })).toHaveCount(0);
        await dialog.getByRole('button', { name: 'Close shared file', exact: true }).click();
      }
      expect(removes).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });
