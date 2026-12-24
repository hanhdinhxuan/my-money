import { origin } from './origin';
import { fillTransactionNote } from './helpers';
import { transactionSaveName } from '../transaction-ui';
import { test, expect, type Page, type Download } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { boot, completeOnboarding, normal, nav, snapshot, addExpense } from './helpers';
import { tx, now } from '../fixture';
async function bytes(download: Download) {
  return readFile((await download.path())!);
}
async function exportFile(page: Page) {
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất backup JSON', exact: true }).click();
  return bytes(await event);
}
async function restore(page: Page, buffer: Buffer) {
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  await page.getByRole('button', { name: 'Khôi phục từ JSON', exact: true }).click();
  await page
    .getByLabel('Chọn file JSON')
    .setInputFiles({ name: 'source.json', mimeType: 'application/json', buffer });
  await expect(page.getByText('Xem trước khôi phục')).toBeVisible();
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải backup dữ liệu hiện tại' }).click();
  const previous = await bytes(await event);
  await page.getByLabel('Tôi đã lưu file backup hiện tại').check();
  await page.getByRole('button', { name: 'Xác nhận thay thế dữ liệu' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  return previous;
}
test('@e2e @offline FLOW-003 DATA-014 PWA-004 actual onboarding transfer offline export and distinct fresh-profile restore', async ({
  page,
  context,
  browser,
}) => {
  await boot(page);
  await completeOnboarding(page, { name: 'Ví A mới', opening: '1000000' });
  await nav(page, 'Ví');
  await page.getByRole('button', { name: 'Thêm ví', exact: true }).click();
  await page.getByLabel('Tên ví', { exact: true }).fill('Ví B mới');
  await page.getByLabel('Số dư đầu (đ)', { exact: true }).fill('0');
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('200000');
  const source = await snapshot(page);
  const wallets = source.wallets as { id: string; name: string }[];
  await page
    .getByRole('combobox', { name: 'Ví nhận', exact: true })
    .selectOption(wallets.find((w) => w.name === 'Ví B mới')!.id);
  await page.getByRole('button', { name: transactionSaveName }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  const buffer = await exportFile(page),
    envelope = JSON.parse(buffer.toString());
  expect(envelope.data.transactions).toHaveLength(1);
  expect(envelope.data.transactions[0]).toMatchObject({ type: 'transfer', amount: 200000 });
  const clean = await browser.newContext({
    baseURL: origin,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
  });
  try {
    const fresh = await clean.newPage();
    const old = normal();
    old.transactions = [tx({ id: 'obsolete', operationId: 'obsolete-operation' })];
    old.receipts = [{ id: 'obsolete-operation', resultId: 'obsolete', fingerprint: 'fixture' }];
    old.categoryCaps = [
      { id: 'obsolete-cap', periodId: old.periods[0].id, categoryId: 'food', limit: 1 },
    ];
    old.templates = [
      {
        id: 'obsolete-template',
        name: 'Cũ',
        active: true,
        defaultAmount: 1,
        dayOfMonth: 1,
        startsOn: '2026-12-01',
      },
    ];
    old.wishlist = [
      {
        id: 'obsolete-wish',
        name: 'Cũ',
        estimatedAmount: 1,
        createdAt: now,
        reviewAfter: '2026-12-02T03:00:00.000Z',
        status: 'pending',
      },
    ];
    await boot(fresh, old);
    await fresh.evaluate(() => navigator.serviceWorker.ready);
    await fresh.reload();
    await clean.setOffline(true);
    const before = await snapshot(fresh),
      savedPrevious = JSON.parse((await restore(fresh, buffer)).toString());
    expect(savedPrevious.data).toEqual(before);
    expect(await snapshot(fresh)).toEqual(envelope.data);
    await nav(fresh, 'Ví');
    await expect(fresh.locator('.wallet-row').filter({ hasText: 'Ví A mới' })).toContainText(
      '800.000 ₫',
    );
    await expect(fresh.locator('.wallet-row').filter({ hasText: 'Ví B mới' })).toContainText(
      '200.000 ₫',
    );
    await expect(fresh.getByText('1.000.000 ₫', { exact: true })).toBeVisible();
    expect(
      (await snapshot(fresh)).transactions.some((t) => (t as { id: string }).id === 'obsolete'),
    ).toBe(false);
    await nav(fresh, 'Kế hoạch');
    await fresh.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
    for (const label of ['Thu nhập', 'Tổng chi', 'Hoàn tiền', 'Thực chi'])
      await expect(fresh.locator('.report-totals .row').filter({ hasText: label })).toContainText(
        '0 ₫',
      );
  } finally {
    await clean.close();
  }
});
test('@e2e @recovery DATA-038 pre-reset downloaded backup actually restores after empty reset and temporary onboarding', async ({
  page,
}) => {
  const s = normal();
  s.transactions = [tx({ note: 'Khôi phục sau reset' })];
  await boot(page, s);
  const before = await snapshot(page);
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Xóa toàn bộ dữ liệu/ }).click();
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải backup dữ liệu hiện tại' }).click();
  const backup = await bytes(await event);
  expect(JSON.parse(backup.toString()).data).toEqual(before);
  await page.getByLabel('Tôi đã lưu file backup hiện tại').check();
  await page.getByLabel('Nhập XÓA DỮ LIỆU để xác nhận').fill('XÓA DỮ LIỆU');
  await page.getByRole('button', { name: 'Xóa dữ liệu trên thiết bị', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Quản lý tiền của bạn', exact: true }),
  ).toBeVisible();
  const emptied = await snapshot(page);
  for (const rows of Object.values(emptied)) expect(rows).toEqual([]);
  await page.getByRole('button', { name: 'Bắt đầu', exact: true }).click();
  await completeOnboarding(page, { name: 'Ví tạm', opening: '0' });
  await restore(page, backup);
  expect(await snapshot(page)).toEqual(before);
});
test('@e2e DATA-013 real two-tab concurrent cross-store wishlist snapshots never fracture links or receipts', async ({
  page,
  context,
}) => {
  const s = normal();
  s.wishlist = Array.from({ length: 6 }, (_, i) => ({
    id: 'atomic-' + i,
    name: 'Atomic ' + i,
    estimatedAmount: 500000,
    createdAt: now,
    reviewAfter: '2026-12-02T03:00:00.000Z',
    status: 'pending' as const,
  }));
  await boot(page, s);
  const writer = page,
    reader = await context.newPage();
  await reader.clock.install({ time: new Date(now) });
  await reader.goto('/');
  await expect(reader.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  await reader.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await reader.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  await writer.getByRole('button', { name: 'Chờ mua', exact: true }).click();
  for (let i = 0; i < 6; i++) {
    await writer
      .locator('.wishlist-card')
      .filter({ hasText: 'Atomic ' + i })
      .getByRole('button', { name: 'Xem xét lại', exact: true })
      .click();
    await writer.getByRole('button', { name: 'Đã mua · Ghi giao dịch', exact: true }).click();
    await writer.getByLabel('Tôi xác nhận đã thực sự mua món này').check();
    const event = reader.waitForEvent('download');
    await Promise.all([
      writer.getByRole('button', { name: transactionSaveName, exact: true }).click(),
      reader.getByRole('button', { name: 'Xuất backup JSON', exact: true }).click(),
    ]);
    const data = JSON.parse((await bytes(await event)).toString()).data;
    expect(data.transactions.length).toBeGreaterThanOrEqual(i);
    expect(data.transactions.length).toBeLessThanOrEqual(i + 1);
    for (const t of data.transactions) {
      expect(t).toMatchObject({ type: 'expense', amount: 500000 });
      expect(data.wishlist.find((w: { id: string }) => w.id === t.wishlistId)).toMatchObject({
        status: 'purchased',
        transactionId: t.id,
      });
      expect(data.receipts.find((r: { id: string }) => r.id === t.operationId)).toMatchObject({
        resultId: t.id,
      });
    }
    for (const w of data.wishlist) {
      if (w.status === 'purchased')
        expect(
          data.transactions.find((t: { id: string }) => t.id === w.transactionId),
        ).toMatchObject({ wishlistId: w.id });
      else expect(w.transactionId).toBeUndefined();
    }
    await expect(writer.getByRole('dialog')).toHaveCount(0);
  }
  expect((await snapshot(writer)).transactions).toHaveLength(6);
});
test('@e2e @offline PWA-003 PWA-009 actual offline edit delete transfer reports and repeated network transitions', async ({
  page,
  context,
}) => {
  const s = normal();
  s.wallets[0].openingBalance = 1000000;
  s.wallets[1].openingBalance = 0;
  s.wallets[1].protected = false;
  s.obligations = [];
  s.reserves = [];
  await boot(page, s);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await addExpense(page, '50000', 'Offline-full-CRUD');
  await page.getByRole('button', { name: /Offline-full-CRUD/ }).click();
  await page.getByRole('button', { name: 'Sửa giao dịch', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('80000');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('200000');
  await page.getByRole('combobox', { name: 'Ví nhận', exact: true }).selectOption('b');
  await page.getByRole('button', { name: transactionSaveName }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
  await expect(page.locator('.report-totals .row').filter({ hasText: 'Tổng chi' })).toContainText(
    '80.000 ₫',
  );
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Giao dịch');
  await page.getByRole('button', { name: /Offline-full-CRUD/ }).click();
  await page.getByRole('button', { name: /Xóa giao dịch 80.000/ }).click();
  await page.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  for (let i = 0; i < 3; i++) {
    await context.setOffline(false);
    await page.reload();
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
    const data = await snapshot(page);
    expect(data.transactions).toHaveLength(1);
    expect(data.transactions[0]).toMatchObject({
      type: 'transfer',
      amount: 200000,
      walletId: 'a',
      toWalletId: 'b',
    });
    await nav(page, 'Ví');
    await expect(
      page
        .locator('.wallet-row')
        .filter({ has: page.locator('strong').filter({ hasText: /^Ngân hàng$/ }) }),
    ).toContainText('800.000 ₫');
    await expect(page.locator('.wallet-row').filter({ hasText: 'Tiết kiệm' })).toContainText(
      '200.000 ₫',
    );
  }
});
test('@e2e SEC-004 SEC-005 actual save failure never logs or requests note balance or raw backup including same-origin', async ({
  page,
}) => {
  const messages: string[] = [],
    requests: string[] = [];
  page.on('console', (m) => messages.push(m.text()));
  page.on('pageerror', (e) => messages.push(e.message));
  page.on('request', (r) =>
    requests.push(
      decodeURIComponent(r.url()) + ' ' + JSON.stringify(r.headers()) + ' ' + (r.postData() ?? ''),
    ),
  );
  const s = normal();
  s.wallets[0].openingBalance = 987654321098;
  s.wallets[0].name = 'SECRET_BACKUP_MARKER';
  await boot(page, s);
  const exported = await exportFile(page);
  expect(exported.toString()).toContain('SECRET_BACKUP_MARKER');
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  const before = await snapshot(page);
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('1234500');
  await fillTransactionNote(page, 'SECRET_NOTE_MARKER_AUDIT');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'receipts')
        throw new DOMException('Synthetic disk full', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await page.getByRole('button', { name: transactionSaveName }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  expect(await snapshot(page)).toEqual(before);
  for (const value of [...messages, ...requests]) {
    expect(value).not.toContain('SECRET_NOTE_MARKER_AUDIT');
    expect(value).not.toContain('SECRET_BACKUP_MARKER');
    expect(value).not.toContain('987654321098');
    expect(value).not.toContain('987.654.321.098');
    expect(value).not.toContain(exported.toString());
  }
});
