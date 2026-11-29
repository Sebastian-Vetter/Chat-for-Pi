import { test, expect } from '@playwright/test';
import { EndpointGateway } from '../server/endpoint';

for (const width of [1280, 390]) {
  test(`server endpoint requires sign-in, loads real server conversations and signs out at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const token = 'test-installation-token-'.padEnd(43, 'x');
    const gateway = new EndpointGateway({
      config: { origin: 'http://127.0.0.1:0', token, port: 0, enabled: true },
      upstream: 'http://127.0.0.1:13002',
    });
    const chat = await (await request.post('/api/chats', { data: { cwd: process.cwd() } })).json();
    const title = `Endpoint fixture ${width} ${chat.id}`;
    await request.patch(`/api/chats/${chat.id}`, { data: { title } });
    try {
      await gateway.start();
      const origin = gateway.status().origin!;
      await page.goto(origin);
      await expect(page.getByRole('heading', { name: 'Chat for Pi', exact: true })).toBeVisible();
      expect((await page.request.get(origin + '/api/chats')).status()).toBe(401);
      await page.getByLabel('Installation token', { exact: true }).fill('wrong');
      await page.getByRole('button', { name: 'Sign in to server', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('Sign-in failed');
      await page.getByLabel('Installation token', { exact: true }).fill(token);
      await page.getByRole('button', { name: 'Sign in to server', exact: true }).click();
      await expect(page.getByRole('textbox', { name: 'Message Pi', exact: true })).toBeVisible();
      const open = page.getByRole('button', { name: 'Open sidebar', exact: true });
      if (await open.isVisible()) await open.click();
      await page.locator('.chat-select').filter({ hasText: title }).click();
      await expect(page.locator('.page-title')).toHaveText(title);
      expect(
        await page.evaluate(
          (id) =>
            new Promise<boolean>((resolve, reject) => {
              const source = new EventSource(`/api/chats/${id}/events`);
              let updated = false;
              const finish = (error?: Error) => {
                clearTimeout(timer);
                source.close();
                if (error) reject(error);
                else resolve(true);
              };
              const timer = setTimeout(() => finish(new Error('No streamed plan update')), 5000);
              source.onerror = () => finish(new Error('Endpoint stream disconnected'));
              source.onmessage = (event) => {
                const snapshot = JSON.parse(event.data);
                if (
                  snapshot.chat.plan?.some(
                    (step: { text: string }) => step.text === 'Endpoint streaming check',
                  )
                )
                  finish();
                else if (!updated) {
                  updated = true;
                  void fetch(`/api/chats/${id}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      plan: [{ text: 'Endpoint streaming check', status: 'pending' }],
                    }),
                  })
                    .then((response) => {
                      if (!response.ok) finish(new Error('Plan update rejected'));
                    })
                    .catch(finish);
                }
              };
            }),
          chat.id,
        ),
      ).toBe(true);
      const config = await (await page.request.get(origin + '/api/config')).json();
      expect(config.version).toBeTruthy();
      expect((await page.request.get(origin + '/api/endpoint')).status()).toBe(200);
      expect(
        (
          await page.request.post(origin + '/api/chats', {
            data: { cwd: process.cwd() },
            headers: { Origin: 'https://evil.test' },
          })
        ).status(),
      ).toBe(403);
      // This fixture wraps the isolated backend externally; supply its gateway status to the settings UI.
      await page.route(origin + '/api/endpoint', (route) =>
        route.fulfill({ json: { configured: true, enabled: true, origin, viaEndpoint: true } }),
      );
      await page.keyboard.press('Control+,');
      await page.getByRole('button', { name: 'Sign out of server', exact: true }).click();
      await expect(page.getByLabel('Installation token', { exact: true })).toBeVisible();
      expect((await page.request.get(origin + '/api/chats')).status()).toBe(401);
      expect(
        await page.evaluate(() =>
          Object.values(localStorage).some((value) => value.includes('test-installation-token-')),
        ),
      ).toBe(false);
    } finally {
      await gateway.stop();
      await request.delete(`/api/chats/${chat.id}`, { data: {} });
    }
  });

  test(`endpoint activation is explicit, reports failures and preserves state at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let status = {
      configured: true,
      enabled: false,
      origin: 'https://pi.example.test',
      viaEndpoint: false,
    };
    const commands: unknown[] = [];
    let failNext = false;
    await page.route('**/api/endpoint', (route) => {
      if (route.request().method() === 'PATCH') {
        commands.push(route.request().postDataJSON());
        if (failNext) {
          failNext = false;
          return route.fulfill({ status: 503, json: { error: 'Endpoint update failed' } });
        }
        status = { ...status, ...route.request().postDataJSON() };
      }
      return route.fulfill({ json: status });
    });
    await page.goto('/');
    await expect(page.getByRole('textbox', { name: 'Message Pi', exact: true })).toBeVisible();
    await page.keyboard.press('Control+,');
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
    const endpoint = settings.getByRole('region', { name: 'Server endpoint', exact: true });
    const toggle = endpoint.getByRole('checkbox', { name: 'Enable server endpoint', exact: true });
    await expect(toggle).not.toBeChecked();
    expect(commands).toEqual([]);
    page.once('dialog', (dialog) => dialog.dismiss());
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    expect(commands).toEqual([]);
    page.once('dialog', (dialog) => dialog.accept());
    await toggle.click();
    await expect(toggle).toBeChecked();
    expect(commands).toEqual([{ enabled: true }]);
    await expect(endpoint.getByRole('link', { name: /Open server sign-in/ })).toHaveAttribute(
      'href',
      status.origin,
    );
    failNext = true;
    page.once('dialog', (dialog) => dialog.accept());
    await toggle.click();
    await expect(endpoint.getByRole('alert')).toHaveText('Endpoint update failed');
    await expect(toggle).toBeChecked();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}
