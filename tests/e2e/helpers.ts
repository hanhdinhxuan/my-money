import { transactionSaveName } from '../transaction-ui';
import { expect, type Page } from '@playwright/test';
import { fixture, now } from '../fixture';
import { type Snapshot } from '../../src/domain/model';

export async function boot(page: Page, s?: Snapshot) {
  await page.clock.install({ time: new Date(now) });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Quản lý tiền của bạn', exact: true }),
  ).toBeVisible();
  if (s) {
    await seed(page, s);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  } else {
    await page.getByRole('button', { name: 'Bắt đầu', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tạo ví đầu tiên', exact: true })).toBeVisible();
  }
}

export async function completeOnboarding(
  page: Page,
  opts?: {
    name?: string;
    opening?: string;
    cap?: string;
    kind?: 'bank' | 'cash' | 'ewallet' | 'other';
  },
) {
  if (opts?.name !== undefined) await page.getByLabel('Tên ví', { exact: true }).fill(opts.name);
  if (opts?.kind)
    await page.getByRole('combobox', { name: 'Loại ví', exact: true }).selectOption(opts.kind);
  if (opts?.opening !== undefined)
    await page.getByLabel('Số dư hiện tại (đ)', { exact: true }).fill(opts.opening);
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sẵn sàng sử dụng', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Vào ứng dụng', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  if (opts?.cap !== undefined) {
    await nav(page, 'Kế hoạch');
    await page.getByRole('button', { name: 'Điều chỉnh ngân sách', exact: true }).click();
    await page.getByLabel('Ngân sách chi tiêu (đ)', { exact: true }).fill(opts.cap);
    await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await nav(page, 'Tổng quan');
  }
}

export async function seed(page: Page, s: Snapshot) {
  await page.evaluate(async (s) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('tien-cua-toi');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction([...db.objectStoreNames], 'readwrite');
      for (const key of Object.keys(s)) {
        const store = t.objectStore(key);
        store.clear();
        for (const row of s[key as keyof typeof s]) store.put(row);
      }
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
    db.close();
  }, s);
}
export async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('tien-cua-toi');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const s: Record<string, unknown[]> = await new Promise((resolve, reject) => {
      const out: Record<string, unknown[]> = {};
      const t = db.transaction([...db.objectStoreNames], 'readonly');
      for (const k of [...db.objectStoreNames]) {
        const r = t.objectStore(k).getAll();
        r.onsuccess = () => {
          out[k] = r.result;
        };
      }
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
    });
    db.close();
    return s;
  });
}
export const normal = fixture;
export async function nav(page: Page, label: string) {
  await page.getByRole('navigation').getByRole('button', { name: label, exact: true }).click();
}
export async function addExpense(page: Page, amount = '50000', note = 'Ăn trưa') {
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill(amount);
  await fillTransactionNote(page, note);
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

export async function openTransactionOptions(page: Page) {
  await page.getByRole('button', { name: /^Tùy chọn khác/ }).click();
  await expect(page.getByRole('heading', { name: 'Thông tin bổ sung', exact: true })).toBeVisible();
}
export async function fillTransactionNote(page: Page, note: string) {
  await page.getByLabel('Ghi chú (không bắt buộc)', { exact: true }).fill(note);
}
