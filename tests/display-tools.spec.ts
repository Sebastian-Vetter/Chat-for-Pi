import { test, expect } from '@playwright/test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

for (const width of [1280, 390]) {
  test(`AI artifact cards open safe previews and preserve file version checks at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    const root = await mkdtemp(join(tmpdir(), 'pi-chat-display-browser-'));
    const text = '# Workspace document\n\n**Formatted** content';
    await writeFile(join(root, 'document.md'), text);
    const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
    const title = `Display fixture ${randomUUID()}`;
    await request.patch(`/api/chats/${chat.id}`, { data: { title } });
    let external = 0;
    await page.route('https://display-external.invalid/**', (route) => {
      external++;
      return route.abort();
    });
    const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jhN8AAAAASUVORK5CYII=',
      'base64',
    );
    await writeFile(join(root, 'picture.png'), png);
    await page.route(`**/api/chats/${chat.id}/events`, (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({
          ...snapshot,
          messages: [
            {
              role: 'toolResult',
              toolName: 'show_content',
              text: 'Displayed',
              artifact: {
                version: 1,
                kind: 'markdown',
                title: 'Report',
                content:
                  '# Calm report\n\n| Item | Status |\n|---|---|\n| A | Ready |\n\n![blocked](https://display-external.invalid/pixel.png)\n\n<script>window.displayInjected=true</script>',
              },
            },
            {
              role: 'toolResult',
              toolName: 'show_content',
              text: 'Displayed',
              artifact: {
                version: 1,
                kind: 'code',
                title: 'Code example',
                content: '<script>not executable</script>',
              },
            },
            {
              role: 'toolResult',
              toolName: 'show_file',
              text: 'Displayed',
              artifact: {
                version: 1,
                kind: 'file',
                title: 'Document',
                path: 'document.md',
                hash: createHash('sha256').update(text).digest('hex'),
              },
            },
            {
              role: 'toolResult',
              toolName: 'show_file',
              text: 'Displayed',
              artifact: {
                version: 1,
                kind: 'file',
                title: 'Picture',
                path: 'picture.png',
                hash: createHash('sha256').update(png).digest('hex'),
              },
            },
            {
              role: 'toolResult',
              toolName: 'show_file',
              text: 'Displayed',
              artifact: {
                version: 1,
                kind: 'file',
                title: 'Stale file',
                path: 'document.md',
                hash: 'a'.repeat(64),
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
      await expect(
        page.getByRole('article', { name: 'Artifact: Report', exact: true }),
      ).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page
        .getByRole('article', { name: 'Artifact: Report', exact: true })
        .getByRole('button', { name: 'Open preview' })
        .click();
      let dialog = page.getByRole('dialog', { name: 'Report', exact: true });
      await expect(dialog.getByRole('heading', { name: 'Calm report' })).toBeVisible();
      await expect(dialog.getByRole('table')).toBeVisible();
      expect(external).toBe(0);
      expect(
        await page.evaluate(
          () => (window as unknown as { displayInjected?: boolean }).displayInjected,
        ),
      ).toBeUndefined();
      await page.keyboard.press('Escape');
      await page
        .getByRole('article', { name: 'Artifact: Code example', exact: true })
        .getByRole('button', { name: 'Open preview' })
        .click();
      await expect(page.getByRole('dialog').locator('code')).toHaveText(
        '<script>not executable</script>',
      );
      await page.keyboard.press('Escape');
      await page
        .getByRole('article', { name: 'Artifact: Document', exact: true })
        .getByRole('button', { name: 'Open preview' })
        .click();
      dialog = page.getByRole('dialog', { name: 'Document', exact: true });
      await expect(dialog.locator('strong')).toHaveText('Formatted');
      const downloaded = page.waitForEvent('download');
      await dialog.getByRole('link', { name: 'Download file' }).click();
      expect((await downloaded).suggestedFilename()).toBe('document.md');
      await page.keyboard.press('Escape');
      await page
        .getByRole('article', { name: 'Artifact: Picture', exact: true })
        .getByRole('button', { name: 'Open preview' })
        .click();
      await expect(
        page.getByRole('dialog').getByRole('img', { name: 'Picture', exact: true }),
      ).toHaveAttribute('src', /^blob:/);
      await page.keyboard.press('Escape');
      await page
        .getByRole('article', { name: 'Artifact: Stale file', exact: true })
        .getByRole('button', { name: 'Open preview' })
        .click();
      await expect(page.getByRole('alert')).toContainText('File changed');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      expect(
        (
          await request.post(`/api/chats/${chat.id}/files`, {
            data: { operation: 'read', path: '../outside' },
          })
        ).status(),
      ).toBe(400);
    } finally {
      await request.delete(`/api/chats/${chat.id}`);
      await rm(root, { recursive: true, force: true });
    }
  });

  test(`MCP settings save only confirmed owner configuration and preserve invalid drafts at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/');
    await expect(page.locator('.welcome h1')).toBeVisible();
    await page.keyboard.press('Control+,');
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
    await settings.locator('summary', { hasText: 'Connections · MCP servers' }).click();
    const input = settings.getByRole('textbox', { name: 'MCP server configuration' });
    await expect(input).toBeEnabled();
    await input.fill('{ invalid');
    await settings.getByRole('button', { name: 'Save connections' }).click();
    await expect(settings.getByRole('alert')).toBeVisible();
    await expect(input).toHaveValue('{ invalid');
    const original = await (await request.get('/api/connections')).json();
    const config = {
      fixture: {
        url: 'https://example.com/mcp',
        enabled: false,
        headers: { Authorization: 'Bearer ${MCP_FIXTURE_TOKEN}' },
      },
    };
    try {
      await input.fill(JSON.stringify(config));
      page.once('dialog', (dialog) => dialog.dismiss());
      await settings.getByRole('button', { name: 'Save connections' }).click();
      expect((await (await request.get('/api/connections')).json()).revision).toBe(
        original.revision,
      );
      page.once('dialog', (dialog) => dialog.accept());
      await settings.getByRole('button', { name: 'Save connections' }).click();
      await expect(settings.getByRole('status')).toContainText('Saved.');
      expect((await (await request.get('/api/connections')).json()).mcpServers).toEqual(config);
      await expect(settings.getByText('Disabled', { exact: true })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    } finally {
      const current = await (await request.get('/api/connections')).json();
      await request.patch('/api/connections', {
        data: { revision: current.revision, mcpServers: original.mcpServers },
      });
    }
  });
}
