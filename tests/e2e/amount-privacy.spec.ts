import { test, expect } from '@playwright/test';
import { boot, normal, nav, snapshot } from './helpers';

test('@e2e Ẩn số tiền trên các tab, ghi nhớ sau khi tải lại, giữ nguyên sổ', async ({ page }) => {
  await boot(page, normal());
  const before = await snapshot(page);
  const balance = page.locator('.available-amount');
  const visible = await balance.innerText();
  expect(visible).toMatch(/\d/);
  await page.getByRole('button', { name: 'Ẩn số tiền', exact: true }).click();
  await expect(balance).toHaveText('•••• ₫');
  await page.reload();
  await expect(balance).toHaveText('•••• ₫');
  for (const title of ['Giao dịch', 'Kế hoạch', 'Ví', 'Tổng quan']) {
    await nav(page, title);
    await expect(page.locator('main')).toContainText('••••');
    await expect(page.locator('main')).not.toContainText(/\d\s*₫/);
  }
  await page.getByRole('button', { name: 'Hiện số tiền', exact: true }).click();
  await expect(balance).toHaveText(visible);
  expect(await snapshot(page)).toEqual(before);
});

import { tx } from '../fixture';
test('@e2e Bản chia sẻ chỉ hiện tổng chi ròng và tỷ lệ khi được chọn', async ({ page }) => {
  const s = normal();
  s.transactions = [
    tx({ id: 'one', note: 'Ghi chú riêng' }),
    tx({ type: 'refund', refundOf: 'one', amount: 10000 }),
  ];
  await boot(page, s);
  await page.getByRole('button', { name: 'Ẩn số tiền', exact: true }).click();
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
  const open = page.getByRole('button', { name: /Xem bản chia sẻ/ });
  await open.click();
  const card = page.getByRole('dialog');
  await expect(card).toContainText('40.000 ₫');
  await expect(card).not.toContainText('Ăn uống');
  await card.getByText('Theo danh mục').click();
  await expect(card).toContainText('100%');
  await expect(card).not.toContainText(/Ghi chú riêng|Ngân hàng|50\.000|10\.000|Thu nhập|Số dư/);
  await expect(card.getByRole('button')).toHaveCount(3);
  await card.getByLabel('Đóng bản chia sẻ').click();
  await expect(page.locator('main')).not.toContainText('40.000');
  await open.click();
  await expect(card).not.toContainText('Ăn uống');
});
