import { sha256Hex } from '../../src/infrastructure/backup';
import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { boot, normal, nav, snapshot, completeOnboarding } from './helpers';
import { tx, now } from '../fixture';
import { transactionSaveName } from '../transaction-ui';
import type { Snapshot } from '../../src/domain/model';
function detailed() {
  const s = normal();
  s.categories[0].subcategories = [
    { id: 'lunch', name: 'Ăn trưa', sortOrder: 0 },
    { id: 'coffee', name: 'Cà phê', sortOrder: 1 },
  ];
  s.transactions = [
    tx({ id: 'lunch', amount: 60000, subcategoryId: 'lunch' }),
    tx({ id: 'coffee', amount: 40000, subcategoryId: 'coffee' }),
    tx({
      id: 'refund',
      type: 'refund',
      refundOf: 'coffee',
      amount: 20000,
      subcategoryId: 'coffee',
    }),
    tx({ id: 'salary', type: 'income', amount: 500000 }),
    tx({ id: 'transfer', type: 'transfer', toWalletId: 'b', amount: 100000 }),
    tx({ id: 'adjustment', type: 'adjustment', adjustmentSign: 1, amount: 10000 }),
  ];
  return s;
}
async function reports(page: import('@playwright/test').Page) {
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
  await expect(page.getByRole('heading', { name: 'Báo cáo', exact: true })).toBeVisible();
}

test('@e2e SUB-005 inline note and optional child save independently and persist after restart', async ({
  page,
}, info) => {
  const s = detailed();
  s.transactions = [];
  await boot(page, s);
  await nav(page, 'Thêm');
  await expect(page.getByLabel('Ghi chú (không bắt buộc)', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('60000');
  await page.getByRole('button', { name: 'Ăn trưa', exact: true }).click();
  await page.getByLabel('Ghi chú (không bắt buộc)', { exact: true }).fill('Cơm văn phòng');
  await page.screenshot({ path: info.outputPath('entry-with-child-and-note.png'), fullPage: true });
  await page.getByRole('button', { name: transactionSaveName }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await snapshot(page)).transactions).toMatchObject([
    {
      type: 'expense',
      amount: 60000,
      categoryId: 'food',
      subcategoryId: 'lunch',
      note: 'Cơm văn phòng',
    },
  ]);
  await page.reload();
  await expect(page.locator('.recent-list')).toContainText('Ăn uống › Ăn trưa');
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('40000');
  await page.getByRole('button', { name: 'Không chọn mục con', exact: true }).click();
  await page.getByRole('button', { name: transactionSaveName }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const rows = (await snapshot(page)).transactions as Record<string, unknown>[];
  expect(rows.find((t) => t.amount === 40000)).not.toHaveProperty('subcategoryId');
});
test('@e2e SUB-006 child search, changed parent and drafts keep note separate', async ({
  page,
}) => {
  const s = detailed();
  s.transactions = [];
  s.categories.push({
    ...s.categories[0],
    id: 'other',
    name: 'Khác',
    sortOrder: 2,
    subcategories: [],
  });
  await boot(page, s);
  await nav(page, 'Thêm');
  await page.getByLabel('Ghi chú (không bắt buộc)', { exact: true }).fill('Ghi chú giữ nguyên');
  await page.getByRole('button', { name: 'Tất cả', exact: true }).click();
  await page.getByLabel('Tìm danh mục').fill('ca phe');
  await page.getByRole('button', { name: 'Ăn uống › Cà phê', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Cà phê', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByLabel('Ghi chú (không bắt buộc)')).toHaveValue('Ghi chú giữ nguyên');
  await page.reload();
  await nav(page, 'Thêm');
  await expect(page.getByRole('button', { name: 'Cà phê', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Khác', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Không chọn mục con', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Ghi chú (không bắt buộc)')).toHaveValue('Ghi chú giữ nguyên');
});
test('@e2e SUB-007 child management add rename reorder hide restore preserves financial rows', async ({
  page,
}) => {
  await boot(page, detailed());
  const before = await snapshot(page);
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: 'Danh mục', exact: true }).click();
  await page.getByRole('button', { name: 'Sửa Ăn uống', exact: true }).click();
  await page.getByLabel('Tên mục con mới').fill('Ăn khuya');
  await page.getByRole('button', { name: 'Lưu mục con', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sửa Ăn khuya', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Sửa Ăn khuya', exact: true }).click();
  await page.getByLabel('Tên mục con đang sửa').fill('Bữa khuya');
  await page.getByRole('button', { name: 'Lưu mục con', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sửa Bữa khuya', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Đưa Bữa khuya lên', exact: true }).click();
  await expect
    .poll(
      async () =>
        ((await snapshot(page)).categories as Snapshot['categories'])
          .find((c) => c.id === 'food')!
          .subcategories!.find((c) => c.name === 'Bữa khuya')!.sortOrder,
    )
    .toBe(1);
  await page.getByRole('button', { name: 'Ẩn Bữa khuya', exact: true }).click();
  await page.getByText('Mục con đã ẩn (1)', { exact: true }).click();
  await page.getByRole('button', { name: 'Khôi phục Bữa khuya', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sửa Bữa khuya', exact: true })).toBeVisible();
  const after = await snapshot(page);
  expect(after.transactions).toEqual(before.transactions);
  expect(after.wallets).toEqual(before.wallets);
});
test('@e2e DRILL-003 parent and child show exact contributing rows and preserve report expansion on Back', async ({
  page,
}, info) => {
  await boot(page, detailed());
  await reports(page);
  await expect(page.locator('.report-category').filter({ hasText: 'Ăn uống' })).toContainText(
    '80.000 ₫',
  );
  await page.getByRole('button', { name: 'Mục con Ăn uống', exact: true }).click();
  await page.getByRole('button', { name: /^Xem giao dịch Cà phê/ }).click();
  await expect(page.locator('.report-drill-totals')).toContainText('20.000 ₫');
  await expect(page.locator('.report-transaction-list .transaction-row')).toHaveCount(2);
  await expect(page.locator('.report-transaction-list')).not.toContainText('Ăn trưa');
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mục con Ăn uống', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await page.getByRole('button', { name: /^Xem giao dịch Ăn uống/ }).click();
  await expect(page.locator('.report-drill-totals')).toContainText('80.000 ₫');
  await expect(page.locator('.report-drill-totals')).toContainText('3 giao dịch');
  await expect(page.locator('.report-transaction-list .transaction-row')).toHaveCount(3);
  await page.screenshot({ path: info.outputPath('report-food-transactions.png'), fullPage: true });
  await page
    .locator('.report-transaction-list .transaction-row')
    .filter({ hasText: 'Ăn trưa' })
    .click();
  await expect(page.getByRole('dialog')).toContainText('Ăn uống › Ăn trưa');
  await page.getByRole('button', { name: 'Sửa giao dịch', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('70000');
  await page.getByRole('button', { name: 'Lưu thay đổi giao dịch', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.report-drill-totals')).toContainText('90.000 ₫');
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Xem giao dịch Ăn uống/ })).toContainText(
    '90.000 ₫',
  );
});
test('@e2e DRILL-004 refund-only past/current scope, archived child and comparison use the clicked period', async ({
  page,
}) => {
  const s = detailed();
  s.categories[0].subcategories![1].archivedAt = now;
  s.periods.unshift({
    id: 'oct',
    start: '2026-10-01',
    endExclusive: '2026-11-01',
    flexibleLimit: null,
  });
  s.transactions = [
    tx({ id: 'old', date: '2026-10-15', amount: 100000, subcategoryId: 'coffee' }),
    tx({ id: 'refund', type: 'refund', refundOf: 'old', amount: 30000, subcategoryId: 'coffee' }),
  ];
  await boot(page, s);
  await reports(page);
  await page.getByRole('button', { name: /^Xem giao dịch Ăn uống/ }).click();
  await expect(page.locator('.report-drill-totals')).toContainText('-30.000 ₫');
  await expect(page.locator('.report-transaction-list .transaction-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'So sánh các kỳ', exact: true }).click();
  await page.getByRole('button', { name: /^Xem Thực chi kỳ trước/ }).click();
  await expect(page.locator('.report-scope')).toContainText('01/10/2026');
  await expect(page.locator('.report-drill-totals')).toContainText('100.000 ₫');
  await expect(page.locator('.report-transaction-list .transaction-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Xem Thực chi kỳ đang xem/ })).toContainText(
    '-30.000 ₫',
  );
});
test('@e2e SUB-008 fresh catalog and legacy upgrade append only once without rewriting ledger', async ({
  page,
}) => {
  const s = normal();
  s.settings = s.settings.filter((x) => x.key !== 'categoryCatalogVersion');
  s.transactions = [tx({ id: 'preserved', note: 'Nguyên bản' })];
  await boot(page, s);
  const first = await snapshot(page);
  expect(
    (first.categories as Snapshot['categories']).find((c) => c.id === 'food')?.subcategories,
  ).toHaveLength(5);
  expect(first.transactions).toEqual(s.transactions);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  expect(await snapshot(page)).toEqual(first);
});
for (const width of [320, 393])
  test('@e2e @a11y SUB-009 input and report drill readable at ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 852 });
    await boot(page, detailed());
    await nav(page, 'Thêm');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: info.outputPath('entry-' + width + '.png'), fullPage: true });
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    await reports(page);
    await page.getByRole('button', { name: /^Xem giao dịch Ăn uống/ }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
test('@e2e SUB-010 new onboarding has the complete catalog ready immediately', async ({ page }) => {
  await boot(page);
  await completeOnboarding(page, { opening: '1000000' });
  const s = await snapshot(page);
  expect(s.categories).toHaveLength(15);
  await nav(page, 'Thêm');
  await expect(page.getByLabel('Ghi chú (không bắt buộc)')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ăn sáng', exact: true })).toBeVisible();
});

test('@e2e DRILL-007 metric scopes ignore and preserve unrelated history filters; pagination totals use all rows', async ({
  page,
}) => {
  const s = detailed();
  await boot(page, s);
  await nav(page, 'Giao dịch');
  await page.getByLabel('Tìm ghi chú hoặc danh mục').fill('Không có kết quả');
  await reports(page);
  for (const [metric, count] of [
    ['Thu nhập', 1],
    ['Tổng chi', 2],
    ['Hoàn tiền', 1],
    ['Thực chi', 3],
  ] as const) {
    await page.getByRole('button', { name: new RegExp('^Xem giao dịch ' + metric + ' ') }).click();
    await expect(page.locator('.report-transaction-list .transaction-row')).toHaveCount(count);
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Giao dịch');
  await expect(page.getByLabel('Tìm ghi chú hoặc danh mục')).toHaveValue('Không có kết quả');
});
test('@e2e DRILL-008 complete group totals stay exact before and after loading more transactions', async ({
  page,
}) => {
  const s = detailed();
  s.transactions = Array.from({ length: 102 }, (_, i) =>
    tx({ id: 'page-' + String(i).padStart(3, '0'), amount: 1000, note: 'Giao dịch ' + i }),
  );
  await boot(page, s);
  await reports(page);
  await page.getByRole('button', { name: /^Xem giao dịch Ăn uống / }).click();
  await expect(page.locator('.report-drill-totals')).toContainText('102 giao dịch');
  await expect(page.locator('.report-drill-totals')).toContainText('102.000 ₫');
  await expect(page.locator('.report-transaction-list .transaction-row')).toHaveCount(100);
  await page.getByRole('button', { name: 'Xem thêm 100 giao dịch', exact: true }).click();
  await expect(page.locator('.report-transaction-list .transaction-row')).toHaveCount(102);
  await expect(page.locator('.report-drill-totals')).toContainText('102.000 ₫');
});
test('@e2e SUB-017 legacy v3 restore previews additive catalog; native-format v4 export retains the original transaction', async ({
  page,
}, info) => {
  await boot(page, detailed());
  const legacy = normal();
  legacy.settings = legacy.settings.filter((x) => x.key !== 'categoryCatalogVersion');
  legacy.transactions = [tx({ id: 'legacy-record', amount: 12345, note: 'Nguyên bản' })];
  const envelope = {
    format: 'money-local',
    version: 3,
    exportedAt: now,
    checksum: sha256Hex(JSON.stringify(legacy)),
    data: legacy,
  };
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  await page.getByRole('button', { name: 'Khôi phục từ JSON', exact: true }).click();
  await page.getByLabel('Chọn file JSON').setInputFiles({
    name: 'legacy-v3.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('dialog')).toContainText('Hợp lệ (v3 · SHA-256)');
  await expect(page.getByRole('dialog')).toContainText('sẽ bổ sung');
  const backup = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải backup dữ liệu hiện tại', exact: true }).click();
  await backup;
  await page.getByLabel('Tôi đã lưu file backup hiện tại').check();
  await page.getByRole('button', { name: 'Xác nhận thay thế dữ liệu', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const restored = await snapshot(page);
  expect(restored.transactions).toEqual(legacy.transactions);
  expect(
    (restored.categories as Snapshot['categories']).find((c) => c.id === 'food')?.subcategories,
  ).toHaveLength(5);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất backup JSON', exact: true }).click();
  const file = await download;
  const path = info.outputPath('backup-v4.json');
  await file.saveAs(path);
  const actual = JSON.parse(await readFile(path, 'utf8'));
  expect(actual.version).toBe(4);
  expect(actual.data.transactions).toEqual(legacy.transactions);
  expect(actual.checksum).toBe(sha256Hex(JSON.stringify(actual.data)));
});
test('@e2e SUB-019 long parent and child names wrap without horizontal overflow in reports at320', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 852 });
  const s = detailed();
  s.categories[0].name = 'X'.repeat(200);
  s.categories[0].subcategories![0].name = 'Y'.repeat(200);
  await boot(page, s);
  await reports(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Mục con ' + 'X'.repeat(200), exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: new RegExp('^Xem giao dịch ' + 'Y'.repeat(200)) }).click();
  await expect(page.locator('.report-transaction-list .transaction-row')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('@e2e SUB-020 short landscape IME keeps inline note, close and save fully reachable without changing the draft', async ({
  page,
}) => {
  await boot(page, detailed());
  const before = await snapshot(page);
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('60000');
  const note = page.getByLabel('Ghi chú (không bắt buộc)', { exact: true });
  await note.fill('Ghi chú giữ nguyên khi xoay');
  await note.focus();
  await page.setViewportSize({ width: 914, height: 126 });
  await note.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      note.evaluate((el) => {
        const r = el.getBoundingClientRect(),
          b = el.closest('.sheet-body')!.getBoundingClientRect();
        return r.height >= 44 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
      }),
    )
    .toBe(true);
  for (const control of [
    page.getByRole('button', { name: 'Đóng', exact: true }),
    page.getByRole('button', { name: transactionSaveName }),
  ]) {
    const r = (await control.boundingBox())!;
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.y + r.height).toBeLessThanOrEqual(126);
    expect(r.height).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize({ width: 393, height: 852 });
  await expect(note).toHaveValue('Ghi chú giữ nguyên khi xoay');
  await expect(page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true })).toHaveValue(
    '60.000',
  );
  expect(await snapshot(page)).toEqual(before);
});
