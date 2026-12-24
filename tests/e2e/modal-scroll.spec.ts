import { test, expect, type Page } from '@playwright/test';
import { boot, normal, nav } from './helpers';
async function wheel(page: Page, x: number, y: number, delta: number) {
  await page.mouse.move(x, y);
  await page.evaluate(() => {
    Object.assign(window, { __modalWheel: false });
    window.addEventListener('wheel', () => Object.assign(window, { __modalWheel: true }), {
      once: true,
    });
  });
  await page.mouse.wheel(0, delta);
  await page.waitForFunction(() => (window as unknown as { __modalWheel: boolean }).__modalWheel);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}
for (const width of [393, 1024])
  test(
    '@e2e EXT-0021 REG-0021 modal scroll never moves background and close restores position ' +
      width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 640 });
      await boot(page, normal());
      await page.evaluate(() => window.scrollTo(0, 180));
      const before = await page.evaluate(() => ({
        y: window.scrollY,
        x: document.querySelector('.app-shell')!.getBoundingClientRect().x,
      }));
      expect(before.y).toBeGreaterThan(0);
      await nav(page, 'Thêm');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      expect(await page.evaluate(() => window.scrollY)).toBe(before.y);
      await dialog.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
      await dialog.getByText('Tính chất và liên kết kế hoạch', { exact: true }).click();
      await dialog.getByText('Quản lý bản nháp', { exact: true }).click();
      const scroller = dialog.locator('.sheet-body');
      const box = (await scroller.boundingBox())!;
      expect(await scroller.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      await wheel(page, box.x + box.width / 2, box.y + box.height / 2, 350);
      await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      expect(await page.evaluate(() => window.scrollY)).toBe(before.y);
      await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
      await wheel(page, box.x + box.width / 2, box.y + 30, 1800);
      expect(await page.evaluate(() => window.scrollY)).toBe(before.y);
      await scroller.evaluate((el) => (el.scrollTop = 0));
      await wheel(page, box.x + box.width / 2, box.y + 30, -1800);
      expect(await page.evaluate(() => window.scrollY)).toBe(before.y);
      await wheel(page, 3, 3, 1800);
      expect(await page.evaluate(() => window.scrollY)).toBe(before.y);
      expect(
        await page.locator('.app-shell').evaluate((el) => el.getBoundingClientRect().x),
      ).toBeCloseTo(before.x, 1);
      page.once('dialog', (d) => d.accept());
      await dialog.getByRole('button', { name: 'Đóng', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      expect(await page.evaluate(() => window.scrollY)).toBe(before.y);
      await page.evaluate(
        () =>
          new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
      await wheel(page, width / 2, 180, 600);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before.y);
      // A short details/help dialog has no inner overflow: backdrop and content still cannot move the page.
      await page.setViewportSize({ width, height: 900 });
      await nav(page, 'Tổng quan');
      await page.getByRole('button', { name: 'Giải thích cách tính', exact: true }).click();
      await expect(dialog).toBeVisible();
      expect(
        await dialog.locator('.sheet-body').evaluate((el) => el.scrollHeight - el.clientHeight),
      ).toBe(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
      ).toBeGreaterThan(0);
      const shortY = await page.evaluate(() => window.scrollY);
      const short = (await dialog.boundingBox())!;
      await wheel(page, short.x + short.width / 2, short.y + short.height / 2, 1500);
      expect(await page.evaluate(() => window.scrollY)).toBe(shortY);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    },
  );
