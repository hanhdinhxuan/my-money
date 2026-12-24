import { test, expect } from '@playwright/test';
import { boot, normal, addExpense, snapshot } from './helpers';
test('@e2e compatibility actual IndexedDB expense/reload', async ({ page, browserName }, info) => {
  await boot(page, normal());
  await addExpense(page, '1', 'Kiểm tra trình duyệt');
  await page.reload();
  await expect(page.getByRole('button', { name: /Kiểm tra trình duyệt/ })).toBeVisible();
  expect((await snapshot(page)).transactions).toHaveLength(1);
  await info.attach('browser', { body: browserName, contentType: 'text/plain' });
});
