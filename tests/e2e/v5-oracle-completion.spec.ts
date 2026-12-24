import { origin } from './origin';
import { fillTransactionNote } from './helpers';
import { transactionSaveName } from '../transaction-ui';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { doubleText, assertDoubleText } from './text-scale';
import { exportJSON } from '../../src/infrastructure/backup';
import { boot, normal, nav, snapshot } from './helpers';
import { tx, now } from '../fixture';
test('@e2e UXV-05 UXV-06 UXV-07 REG-0064 defaults, ordered tabs and unrelated field removal are actual assertions', async ({
  page,
}) => {
  const s = normal();
  s.settings.push({ key: 'defaultWallet', value: 'b' });
  await boot(page, s);
  await nav(page, 'Thêm');
  await expect(page.locator('.segmented button')).toHaveText(['Chi tiêu', 'Thu nhập', 'Chuyển ví']);
  await expect(page.getByRole('button', { name: /^Ví\s/ })).toContainText('Tiết kiệm');
  expect(await page.locator('input[type=file],input[accept*=image],video').count()).toBe(0);
  const input = page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true });
  await input.fill('1234567');
  await page.getByRole('button', { name: 'Thu nhập', exact: true }).click();
  await expect(input).toHaveValue('1.234.567');
  await expect(page.locator('.segmented button')).toHaveText(['Chi tiêu', 'Thu nhập', 'Chuyển ví']);
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  await expect(page.locator('.segmented button')).toHaveText(['Chi tiêu', 'Thu nhập', 'Chuyển ví']);
  await expect(input).toHaveValue('1.234.567');
  await expect(
    page.getByRole('combobox', { name: 'Ví nhận', exact: true }).locator('option[value=b]'),
  ).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Tất cả danh mục', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Thu nhập', exact: true }).click();
  await page.getByRole('button', { name: /Tùy chọn khác/ }).click();
  await expect(page.getByLabel('Ngày', { exact: true })).toHaveValue('2026-11-30');
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await expect(page.getByLabel('Ghi chú (không bắt buộc)')).toHaveValue('');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const t = (await snapshot(page)).transactions[0] as Record<string, unknown>;
  expect(t).toMatchObject({ type: 'income', walletId: 'b', amount: 1234567, date: '2026-11-30' });
  for (const key of [
    'toWalletId',
    'budgetClass',
    'necessity',
    'refundOf',
    'reserveId',
    'obligationId',
  ])
    expect(t).not.toHaveProperty(key);
});
test('@e2e UXV-08 REG-0064 history has exactly one heading per disjoint date group and correct row partition', async ({
  page,
}) => {
  const s = normal();
  s.transactions = [
    tx({ id: 'one', date: '2026-11-30', note: 'Ngày30 một', amount: 10000 }),
    tx({ id: 'two', date: '2026-11-30', note: 'Ngày30 hai', amount: 20000 }),
    tx({ id: 'three', date: '2026-11-29', note: 'Ngày29', amount: 30000 }),
  ];
  await boot(page, s);
  await nav(page, 'Giao dịch');
  await expect(page.locator('.date-group')).toHaveText(['30/11/2026', '29/11/2026']);
  await expect(page.locator('.list-panel .transaction-row')).toHaveCount(3);
  const dates = await page
    .locator('.list-panel .transaction-row .tx-amount>span')
    .allTextContents();
  expect(dates).toEqual(['30/11/2026', '30/11/2026', '29/11/2026']);
  await expect(page.locator('.report-totals').getByText('60.000 ₫', { exact: true })).toHaveCount(
    2,
  );
});
test('@e2e UXV-10 REG-0064 reconcile starts empty, shows explicit delta before confirmation and has no bank-sync control', async ({
  page,
}) => {
  await boot(page, normal());
  await nav(page, 'Ví');
  await page.getByRole('button', { name: /^Ngân hàng/ }).click();
  await page.getByRole('button', { name: 'Cập nhật số dư', exact: true }).click();
  const before = await snapshot(page);
  await expect(page.getByLabel('Số dư thực tế (đ)')).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Xác nhận số dư', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: /Đồng bộ|Kết nối ngân hàng/ })).toHaveCount(0);
  await page.getByLabel('Số dư thực tế (đ)').fill('7950000');
  await expect(page.getByRole('dialog')).toContainText('-50.000 ₫');
  expect(await snapshot(page)).toEqual(before);
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  expect(await snapshot(page)).toEqual(before);
});
test('@e2e UXV-14 UXV-26 REG-0064 arbitrary wishlist title uses bundled bag SVG and no remote resource', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  const s = normal();
  s.wishlist = [
    {
      id: 'arbitrary',
      name: 'Vật dụng bất kỳ 🐢',
      estimatedAmount: 1234567,
      createdAt: now,
      reviewAfter: '2026-12-02T03:00:00.000Z',
      status: 'pending',
    },
  ];
  await boot(page, s);
  await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
  await expect(
    page
      .locator('article')
      .filter({ hasText: 'Vật dụng bất kỳ 🐢' })
      .locator('svg.lucide-shopping-bag'),
  ).toHaveCount(1);
  await expect(page.locator('img')).toHaveCount(0);
  for (const url of requests) expect(new URL(url).origin).toBe(origin);
  expect(
    await page
      .locator('button')
      .filter({ hasText: /Đồng bộ ngân hàng|Đăng nhập|Cloud/ })
      .count(),
  ).toBe(0);
});
test('@e2e UXV-20 REG-0064 export cancellation leaves ledger and backup timestamp unchanged, never claims verified external copy', async ({
  page,
}) => {
  await boot(page, normal());
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  const before = await snapshot(page);
  await page.evaluate(() => {
    HTMLAnchorElement.prototype.click = function () {
      throw new DOMException('Synthetic user cancelled file export', 'AbortError');
    };
  });
  await page.getByRole('button', { name: 'Xuất backup JSON', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(await snapshot(page)).toEqual(before);
  await expect(page.getByText('Chưa xuất trên thiết bị này', { exact: false })).toBeVisible();
  await expect(
    page.getByText('Việc tạo file không tự xác nhận đã lưu bản sao ngoài thiết bị.', {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
});
test('@e2e UXV-21 REG-0064 storage failure keeps exact raw draft, no Internet recovery suggestion or success', async ({
  page,
}) => {
  await boot(page, normal());
  const before = await snapshot(page);
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'receipts')
        throw new DOMException('Synthetic full disk', 'QuotaExceededError');
      return original.apply(this, args);
    };
  });
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('1234567');
  await fillTransactionNote(page, 'Bản nháp nguyên vẹn');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expect(page.getByRole('dialog')).not.toContainText(/Kết nối Internet|thử lại khi có mạng/i);
  await expect(page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true })).toHaveValue(
    '1.234.567',
  );
  expect(await snapshot(page)).toEqual(before);
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('money-draft:transaction')!)),
  ).toMatchObject({ amount: '1234567', note: 'Bản nháp nguyên vẹn', saveAttempted: 'true' });
});

test('@e2e UXV-18 REG-0065 existing zero-net prior period shows exact absolute comparison without undefined percentage', async ({
  page,
}) => {
  const s = normal();
  s.periods.unshift({
    id: 'oct',
    start: '2026-10-01',
    endExclusive: '2026-11-01',
    flexibleLimit: null,
  });
  s.transactions = [
    tx({ id: 'old-expense', amount: 100000, date: '2026-10-15' }),
    tx({
      id: 'old-refund',
      type: 'refund',
      refundOf: 'old-expense',
      amount: 100000,
      date: '2026-10-16',
    }),
    tx({ id: 'current', amount: 50000 }),
  ];
  await boot(page, s);
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
  await expect(
    page.getByText('Chưa có cơ sở so sánh với kỳ trước.', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'So sánh các kỳ', exact: true }).click();
  const row = page
    .locator('.report-totals .row')
    .filter({ has: page.getByText('Thực chi', { exact: true }) });
  await expect(row).toContainText('Kỳ trước: 0 ₫');
  await expect(row).toContainText('50.000 ₫');
  await expect(row).toContainText('Chênh: +50.000 ₫');
  await expect(page.getByRole('main')).not.toContainText(/NaN|Infinity|∞|\d+%/);
});

test('@e2e UXV-27 REG-0066 invalid amount has associated polite announcement and storage alert passes serious axe checks', async ({
  page,
}) => {
  await boot(page, normal());
  await nav(page, 'Thêm');
  const amount = page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true });
  await expect(amount).toBeFocused();
  await amount.fill('1.5');
  await expect(amount).toHaveAttribute('aria-invalid', 'true');
  const ids = (await amount.getAttribute('aria-describedby'))!.split(' ');
  expect(ids).toHaveLength(2);
  const validation = page.locator(`[id="${ids[1]}"]`);
  await expect(validation).toHaveAttribute('role', 'status');
  await expect(validation).toHaveAttribute('aria-live', 'polite');
  await expect(validation).toContainText('Nhập số tiền nguyên');
  await expect(page.getByRole('button', { name: transactionSaveName, exact: true })).toBeDisabled();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'receipts')
        throw new DOMException('Synthetic full disk', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await amount.fill('50000');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Không thể lưu');
  const results = await new AxeBuilder({ page }).include('dialog').analyze();
  expect(
    results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
  ).toEqual([]);
});
test('@e2e UXV-24 REG-0066 dense transaction, restore preview and comparison support actual200percent text at320', async ({
  page,
}) => {
  const dense = normal();
  dense.wallets[0].openingBalance = 1e12;
  dense.periods.unshift({
    id: 'oct',
    start: '2026-10-01',
    endExclusive: '2026-11-01',
    flexibleLimit: null,
  });
  dense.transactions = [
    tx({ amount: 123456789012, date: '2026-10-15' }),
    tx({ amount: 987654321012 }),
  ];
  await page.setViewportSize({ width: 320, height: 568 });
  await boot(page, dense);
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('123456789012');
  await doubleText(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator('.sheet-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  const save = page.getByRole('button', { name: transactionSaveName, exact: true }),
    rect = (await save.boundingBox())!;
  expect(rect.y + rect.height).toBeLessThanOrEqual(568);
  expect(
    await save.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }),
  ).toBe(true);
  await assertDoubleText(page, 'dialog');
  await page.screenshot({
    path: 'artifacts/redesign/screenshots/UXV-24-transaction-320-double-text.png',
  });
  await page.reload();
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  await page.getByRole('button', { name: 'Khôi phục từ JSON', exact: true }).click();
  await page.getByLabel('Chọn file JSON').setInputFiles({
    name: 'dense.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportJSON(normal(), new Date(now))),
  });
  await expect(page.getByRole('dialog')).toContainText('SHA-256');
  await expect(page.getByText('Xem trước khôi phục', { exact: true })).toBeVisible();
  await doubleText(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator('.sheet-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.locator('.sheet-body').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  const settledFonts = await assertDoubleText(page, 'dialog');
  await test.info().attach('restore-settled-double-fonts', {
    body: JSON.stringify(settledFonts),
    contentType: 'application/json',
  });
  await page.screenshot({
    path: 'artifacts/redesign/screenshots/UXV-24-restore-320-double-text.png',
  });
  await page.reload();
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
  await page.getByRole('button', { name: 'So sánh các kỳ', exact: true }).click();
  await doubleText(page);
  await expect(page.locator('.report-totals')).toContainText('987.654.321.012 ₫');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole('button', { name: 'Quay lại', exact: true })).toBeVisible();
  await assertDoubleText(page);
  await page.screenshot({
    path: 'artifacts/redesign/screenshots/UXV-24-comparison-320-double-text.png',
    fullPage: true,
  });
});
