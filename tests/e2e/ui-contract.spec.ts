import { fillTransactionNote } from './helpers';
import { transactionSaveName } from '../transaction-ui';
import { test, expect } from '@playwright/test';
import { boot, normal, nav, snapshot } from './helpers';
import { tx } from '../fixture';
test('@e2e UX-002 UX-016 UX-019 UX-020 UX-033 no cap and empty screens remain actionable', async ({
  page,
}) => {
  const s = normal();
  s.periods[0].flexibleLimit = null;
  s.obligations = [];
  s.reserves = [];
  await boot(page, s);
  await expect(page.locator('.tracking-spending')).toContainText('Chi tiêu kỳ này');
  await expect(page.locator('.tracking-spending .available-amount')).toHaveText('0 ₫');
  await expect(page.locator('.tracking-totals')).toContainText('Thu nhập');
  await expect(page.getByRole('button', { name: 'Thiết lập ngân sách', exact: true })).toHaveCount(
    0,
  );
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Khoản cố định/ }).click();
  await expect(page.getByText('Chưa có khoản cố định')).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: /^Dành tiết kiệm/ }).click();
  await expect(page.getByText('Chưa có mục tiêu kỳ này')).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Ví');
  await expect(page.getByRole('heading', { name: 'Ví để dành', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ví chi tiêu', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Ngân hàng/ }).click();
  await page.getByRole('button', { name: 'Cập nhật số dư', exact: true }).click();
  await page.getByLabel('Số dư thực tế (đ)').fill('7950000');
  await expect(page.getByRole('dialog')).toContainText('-50.000 ₫');
  await expect(page.getByRole('dialog')).toContainText('7.950.000 ₫');
});
test('@e2e UX-017 UX-018 past plan explicitly labeled and negative refund report has text totals', async ({
  page,
}) => {
  const s = normal();
  s.periods.unshift({
    id: 'oct',
    start: '2026-10-01',
    endExclusive: '2026-11-01',
    flexibleLimit: 100000,
  });
  s.transactions = [
    tx({ id: 'old', amount: 100000, date: '2026-10-01' }),
    tx({ type: 'refund', refundOf: 'old', amount: 30000 }),
  ];
  await boot(page, s);
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: 'Kỳ trước' }).click();
  await expect(page.getByText('Bạn đang xem và chỉnh sửa kế hoạch kỳ quá khứ.')).toBeVisible();
  await page.getByRole('button', { name: 'Kỳ sau' }).click();
  await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
  await expect(page.getByText('-30.000 ₫', { exact: true })).toHaveCount(3);
  await expect(page.getByText('NaN', { exact: false })).toHaveCount(0);
});
test('@e2e UX-026 UX-027 UX-028 responsive large numbers, keyboard simulation, primary targets', async ({
  page,
}) => {
  const s = normal();
  s.wallets[0].openingBalance = 1e12;
  s.wallets[0].name = 'Ví có một tên rất dài cần xuống dòng hợp lý mà không đẩy mất số tiền';
  await page.setViewportSize({ width: 320, height: 568 });
  await boot(page, s);
  await nav(page, 'Ví');
  await expect(page.getByText('1.000.000.000.000 ₫', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const button of await page.getByRole('navigation').getByRole('button').all()) {
    const box = await button.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await nav(page, 'Thêm');
  await expect(page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true })).toHaveAttribute(
    'inputmode',
    'numeric',
  );
  await page.setViewportSize({ width: 320, height: 340 });
  await page
    .getByRole('dialog')
    .locator('.sheet-body')
    .evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
  const box = await page
    .getByRole('button', { name: transactionSaveName, exact: true })
    .boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(340);
  expect(box!.height).toBeGreaterThanOrEqual(44);
});
test('@e2e DATA-042 SEC-005 storage persistence denied reported and errors do not log financial marker', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.storage, 'persist', { value: async () => false });
    Object.defineProperty(navigator.storage, 'persisted', { value: async () => false });
  });
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text()));
  await boot(page, normal());
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  await page.getByRole('button', { name: 'Yêu cầu lưu trữ bền vững' }).click();
  await expect(
    page.getByText('Không được cấp hoặc không hỗ trợ lưu trữ bền vững', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Thêm');
  await fillTransactionNote(page, 'SECRET_TEST_123');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('0');
  await expect(page.getByRole('button', { name: transactionSaveName, exact: true })).toBeDisabled();
  expect(logs.some((l) => l.includes('SECRET_TEST_123'))).toBe(false);
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('50000');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const stored = await snapshot(page);
  expect(stored.transactions).toHaveLength(1);
  expect(stored.transactions[0]).toMatchObject({ amount: 50000, note: 'SECRET_TEST_123' });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  expect(await snapshot(page)).toEqual(stored);
});
test('@e2e UX-006 last-used active defaults and archived fallback are correct', async ({
  page,
}) => {
  const s = normal();
  s.wallets[1].name = 'Ví phụ';
  s.wallets[1].protected = false;
  s.wallets[1].openingBalance = 50000;
  s.categories.push({ ...s.categories[0], id: 'play', name: 'Giải trí' });
  await boot(page, s);
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('50000');
  await page.getByRole('button', { name: /^Ví\s/ }).click();
  await page.getByRole('button', { name: /^Ví phụ/ }).click();
  await page.getByRole('button', { name: 'Tất cả', exact: true }).click();
  await page
    .getByRole('button', { name: /^Giải trí/ })
    .last()
    .click();
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await nav(page, 'Thêm');
  await expect(page.getByRole('button', { name: /^Ví\s/ })).toContainText('Ví phụ');
  await expect(page.getByRole('button', { name: 'Giải trí', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await nav(page, 'Ví');
  await page.getByRole('button', { name: /^Ví phụ/ }).click();
  await page.getByRole('button', { name: /^Lưu trữ ví/ }).click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Danh mục/ }).click();
  await page
    .locator('.category-setting')
    .filter({ hasText: 'Giải trí' })
    .getByRole('button', { name: 'Lưu trữ', exact: true })
    .click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Thêm');
  await expect(page.getByRole('button', { name: /^Ví\s/ })).toContainText('Ngân hàng');
  await expect(page.getByRole('button', { name: 'Ăn uống', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
