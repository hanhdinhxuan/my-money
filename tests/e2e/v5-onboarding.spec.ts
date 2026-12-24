import { test, expect } from '@playwright/test';
import { boot, completeOnboarding, snapshot, nav, addExpense } from './helpers';
import { now } from '../fixture';
async function welcome(page: import('@playwright/test').Page) {
  await page.clock.install({ time: new Date(now) });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Quản lý tiền của bạn', exact: true }),
  ).toBeVisible();
}
test('@e2e UXV-01 REG-0033 REG-0045 TRACK-001 wallet-only setup resumes without committing before confirmation', async ({
  page,
}, info) => {
  await boot(page);
  await page.getByLabel('Tên ví', { exact: true }).fill('Tiền mặt của tôi');
  await page.getByRole('combobox', { name: 'Loại ví', exact: true }).selectOption('cash');
  await page.getByLabel('Số dư hiện tại (đ)', { exact: true }).fill('8000000');
  await page.reload();
  await expect(page.getByLabel('Tên ví', { exact: true })).toHaveValue('Tiền mặt của tôi');
  expect((await snapshot(page)).wallets).toEqual([]);
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sẵn sàng sử dụng', exact: true })).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Ngân sách');
  await page.screenshot({ path: info.outputPath('wallet-confirmation.png'), fullPage: true });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sẵn sàng sử dụng', exact: true })).toBeVisible();
  expect((await snapshot(page)).wallets).toEqual([]);
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await expect(page.getByLabel('Tên ví', { exact: true })).toHaveValue('Tiền mặt của tôi');
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await page.getByRole('button', { name: 'Vào ứng dụng', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  const s = await snapshot(page);
  expect(s.wallets).toMatchObject([
    { name: 'Tiền mặt của tôi', kind: 'cash', openingBalance: 8000000 },
  ]);
  expect(s.transactions).toEqual([]);
  expect(s.receipts).toHaveLength(1);
  expect(s.periods).toMatchObject([
    { start: '2026-11-01', endExclusive: '2026-12-01', flexibleLimit: null },
  ]);
  await expect(page.locator('.tracking-spending .available-amount')).toHaveText('0 ₫');
  await expect(page.locator('.tracking-totals')).toContainText('Thu nhập0 ₫');
  await expect(page.getByRole('button', { name: 'Thiết lập ngân sách', exact: true })).toHaveCount(
    0,
  );
  await addExpense(page, '50000', 'Khoản đầu tiên');
  await page.reload();
  await expect(page.locator('.tracking-spending .available-amount')).toHaveText('50.000 ₫');
  expect((await snapshot(page)).transactions).toHaveLength(1);
  await nav(page, 'Giao dịch');
  await expect(page.locator('main')).toContainText('Khoản đầu tiên');
});
test('@e2e UXV-01 REG-0035 TRACK-002 invalid wallet blocks Next; native Back preserves draft; blank opening means zero', async ({
  page,
}) => {
  await boot(page);
  await page.getByLabel('Tên ví', { exact: true }).fill('');
  await expect(page.getByRole('button', { name: 'Tiếp tục', exact: true })).toBeDisabled();
  await page.getByLabel('Tên ví', { exact: true }).fill('Ví riêng');
  for (const invalid of ['1.5', '1000000000001']) {
    await page.getByLabel('Số dư hiện tại (đ)', { exact: true }).fill(invalid);
    await expect(page.getByRole('button', { name: 'Tiếp tục', exact: true })).toBeDisabled();
  }
  await page.getByLabel('Số dư hiện tại (đ)', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(new Event('money-back-request', { cancelable: true })),
    ),
  ).toBe(false);
  await expect(page.getByLabel('Tên ví', { exact: true })).toHaveValue('Ví riêng');
  await completeOnboarding(page);
  expect((await snapshot(page)).wallets).toMatchObject([{ openingBalance: 0 }]);
  await expect(page.locator('.recent-list')).toContainText('Nhấn Thêm');
});
for (const remove of [false, true])
  test(
    '@e2e TRACK-003 legacy budget draft retained or explicitly removed ' + remove,
    async ({ page }) => {
      await welcome(page);
      await page.evaluate(() =>
        localStorage.setItem(
          'money-draft:onboarding',
          JSON.stringify({
            name: 'Ví cũ',
            kind: 'cash',
            opening: '8000000',
            cap: '4500000',
            cycleDay: '5',
            step: '3',
          }),
        ),
      );
      await page.reload();
      await expect(
        page.getByRole('heading', { name: 'Sẵn sàng sử dụng', exact: true }),
      ).toBeVisible();
      await expect(page.locator('.onboarding-advice')).toContainText('4.500.000 ₫');
      if (remove)
        await page.getByRole('button', { name: 'Bỏ kế hoạch đã nhập', exact: true }).click();
      await page.getByRole('button', { name: 'Vào ứng dụng', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
      const s = await snapshot(page);
      expect(s.wallets).toMatchObject([{ name: 'Ví cũ', openingBalance: 8000000 }]);
      expect(s.periods).toMatchObject([
        { start: remove ? '2026-11-01' : '2026-11-05', flexibleLimit: remove ? null : 4500000 },
      ]);
    },
  );
test('@e2e TRACK-004 failed setup locks payload, recovers on reload and commits once', async ({
  page,
}) => {
  await boot(page);
  await page.getByLabel('Số dư hiện tại (đ)', { exact: true }).fill('1000000');
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('Synthetic full disk', 'QuotaExceededError');
    };
  });
  await page.getByRole('button', { name: 'Vào ứng dụng', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect((await snapshot(page)).wallets).toEqual([]);
  await expect(page.getByRole('button', { name: 'Quay lại', exact: true })).toHaveCount(0);
  const attempted = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('money-draft:onboarding')!),
  );
  expect(attempted.saveAttempted).toBe('true');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sẵn sàng sử dụng', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Vào ứng dụng', exact: true }).dblclick();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  const s = await snapshot(page);
  expect(s.wallets).toHaveLength(1);
  expect(s.receipts).toMatchObject([{ id: attempted.operationId }]);
  expect(s.transactions).toEqual([]);
});
for (const attempted of [false, true])
  test(
    '@e2e TRACK-010 legacy invalid plan is removable and attempted payload is locked ' + attempted,
    async ({ page }) => {
      await welcome(page);
      await page.evaluate(
        (attempted) =>
          localStorage.setItem(
            'money-draft:onboarding',
            JSON.stringify({
              name: 'Ví cũ',
              kind: 'cash',
              protected: 'true',
              opening: '8000000',
              cap: attempted ? '0' : '-1',
              cycleDay: '5',
              step: '2',
              ...(attempted ? { saveAttempted: 'true', operationId: 'legacy-attempt' } : {}),
            }),
          ),
        attempted,
      );
      await page.reload();
      await expect(
        page.getByRole('heading', { name: 'Sẵn sàng sử dụng', exact: true }),
      ).toBeVisible();
      if (attempted) {
        await expect(
          page.getByRole('button', { name: 'Bỏ kế hoạch đã nhập', exact: true }),
        ).toHaveCount(0);
        expect(
          await page.evaluate(() =>
            window.dispatchEvent(new Event('money-back-request', { cancelable: true })),
          ),
        ).toBe(false);
        await expect(
          page.getByRole('heading', { name: 'Sẵn sàng sử dụng', exact: true }),
        ).toBeVisible();
      } else {
        await expect(
          page.getByRole('button', { name: 'Vào ứng dụng', exact: true }),
        ).toBeDisabled();
        await page.getByRole('button', { name: 'Bỏ kế hoạch đã nhập', exact: true }).click();
      }
      await page.getByRole('button', { name: 'Vào ứng dụng', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
      const s = await snapshot(page);
      expect(s.wallets).toMatchObject([
        { name: 'Ví cũ', kind: 'cash', protected: true, openingBalance: 8000000 },
      ]);
      expect(s.periods).toMatchObject([
        { start: attempted ? '2026-11-05' : '2026-11-01', flexibleLimit: attempted ? 0 : null },
      ]);
      if (attempted)
        expect(s.receipts).toMatchObject([
          { id: 'legacy-attempt', fingerprint: '["Ví cũ",8000000,0,"cash",true,5]' },
        ]);
    },
  );
