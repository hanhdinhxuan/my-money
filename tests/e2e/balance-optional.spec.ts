import { test, expect } from '@playwright/test';
import { boot, completeOnboarding, nav, snapshot, addExpense } from './helpers';
import { balances } from '../../src/domain/finance';
import type { Snapshot } from '../../src/domain/model';
test('@e2e BAL-OPT blank balance never warns or shows a negative; entering it later gives the exact amount', async ({
  page,
}) => {
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await boot(page);
  await completeOnboarding(page);
  await addExpense(page, '45000', 'Bữa trưa');
  expect(dialogs).toEqual([]);
  const main = page.locator('main');
  await expect(page.locator('.tracking-spending .available-amount')).toHaveText('45.000 ₫');
  await expect(
    page.locator('.balance-summary').filter({ hasText: 'Trong ví chi tiêu' }),
  ).toContainText('Chưa nhập số dư');
  await expect(main).not.toContainText('-45.000');
  await expect(main).not.toContainText('Thiếu tiền');
  await nav(page, 'Ví');
  await expect(main).toContainText('Chưa nhập số dư');
  await expect(main).not.toContainText('Ví đang âm');
  await expect(main).not.toContainText('-45.000');
  await nav(page, 'Tổng quan');
  await page.getByRole('button', { name: 'Nhập số dư', exact: true }).click();
  await page.getByLabel('Số dư thực tế (đ)').fill('2000000');
  await page.getByRole('button', { name: 'Xác nhận số dư', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.locator('.balance-summary').filter({ hasText: 'Trong ví chi tiêu' }),
  ).toContainText('2.000.000 ₫');
  await expect(page.getByRole('button', { name: 'Nhập số dư', exact: true })).toHaveCount(0);
  await expect(page.locator('.tracking-spending .available-amount')).toHaveText('45.000 ₫');
  const s = (await snapshot(page)) as unknown as Snapshot;
  expect([...balances(s).values()]).toEqual([2000000]);
  expect(dialogs).toEqual([]);
});
test('@e2e BAL-OPT a wallet with an entered balance still asks before going negative', async ({
  page,
}) => {
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.accept();
  });
  await boot(page);
  await completeOnboarding(page, { opening: '10000' });
  await addExpense(page, '45000', 'Bữa trưa');
  expect(dialogs).toEqual([expect.stringContaining('làm số dư ví âm')]);
  await expect(
    page.locator('.balance-summary').filter({ hasText: 'Trong ví chi tiêu' }),
  ).toContainText('-35.000 ₫');
});
