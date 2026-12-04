import { test, expect } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

for (const width of [1280, 390])
  test(`usage-limit countdown and owner controls persist across reload at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const root = await mkdtemp(join(tmpdir(), 'pi-chat-limit-ui-'));
    const chat = await (await request.post('/api/chats', { data: { cwd: root } })).json();
    const title = `Limit timer ${randomUUID()}`;
    await request.patch(`/api/chats/${chat.id}`, { data: { title } });
    const snapshot = await (await request.get(`/api/chats/${chat.id}`)).json();
    const now = new Date('2026-01-01T10:00:00Z');
    let recovery: { retryAt: string; automatic: boolean } | undefined = {
      retryAt: new Date(now.getTime() + 1000 + 5 * 3600000).toISOString(),
      automatic: true,
    };
    let pauses = 0,
      cancels = 0,
      prompts = 0;
    await page.clock.install({ time: now });
    await page.clock.pauseAt(new Date(now.getTime() + 1000));
    await page.route(`**/api/chats/${chat.id}/events`, (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({
          ...snapshot,
          messages: [
            { role: 'user', text: 'Original task' },
            { role: 'assistant', text: 'Partial response', isError: true },
          ],
          limitRecovery: recovery,
          queuePaused: true,
        })}\n\n`,
      }),
    );
    await page.route(`**/api/chats/${chat.id}/queue`, (route) => {
      const { paused } = route.request().postDataJSON();
      pauses++;
      recovery = { ...recovery!, automatic: !paused };
      return route.fulfill({ json: { ok: true } });
    });
    await page.route(`**/api/chats/${chat.id}/stop`, (route) => {
      cancels++;
      recovery = undefined;
      return route.fulfill({ json: { ok: true } });
    });
    await page.route(`**/api/chats/${chat.id}/message`, (route) => {
      prompts++;
      return route.abort();
    });
    try {
      await page.goto('/');
      if (width < 700)
        await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      await page.locator('.chat-select').filter({ hasText: title }).click();
      let banner = page.getByRole('region', { name: 'Usage limit recovery', exact: true });
      await expect(banner.getByLabel('Estimated limit countdown')).toHaveText('05:00:00');
      await expect(banner).toContainText('not a confirmed provider reset');
      await page.clock.fastForward(61000);
      await expect(banner.getByLabel('Estimated limit countdown')).toHaveText('04:58:59');
      await banner
        .getByRole('button', { name: 'Pause automatic continuation', exact: true })
        .click();
      expect(pauses).toBe(1);
      await page.reload();
      banner = page.getByRole('region', { name: 'Usage limit recovery', exact: true });
      await expect(banner).toContainText('automatic continuation paused');
      await banner
        .getByRole('button', { name: 'Enable automatic continuation', exact: true })
        .click();
      expect(pauses).toBe(2);
      await page.reload();
      await expect(banner).toContainText('automatic continuation scheduled');
      await page.clock.fastForward(5 * 3600000);
      await expect(banner.getByLabel('Estimated limit countdown')).toHaveText('00:00:00');
      // Browser countdown never submits or retries prompts itself.
      expect(prompts).toBe(0);
      await banner.getByRole('button', { name: 'Cancel continuation', exact: true }).click();
      expect(cancels).toBe(1);
      await page.reload();
      await expect(banner).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    } finally {
      await request.delete(`/api/chats/${chat.id}`);
      await rm(root, { recursive: true, force: true });
    }
  });

test('joined Readers see the countdown but cannot control host continuation', async ({ page }) => {
  const recovery = { retryAt: new Date(Date.now() + 5 * 3600000).toISOString(), automatic: true };
  let mutations = 0;
  await page.route('**/api/shared/sessions', (route) =>
    route.fulfill({
      json: {
        owner: { id: 'local', name: 'Local', publicKey: 'fixture' },
        owned: [],
        joined: [{ id: 'limit-reader', title: 'Limit project', ownerId: 'owner' }],
      },
    }),
  );
  await page.route('**/api/shared/joined/limit-reader/rpc', (route) => {
    if (route.request().postDataJSON().operation === 'snapshot')
      return route.fulfill({
        json: {
          id: 'remote',
          title: 'Limit project',
          owner: { id: 'owner', name: 'Alice' },
          role: 'reader',
          messages: [],
          queue: [],
          queuePaused: true,
          busy: false,
          limitRecovery: recovery,
        },
      });
    mutations++;
    return route.fulfill({ json: [] });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Shared', exact: true }).click();
  await page
    .locator('.shared-session-list')
    .getByRole('button', { name: /^Limit project/ })
    .click();
  const banner = page.getByRole('region', { name: 'Usage limit recovery', exact: true });
  await expect(banner).toContainText('The host manages automatic continuation');
  await expect(banner.getByRole('button')).toHaveCount(0);
  expect(mutations).toBe(0);
});
