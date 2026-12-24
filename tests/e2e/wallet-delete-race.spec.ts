import { test, expect, type Page } from '@playwright/test';
import { boot, seed, nav, snapshot } from './helpers';
import { v5Golden, v5Now } from '../v5-fixture';
async function setup(page: Page) {
  await boot(page);
  await page.clock.setFixedTime(new Date(v5Now));
  await seed(page, v5Golden());
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
}
// REG-0080 (root cause of the intermittent REG-0032 failure under full-suite load):
// after a wallet delete the app calls history.go(-2) while the delete form is still pending. On a slow device the popstate
// can arrive before React commits the post-delete render; the modal "hold while saving" guard then treated the app's own
// navigation as a user Back press and re-pushed the deleted wallet's detail entry, stranding the user on "Ví đã thay đổi".
// This test makes that ordering deterministic: history.go delivers its popstate synchronously (with the exact target state)
// and the later real, asynchronous popstate is swallowed.
test('@e2e REG-0080 deleting a wallet returns to the wallet list even when popstate arrives while delete is still pending', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const originalGo = history.go.bind(history),
      originalPush = history.pushState.bind(history),
      originalReplace = history.replaceState.bind(history);
    let stack: unknown[] = [history.state],
      index = 0,
      synchronous = false;
    history.pushState = (state: unknown, unused: string, url?: string | URL | null) => {
      stack = stack.slice(0, index + 1);
      stack.push(state);
      index++;
      originalPush(state, unused, url);
    };
    history.replaceState = (state: unknown, unused: string, url?: string | URL | null) => {
      stack[index] = state;
      originalReplace(state, unused, url);
    };
    history.go = (delta = 0) => {
      if (!synchronous) {
        originalGo(delta);
        return;
      }
      index += delta;
      window.dispatchEvent(new PopStateEvent('popstate', { state: stack[index] }));
      originalGo(delta);
    };
    window.addEventListener(
      'popstate',
      (event) => {
        if (!event.isTrusted) return;
        if (synchronous) {
          event.stopImmediatePropagation();
          return;
        }
        index = Math.max(
          0,
          stack.findIndex((s) => JSON.stringify(s) === JSON.stringify(event.state)),
        );
      },
      true,
    );
    (window as unknown as { __syncHistory: () => void }).__syncHistory = () => {
      synchronous = true;
    };
  });
  await setup(page);
  await nav(page, 'Ví');
  await page.getByRole('button', { name: 'Thêm ví', exact: true }).click();
  await page.getByLabel('Tên ví', { exact: true }).fill('Ví chưa dùng');
  await page.getByRole('combobox', { name: 'Loại ví', exact: true }).selectOption('cash');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /^Ví chưa dùng Tiền mặt/ }).click();
  await expect(
    page.getByRole('button', { name: 'Xóa ví chưa sử dụng', exact: true }),
  ).toBeVisible();
  const before = await snapshot(page);
  expect(before.wallets).toHaveLength(3);
  await page.evaluate(() => (window as unknown as { __syncHistory: () => void }).__syncHistory());
  await page.getByRole('button', { name: 'Xóa ví chưa sử dụng', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ví tiền', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Ví đã thay đổi', { exact: true })).toHaveCount(0);
  const after = await snapshot(page);
  expect(after.wallets).toHaveLength(2);
  expect(after.transactions).toEqual(before.transactions);
  expect(after.receipts).toEqual(before.receipts);
  await expect(page.locator('.wallet-total')).toContainText('44.950.000 ₫');
});
