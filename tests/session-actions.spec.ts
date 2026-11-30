import { test, expect } from '@playwright/test';

for (const width of [1280, 390])
  test.describe(`compact chat actions at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, hasTouch: width < 700 });
    test('hover and menu never shift rows; keyboard, touch and actions stay accessible', async ({
      page,
      request,
    }) => {
      const chats: { id: string; title: string }[] = [];
      const group = `Stable menu ${width}-${Date.now()}`;
      for (let i = 0; i < 3; i++) {
        const chat = await (
          await request.post('/api/chats', { data: { cwd: process.cwd() } })
        ).json();
        const title = `${group} ${chat.id} · Long conversation title ${'with details '.repeat(5)}${i}`;
        await request.patch(`/api/chats/${chat.id}`, {
          data: { title: title.slice(0, 120).trim() },
        });
        chats.push({ id: chat.id, title: title.slice(0, 120).trim() });
      }
      const title = chats[0].title;
      try {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto('/');
        if (width < 700)
          await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
        await page.getByRole('textbox', { name: 'Search chats', exact: true }).fill(group);
        const row = page
          .locator('.chat-item')
          .filter({ has: page.getByRole('button', { name: title, exact: true }) });
        const trigger = row.getByRole('button', { name: `Chat actions for ${title}`, exact: true });
        await expect(row).toBeVisible();
        await page.mouse.move(width - 1, 899);
        const geometry = () =>
          page.locator('.chat-item').evaluateAll((nodes) =>
            nodes.map((node) => {
              const box = node.getBoundingClientRect(),
                text = node.querySelector('.chat-select > span')!.getBoundingClientRect();
              return {
                x: box.x,
                y: box.y,
                width: box.width,
                height: box.height,
                textX: text.x,
                textWidth: text.width,
              };
            }),
          );
        const before = await geometry();
        await row.hover();
        expect(await geometry()).toEqual(before);
        expect(before.every((box) => box.height <= 44)).toBe(true);
        await expect(row.locator(':scope > button')).toHaveCount(2);
        if (width < 700) await trigger.tap();
        else await trigger.click();
        const menu = page.getByRole('menu', { name: `Actions for ${title}`, exact: true });
        await expect(menu).toBeVisible();
        expect(await geometry()).toEqual(before);
        await expect(menu.getByRole('menuitem')).toHaveCount(5);
        const first = menu.getByRole('menuitem', { name: `Pin ${title}`, exact: true });
        await expect(first).toBeFocused();
        await page.keyboard.press('End');
        await expect(
          menu.getByRole('menuitem', { name: `Delete ${title}`, exact: true }),
        ).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect(first).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect(
          menu.getByRole('menuitem', { name: `Move ${title} to folder`, exact: true }),
        ).toBeFocused();
        await page.keyboard.press('Home');
        await expect(first).toBeFocused();
        await page.screenshot({ path: test.info().outputPath('compact-chat-menu.png') });
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect(trigger).toBeFocused();
        expect(await geometry()).toEqual(before);
        await trigger.press('ArrowUp');
        await expect(
          menu.getByRole('menuitem', { name: `Delete ${title}`, exact: true }),
        ).toBeFocused();
        await page.keyboard.press('Escape');
        await trigger.press('Enter');
        await page.keyboard.press('Tab');
        await expect(menu).toBeHidden();
        await trigger.click();
        await page.getByRole('textbox', { name: 'Search chats', exact: true }).click();
        await expect(menu).toBeHidden();
        await trigger.click();
        const other = page.getByRole('button', {
          name: `Chat actions for ${chats[1].title}`,
          exact: true,
        });
        await other.click();
        await expect(menu).toBeHidden();
        await expect(page.getByRole('menu')).toHaveCount(1);
        await page.keyboard.press('Escape');
        await trigger.click();
        const renamedTitle = `Renamed stable ${chats[0].id}`;
        page.once('dialog', (dialog) => dialog.accept(renamedTitle));
        await menu.getByRole('menuitem', { name: `Rename ${title}`, exact: true }).click();
        const renamed = page.locator('.chat-item').filter({
          has: page.getByRole('button', { name: renamedTitle, exact: true }),
        });
        // The search intentionally no longer matches the renamed title.
        await page.getByRole('textbox', { name: 'Search chats', exact: true }).fill(renamedTitle);
        await expect(renamed).toBeVisible();
        await page.setViewportSize({ width, height: 430 });
        const renamedTrigger = renamed.getByRole('button', {
          name: `Chat actions for ${renamedTitle}`,
          exact: true,
        });
        await renamedTrigger.click();
        const renamedMenu = page.getByRole('menu', {
          name: `Actions for ${renamedTitle}`,
          exact: true,
        });
        const bounds = await renamedMenu.boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.y).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(430);
        page.once('dialog', (dialog) => dialog.dismiss());
        await renamedMenu
          .getByRole('menuitem', { name: `Delete ${renamedTitle}`, exact: true })
          .click();
        await expect(renamed).toBeVisible();
        await renamedTrigger.click();
        page.once('dialog', (dialog) => dialog.accept());
        await renamedMenu
          .getByRole('menuitem', { name: `Delete ${renamedTitle}`, exact: true })
          .click();
        await expect(renamed).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
      } finally {
        for (const chat of chats) await request.delete(`/api/chats/${chat.id}`, { data: {} });
      }
    });
  });
