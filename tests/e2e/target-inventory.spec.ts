import { test, expect, type Page } from '@playwright/test';
import { boot, normal, nav } from './helpers';
import { tx } from '../fixture';
async function targets(page: Page, scope = 'main') {
  const buttons = page
    .locator(scope)
    .locator('button:visible,input:not([type=checkbox]):visible,select:visible,summary:visible');
  for (let i = 0; i < (await buttons.count()); i++) {
    const b = buttons.nth(i);
    await b.scrollIntoViewIfNeeded();
    const geometry = await b.evaluate((el) => {
      const r = el.getBoundingClientRect(),
        h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return {
        name: el.textContent || el.getAttribute('aria-label') || el.getAttribute('name'),
        w: r.width,
        h: r.height,
        reachable: !!h && (h === el || el.contains(h)),
        disabled: el.matches(':disabled'),
      };
    });
    expect(geometry.w, JSON.stringify(geometry)).toBeGreaterThanOrEqual(44);
    expect(geometry.h, JSON.stringify(geometry)).toBeGreaterThanOrEqual(44);
    expect(geometry.reachable, JSON.stringify(geometry)).toBe(true);
  }
}
test('@e2e UX-028 main action inventory across screens and add detail refund reconcile restore reset dialogs', async ({
  page,
}) => {
  const s = normal();
  s.transactions = [tx({ note: 'Target row' })];
  await boot(page, s);
  await targets(page);
  await targets(page, 'nav');
  for (const label of ['Giao dịch', 'Kế hoạch', 'Ví']) {
    await nav(page, label);
    await targets(page);
  }
  await page.getByRole('button', { name: /^Ngân hàng/ }).click();
  await targets(page);
  await page.getByRole('button', { name: 'Cập nhật số dư', exact: true }).click();
  await targets(page, 'dialog');
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Thêm');
  await targets(page, 'dialog');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await nav(page, 'Tổng quan');
  await page.getByRole('button', { name: /Target row/ }).click();
  await targets(page, 'dialog');
  await page.getByRole('button', { name: 'Ghi hoàn tiền', exact: true }).click();
  await targets(page, 'dialog');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
  await targets(page);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await targets(page);
  await page.getByRole('button', { name: /^Xóa toàn bộ dữ liệu/ }).click();
  await targets(page, 'dialog');
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  await targets(page);
  await page.getByRole('button', { name: 'Khôi phục từ JSON', exact: true }).click();
  await targets(page, 'dialog');
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
});
