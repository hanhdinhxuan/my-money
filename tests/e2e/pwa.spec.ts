import { origin } from './origin';
import { test, expect } from '@playwright/test';
import { versionedPwa } from '../pwa-server';
import {
  boot,
  normal,
  nav,
  snapshot,
  seed,
  fillTransactionNote,
  openTransactionOptions,
} from './helpers';
import { now, tx } from '../fixture';
test('@offline PWA-001 PWA-011 install manifest/icons actual dimensions and SW scope', async ({
  page,
}) => {
  await boot(page, normal());
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({
    name: 'Tiền của tôi',
    lang: 'vi',
    display: 'standalone',
    start_url: './',
    scope: './',
  });
  for (const size of [192, 512]) {
    const raw = await (await page.request.get('/icon-' + size + '.png')).body();
    expect(raw.readUInt32BE(16)).toBe(size);
    expect(raw.readUInt32BE(20)).toBe(size);
  }
  await page.evaluate(() => navigator.serviceWorker.ready);
  expect(
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.scope)),
  ).toBe(origin + '/');
});
test('@offline PWA-005 first visit offline has no previously cached shell', async ({ browser }) => {
  const context = await browser.newContext({ offline: true });
  const page = await context.newPage();
  await expect(page.goto(origin + '/')).rejects.toThrow();
  await context.close();
});
function populated() {
  const s = normal();
  s.categoryCaps = [{ id: 'cap', periodId: s.periods[0].id, categoryId: 'food', limit: 1500000 }];
  s.templates = [
    {
      id: 'future',
      name: 'Định kỳ',
      defaultAmount: 100000,
      dayOfMonth: 1,
      active: true,
      startsOn: '2026-12-01',
    },
  ];
  s.wishlist = [
    {
      id: 'pending',
      name: 'Cân nhắc',
      estimatedAmount: 50000,
      status: 'pending',
      createdAt: now,
      reviewAfter: '2026-12-02T03:00:00Z',
    },
  ];
  s.transactions = [
    tx({ id: 'expense', amount: 80000 }),
    tx({ id: 'refund', type: 'refund', refundOf: 'expense', amount: 30000 }),
    tx({ id: 'income', type: 'income', amount: 200000 }),
    tx({ id: 'transfer', type: 'transfer', toWalletId: 'b', amount: 100000 }),
    tx({ id: 'adjustment', type: 'adjustment', adjustmentSign: -1, amount: 25000 }),
  ];
  s.receipts = s.transactions.map((t) => ({
    id: t.operationId,
    resultId: t.id,
    fingerprint: 'fixture-' + t.id,
  }));
  return s;
}
async function setupVersioned(page: import('@playwright/test').Page, url: string) {
  await page.clock.install({ time: new Date(now) });
  await page.goto(url);
  await expect(
    page.getByRole('heading', { name: 'Quản lý tiền của bạn', exact: true }),
  ).toBeVisible();
  await seed(page, populated());
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
}
async function activate(page: import('@playwright/test').Page) {
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  const loaded = page.waitForEvent('load');
  await page.getByRole('button', { name: 'Cập nhật khi sẵn sàng' }).click();
  await loaded;
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
}
async function saveOnce(
  page: import('@playwright/test').Page,
  before: Awaited<ReturnType<typeof snapshot>>,
) {
  await nav(page, 'Thêm');
  await expect(page.getByRole('textbox', { name: 'Số tiền (đ)' })).toHaveValue('12.345');
  await expect(page.getByLabel('Ghi chú (không bắt buộc)', { exact: true })).toHaveValue(
    'PWA_DRAFT_SENTINEL',
  );
  await openTransactionOptions(page);
  await expect(page.locator('dialog input[type=date]')).toHaveValue('2026-11-30');
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await page.locator('.transaction-save').evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const after = await snapshot(page);
  expect(after.transactions).toHaveLength(before.transactions.length + 1);
  expect(after.receipts).toHaveLength(before.receipts.length + 1);
  const oldIds = new Set((before.transactions as { id: string }[]).map((t) => t.id)),
    oldReceipts = new Set((before.receipts as { id: string }[]).map((r) => r.id));
  const added = (after.transactions as { id: string; operationId: string }[]).filter(
    (t) => !oldIds.has(t.id),
  );
  expect(added).toHaveLength(1);
  expect(added[0]).toMatchObject({
    type: 'expense',
    amount: 12345,
    walletId: 'a',
    date: '2026-11-30',
    note: 'PWA_DRAFT_SENTINEL',
  });
  expect((after.transactions as { id: string }[]).filter((t) => oldIds.has(t.id))).toEqual(
    before.transactions,
  );
  expect((after.receipts as { id: string }[]).filter((r) => oldReceipts.has(r.id))).toEqual(
    before.receipts,
  );
  expect((after.receipts as { id: string }[]).filter((r) => !oldReceipts.has(r.id))).toMatchObject([
    { id: added[0].operationId, resultId: added[0].id },
  ]);
  for (const key of Object.keys(before))
    if (!['transactions', 'receipts', 'settings'].includes(key))
      expect(after[key]).toEqual(before[key]);
  await expect(page.locator('.available-amount')).toHaveText('4.012.655 ₫');
}
test('@offline PWA-006 PWA-007 update A→B preserves ledger and dirty draft, no forced activation', async ({
  browser,
}) => {
  const server = await versionedPwa(),
    context = await browser.newContext({
      viewport: { width: 393, height: 852 },
      locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh',
    });
  try {
    const page = await context.newPage();
    await setupVersioned(page, server.url);
    const before = await snapshot(page);
    expect(Object.values(before).every((rows) => rows.length > 0)).toBe(true);
    await nav(page, 'Thêm');
    await page.getByRole('textbox', { name: 'Số tiền (đ)' }).fill('12345');
    await fillTransactionNote(page, 'PWA_DRAFT_SENTINEL');
    server.setVersion('B');
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r!.update()));
    await expect
      .poll(() =>
        page.evaluate(() =>
          navigator.serviceWorker.getRegistration().then((r) => Boolean(r?.waiting)),
        ),
      )
      .toBe(true);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Số tiền (đ)' })).toHaveValue('12.345');
    await activate(page);
    expect(await snapshot(page)).toEqual(before);
    const keys = await page.evaluate(() => caches.keys());
    expect(keys.some((k) => k.endsWith('-B'))).toBe(true);
    expect(keys.some((k) => k.endsWith('-A'))).toBe(false);
    await saveOnce(page, before);
  } finally {
    await context.close();
    await server.close();
  }
});
test('@offline REG-0101 failed production B install keeps populated A offline and retry preserves all stores', async ({
  browser,
}) => {
  const server = await versionedPwa(),
    context = await browser.newContext({
      viewport: { width: 393, height: 852 },
      locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh',
    });
  try {
    const page = await context.newPage();
    await setupVersioned(page, server.url);
    const before = await snapshot(page);
    await nav(page, 'Thêm');
    await page.getByRole('textbox', { name: 'Số tiền (đ)' }).fill('12345');
    await fillTransactionNote(page, 'PWA_DRAFT_SENTINEL');
    server.setVersion('B', true);
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r!.update()));
    await expect.poll(server.failedRequests).toBeGreaterThan(0);
    await expect
      .poll(() =>
        page.evaluate(() =>
          navigator.serviceWorker.getRegistration().then((r) => !r?.installing && !r?.waiting),
        ),
      )
      .toBe(true);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
    expect(await snapshot(page)).toEqual(before);
    await nav(page, 'Thêm');
    await expect(page.getByRole('textbox', { name: 'Số tiền (đ)' })).toHaveValue('12.345');
    await context.setOffline(false);
    server.setVersion('B');
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r!.update()));
    await expect
      .poll(() =>
        page.evaluate(() =>
          navigator.serviceWorker.getRegistration().then((r) => Boolean(r?.waiting)),
        ),
      )
      .toBe(true);
    await activate(page);
    expect(await snapshot(page)).toEqual(before);
    await saveOnce(page, before);
  } finally {
    await context.close();
    await server.close();
  }
});
test('@offline PWA-008 missing initial asset rejects shell caching and retains real IDB', async ({
  page,
}) => {
  await page.route('**/sw.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: "self.addEventListener('install',e=>e.waitUntil(caches.open('failed-install').then(c=>c.addAll(['/missing-required-asset-404.js']))))",
    }),
  );
  await page.route('**/missing-required-asset-404.js', (route) =>
    route.fulfill({ status: 404, body: 'missing' }),
  );
  await boot(page, normal());
  expect((await snapshot(page)).wallets).toEqual(normal().wallets);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  expect((await snapshot(page)).wallets).toEqual(normal().wallets);
});
