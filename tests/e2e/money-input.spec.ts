import { fillTransactionNote } from './helpers';
import { transactionSaveName } from '../transaction-ui';
import { test, expect } from '@playwright/test';
import { boot, normal, nav, snapshot } from './helpers';
test('@e2e REG-0063 grouped amount typing, caret edits, draft recovery and exact integer commit', async ({
  page,
}) => {
  const s = normal();
  s.obligations = [];
  s.reserves = [];
  s.periods[0].flexibleLimit = null;
  await boot(page, s);
  await nav(page, 'Thêm');
  const amount = page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true });
  await amount.pressSequentially('1234567');
  await expect(amount).toHaveValue('1.234.567');
  await expect(page.locator('#amount-preview')).toHaveText('1.234.567 ₫');
  await amount.evaluate((input: HTMLInputElement) => input.setSelectionRange(2, 2));
  await amount.press('Backspace');
  await expect(amount).toHaveValue('234.567');
  await amount.fill('1,234,567');
  await expect(amount).toHaveValue('1.234.567');
  await fillTransactionNote(page, 'Kiểm tra phân cách tiền');
  const raw = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('money-draft:transaction')!),
  );
  expect(raw.amount).toBe('1234567');
  await page.screenshot({ path: 'artifacts/redesign/screenshots/REG-0063-grouped-entry.png' });
  await page.reload();
  await nav(page, 'Thêm');
  await expect(amount).toHaveValue('1.234.567');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const after = await snapshot(page);
  expect(after.transactions).toHaveLength(1);
  expect(after.transactions[0]).toMatchObject({
    amount: 1234567,
    type: 'expense',
    note: 'Kiểm tra phân cách tiền',
  });
  await nav(page, 'Ví');
  await expect(
    page
      .locator('.wallet-row')
      .filter({ has: page.locator('strong').filter({ hasText: /^Ngân hàng$/ }) }),
  ).toContainText('6.765.433 ₫');
});
test('@e2e REG-0063 grouped money inputs cover wallet, plan and reconciliation with signed integers', async ({
  page,
}) => {
  await boot(page, normal());
  await nav(page, 'Ví');
  await page.getByRole('button', { name: 'Thêm ví', exact: true }).click();
  await page.getByLabel('Tên ví', { exact: true }).fill('Ví định dạng');
  const opening = page.getByLabel('Số dư đầu (đ)', { exact: true });
  await opening.fill('-1234567');
  await expect(opening).toHaveValue('-1.234.567');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(
    (await snapshot(page)).wallets.find((w) => (w as { name: string }).name === 'Ví định dạng'),
  ).toMatchObject({ openingBalance: -1234567 });
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: 'Điều chỉnh ngân sách', exact: true }).click();
  const limit = page.getByLabel('Ngân sách chi tiêu (đ)', { exact: true });
  await limit.fill('4500000');
  await expect(limit).toHaveValue('4.500.000');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await snapshot(page)).periods[0]).toMatchObject({ flexibleLimit: 4500000 });
  await nav(page, 'Ví');
  await page.getByRole('button', { name: /^Ví định dạng/ }).click();
  await page.getByRole('button', { name: 'Cập nhật số dư', exact: true }).click();
  const actual = page.getByLabel('Số dư thực tế (đ)');
  await actual.fill('-1200000');
  await expect(actual).toHaveValue('-1.200.000');
  await expect(page.getByRole('dialog')).toContainText('34.567');
  await page.getByRole('button', { name: 'Xác nhận số dư', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await snapshot(page)).transactions.at(-1)).toMatchObject({
    type: 'adjustment',
    amount: 34567,
    adjustmentSign: 1,
  });
});
