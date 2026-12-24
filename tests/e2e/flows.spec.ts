import { origin } from './origin';
import { fillTransactionNote } from './helpers';
import { transactionSaveName } from '../transaction-ui';
import { test, expect } from '@playwright/test';
import { boot, completeOnboarding, normal, nav, addExpense, snapshot } from './helpers';
import { tx } from '../fixture';
import { overview, report } from '../../src/domain/finance';
import type { Snapshot } from '../../src/domain/model';
test('@e2e FLOW-001 UX-001 UX-005 UX-007 UX-008 UX-010 UX-011 UX-012 UX-013 UX-023 UX-025 UX-031 onboarding and golden flow', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await boot(page, normal());
  await expect(page.locator('.available-amount .money-amount')).toHaveCount(1);
  await expect(page.locator('.available-amount .money-amount')).toHaveText('4.000.000 ₫');
  await expect(page.locator('.daily-line .money-amount')).toHaveText('4.000.000 ₫');
  await nav(page, 'Thêm');
  await expect(page.getByRole('button', { name: transactionSaveName, exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  await expect(page.getByLabel('Ví nhận')).toBeVisible();
  await expect(page.getByText('Tất cả danh mục')).toHaveCount(0);
  await page.getByRole('button', { name: 'Thu nhập', exact: true }).click();
  await expect(page.getByLabel('Ví nhận')).toHaveCount(0);
  await page.getByRole('button', { name: 'Chi tiêu', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('3000000');
  await page.getByRole('button', { name: /Tùy chọn khác/ }).click();
  await page.getByRole('combobox', { name: 'Loại chi', exact: true }).selectOption('fixed');
  await page
    .getByRole('combobox', { name: 'Nghĩa vụ liên quan', exact: true })
    .selectOption('rent');
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('5.000.000 ₫', { exact: true })).toBeVisible();
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('1000000');
  await page.getByLabel('Ví nhận').selectOption('b');
  await page.getByText('Tính chất và liên kết kế hoạch').click();
  await page.getByRole('combobox', { name: 'Khoản để dành', exact: true }).selectOption('reserve');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await addExpense(page);
  await expect(page.locator('.available-amount')).toHaveText('3.950.000 ₫');
  const s = await snapshot(page);
  expect(s.transactions).toHaveLength(3);
  const actual = s as unknown as Snapshot;
  expect(overview(actual, actual.periods[0], '2026-11-30')).toMatchObject({
    liquid: 3950000,
    protectedBalance: 41000000,
    assets: 44950000,
    flexibleRemaining: 4450000,
    available: 3950000,
    grossExpense: 3050000,
  });
  expect(report(actual, actual.periods[0]).grossIncome).toBe(0);
  await page.locator('.transaction-row').filter({ hasText: 'Ăn trưa' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});
test('@e2e FLOW-002 expense edit refund and dependent deletion', async ({ page }) => {
  await boot(page);
  await completeOnboarding(page, { name: 'Ngân hàng', opening: '1000000', cap: '4500000' });
  await addExpense(page);
  await page.locator('.transaction-row').filter({ hasText: 'Ăn trưa' }).click();
  await page.getByRole('button', { name: 'Sửa giao dịch', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('80000');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await page.locator('.transaction-row').filter({ hasText: 'Ăn trưa' }).click();
  const intermediate = (await snapshot(page)) as unknown as Snapshot;
  expect(intermediate.transactions).toHaveLength(1);
  expect(intermediate.transactions[0].amount).toBe(80000);
  expect(overview(intermediate, intermediate.periods[0], '2026-11-30').liquid).toBe(920000);
  expect(report(intermediate, intermediate.periods[0]).grossExpense).toBe(80000);
  await page.getByRole('button', { name: 'Ghi hoàn tiền', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('30000');
  await fillTransactionNote(page, 'Hoàn một phần');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.locator('.available-amount')).toHaveText('950.000 ₫');
  const refunded = (await snapshot(page)) as unknown as Snapshot;
  expect(report(refunded, refunded.periods[0])).toMatchObject({
    grossExpense: 80000,
    netExpense: 50000,
  });
  await page.getByRole('button', { name: /Hoàn một phần/ }).click();
  await page.getByRole('button', { name: /Xóa giao dịch 30.000/ }).click();
  await page.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('.transaction-row').filter({ hasText: 'Ăn trưa' }).click();
  await page.getByRole('button', { name: /Xóa giao dịch 80.000/ }).click();
  await page.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await snapshot(page)).transactions).toHaveLength(0);
  await expect(page.locator('.available-amount')).toHaveText('1.000.000 ₫');
});
test('@e2e FLOW-004 UX-003 UX-004 budget overrun and explanation', async ({ page }) => {
  await boot(page);
  await completeOnboarding(page, { opening: '1000000', cap: '100000' });
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('150000');
  await fillTransactionNote(page, 'Ăn trưa');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vượt ngân sách kỳ', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Xác nhận ghi thực tế', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.available-amount')).toHaveText('0 ₫');
  await expect(page.getByText(/Đã vượt ngân sách 50.000/)).toBeVisible();
  await expect(page.getByText('Ngân sách còn -50.000 ₫')).toBeVisible();
  await page.getByRole('button', { name: 'Giải thích cách tính' }).click();
  await expect(page.getByRole('dialog')).toContainText('tối thiểu 0');
  await page.getByRole('button', { name: 'Đóng', exact: true }).last().click();
  const overrun = (await snapshot(page)) as unknown as Snapshot;
  expect(overview(overrun, overrun.periods[0], '2026-11-30')).toMatchObject({
    available: 0,
    liquid: 850000,
    flexibleRemaining: -50000,
    grossExpense: 150000,
  });
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
  await expect(page.locator('.report-totals .row').filter({ hasText: 'Tổng chi' })).toContainText(
    '150.000 ₫',
  );
});
test('@e2e REPORT-005 REPORT-006 REPORT-007 REPORT-008 REPORT-009 UX-014 UX-015 search and filter preserved', async ({
  page,
}) => {
  const s = normal();
  s.transactions = [
    tx({ id: 'coffee', note: 'Cà phê', date: '2026-11-01' }),
    tx({
      id: 'transfer',
      type: 'transfer',
      toWalletId: 'b',
      categoryId: undefined,
      budgetClass: undefined,
      necessity: undefined,
    }),
  ];
  await boot(page, s);
  await nav(page, 'Giao dịch');
  await page.getByLabel('Tìm ghi chú hoặc danh mục').fill('ca phe');
  await expect(page.getByRole('button', { name: /Cà phê/ })).toBeVisible();
  await page.getByRole('button', { name: /Cà phê/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Tìm ghi chú hoặc danh mục')).toHaveValue('ca phe');
  await page.getByLabel('Tìm ghi chú hoặc danh mục').fill('khong co');
  await expect(page.getByText('Không có giao dịch phù hợp.')).toBeVisible();
  await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).first().click();
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
  await page.getByRole('combobox', { name: 'Loại', exact: true }).selectOption('transfer');
  await page.getByRole('combobox', { name: 'Ví', exact: true }).selectOption('b');
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await expect(page.getByRole('button', { name: /Chuyển ví/ })).toHaveCount(1);
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
  await page.getByRole('combobox', { name: 'Loại', exact: true }).selectOption('expense');
  await page.getByRole('combobox', { name: 'Ví', exact: true }).selectOption('a');
  await page.getByLabel('Từ ngày').fill('2026-11-01');
  await page.getByLabel('Đến ngày').fill('2026-11-01');
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await expect(page.getByRole('button', { name: /Cà phê/ })).toHaveCount(1);
});
test('@e2e SEC-001 SEC-002 SEC-004 SEC-007 PWA-010 no external requests or injected HTML', async ({
  page,
}) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(origin)) external.push(r.url());
  });
  const s = normal();
  s.categories[0].name = '<img src=x onerror=alert(1)>';
  s.transactions = [tx({ note: '<script>window.pwned=true</script> SECRET_TEST_123' })];
  await boot(page, s);
  await expect(page.getByRole('button', { name: /SECRET_TEST_123/ })).toBeVisible();
  expect(await page.evaluate(() => Object.hasOwn(window, 'pwned'))).toBe(false);
  expect(await page.locator('img').count()).toBe(0);
  expect(external).toEqual([]);
});
test('@offline @e2e PWA-002 PWA-003 PWA-009 DATA-001 production shell survives offline CRUD', async ({
  page,
  context,
}) => {
  await boot(page, normal());
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  await addExpense(page, '50000', 'Ngoại tuyến');
  await expect(page.locator('.available-amount')).toHaveText('3.950.000 ₫');
  await page.reload();
  await expect(page.getByRole('button', { name: /Ngoại tuyến/ })).toBeVisible();
  await context.setOffline(false);
  await page.reload();
  expect((await snapshot(page)).transactions).toHaveLength(1);
});
test('@e2e FLOW-005 full salary/savings/rent/refund/reconcile exact final oracle', async ({
  page,
}) => {
  const s = normal();
  s.wallets.forEach((w) => (w.openingBalance = 0));
  s.obligations[0].plannedAmount = 3500000;
  s.reserves[0].plannedAmount = 3000000;
  await boot(page, s);
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Thu nhập', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('15000000');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('3000000');
  await page.getByRole('combobox', { name: 'Ví nhận', exact: true }).selectOption('b');
  await page.getByText('Tính chất và liên kết kế hoạch').click();
  await page.getByRole('combobox', { name: 'Khoản để dành', exact: true }).selectOption('reserve');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('3500000');
  await fillTransactionNote(page, 'Tiền nhà');
  await page.getByRole('button', { name: /Tùy chọn khác/ }).click();
  await page.getByRole('combobox', { name: 'Loại chi', exact: true }).selectOption('fixed');
  await page
    .getByRole('combobox', { name: 'Nghĩa vụ liên quan', exact: true })
    .selectOption('rent');
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await addExpense(page, '1000000', 'Sinh hoạt');
  await page.getByRole('button', { name: /Sinh hoạt/ }).click();
  await page.getByRole('button', { name: 'Ghi hoàn tiền', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('100000');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.locator('.balance-summary').filter({ hasText: 'Trong ví chi tiêu' }),
  ).toContainText('7.600.000 ₫');
  await nav(page, 'Ví');
  await page.getByRole('button', { name: /^Ngân hàng/ }).click();
  await page.getByRole('button', { name: 'Cập nhật số dư', exact: true }).click();
  await page.getByLabel('Số dư thực tế (đ)').fill('7550000');
  await expect(page.getByRole('dialog')).toContainText('-50.000 ₫');
  await page.getByRole('button', { name: 'Xác nhận số dư' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const reconciled = (await snapshot(page)) as unknown as Snapshot;
  expect(reconciled.transactions).toContainEqual(
    expect.objectContaining({ type: 'adjustment', amount: 50000, adjustmentSign: -1 }),
  );
  expect(overview(reconciled, reconciled.periods[0], '2026-11-30').protectedBalance).toBe(3000000);
  await expect(page.locator('.available-amount')).toHaveText('7.550.000 ₫');
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await expect(page.locator('.wallet-total')).toContainText('10.550.000 ₫');
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
  await expect(
    page.locator('.report-totals').getByText('15.000.000 ₫', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('4.500.000 ₫', { exact: true })).toBeVisible();
  await expect(page.getByText('100.000 ₫', { exact: true })).toBeVisible();
  await expect(page.getByText('4.400.000 ₫', { exact: true })).toHaveCount(3);
});
test('@e2e WISH-001 WISH-012 FLOW-006 wishlist created with 48h default and persisted without auto purchase', async ({
  page,
}) => {
  await boot(page, normal());
  await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
  await page.getByRole('button', { name: 'Thêm món đang cân nhắc' }).click();
  await page.getByLabel('Món đang cân nhắc', { exact: true }).fill('Tai nghe');
  await page.getByLabel('Giá dự kiến (đ)').fill('500000');
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const s = await snapshot(page);
  const w = s.wishlist[0] as { createdAt: string; reviewAfter: string; status: string };
  expect(Date.parse(w.reviewAfter) - Date.parse(w.createdAt)).toBe(48 * 3600000);
  expect(w.status).toBe('pending');
  await page.reload();
  await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
  await expect(page.getByText('Tai nghe', { exact: true })).toBeVisible();
  expect((await snapshot(page)).transactions).toHaveLength(0);
});
test('@e2e UX-021 FLOW-006 complete wishlist convert/delete plus recurring rollover/reload idempotence', async ({
  page,
}) => {
  await boot(page, normal());
  await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
  await page.getByRole('button', { name: 'Thêm món đang cân nhắc' }).click();
  await page.getByLabel('Món đang cân nhắc', { exact: true }).fill('Tai nghe để kiểm thử');
  await page.getByLabel('Giá dự kiến (đ)').fill('500000');
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Xem xét lại', exact: true }).first().click();
  await page.getByRole('button', { name: 'Đã mua · Ghi giao dịch' }).click();
  await page.getByLabel('Tôi xác nhận đã thực sự mua món này').check();
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Đã mua', { exact: true })).toBeVisible();
  let data = await snapshot(page);
  expect(data.transactions).toHaveLength(1);
  expect((data.wishlist[0] as { transactionId: string }).transactionId).toBe(
    (data.transactions[0] as { id: string }).id,
  );
  const converted = data as unknown as Snapshot;
  expect(overview(converted, converted.periods[0], '2026-11-30')).toMatchObject({
    liquid: 7500000,
    protectedBalance: 40000000,
    assets: 47500000,
    available: 3500000,
    grossExpense: 500000,
  });
  expect(report(converted, converted.periods[0])).toMatchObject({
    grossExpense: 500000,
    netExpense: 500000,
    grossIncome: 0,
  });
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: /Tai nghe để kiểm thử/ }).click();
  await page.getByRole('button', { name: /Xóa giao dịch 500.000/ }).click();
  await page.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const reversed = (await snapshot(page)) as unknown as Snapshot;
  expect(overview(reversed, reversed.periods[0], '2026-11-30')).toMatchObject({
    liquid: 8000000,
    protectedBalance: 40000000,
    assets: 48000000,
    available: 4000000,
    grossExpense: 0,
  });
  expect(report(reversed, reversed.periods[0]).netExpense).toBe(0);
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Khoản định kỳ/ }).click();
  await page.getByRole('button', { name: 'Thêm khoản định kỳ', exact: true }).click();
  await page.getByLabel('Tên', { exact: true }).fill('Điện thoại hàng tháng');
  await page.getByLabel('Số tiền dự kiến (đ)').fill('100000');
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.clock.setFixedTime(new Date('2026-12-01T03:00:00.000Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(async () => (await snapshot(page)).periods.length).toBe(2);
  data = await snapshot(page);
  const templates = data.templates as { id: string }[];
  expect(
    (data.obligations as { templateId?: string }[]).filter((o) => o.templateId === templates[0].id),
  ).toHaveLength(1);
  expect(data.transactions).toHaveLength(0);
  const rolled = data as unknown as Snapshot;
  expect(overview(rolled, rolled.periods[1], '2026-12-01')).toMatchObject({
    liquid: 8000000,
    protectedBalance: 40000000,
    assets: 48000000,
    obligations: 3100000,
    reserves: 0,
    available: 4900000,
    grossExpense: 0,
  });
  expect(data.wishlist[0] as { status: string; transactionId?: string }).toMatchObject({
    status: 'pending',
  });
  expect((data.wishlist[0] as { transactionId?: string }).transactionId).toBeUndefined();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  data = await snapshot(page);
  expect(
    (data.obligations as { templateId?: string }[]).filter((o) => o.templateId === templates[0].id),
  ).toHaveLength(1);
  expect(data.transactions).toHaveLength(0);
  expect(data).toEqual(rolled);
  await expect(page.locator('.tracking-spending .available-amount')).toHaveText('0 ₫');
  await expect(page.locator('.tracking-commitments')).toContainText('3.100.000 ₫');
});
