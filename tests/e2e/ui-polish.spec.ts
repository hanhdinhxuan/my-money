import { transactionSaveName } from '../transaction-ui';
import { test, expect } from '@playwright/test';
import { boot, normal, nav, snapshot, addExpense } from './helpers';
import { tx } from '../fixture';
test('@e2e EXT-0024 keyboard-height form keeps focused note and save separate; failure is visible', async ({
  page,
}) => {
  await boot(page, normal());
  const before = await snapshot(page);
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('1234567');
  await expect(page.getByText('1.234.567 ₫', { exact: true })).toBeVisible();
  const note = page.getByLabel('Ghi chú (không bắt buộc)');
  await note.fill('Nội dung không bị che');
  await page.setViewportSize({ width: 393, height: 340 });
  await note.focus();
  await expect
    .poll(async () => {
      const n = (await note.boundingBox())!,
        body = (await page.locator('.sheet-body').boundingBox())!,
        footer = (await page.locator('.sheet-footer').boundingBox())!;
      return n.y >= body.y && n.y + n.height <= footer.y;
    })
    .toBe(true);

  const button = page.getByRole('button', { name: transactionSaveName, exact: true }),
    b = (await button.boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(340);
  expect(b.height).toBeGreaterThanOrEqual(48);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'receipts')
        throw new DOMException('Synthetic full disk', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await button.click();
  const error = page.getByRole('dialog').getByRole('alert');
  await expect(error).toBeVisible();
  await expect
    .poll(async () => {
      const e = (await error.boundingBox())!,
        body = (await page.locator('.sheet-body').boundingBox())!;
      return e.y >= body.y && e.y + e.height <= body.y + body.height;
    })
    .toBe(true);
  expect(await snapshot(page)).toEqual(before);
  await expect(note).toHaveValue('Nội dung không bị che');
  await expect(error).toBeVisible();
  await page.screenshot({ path: 'artifacts/screenshots/UI-POLISH-keyboard-error.png' });
});
test('@e2e EXT-0025 saved feedback does not shift overview or block next transaction', async ({
  page,
}) => {
  await boot(page, normal());
  const y = (await page.locator('.available-card').boundingBox())!.y;
  await addExpense(page, '1000', 'Thử thông báo');
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
  expect((await page.locator('.available-card').boundingBox())!.y).toBe(y);
  await page.getByRole('button', { name: /Thử thông báo/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect((await snapshot(page)).transactions).toHaveLength(1);
});
test('@e2e EXT-0026 recent categories are available in stable quick choices', async ({ page }) => {
  const s = normal();
  for (let i = 0; i < 7; i++)
    s.categories.push({
      ...s.categories[0],
      id: 'extra-' + i,
      name: 'Nhóm ' + i,
      sortOrder: i + 2,
    });
  s.transactions = [tx({ categoryId: 'extra-6' })];
  await boot(page, s);
  await nav(page, 'Thêm');
  const grid = page.locator('.quick-categories .category-grid');
  await expect(grid.getByRole('button')).toHaveCount(9);
  await expect(grid.getByRole('button', { name: 'Nhóm 6', exact: true })).toBeVisible();
  const order = await grid.innerText();
  await grid.getByRole('button', { name: 'Nhóm 6', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('123');
  expect(await grid.innerText()).toBe(order);
});
