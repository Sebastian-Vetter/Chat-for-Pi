import { test, expect } from '@playwright/test';

for (const width of [1280, 390]) {
  test(`network topology groups devices/projects and makes access states clear at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const longTitle = 'A long shared project name '.repeat(4);
    const network = {
      enabled: true,
      address: '10.0.0.2',
      port: 45479,
      addresses: [
        { name: 'Wi-Fi', address: '192.168.1.2' },
        { name: 'Ethernet', address: '10.0.0.2' },
      ],
      peers: [
        {
          id: 'alice',
          name: 'Alice',
          address: '10.0.0.3',
          canRequest: true,
          sessions: [
            { id: 'alpha', title: 'Shared app' },
            { id: 'beta', title: longTitle },
          ],
        },
        { id: 'empty', name: 'Bob’s laptop', address: '10.0.0.4', canRequest: true, sessions: [] },
        {
          id: 'old',
          name: 'Older installation',
          address: '10.0.0.5',
          sessions: [{ id: 'legacy', title: 'Legacy project' }],
        },
      ],
      requests: [
        {
          id: 'approved',
          ownerId: 'alice',
          ownerName: 'Alice',
          sessionId: 'alpha',
          title: 'Shared app',
          state: 'approved',
          remoteId: 'joined-alpha',
        },
        {
          id: 'pending',
          ownerId: 'alice',
          ownerName: 'Alice',
          sessionId: 'beta',
          title: longTitle,
          state: 'pending',
        },
      ],
    };
    let commands = 0;
    await page.route('**/api/shared/sessions', (route) =>
      route.fulfill({
        json: {
          owner: { id: 'local', name: 'My development computer', publicKey: 'fixture' },
          owned: [
            {
              id: 'local-on',
              title: 'My shared project',
              enabled: true,
              members: [],
              requests: [],
            },
            {
              id: 'local-off',
              title: 'Private test project',
              enabled: false,
              members: [],
              requests: [],
            },
          ],
          joined: [{ id: 'joined-alpha', ownerId: 'alice', title: 'Shared app' }],
        },
      }),
    );
    await page.route('**/api/shared/network', (route) => {
      if (route.request().method() !== 'GET') commands++;
      return route.fulfill({ json: network });
    });
    await page.route('**/api/shared/network/access/poll', (route) =>
      route.fulfill({ json: network }),
    );
    await page.route('**/api/shared/joined/joined-alpha/rpc', (route) =>
      route.fulfill({
        json: {
          id: 'alpha',
          title: 'Shared app',
          owner: { id: 'alice', name: 'Alice' },
          role: 'reader',
          messages: [{ role: 'assistant', text: 'Connected to the selected project' }],
          queue: [],
          busy: false,
        },
      }),
    );
    await page.goto('/');
    await page.getByRole('button', { name: 'Local network shared sessions', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Local network', exact: true });
    await expect(dialog.getByRole('combobox', { name: 'LAN interface', exact: true })).toHaveValue(
      '10.0.0.2',
    );
    const topology = dialog.getByRole('region', { name: 'Network topology', exact: true });
    await expect(topology.locator('.network-self')).toContainText('My development computer');
    await expect(topology.locator('.network-self')).toContainText('10.0.0.2');
    await expect(
      topology.getByRole('region', { name: 'Your shared projects', exact: true }),
    ).toContainText('Sharing off');
    await expect(topology.locator('.network-host')).toHaveCount(3);
    await expect(topology).toContainText('Device found, but no projects are shared');
    await expect(topology).toContainText('Host update needed for access requests');
    await expect(
      topology.getByRole('button', { name: 'Update needed', exact: true }),
    ).toBeDisabled();
    await expect(
      topology.getByRole('button', { name: 'Request sent', exact: true }),
    ).toBeDisabled();
    await expect(dialog.getByLabel('Shared invitation link', { exact: true })).not.toBeVisible();
    await dialog.locator('summary').filter({ hasText: 'Join with an invitation' }).focus();
    await page.keyboard.press('Space');
    await expect(dialog.getByLabel('Shared invitation link', { exact: true })).toBeVisible();
    expect(commands).toBe(0);
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await dialog.locator('summary').filter({ hasText: 'Join with an invitation' }).click();
    await dialog.evaluate((element) => {
      element.scrollTop = 0;
    });
    await dialog.screenshot({ path: testInfo.outputPath('network-topology.png') });
    await topology.getByRole('button', { name: 'Open project', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page.getByText('Connected to the selected project', { exact: true }),
    ).toBeVisible();
  });

  test(`network popup keeps offline/empty controls explicit and never enables itself at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 560 });
    const commands: unknown[] = [];
    let network = {
      enabled: false,
      address: '',
      port: 0,
      addresses: [] as { name: string; address: string }[],
      peers: [],
      requests: [],
    };
    await page.route('**/api/shared/network', (route) => {
      if (route.request().method() === 'POST') {
        const data = route.request().postDataJSON();
        commands.push(data);
        network = { ...network, enabled: data.enabled, address: data.address };
      }
      return route.fulfill({ json: network });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Local network shared sessions', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Local network', exact: true });
    await expect(dialog).toContainText('No private LAN IPv4 interface available');
    await expect(
      dialog.getByRole('button', { name: 'Enable LAN sharing', exact: true }),
    ).toBeDisabled();
    await expect(dialog).toContainText('Discovery is paused while it is off');
    expect(commands).toEqual([]);
    network.addresses = [{ name: 'Wi-Fi', address: '192.168.1.2' }];
    await expect(
      dialog.getByRole('button', { name: 'Enable LAN sharing', exact: true }),
    ).toBeEnabled();
    await dialog.getByRole('button', { name: 'Enable LAN sharing', exact: true }).click();
    await expect(
      dialog.getByRole('button', { name: 'Disable LAN sharing', exact: true }),
    ).toBeVisible();
    await expect(dialog).toContainText('No devices discovered yet');
    expect(commands).toEqual([{ enabled: true, address: '192.168.1.2' }]);
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  });
}

test('invitation deep links expand the alternative form without automatically joining', async ({
  page,
}) => {
  let joins = 0;
  await page.route('**/api/shared/join', (route) => {
    joins++;
    return route.fulfill({ json: {} });
  });
  await page.goto('/#join=example');
  const dialog = page.getByRole('dialog', { name: 'Local network', exact: true });
  await expect(dialog.getByLabel('Shared invitation link', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('Shared invitation link', { exact: true })).toHaveValue(
    /#join=example$/,
  );
  expect(joins).toBe(0);
});
