import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { boot, normal, nav, snapshot } from './helpers';
import { tx } from '../fixture';
function tracking() {
  const s = normal();
  s.periods[0].flexibleLimit = null;
  s.obligations = [];
  s.reserves = [];
  return s;
}
test('@e2e TRACK-005 actual spending includes fixed and flexible expenses, excludes transfers, adjustments and opening balances', async ({
  page,
}) => {
  const s = tracking();
  s.transactions = [
    tx({ id: 'flex', amount: 100000 }),
    tx({ id: 'fixed', amount: 200000, budgetClass: 'fixed' }),
    tx({ id: 'refund', type: 'refund', refundOf: 'flex', amount: 30000 }),
    tx({ id: 'income', type: 'income', amount: 500000 }),
    tx({ id: 'transfer', type: 'transfer', toWalletId: 'b', amount: 1000000 }),
    tx({ id: 'adjustment', type: 'adjustment', adjustmentSign: -1, amount: 10000 }),
  ];
  await boot(page, s);
  const before = await snapshot(page);
  await expect(page.locator('.tracking-spending .available-amount')).toHaveText('270.000 ₫');
  for (const [label, amount] of [
    ['Thu nhập', '500.000 ₫'],
    ['Tổng chi', '300.000 ₫'],
    ['Hoàn tiền', '30.000 ₫'],
  ])
    await expect(page.locator('.tracking-totals .row').filter({ hasText: label })).toContainText(
      amount,
    );
  await expect(
    page.locator('.balance-summary').filter({ hasText: 'Trong ví chi tiêu' }),
  ).toContainText('7.220.000 ₫');
  await expect(
    page.locator('.balance-summary').filter({ hasText: 'Trong ví để dành' }),
  ).toContainText('41.000.000 ₫');
  await expect(page.locator('.tracking-commitments')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Chờ mua', exact: true })).toHaveCount(0);
  expect(await snapshot(page)).toEqual(before);
});
test('@e2e TRACK-006 historical spending and negative net refunds remain signed; balances are explicitly current', async ({
  page,
}) => {
  const s = tracking();
  s.wallets[0].openingBalance = -100000;
  s.periods.unshift({
    id: 'oct',
    start: '2026-10-01',
    endExclusive: '2026-11-01',
    flexibleLimit: null,
  });
  s.transactions = [
    tx({ id: 'old', amount: 100000, date: '2026-10-15' }),
    tx({ type: 'refund', refundOf: 'old', amount: 30000 }),
  ];
  await boot(page, s);
  await expect(page.locator('.tracking-spending .available-amount')).toHaveText('-30.000 ₫');
  await expect(
    page.locator('.balance-summary').filter({ hasText: 'Trong ví chi tiêu' }),
  ).toContainText('-170.000 ₫');
  await expect(page.locator('.notice')).toContainText('Thiếu tiền sau cam kết: 170.000 ₫');
  await page.getByRole('combobox', { name: 'Kỳ đang xem' }).selectOption('oct');
  await expect(page.locator('.tracking-spending .available-amount')).toHaveText('100.000 ₫');
  await expect(page.locator('main')).toContainText('Số dư ví là hiện tại');
  await expect(
    page.locator('.balance-summary').filter({ hasText: 'Trong ví chi tiêu' }),
  ).toContainText('-170.000 ₫');
});
test('@e2e TRACK-007 configured commitments stay accessible after recent transactions', async ({
  page,
}) => {
  const s = normal();
  s.periods[0].flexibleLimit = null;
  await boot(page, s);
  await expect(page.locator('.tracking-commitments')).toContainText('3.000.000 ₫');
  await expect(page.locator('.tracking-commitments')).toContainText('1.000.000 ₫');
  expect(
    await page
      .locator('.recent-list')
      .evaluate((el) =>
        Boolean(
          el.compareDocumentPosition(document.querySelector('.tracking-commitments')!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ),
  ).toBe(true);
  await page.getByRole('button', { name: 'Xem hóa đơn', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Khoản cố định', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Xem kế hoạch', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Kế hoạch', exact: true })).toBeVisible();
});
test('@e2e TRACK-008 add zero or positive budget later, clear it, and switch between budgeted and tracking periods', async ({
  page,
}) => {
  const s = tracking();
  s.periods.unshift({
    id: 'oct',
    start: '2026-10-01',
    endExclusive: '2026-11-01',
    flexibleLimit: 100000,
  });
  await boot(page, s);
  const before = await snapshot(page);
  for (const limit of ['0', '500000', '']) {
    await nav(page, 'Kế hoạch');
    await page.getByRole('button', { name: 'Điều chỉnh ngân sách', exact: true }).click();
    await page.getByLabel('Ngân sách chi tiêu (đ)', { exact: true }).fill(limit);
    await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await nav(page, 'Tổng quan');
    await expect(page.locator('.tracking-spending')).toHaveCount(limit === '' ? 1 : 0);
    await expect(page.locator('.available-amount')).toHaveText(
      limit === '500000' ? '500.000 ₫' : '0 ₫',
    );
  }
  await page.getByRole('combobox', { name: 'Kỳ đang xem' }).selectOption('oct');
  await expect(page.locator('.tracking-spending')).toHaveCount(0);
  await expect(page.locator('.available-amount')).toHaveText('Kỳ đã kết thúc');
  await page.getByRole('combobox', { name: 'Kỳ đang xem' }).selectOption('2026-11-01');
  await expect(page.locator('.tracking-spending')).toHaveCount(1);
  expect((await snapshot(page)).transactions).toEqual(before.transactions);
  expect((await snapshot(page)).wallets).toEqual(before.wallets);
});
for (const width of [320, 393])
  test('@e2e @a11y TRACK-009 readable tracking overview at ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 852 });
    const s = normal();
    s.periods[0].flexibleLimit = null;
    s.wallets[0].openingBalance = 1e12;
    s.transactions = [tx({ amount: 123456789012 })];
    await boot(page, s);
    await expect(page.locator('.tracking-spending .available-amount')).toHaveText(
      '123.456.789.012 ₫',
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: info.outputPath('tracking-' + width + '.png'), fullPage: true });
  });
