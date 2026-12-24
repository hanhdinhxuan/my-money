import { test, expect } from '@playwright/test';
import { boot, completeOnboarding, normal, nav, snapshot } from './helpers';
import { now, tx } from '../fixture';
test('@e2e UX-023 UX-024 UX-025 EXT-0005 REG-0005 browser Back closes modal and preserves dirty draft/focus', async ({
  page,
}) => {
  await boot(page, normal());
  await nav(page, 'Giao dịch');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  await nav(page, 'Thêm');
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('navigation').getByRole('button', { name: 'Thêm', exact: true }),
  ).toBeFocused();
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('123');
  let prompts = 0;
  page.on('dialog', (d) => {
    prompts++;
    void d.dismiss();
  });
  await page.goBack();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(prompts).toBe(1);
  for (let i = 0; i < 18; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('dialog')))).toBe(
      true,
    );
  }
  expect((await snapshot(page)).transactions).toHaveLength(0);
});
test('@e2e WAL-002 UX-012 UX-013 interrupted setup and edit/delete cancellation preserve data', async ({
  page,
}) => {
  await boot(page);
  await page.getByLabel('Tên ví').fill('Ví của tôi');
  await page.getByLabel('Số dư hiện tại (đ)', { exact: true }).fill('1000000');
  await page.reload();
  await expect(page.getByLabel('Tên ví')).toHaveValue('Ví của tôi');
  await expect(page.getByLabel('Số dư hiện tại (đ)', { exact: true })).toHaveValue('1.000.000');
  await completeOnboarding(page);
  expect((await snapshot(page)).wallets).toHaveLength(1);
});
test('@e2e UX-012 UX-013 edit cancel and named delete cancel leave snapshot unchanged', async ({
  page,
}) => {
  const s = normal();
  s.transactions = [tx({ note: 'Giao dịch cần sửa' })];
  await boot(page, s);
  const before = await snapshot(page);
  await page.getByRole('button', { name: /Giao dịch cần sửa/ }).click();
  await page.getByRole('button', { name: 'Sửa giao dịch', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true })).toHaveValue(
    '50.000',
  );
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('80000');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await snapshot(page)).toEqual(before);
  await page.getByRole('button', { name: /Giao dịch cần sửa/ }).click();
  await page.getByRole('button', { name: /Xóa giao dịch/ }).click();
  await expect(page.getByRole('dialog')).toContainText('50.000 ₫');
  await page.getByRole('button', { name: 'Giữ giao dịch', exact: true }).click();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  expect(await snapshot(page)).toEqual(before);
});
test('@e2e UX-021 WISH-001 WISH-002 WISH-003 WISH-004 WISH-005 WISH-006 WISH-012 EXT-0006 REG-0006 deadline updates while screen stays open', async ({
  page,
}) => {
  const s = normal();
  s.wallets[0].openingBalance = 1000000;
  s.obligations = [];
  s.reserves = [];
  s.periods[0].flexibleLimit = 600000;
  s.wishlist = [
    {
      id: 'w',
      name: 'Tai nghe',
      estimatedAmount: 500000,
      createdAt: '2026-11-28T03:00:01.000Z',
      reviewAfter: '2026-11-30T03:00:01.000Z',
      status: 'pending',
    },
  ];
  await boot(page, s);
  await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
  await expect(page.locator('.status-label', { hasText: /Đang chờ/ })).toBeVisible();
  await expect(page.locator('.wishlist-forecast')).toContainText('500.000 ₫');
  await expect(page.locator('.wishlist-forecast')).toContainText('100.000 ₫');
  await page.clock.runFor(1000);
  await expect(page.getByText('Đã đủ thời gian cân nhắc')).toBeVisible();
  expect((await snapshot(page)).transactions).toHaveLength(0);
  await page.getByRole('button', { name: 'Xem xét lại', exact: true }).first().click();
  await page.getByRole('button', { name: 'Đã mua · Ghi giao dịch' }).click();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await snapshot(page)).transactions).toHaveLength(0);
  await page.getByRole('button', { name: 'Xem xét lại', exact: true }).first().click();
  await page.getByRole('button', { name: 'Bỏ qua món này', exact: true }).click();
  await expect(page.getByText('Đã bỏ qua')).toBeVisible();
  expect((await snapshot(page)).transactions).toHaveLength(0);
  expect(new Date(now).getTime()).toBe(Date.parse('2026-11-30T03:00:00.000Z'));
});
