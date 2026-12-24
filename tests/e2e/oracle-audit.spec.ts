import { transactionSaveName } from '../transaction-ui';
import { test, expect, type Page } from '@playwright/test';
import { boot, normal, nav, snapshot } from './helpers';
import { tx } from '../fixture';

async function reports(page: Page) {
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
}
function reportFixture() {
  const s = normal();
  s.periods.unshift({
    id: 'oct',
    start: '2026-10-01',
    endExclusive: '2026-11-01',
    flexibleLimit: null,
  });
  s.categories.push(
    { ...s.categories[0], id: 'play', name: 'Chơi', sortOrder: 2 },
    { ...s.categories[0], id: 'other', name: 'Khác', sortOrder: 3 },
  );
  s.transactions = [
    tx({ id: 'income', type: 'income', amount: 200000, note: 'OR-income' }),
    tx({ id: 'eat', amount: 100000, note: 'OR-eat' }),
    tx({
      id: 'play',
      amount: 50000,
      categoryId: 'play',
      necessity: 'discretionary',
      note: 'OR-play',
    }),
    tx({ id: 'other', amount: 20000, categoryId: 'other', necessity: 'unknown', note: 'OR-other' }),
    tx({ id: 'refund', type: 'refund', refundOf: 'eat', amount: 30000, note: 'OR-refund' }),
    tx({ id: 'transfer', type: 'transfer', toWalletId: 'b', amount: 40000, note: 'OR-transfer' }),
    tx({
      id: 'adjustment',
      type: 'adjustment',
      amount: 10000,
      adjustmentSign: 1,
      note: 'OR-adjustment',
    }),
  ];
  return s;
}
test('@e2e REPORT-004 REPORT-005 REPORT-006 complete report comparison and exact filter exclusions', async ({
  page,
}) => {
  await boot(page, reportFixture());
  await reports(page);
  await expect(page.getByText(/Chưa có cơ sở so sánh với kỳ trước/)).toBeVisible();
  await expect(page.locator('.report-totals .row').filter({ hasText: 'Tổng chi' })).toContainText(
    '170.000 ₫',
  );
  await expect(page.locator('.report-totals .row').filter({ hasText: 'Thực chi' })).toContainText(
    '140.000 ₫',
  );
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Giao dịch');
  await expect(page.locator('.transaction-row')).toHaveCount(7);
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
  await page.getByRole('combobox', { name: 'Loại', exact: true }).selectOption('expense');
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await expect(page.locator('.transaction-row')).toHaveCount(3);
  for (const name of ['eat', 'play', 'other'])
    await expect(page.getByRole('button', { name: new RegExp('OR-' + name) })).toBeVisible();
  for (const name of ['income', 'refund', 'transfer', 'adjustment'])
    await expect(page.getByRole('button', { name: new RegExp('OR-' + name) })).toHaveCount(0);
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
  await page.getByRole('combobox', { name: 'Loại', exact: true }).selectOption('transfer');
  for (const wallet of ['a', 'b']) {
    if (wallet === 'b') await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
    await page.getByRole('combobox', { name: 'Ví', exact: true }).selectOption(wallet);
    await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
    await expect(page.locator('.transaction-row')).toHaveCount(1);
    await expect(page.getByRole('button', { name: /OR-transfer/ })).toBeVisible();
  }
});
test('@e2e REPORT-007 complete date interval includes both endpoints and excludes outside rows', async ({
  page,
}) => {
  const s = normal();
  s.transactions = [
    ['before', '09'],
    ['lower', '10'],
    ['middle', '15'],
    ['upper', '20'],
    ['after', '21'],
  ].map(([note, day]) => tx({ note, date: '2026-11-' + day }));
  await boot(page, s);
  await nav(page, 'Giao dịch');
  await expect(page.locator('.transaction-row')).toHaveCount(5);
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
  await page.getByLabel('Từ ngày').fill('2026-11-10');
  await page.getByLabel('Đến ngày').fill('2026-11-20');
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await expect(page.locator('.transaction-row')).toHaveCount(3);
  for (const name of ['lower', 'middle', 'upper'])
    await expect(page.getByRole('button', { name: new RegExp(name) })).toBeVisible();
  for (const name of ['before', 'after'])
    await expect(page.getByRole('button', { name: new RegExp(name) })).toHaveCount(0);
});
test('@e2e REPORT-010 REPORT-011 REPORT-012 complete edit used-category archive and delete preserve other groups', async ({
  page,
}) => {
  await boot(page, reportFixture());
  await page.getByRole('button', { name: /OR-other/ }).click();
  await page.getByRole('button', { name: 'Sửa giao dịch', exact: true }).click();
  await page.getByRole('combobox', { name: 'Danh mục' }).selectOption('play');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await reports(page);
  await expect(page.locator('.report-category').filter({ hasText: 'Chơi' })).toContainText(
    '70.000 ₫',
  );
  await expect(page.locator('.report-totals .row').filter({ hasText: 'Tổng chi' })).toContainText(
    '170.000 ₫',
  );
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Tổng quan');
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Danh mục/ }).click();
  await page
    .locator('.category-setting')
    .filter({ hasText: 'Chơi' })
    .getByRole('button', { name: 'Lưu trữ', exact: true })
    .click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await reports(page);
  await expect(page.locator('.report-category').filter({ hasText: 'Chơi' })).toContainText(
    '70.000 ₫',
  );
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Tất cả', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: /^Chơi\b/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await nav(page, 'Giao dịch');
  await page.getByRole('button', { name: /OR-other/ }).click();
  await page.getByRole('button', { name: /Xóa giao dịch 20.000/ }).click();
  await page.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await reports(page);
  await expect(page.locator('.report-category').filter({ hasText: 'Ăn uống' })).toContainText(
    '70.000 ₫',
  );
  await expect(page.locator('.report-category').filter({ hasText: 'Chơi' })).toContainText(
    '50.000 ₫',
  );
  await expect(page.locator('.report-totals .row').filter({ hasText: 'Tổng chi' })).toContainText(
    '150.000 ₫',
  );
  const s = await snapshot(page);
  expect(s.transactions).toHaveLength(6);
});
test('@e2e REPORT-013 complete empty report renders exact zeros and finite chart state', async ({
  page,
}) => {
  const s = normal();
  s.transactions = [];
  await boot(page, s);
  await reports(page);
  await expect(page.locator('.report-totals .row')).toHaveCount(4);
  for (const row of await page.locator('.report-totals .row').all())
    await expect(row.locator('strong')).toHaveText('0 ₫');
  await expect(page.locator('.report-category')).toHaveCount(0);
  await expect(page.getByText('Chưa có chi tiêu trong kỳ.')).toBeVisible();
  expect(await page.locator('main').innerText()).not.toMatch(/NaN|Infinity/);
});
test('@e2e WAL-003 WAL-005 WAL-006 WAL-014 complete wallet/category archive keeps historical labels and hides new choices', async ({
  page,
}) => {
  const s = normal();
  s.wallets[1] = { ...s.wallets[1], name: 'Ví phụ cũ', protected: false, openingBalance: 0 };
  s.transactions = [
    tx({ id: 'bi', type: 'income', walletId: 'b', amount: 50000, note: 'Archive-income' }),
    tx({ id: 'be', walletId: 'b', amount: 50000, note: 'Archive-expense' }),
  ];
  await boot(page, s);
  await nav(page, 'Ví');
  await page.getByRole('button', { name: /^Ví phụ cũ/ }).click();
  await page.getByRole('button', { name: /^Chỉnh sửa tên và loại ví/ }).click();
  await page.getByLabel('Tên ví', { exact: true }).fill('Ví phụ mới');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /^Lưu trữ ví/ }).click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Giao dịch');
  for (const note of ['Archive-income', 'Archive-expense'])
    await expect(page.getByRole('button', { name: new RegExp(note) })).toContainText('Ví phụ mới');
  expect((await snapshot(page)).transactions.map((t) => (t as { id: string }).id).sort()).toEqual([
    'be',
    'bi',
  ]);
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: /^Ví\s/ }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: /Ví phụ mới/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await nav(page, 'Tổng quan');
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Danh mục/ }).click();
  await page
    .locator('.category-setting')
    .filter({ hasText: 'Ăn uống' })
    .getByRole('button', { name: 'Lưu trữ', exact: true })
    .click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Giao dịch');
  await expect(page.getByRole('button', { name: /Archive-expense/ })).toContainText('Ăn uống');
  await nav(page, 'Thêm');
  await expect(page.getByText('Chưa có danh mục cho khoản này.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('1000');
  await expect(page.getByRole('button', { name: transactionSaveName, exact: true })).toBeDisabled();
});
test('@e2e UX-014 complete filtered history restores nonzero scroll and visible anchor after detail Back/Escape', async ({
  page,
}) => {
  const s = normal();
  s.transactions = Array.from({ length: 80 }, (_, i) =>
    tx({ id: 'row-' + String(i).padStart(3, '0'), note: 'Anchor ' + i, date: '2026-11-30' }),
  );
  await boot(page, s);
  await nav(page, 'Giao dịch');
  await page.getByLabel('Tìm ghi chú hoặc danh mục').fill('anchor');
  const target = page.getByRole('button', { name: /Anchor 40 / });
  await target.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  expect(before).toBeGreaterThan(0);
  for (const how of ['escape', 'back']) {
    await target.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    if (how === 'escape') await page.keyboard.press('Escape');
    else await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByLabel('Tìm ghi chú hoặc danh mục')).toHaveValue('anchor');
    expect(await page.evaluate(() => scrollY)).toBe(before);
    await expect(target).toBeInViewport();
  }
});
test('@e2e BUD-020 BUD-027 actual underfunded reserve and fixed-unlinked warnings after valid saving', async ({
  page,
}) => {
  const s = normal();
  s.wallets[1].openingBalance = 0;
  s.transactions = [
    tx({
      id: 'contribution',
      type: 'transfer',
      toWalletId: 'b',
      reserveId: 'reserve',
      amount: 1000000,
    }),
    tx({ id: 'withdraw', type: 'transfer', walletId: 'b', toWalletId: 'a', amount: 500000 }),
  ];
  await boot(page, s);
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Dành tiết kiệm/ }).click();
  await expect(page.getByText('Tiền để riêng hiện chưa đủ mục tiêu này.')).toBeVisible();
  await expect(page.locator('article').filter({ hasText: 'Dự phòng' })).toContainText(
    '1.000.000 ₫',
  );
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('100000');
  await page.getByRole('button', { name: /Tùy chọn khác/ }).click();
  await page.getByRole('combobox', { name: 'Loại chi', exact: true }).selectOption('fixed');
  await expect(
    page.getByText('Chi cố định chưa liên kết sẽ không giảm nghĩa vụ đang chờ.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await snapshot(page)).transactions).toHaveLength(3);
});
test('@e2e WISH-001 WISH-002 WISH-005 WISH-006 WISH-012 complete creation48h cancel dismiss and reload-derived states', async ({
  page,
}) => {
  const s = normal();
  s.wallets[0].openingBalance = 1000000;
  s.wallets[1].openingBalance = 0;
  s.obligations = [];
  s.reserves = [];
  s.periods[0].flexibleLimit = 600000;
  await boot(page, s);
  await page.clock.setFixedTime(new Date('2026-11-30T03:00:00.000Z'));
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Cân nhắc mua sắm/ }).click();
  await page.getByRole('button', { name: 'Thêm món đang cân nhắc' }).click();
  await page.getByLabel('Món đang cân nhắc', { exact: true }).fill('Tai nghe chuẩn');
  await page.getByLabel('Giá dự kiến (đ)').fill('500000');
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const made = await snapshot(page);
  expect(made.transactions).toHaveLength(0);
  expect(made.wishlist).toHaveLength(1);
  expect(made.wishlist[0]).toMatchObject({
    estimatedAmount: 500000,
    createdAt: '2026-11-30T03:00:00.000Z',
    reviewAfter: '2026-12-02T03:00:00.000Z',
    status: 'pending',
  });
  await expect(page.locator('.wishlist-forecast')).toContainText('100.000 ₫');
  await page.getByRole('button', { name: 'Xem xét lại', exact: true }).first().click();
  await page.getByRole('button', { name: 'Đã mua · Ghi giao dịch' }).click();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await snapshot(page)).transactions).toHaveLength(0);
  expect((await snapshot(page)).wishlist).toEqual(made.wishlist);
  await page.clock.setFixedTime(new Date('2026-12-02T02:59:59.000Z'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Cân nhắc mua sắm/ }).click();
  await expect(page.locator('.status-label', { hasText: /Đang chờ/ })).toBeVisible();
  expect((await snapshot(page)).wishlist[0]).toMatchObject({
    status: 'pending',
    reviewAfter: '2026-12-02T03:00:00.000Z',
  });
  await page.clock.setFixedTime(new Date('2026-12-02T03:00:00.000Z'));
  await page.reload();
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Cân nhắc mua sắm/ }).click();
  await expect(page.getByText('Đã đủ thời gian cân nhắc')).toBeVisible();
  expect((await snapshot(page)).transactions).toHaveLength(0);
  await page.getByRole('button', { name: 'Xem xét lại', exact: true }).first().click();
  await page.getByRole('button', { name: 'Bỏ qua món này', exact: true }).click();
  await expect(page.getByText('Đã bỏ qua')).toBeVisible();
  expect((await snapshot(page)).wishlist[0]).toMatchObject({ status: 'dismissed' });
  expect((await snapshot(page)).transactions).toHaveLength(0);
});
test('@e2e BUD-032 historical Home never labels current wallet balance as historical available money', async ({
  page,
}) => {
  const s = normal();
  s.periods.unshift({
    id: 'oct',
    start: '2026-10-01',
    endExclusive: '2026-11-01',
    flexibleLimit: 100000,
  });
  await boot(page, s);
  await page.getByRole('combobox', { name: 'Kỳ đang xem' }).selectOption('oct');
  await expect(
    page.getByText('Đang xem kỳ quá khứ. Số dư ví là hiện tại; không phải số dư cuối kỳ.'),
  ).toBeVisible();
  await expect(page.locator('.available-card')).not.toContainText('4.000.000 ₫');
  await expect(page.locator('.available-amount')).toHaveText('Kỳ đã kết thúc');
  await expect(page.locator('.daily-line')).toContainText('Chưa áp dụng');
});
test('@e2e WAL-013 complete stale reconcile preview displays new minus30000 and requires confirmation', async ({
  page,
  context,
}) => {
  const s = normal();
  s.wallets[0].openingBalance = 1000000;
  s.wallets[1].openingBalance = 0;
  s.obligations = [];
  s.reserves = [];
  await boot(page, s);
  await nav(page, 'Ví');
  await page.getByRole('button', { name: /^Ngân hàng/ }).click();
  await page.getByRole('button', { name: 'Cập nhật số dư', exact: true }).click();
  await page.getByLabel('Số dư thực tế (đ)').fill('950000');
  await expect(page.getByRole('dialog')).toContainText('-50.000 ₫');
  const writer = await context.newPage();
  await writer.clock.install({ time: new Date('2026-11-30T03:00:00Z') });
  await writer.goto('/');
  await expect(writer.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  await nav(writer, 'Thêm');
  await writer.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('20000');
  await writer.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(writer.getByRole('dialog')).toHaveCount(0);
  const before = await snapshot(page);
  await page.getByRole('button', { name: 'Xác nhận số dư' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
    'Xác nhận lại chênh lệch mới',
  );
  await expect(page.getByRole('dialog')).toContainText('-30.000 ₫');
  expect(await snapshot(page)).toEqual(before);
  await page.getByRole('button', { name: 'Xác nhận số dư' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const result = await snapshot(page);
  expect(result.transactions).toHaveLength(2);
  expect(result.transactions).toContainEqual(
    expect.objectContaining({
      type: 'adjustment',
      amount: 30000,
      adjustmentSign: -1,
      walletId: 'a',
    }),
  );
  await expect(page.locator('.available-amount')).toHaveText('950.000 ₫');
  await writer.close();
});
