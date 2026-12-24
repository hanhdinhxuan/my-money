import { origin } from './origin';
import { transactionSaveName } from '../transaction-ui';
import { test, expect } from '@playwright/test';
import { boot, normal, nav, snapshot } from './helpers';
import { exportJSON } from '../../src/infrastructure/backup';
import { now, tx } from '../fixture';
import { schema } from '../../src/infrastructure/db';
test('@recovery @e2e DATA-014 DATA-033 DATA-035 UX-022 PWA-004 FLOW-003 offline backup and restore preview cancel/confirm', async ({
  page,
  context,
}) => {
  const s = normal();
  s.wallets[0].openingBalance = 1000000;
  s.wallets[1].openingBalance = 0;
  s.wallets[1].protected = false;
  s.obligations = [];
  s.reserves = [];
  s.transactions = [tx({ type: 'transfer', toWalletId: 'b', amount: 200000 })];
  await boot(page, s);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  await page.getByRole('button', { name: 'Khôi phục từ JSON' }).click();
  await page.getByLabel('Chọn file JSON').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportJSON(s, new Date(now))),
  });
  await expect(page.getByText('Xem trước khôi phục')).toBeVisible();
  await expect(page.getByRole('dialog')).toContainText('2 ví · 1 giao dịch · 1 kỳ');
  const before = await snapshot(page);
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  expect(await snapshot(page)).toEqual(before);
  await page.getByRole('button', { name: 'Khôi phục từ JSON' }).click();
  await page.getByLabel('Chọn file JSON').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportJSON(s, new Date(now))),
  });
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải backup dữ liệu hiện tại' }).click();
  expect((await dl).suggestedFilename()).toContain('truoc-thay-doi');
  await page.getByLabel('Tôi đã lưu file backup hiện tại').check();
  await page.getByRole('button', { name: 'Xác nhận thay thế dữ liệu' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await snapshot(page)).toEqual(before);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Cài đặt', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  await nav(page, 'Ví');
  await expect(page.getByText('800.000 ₫', { exact: true })).toBeVisible();
  await expect(page.getByText('200.000 ₫', { exact: true })).toBeVisible();
});
test('@recovery DATA-036 DATA-037 DATA-038 reset requires typed confirmation and backup; cancellation preserves all', async ({
  page,
}) => {
  await boot(page, normal());
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Xóa toàn bộ dữ liệu/ }).click();
  const before = await snapshot(page);
  const button = page.getByRole('button', { name: 'Xóa dữ liệu trên thiết bị', exact: true });
  await expect(button).toBeDisabled();
  await page.getByLabel('Nhập XÓA DỮ LIỆU để xác nhận').fill('SAI');
  await expect(button).toBeDisabled();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  expect(await snapshot(page)).toEqual(before);
  await page.getByRole('button', { name: /^Xóa toàn bộ dữ liệu/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải backup dữ liệu hiện tại' }).click();
  await dl;
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  expect(await snapshot(page)).toEqual(before);
  await page.getByRole('button', { name: /^Xóa toàn bộ dữ liệu/ }).click();
  const confirmedBackup = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải backup dữ liệu hiện tại' }).click();
  await confirmedBackup;
  await page.getByLabel('Tôi đã lưu file backup hiện tại').check();
  await page.getByLabel('Nhập XÓA DỮ LIỆU để xác nhận').fill('XÓA DỮ LIỆU');
  await button.click();
  await expect(
    page.getByRole('heading', { name: 'Quản lý tiền của bạn', exact: true }),
  ).toBeVisible();
  expect((await snapshot(page)).transactions).toEqual([]);
  expect((await snapshot(page)).wallets).toEqual([]);
});
test('@recovery DATA-009 DATA-010 DATA-011 WISH-009 UX-009 UX-034 native IDB failure rolls back transfer, linked edit, wishlist and keeps draft', async ({
  page,
}) => {
  const s = normal();
  s.wishlist = [
    {
      id: 'wish',
      name: 'Tai nghe',
      estimatedAmount: 500000,
      createdAt: now,
      reviewAfter: now,
      status: 'pending',
    },
  ];
  s.transactions = [
    tx({ id: 'payment', amount: 1000000, budgetClass: 'fixed', obligationId: 'rent' }),
  ];
  await boot(page, s);
  const before = await snapshot(page);
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'receipts')
        throw new DOMException('Synthetic storage full', 'QuotaExceededError');
      return original.apply(this, args);
    };
  });
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('100000');
  await page.getByRole('combobox', { name: 'Ví nhận', exact: true }).selectOption('b');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  expect(await snapshot(page)).toEqual(before);
  expect(await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).inputValue()).toBe(
    '100.000',
  );
  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await nav(page, 'Tổng quan');
  await page
    .getByRole('button', { name: /Tiền nhà|Ăn uống/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Sửa giao dịch', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('1500000');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  expect(await snapshot(page)).toEqual(before);
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
  await page.getByRole('button', { name: 'Xem xét lại', exact: true }).first().click();
  await page.getByRole('button', { name: 'Đã mua · Ghi giao dịch', exact: true }).click();
  await page.getByLabel('Tôi xác nhận đã thực sự mua món này').check();
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  expect(await snapshot(page)).toEqual(before);
});
test('@recovery DATA-012 IDB denied is recoverable and not empty onboarding', async ({ page }) => {
  await page.addInitScript(() => {
    indexedDB.open = () => {
      throw new DOMException('Denied', 'SecurityError');
    };
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Chưa mở được dữ liệu' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Quản lý tiền của bạn' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Thử lại' })).toBeVisible();
});
async function oldFixture(page: import('@playwright/test').Page, data = normal()) {
  await boot(page);
  await page.evaluate(
    async ({ schema, data }) => {
      await new Promise<void>((resolve, reject) => {
        const r = indexedDB.deleteDatabase('tien-cua-toi');
        r.onsuccess = () => resolve();
        r.onerror = () => reject(r.error);
      });
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const r = indexedDB.open('tien-cua-toi', 10);
        r.onupgradeneeded = () => {
          const db = r.result;
          for (const [name, definition] of Object.entries(schema)) {
            if (name === 'receipts') continue;
            const [key, ...indexes] = definition.split(',');
            const store = db.createObjectStore(name, { keyPath: key });
            for (const definition of indexes) {
              const unique = definition.startsWith('&'),
                clean = definition.replace('&', '');
              store.createIndex(
                clean,
                clean.startsWith('[') ? clean.slice(1, -1).split('+') : clean,
                { unique },
              );
            }
          }
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      await new Promise<void>((resolve, reject) => {
        const t = db.transaction([...db.objectStoreNames], 'readwrite');
        for (const name of [...db.objectStoreNames])
          for (const value of data[name as keyof typeof data]) t.objectStore(name).put(value);
        t.oncomplete = () => resolve();
        t.onerror = () => reject(t.error);
      });
      db.close();
    },
    { schema, data },
  );
}
test('@recovery DATA-039 old v1 database upgrades without loss', async ({ page }) => {
  const source = normal();
  source.transactions = [
    tx({ id: 'payment', amount: 100000, budgetClass: 'fixed', obligationId: 'rent' }),
    tx({
      id: 'reimbursement',
      type: 'refund',
      refundOf: 'payment',
      amount: 30000,
      budgetClass: 'fixed',
    }),
    tx({
      id: 'reserve-transfer',
      type: 'transfer',
      amount: 1000000,
      toWalletId: 'b',
      reserveId: 'reserve',
    }),
  ];
  source.categoryCaps = [
    { id: 'cap', categoryId: 'food', periodId: source.periods[0].id, limit: 200000 },
  ];
  source.wishlist = [
    {
      id: 'wish',
      name: 'Later',
      estimatedAmount: 500000,
      createdAt: now,
      reviewAfter: now,
      status: 'pending',
    },
  ];
  await oldFixture(page, source);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  expect(await snapshot(page)).toEqual(source);
  expect(
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((r) => {
        const q = indexedDB.open('tien-cua-toi');
        q.onsuccess = () => r(q.result);
      });
      const v = db.version;
      db.close();
      return v;
    }),
  ).toBe(20);
});
test('@recovery DATA-040 migration failure retains old version and records', async ({ page }) => {
  await oldFixture(page);
  await page.addInitScript(() => {
    const original = IDBDatabase.prototype.createObjectStore;
    IDBDatabase.prototype.createObjectStore = function (name, ...args) {
      if (name === 'receipts') throw new DOMException('Synthetic migration failure', 'AbortError');
      return original.call(this, name, ...args);
    };
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Chưa mở được dữ liệu' })).toBeVisible();
  const data = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open('tien-cua-toi');
      r.onsuccess = () => resolve(r.result);
    });
    const version = db.version;
    const wallets = await new Promise((resolve) => {
      const r = db.transaction('wallets').objectStore('wallets').getAll();
      r.onsuccess = () => resolve(r.result);
    });
    db.close();
    return { version, wallets };
  });
  expect(data.version).toBe(10);
  expect(data.wallets).toEqual(normal().wallets);
});
test('@recovery DATA-007 actual two tabs conflicting refunds', async ({ page, context }) => {
  const s = normal();
  s.transactions = [tx({ id: 'e', amount: 100000 })];
  await boot(page, s);
  const second = await context.newPage();
  await second.clock.install({ time: new Date(now) });
  await second.goto('/');
  await expect(second.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  for (const tab of [page, second]) {
    await tab.getByRole('button', { name: /Ăn uống/ }).click();
    await tab.getByRole('button', { name: 'Ghi hoàn tiền', exact: true }).click();
    await tab.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('60000');
  }
  await Promise.all([
    page.getByRole('button', { name: transactionSaveName, exact: true }).click(),
    second.getByRole('button', { name: transactionSaveName, exact: true }).click(),
  ]);
  await expect
    .poll(
      async () =>
        ((await snapshot(page)).transactions as { type: string }[]).filter(
          (t) => t.type === 'refund',
        ).length,
    )
    .toBe(1);
  await expect
    .poll(
      async () =>
        (await page.getByRole('dialog').getByRole('alert').count()) +
        (await second.getByRole('dialog').getByRole('alert').count()),
    )
    .toBe(1);
});
test('@recovery DATA-005 DATA-006 EXT-0017 REG-0017 actual two tabs independent writes and stale edit conflict', async ({
  page,
  context,
}) => {
  await boot(page, normal());
  const second = await context.newPage();
  await second.clock.install({ time: new Date(now) });
  await second.goto('/');
  await expect(second.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  for (const tab of [page, second]) {
    await nav(tab, 'Thêm');
    await tab.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('50000');
  }
  await Promise.all([
    page.getByRole('button', { name: transactionSaveName, exact: true }).click(),
    second.getByRole('button', { name: transactionSaveName, exact: true }).click(),
  ]);
  await expect.poll(async () => (await snapshot(page)).transactions.length).toBe(2);
  const id = ((await snapshot(page)).transactions[0] as { id: string }).id;
  for (const tab of [page, second]) {
    await nav(tab, 'Tổng quan');
    await tab
      .getByRole('button', { name: /Ăn uống/ })
      .first()
      .click();
    await tab.getByRole('button', { name: 'Sửa giao dịch', exact: true }).click();
    await tab.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('60000');
  }
  const before = await snapshot(page);
  await Promise.all([
    page.getByRole('button', { name: transactionSaveName, exact: true }).click(),
    second.getByRole('button', { name: transactionSaveName, exact: true }).click(),
  ]);
  await expect
    .poll(
      async () =>
        ((await snapshot(page)).transactions as { revision: number }[]).filter(
          (t) => t.revision === 2,
        ).length,
    )
    .toBe(1);
  expect((await snapshot(page)).transactions).toHaveLength(before.transactions.length);
  expect(id).toBeTruthy();
  await expect
    .poll(
      async () =>
        (await page.getByRole('alert').count()) + (await second.getByRole('alert').count()),
    )
    .toBe(1);
});
test('@recovery DATA-008 two tabs converting one wishlist commit exactly once', async ({
  page,
  context,
}) => {
  const s = normal();
  s.wishlist = [
    {
      id: 'w',
      name: 'Tai nghe',
      estimatedAmount: 500000,
      createdAt: now,
      reviewAfter: now,
      status: 'pending',
    },
  ];
  await boot(page, s);
  const second = await context.newPage();
  await second.clock.install({ time: new Date(now) });
  await second.goto('/');
  for (const tab of [page, second]) {
    await expect(tab.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
    await tab.getByRole('button', { name: 'Chờ mua', exact: true }).click();
    await tab.getByRole('button', { name: 'Xem xét lại', exact: true }).first().click();
    await tab.getByRole('button', { name: 'Đã mua · Ghi giao dịch', exact: true }).click();
    await tab.getByLabel('Tôi xác nhận đã thực sự mua món này').check();
  }
  await Promise.all([
    page.getByRole('button', { name: transactionSaveName, exact: true }).click(),
    second.getByRole('button', { name: transactionSaveName, exact: true }).click(),
  ]);
  await expect.poll(async () => (await snapshot(page)).transactions.length).toBe(1);
  const data = await snapshot(page);
  expect((data.wishlist[0] as { status: string }).status).toBe('purchased');
  expect((data.transactions[0] as { wishlistId: string }).wishlistId).toBe('w');
});
test('@recovery DATA-034 native failure halfway through restore preserves every old store', async ({
  page,
}) => {
  await boot(page, normal());
  const before = await snapshot(page);
  const replacement = normal();
  replacement.wallets[0].name = 'Tên thay thế';
  replacement.transactions = [tx({ amount: 12345 })];
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  await page.getByRole('button', { name: 'Khôi phục từ JSON' }).click();
  await page.getByLabel('Chọn file JSON').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportJSON(replacement, new Date(now))),
  });
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải backup dữ liệu hiện tại' }).click();
  await dl;
  await page.getByLabel('Tôi đã lưu file backup hiện tại').check();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.clear;
    IDBObjectStore.prototype.clear = function () {
      if (this.name === 'categories') throw new DOMException('Synthetic failure', 'AbortError');
      return original.call(this);
    };
  });
  await page.getByRole('button', { name: 'Xác nhận thay thế dữ liệu' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  expect(await snapshot(page)).toEqual(before);
});
test('@recovery DATA-041 blocked old connection warns and retry after closing preserves ledger', async ({
  page,
}) => {
  await oldFixture(page);
  await page.evaluate(async () => {
    const old = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open('tien-cua-toi', 10);
      r.onsuccess = () => resolve(r.result);
    });
    old.onversionchange = () => {};
    Object.assign(window, { __blockingDb: old });
  });
  const oldPage = page;
  const tab = await page.context().newPage();
  await tab.clock.install({ time: new Date(now) });
  await tab.goto('/');
  await expect(
    tab.getByRole('alert').filter({ hasText: 'Có tab khác đang mở phiên bản cũ' }),
  ).toBeVisible();
  await oldPage.evaluate(() => {
    (window as unknown as { __blockingDb: IDBDatabase }).__blockingDb.close();
  });
  await expect(tab.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  expect((await snapshot(tab)).wallets).toEqual(normal().wallets);
});
test('@recovery DATA-002 persistent browser profile survives closing/reopening process', async ({
  playwright,
}) => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const profile = await mkdtemp(join(tmpdir(), 'money-profile-'));
  let context = await playwright.chromium.launchPersistentContext(profile, {
    baseURL: origin,
    viewport: { width: 393, height: 852 },
    timezoneId: 'Asia/Ho_Chi_Minh',
  });
  try {
    const page = context.pages()[0];
    await boot(page, normal());
    await nav(page, 'Thêm');
    await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('50000');
    await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const before = await snapshot(page);
    await context.close();
    context = await playwright.chromium.launchPersistentContext(profile, {
      baseURL: origin,
      viewport: { width: 393, height: 852 },
      timezoneId: 'Asia/Ho_Chi_Minh',
    });
    const reopened = context.pages()[0];
    await reopened.clock.install({ time: new Date(now) });
    await reopened.goto('/');
    await expect(reopened.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
    expect(await snapshot(reopened)).toEqual(before);
    await expect(reopened.getByText('7.950.000 ₫', { exact: true })).toBeVisible();
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});
