import { transactionSaveName } from '../transaction-ui';
import { test, expect, type Page } from '@playwright/test';
import { boot, seed, nav, snapshot } from './helpers';
import { v5Golden, v5Now } from '../v5-fixture';
import type { Snapshot } from '../../src/domain/model';
async function setup(page: Page) {
  await boot(page);
  await page.clock.setFixedTime(new Date(v5Now));
  await seed(page, v5Golden());
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
}
test('@e2e REG-0034 UXV-29 V5-SHELL-001 golden Home, menu destinations, real browser focus and responsive bounds', async ({
  page,
}) => {
  await setup(page);
  const before = await snapshot(page);
  await expect(page.locator('.available-amount')).toHaveText('3.950.000 ₫');
  await expect(page.locator('.daily-line')).toContainText('197.500 ₫');
  await expect(page.locator('.home-period-picker')).toContainText('Còn 20 ngày');
  await expect(page.locator('.balance-summary').nth(1)).toContainText('41.000.000 ₫');
  expect(await snapshot(page)).toEqual(before);
  for (const width of [320, 360, 393, 412]) {
    await page.setViewportSize({ width, height: 852 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Khoản cố định/ }).click();
  await expect(page.getByRole('heading', { name: 'Khoản cố định', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Kế hoạch', exact: true })).toBeVisible();
  await nav(page, 'Thêm');
  await expect(page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await nav(page, 'Ví');
  await page.getByRole('button', { name: 'Chuyển tiền', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Ví nguồn', exact: true })).toHaveValue('a');
  await expect(page.getByRole('combobox', { name: 'Ví nhận', exact: true })).toHaveValue('b');
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await snapshot(page)).toEqual(before);
});
test('@e2e V5-SHELL-002 bill and reserve shortcuts commit exact linked records without double reservation', async ({
  page,
}) => {
  await setup(page);
  await page.getByRole('button', { name: 'Hóa đơn', exact: true }).click();
  await page.getByRole('button', { name: 'Thêm khoản cố định', exact: true }).click();
  await page.getByLabel('Tên', { exact: true }).fill('Điện kiểm thử');
  await page.getByLabel('Số tiền dự kiến (đ)').fill('450000');
  await page.getByLabel('Ngày đến hạn').fill('2026-12-15');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Điện kiểm thử', exact: true }) })
    .getByRole('button', { name: 'Ghi thanh toán', exact: true })
    .click();
  await expect(page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true })).toHaveValue(
    '450.000',
  );
  await expect(page.getByLabel('Loại chi')).toHaveValue('fixed');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  let s = (await snapshot(page)) as unknown as Snapshot;
  expect(s.transactions).toHaveLength(4);
  const bill = s.obligations.find((o) => o.name === 'Điện kiểm thử')!;
  expect(
    s.transactions.find((t) => t.type === 'expense' && t.obligationId === bill.id),
  ).toMatchObject({ type: 'expense', amount: 450000, budgetClass: 'fixed', walletId: 'a' });
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Dành tiết kiệm/ }).click();
  await page.getByRole('button', { name: 'Thêm mục tiêu', exact: true }).click();
  await page.getByLabel('Tên', { exact: true }).fill('Quỹ mới');
  await page.getByLabel('Số tiền dự kiến (đ)').fill('200000');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Quỹ mới', exact: true }) })
    .getByRole('button', { name: 'Chuyển vào ví để dành', exact: true })
    .click();
  await expect(page.getByLabel('Ví nguồn')).toHaveValue('a');
  await expect(page.getByLabel('Ví nhận')).toHaveValue('b');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  s = (await snapshot(page)) as unknown as Snapshot;
  expect(s.transactions).toHaveLength(5);
  const target = s.reserves.find((r) => r.name === 'Quỹ mới')!;
  expect(
    s.transactions.find((t) => t.type === 'transfer' && t.reserveId === target.id),
  ).toMatchObject({ amount: 200000, walletId: 'a', toWalletId: 'b' });
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Ví');
  await expect(page.getByRole('button', { name: /^Ngân hàng Ngân hàng/ })).toContainText(
    '3.300.000 ₫',
  );
  await expect(page.getByRole('button', { name: /^Tiết kiệm Ngân hàng/ })).toContainText(
    '41.200.000 ₫',
  );
  await expect(page.locator('.wallet-total')).toContainText('44.500.000 ₫');
});
test('@e2e REG-0032 V5-SHELL-003 unused wallet delete cancels safely, used wallet remains protected', async ({
  page,
}) => {
  await setup(page);
  await nav(page, 'Ví');
  await page.getByRole('button', { name: /^Ngân hàng Ngân hàng/ }).click();
  await expect(page.getByRole('button', { name: 'Xóa ví chưa sử dụng', exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByText('Ví có lịch sử nên không thể xóa.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Thêm ví', exact: true }).click();
  await page.getByLabel('Tên ví', { exact: true }).fill('Ví chưa dùng');
  await page.getByRole('combobox', { name: 'Loại ví', exact: true }).selectOption('cash');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /^Ví chưa dùng Tiền mặt/ }).click();
  const before = await snapshot(page);
  expect(before.wallets).toHaveLength(3);
  expect(before.wallets.find((w) => (w as { name: string }).name === 'Ví chưa dùng')).toMatchObject(
    { kind: 'cash', openingBalance: 0 },
  );
  await page.getByRole('button', { name: 'Xóa ví chưa sử dụng', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Xác nhận xóa?', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Giữ lại', exact: true }).click();
  expect(await snapshot(page)).toEqual(before);
  await page.getByRole('button', { name: 'Xóa ví chưa sử dụng', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ví tiền', exact: true })).toBeVisible();
  const after = await snapshot(page);
  expect(after.wallets).toHaveLength(2);
  expect(after.transactions).toEqual(before.transactions);
  expect(after.receipts).toEqual(before.receipts);
  await expect(page.locator('.wallet-total')).toContainText('44.950.000 ₫');
});
