import { transactionSaveName } from '../transaction-ui';
import { test, expect, type Page } from '@playwright/test';
import { boot, completeOnboarding, nav, snapshot, addExpense } from './helpers';
import { overview, report } from '../../src/domain/finance';
import type { Snapshot } from '../../src/domain/model';
async function saved(page: Page) {
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
test('@e2e FLOW-001 golden A starts with real onboarding and UI configuration then asserts every final total', async ({
  page,
}) => {
  await boot(page);
  await completeOnboarding(page, { name: 'Ngân hàng A', opening: '8000000', cap: '4500000' });
  await nav(page, 'Ví');
  await page.getByRole('button', { name: 'Thêm ví', exact: true }).click();
  await page.getByLabel('Tên ví', { exact: true }).fill('Tiết kiệm B');
  await page.getByLabel('Số dư đầu (đ)', { exact: true }).fill('40000000');
  await page.getByRole('combobox', { name: 'Mục đích', exact: true }).selectOption('true');
  await saved(page);
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Khoản cố định/ }).click();
  await page.getByRole('button', { name: 'Thêm khoản cố định', exact: true }).click();
  await page.getByLabel('Tên', { exact: true }).fill('Tiền nhà');
  await page.getByLabel('Số tiền dự kiến (đ)').fill('3000000');
  await page.getByLabel('Ngày đến hạn').fill('2026-11-30');
  await saved(page);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: /^Dành tiết kiệm/ }).click();
  await page.getByRole('button', { name: 'Thêm mục tiêu', exact: true }).click();
  await page.getByLabel('Tên', { exact: true }).fill('Dự phòng');
  await page.getByLabel('Số tiền dự kiến (đ)').fill('1000000');
  await saved(page);
  const configured = await snapshot(page);
  const obligation = (configured.obligations[0] as { id: string }).id,
    reserve = (configured.reserves[0] as { id: string }).id,
    bank = (configured.wallets as { id: string; name: string }[]).find(
      (w) => w.name === 'Tiết kiệm B',
    )!.id;
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('3000000');
  await page.getByRole('button', { name: /Tùy chọn khác/ }).click();
  await page.getByRole('combobox', { name: 'Loại chi', exact: true }).selectOption('fixed');
  await page
    .getByRole('combobox', { name: 'Nghĩa vụ liên quan', exact: true })
    .selectOption(obligation);
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('1000000');
  await page.getByRole('combobox', { name: 'Ví nhận', exact: true }).selectOption(bank);
  await page.getByText('Tính chất và liên kết kế hoạch').click();
  await page.getByRole('combobox', { name: 'Khoản để dành', exact: true }).selectOption(reserve);
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await addExpense(page, '50000', 'Golden A lunch');
  const actual = (await snapshot(page)) as unknown as Snapshot;
  expect(actual.transactions).toHaveLength(3);
  expect(overview(actual, actual.periods[0], '2026-11-30')).toMatchObject({
    liquid: 3950000,
    protectedBalance: 41000000,
    assets: 44950000,
    available: 3950000,
    flexibleRemaining: 4450000,
    grossExpense: 3050000,
  });
  expect(report(actual, actual.periods[0])).toMatchObject({
    grossIncome: 0,
    grossExpense: 3050000,
    netExpense: 3050000,
  });
  await nav(page, 'Tổng quan');
  await expect(page.locator('.available-amount')).toHaveText('3.950.000 ₫');
  await expect(
    page.locator('.balance-summary').filter({ hasText: 'Trong ví để dành' }),
  ).toContainText('41.000.000 ₫');
  await nav(page, 'Ví');
  await expect(page.getByText('44.950.000 ₫', { exact: true })).toBeVisible();
});
