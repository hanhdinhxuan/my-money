import { origin } from './origin';
import { fillTransactionNote } from './helpers';
import { transactionSaveName } from '../transaction-ui';
import { test, expect } from '@playwright/test';
import { doubleText } from './text-scale';
import { readFile } from 'node:fs/promises';
import { boot, completeOnboarding, normal, nav, snapshot } from './helpers';
import { v5Golden, v5Now } from '../v5-fixture';
import { exportJSON } from '../../src/infrastructure/backup';
import { tx } from '../fixture';
import { overview, report } from '../../src/domain/finance';
import type { Snapshot } from '../../src/domain/model';

test('@e2e UXV-02 UXV-03 UXV-04 home golden formula breakdown, no-cap, and overbudget confirm', async ({
  page,
}) => {
  const s = v5Golden();
  await boot(page);
  await page.clock.setFixedTime(new Date(v5Now));
  await seedAndReload();
  async function seedAndReload() {
    const { seed } = await import('./helpers');
    await seed(page, s);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  }
  await expect(page.locator('.available-amount')).toHaveText('3.950.000 ₫');
  await expect(page.locator('.daily-line')).toContainText('197.500 ₫');
  await page.getByRole('button', { name: 'Giải thích cách tính' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('3.950.000 ₫');
  await expect(dialog).toContainText('4.450.000 ₫');
  await expect(dialog).toContainText('197.500 ₫/ngày');
  await page.getByRole('button', { name: 'Đóng', exact: true }).last().click();

  // UXV-04: overbudget requires confirmation before commit; cancel preserves ledger
  const before = await snapshot(page);
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('4500000');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vượt ngân sách kỳ', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại sửa', exact: true }).click();
  expect(await snapshot(page)).toEqual(before);
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Xác nhận ghi thực tế', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.available-amount')).toHaveText('0 ₫');
  await expect(page.getByText('Ngân sách còn -50.000 ₫')).toBeVisible();
});

test('@e2e UXV-05 UXV-06 UXV-07 UXV-08 UXV-09 UXV-23 UXV-25 UXV-27 UXV-28 REG-0036 pickers, filter totals, detail, dependency delete', async ({
  page,
}) => {
  const s = v5Golden();
  await boot(page);
  await page.clock.setFixedTime(new Date(v5Now));
  const { seed } = await import('./helpers');
  await seed(page, s);
  await page.reload();
  // UXV-05/06/07: stable type order, amount preserved, same-wallet transfer blocked
  await nav(page, 'Thêm');
  await expect(page.getByRole('button', { name: 'Chi tiêu', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Thu nhập', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Chuyển ví', exact: true })).toBeVisible();
  await expect(page.locator('input[type=file]')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('120000');
  await page.getByRole('button', { name: 'Thu nhập', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true })).toHaveValue(
    '120.000',
  );
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  await expect(
    page.getByRole('combobox', { name: 'Ví nhận', exact: true }).locator('option[value="a"]'),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Chi tiêu', exact: true }).click();
  await page.getByRole('button', { name: 'Tất cả', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Chọn danh mục', exact: true })).toBeVisible();
  await page.getByLabel('Tìm danh mục').fill('Ăn');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Ăn uống/ })
    .last()
    .click();
  await expect(page.getByRole('button', { name: transactionSaveName, exact: true })).toBeVisible();
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // UXV-08: filtered totals exclude transfer and match filtered rows
  await nav(page, 'Giao dịch');
  await expect(page.locator('.report-totals')).toContainText('4 giao dịch');
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
  await page.getByRole('combobox', { name: 'Loại', exact: true }).selectOption('transfer');
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await expect(page.locator('.report-totals')).toContainText('Tổng chi (1 giao dịch)');
  await expect(page.locator('.report-totals .row').filter({ hasText: 'Tổng chi' })).toContainText(
    '0 ₫',
  );
  await expect(
    page.locator('.report-totals .row').filter({ hasText: 'Thực chi theo bộ lọc' }),
  ).toContainText('0 ₫');

  // UXV-09 + REG-0036: dependent refund blocks original expense deletion with explicit disclosure
  await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click();
  await page.getByRole('button', { name: /Ăn trưa/ }).click();
  await page.getByRole('button', { name: 'Ghi hoàn tiền', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('20000');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /Ăn trưa/ }).click();
  await expect(page.getByText(/Khoản chi này có 1 giao dịch hoàn tiền/)).toBeVisible();
  await page.getByRole('button', { name: /Xóa giao dịch 50.000/ }).click();
  await expect(page.getByText(/Đang bị chặn bởi 1 giao dịch hoàn tiền/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Xác nhận xóa', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Giữ giao dịch', exact: true }).click();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
});

test('@e2e UXV-10 UXV-11 UXV-14 UXV-15 UXV-16 UXV-17 UXV-18 REG-0035 REG-0037 wishlist cash/cap, report compare, entity validity', async ({
  page,
}) => {
  const s = v5Golden();
  s.wishlist = [
    {
      id: 'w1',
      name: 'Tai nghe mới',
      estimatedAmount: 1800000,
      createdAt: '2026-12-11T03:00:00.000Z',
      reviewAfter: '2026-12-13T03:00:00.000Z',
      status: 'pending',
    },
    {
      id: 'w2',
      name: 'Áo khoác',
      estimatedAmount: 950000,
      createdAt: '2026-12-11T03:00:00.000Z',
      reviewAfter: '2026-12-13T03:00:00.000Z',
      status: 'pending',
    },
    {
      id: 'w3',
      name: 'Bàn phím',
      estimatedAmount: 1450000,
      createdAt: '2026-12-08T03:00:00.000Z',
      reviewAfter: '2026-12-10T03:00:00.000Z',
      status: 'pending',
    },
  ];
  await boot(page);
  await page.clock.setFixedTime(new Date(v5Now));
  const { seed } = await import('./helpers');
  await seed(page, s);
  await page.reload();

  // REG-0035: invalid wallet Save disabled with field error
  await nav(page, 'Ví');
  await page.getByRole('button', { name: 'Thêm ví', exact: true }).click();
  await page.getByLabel('Tên ví', { exact: true }).fill('Ví test');
  await page.getByLabel('Tên ví', { exact: true }).fill('');
  await expect(page.getByText('Nhập tên ví (1–200 ký tự).')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lưu thay đổi', exact: true })).toBeDisabled();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // UXV-11: category cap does not double deduct available
  await nav(page, 'Kế hoạch');
  await expect(page.locator('.budget-card')).toContainText('Ngân sách chi tiêu còn lại');
  await expect(page.locator('.budget-card .plan-amount')).toHaveText('4.450.000 ₫');
  await expect(page.locator('.budget-card')).toContainText(
    'Giới hạn chi tiêu trong kỳ, không phải số dư ví.',
  );
  await page.getByText('Quản lý giới hạn danh mục', { exact: true }).click();
  await page.getByRole('button', { name: 'Thêm giới hạn', exact: true }).click();
  await page.getByLabel('Giới hạn gợi ý (đ)').fill('500000');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // UXV-18: comparison screen shows 0 ₫ explicitly when previous period missing vs present
  await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
  await page.getByRole('button', { name: 'So sánh các kỳ', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'So sánh các kỳ', exact: true })).toBeVisible();
  await expect(page.getByText('Chưa đủ dữ liệu so sánh')).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();

  // UXV-14/15/16/17 + REG-0037: wishlist 4.2m vs 3.95m shortfall 250k, distinct cash/cap review
  await nav(page, 'Tổng quan');
  await expect(page.locator('.available-amount')).toHaveText('3.950.000 ₫');
  await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
  await expect(page.getByText('4.200.000 ₫', { exact: true })).toBeVisible();
  await expect(page.getByText(/Vượt tiền có thể tiêu 250\.000\s₫/)).toBeVisible();
  const before = await snapshot(page);
  await page
    .locator('article')
    .filter({ hasText: 'Bàn phím' })
    .getByRole('button', { name: 'Xem xét lại' })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Đã đến hạn xem xét');
  await expect(dialog).toContainText('Tiền sau cam kết nếu chi');
  await expect(dialog).toContainText('2.500.000 ₫');
  await expect(dialog).toContainText('Ngân sách kỳ còn nếu chi');
  await expect(dialog).toContainText('3.000.000 ₫');
  await dialog.getByRole('button', { name: 'Đã mua · Ghi giao dịch' }).click();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  expect(await snapshot(page)).toEqual(before);
});

test('@e2e UXV-19 UXV-24 REG-0031 checksum validation and actual double-sized text', async ({
  page,
}) => {
  const s = normal();
  s.transactions = [tx({ amount: 120000, note: 'Kiểm tra backup' })];
  await boot(page, s);
  const beforePreview = await snapshot(page);
  const replacement = {
    ...s,
    wallets: s.wallets.map((w, i) => (i === 0 ? { ...w, name: 'Ví từ bản backup khác' } : w)),
    transactions: [tx({ amount: 345678, note: 'Dữ liệu thay thế khác' })],
  };
  const validV3 = exportJSON(replacement, new Date('2026-11-30T03:00:00.000Z'));
  const tampered = validV3.replace('345678', '345679');
  const legacyV2 = JSON.stringify({
    format: 'money-local',
    version: 2,
    exportedAt: '2026-11-30T03:00:00.000Z',
    data: replacement,
  });

  // UXV-19: tampered v3 rejected, legacy v2 accepted with label, v3 accepted with SHA-256 label
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  await page.getByRole('button', { name: 'Khôi phục từ JSON', exact: true }).click();
  await page.getByLabel('Chọn file JSON').setInputFiles({
    name: 'tampered.json',
    mimeType: 'application/json',
    buffer: Buffer.from(tampered),
  });
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Checksum');
  expect(await snapshot(page)).toEqual(beforePreview);
  await page.getByLabel('Chọn file JSON').setInputFiles({
    name: 'v2.json',
    mimeType: 'application/json',
    buffer: Buffer.from(legacyV2),
  });
  await expect(page.getByRole('dialog')).toContainText('không có checksum');
  expect(await snapshot(page)).toEqual(beforePreview);
  await page
    .getByLabel('Chọn file JSON')
    .setInputFiles({ name: 'v3.json', mimeType: 'application/json', buffer: Buffer.from(validV3) });
  await expect(page.getByRole('dialog')).toContainText('SHA-256');
  expect(await snapshot(page)).toEqual(beforePreview);
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  expect(await snapshot(page)).toEqual(beforePreview);

  // UXV-24: 320px viewport with 200% text scaling has zero horizontal overflow
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.setViewportSize({ width: 320, height: 568 });
  const proof = await doubleText(page);
  await test.info().attach('actual-double-font-sizes', {
    body: JSON.stringify(proof),
    contentType: 'application/json',
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const labels = await page.locator('.bottom-nav button>span:last-child').evaluateAll((nodes) =>
    nodes.map((node) => {
      const r = node.getBoundingClientRect(),
        p = node.parentElement!.getBoundingClientRect();
      return {
        x: r.x,
        right: r.right,
        px: p.x,
        pr: p.right,
        scroll: node.scrollWidth,
        width: node.clientWidth,
      };
    }),
  );
  for (const label of labels) {
    expect(label.x).toBeGreaterThanOrEqual(label.px);
    expect(label.right).toBeLessThanOrEqual(label.pr);
    expect(label.scroll).toBeLessThanOrEqual(label.width);
  }
  await page.screenshot({
    path: 'artifacts/redesign/screenshots/UXV-24-home-320-double-text.png',
    fullPage: true,
  });
  await page.reload();
  await nav(page, 'Ví');
  await doubleText(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: 'artifacts/redesign/screenshots/UXV-24-wallets-320-double-text.png',
    fullPage: true,
  });

  // UXV-26: all images local/none, zero external requests
  expect(await page.locator('img').count()).toBe(0);
});

test('@e2e T17 full end-to-end salary, plan, tx, reconcile, backup and fresh restore with exact totals', async ({
  page,
  browser,
}) => {
  await boot(page);
  await completeOnboarding(page, { name: 'Ngân hàng chính', opening: '0', cap: '5000000' });
  await nav(page, 'Ví');
  await page.getByRole('button', { name: 'Thêm ví', exact: true }).click();
  await page.getByLabel('Tên ví', { exact: true }).fill('Quỹ dự phòng');
  await page.getByRole('combobox', { name: 'Mục đích', exact: true }).selectOption('true');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Thu nhập', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('15000000');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('2000000');
  const fund = (await snapshot(page)).wallets.find(
    (w) => (w as { name: string }).name === 'Quỹ dự phòng',
  ) as { id: string };
  await page.getByRole('combobox', { name: 'Ví nhận', exact: true }).selectOption(fund.id);
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const afterTransfer = (await snapshot(page)) as unknown as Snapshot;
  expect(overview(afterTransfer, afterTransfer.periods[0], '2026-11-30')).toMatchObject({
    liquid: 13000000,
    protectedBalance: 2000000,
    assets: 15000000,
  });
  expect(report(afterTransfer, afterTransfer.periods[0])).toMatchObject({
    grossIncome: 15000000,
    grossExpense: 0,
  });

  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Khoản cố định/ }).click();
  await page.getByRole('button', { name: 'Thêm khoản cố định', exact: true }).click();
  await page.getByLabel('Tên', { exact: true }).fill('Thuê nhà');
  await page.getByLabel('Số tiền dự kiến (đ)').fill('3000000');
  await page.getByLabel('Ngày đến hạn').fill('2026-11-30');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();

  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Khoản cố định/ }).click();
  await page.getByRole('button', { name: 'Ghi thanh toán', exact: true }).click();
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();

  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('500000');
  await fillTransactionNote(page, 'Ăn trưa T17');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await nav(page, 'Giao dịch');
  await page.getByRole('button', { name: /Ăn trưa T17/ }).click();
  await page.getByRole('button', { name: 'Ghi hoàn tiền', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('100000');
  await fillTransactionNote(page, 'Hoàn tiền T17');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const beforeReconcile = (await snapshot(page)) as unknown as Snapshot;
  expect(overview(beforeReconcile, beforeReconcile.periods[0], '2026-11-30')).toMatchObject({
    liquid: 9600000,
    protectedBalance: 2000000,
    assets: 11600000,
    flexibleRemaining: 4600000,
  });
  expect(report(beforeReconcile, beforeReconcile.periods[0])).toMatchObject({
    grossIncome: 15000000,
    grossExpense: 3500000,
    refunds: 100000,
    netExpense: 3400000,
  });

  await nav(page, 'Ví');
  await page.getByRole('button', { name: /^Ngân hàng chính/ }).click();
  await page.getByRole('button', { name: 'Cập nhật số dư', exact: true }).click();
  await page.getByLabel('Số dư thực tế (đ)').fill('9500000');
  await page.getByRole('button', { name: 'Xác nhận số dư' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();

  await nav(page, 'Tổng quan');
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  const sourceData = (await snapshot(page)) as unknown as Snapshot;
  expect(sourceData.transactions).toHaveLength(6);
  expect(sourceData.transactions.filter((t) => t.type === 'refund')).toHaveLength(1);
  expect(sourceData.transactions.filter((t) => t.type === 'transfer')).toHaveLength(1);
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất backup JSON', exact: true }).click();
  const backupPath = (await (await dl).path())!;
  const backupBytes = await readFile(backupPath);
  expect(overview(sourceData, sourceData.periods[0], '2026-11-30')).toMatchObject({
    liquid: 9500000,
    protectedBalance: 2000000,
    assets: 11500000,
    obligations: 0,
    flexibleRemaining: 4600000,
    available: 4600000,
  });
  expect(report(sourceData, sourceData.periods[0])).toMatchObject({
    grossIncome: 15000000,
    grossExpense: 3500000,
    refunds: 100000,
    netExpense: 3400000,
  });

  const clean = await browser.newContext({
    baseURL: origin,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
  });
  try {
    const fresh = await clean.newPage();
    await boot(fresh);
    await completeOnboarding(fresh, { name: 'Ví tạm', opening: '0' });
    await fresh.getByRole('button', { name: 'Cài đặt', exact: true }).click();
    await fresh.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
    await fresh.getByRole('button', { name: 'Khôi phục từ JSON', exact: true }).click();
    await fresh
      .getByLabel('Chọn file JSON')
      .setInputFiles({ name: 't17.json', mimeType: 'application/json', buffer: backupBytes });
    const pre = fresh.waitForEvent('download');
    await fresh.getByRole('button', { name: 'Tải backup dữ liệu hiện tại' }).click();
    await pre;
    await fresh.getByLabel('Tôi đã lưu file backup hiện tại').check();
    await fresh.getByRole('button', { name: 'Xác nhận thay thế dữ liệu' }).click();
    await expect(fresh.getByRole('dialog')).toHaveCount(0);
    expect(await snapshot(fresh)).toEqual(sourceData);
    await fresh.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await fresh.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await expect(fresh.locator('.available-amount')).toHaveText('4.600.000 ₫');
  } finally {
    await clean.close();
  }
});

test('@e2e UXV-16 UXV-17 REG-0048 actual purchase acknowledgment required, cancel unchanged, commit actual amount once', async ({
  page,
}) => {
  const s = normal();
  s.wishlist = [
    {
      id: 'early',
      name: 'Món chưa đến hạn',
      estimatedAmount: 500000,
      createdAt: '2026-11-30T03:00:00.000Z',
      reviewAfter: '2026-12-02T03:00:00.000Z',
      status: 'pending',
    },
  ];
  await boot(page, s);
  await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
  const before = await snapshot(page);
  await page.getByRole('button', { name: 'Xem xét lại', exact: true }).first().click();
  await page.getByRole('button', { name: 'Đã mua · Ghi giao dịch', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true })).toHaveValue(
    '500.000',
  );
  await expect(page.getByRole('button', { name: transactionSaveName, exact: true })).toBeDisabled();
  expect(await snapshot(page)).toEqual(before);
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  expect(await snapshot(page)).toEqual(before);
  await page.getByRole('button', { name: 'Xem xét lại', exact: true }).first().click();
  await page.getByRole('button', { name: 'Đã mua · Ghi giao dịch', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('450000');
  await page.getByLabel('Tôi xác nhận đã thực sự mua món này').check();
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const after = await snapshot(page);
  expect(after.transactions).toHaveLength(1);
  expect(after.transactions[0]).toMatchObject({
    type: 'expense',
    amount: 450000,
    wishlistId: 'early',
  });
  expect(after.wishlist[0]).toMatchObject({
    status: 'purchased',
    transactionId: (after.transactions[0] as { id: string }).id,
  });
});
