import { fillTransactionNote } from './helpers';
import { transactionSaveName } from '../transaction-ui';
import { test, expect } from '@playwright/test';
import { boot, normal, nav, snapshot } from './helpers';
for (const [type, amount, id] of [
  ['Chi tiêu', 1100000, 'LED-012'],
  ['Chuyển ví', 1050000, 'LED-008'],
] as const)
  test(
    '@e2e ' +
      id +
      ' negative balance requires real cancel then explicit confirmation without duplicate save',
    async ({ page }) => {
      const s = normal();
      s.wallets[0].openingBalance = 1000000;
      s.wallets[1].openingBalance = 0;
      s.wallets[1].protected = false;
      s.obligations = [];
      s.reserves = [];
      await boot(page, s);
      const before = await snapshot(page);
      await nav(page, 'Thêm');
      await page.getByRole('button', { name: type, exact: true }).click();
      await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill(String(amount));
      if (type === 'Chuyển ví')
        await page.getByRole('combobox', { name: 'Ví nhận', exact: true }).selectOption('b');
      const prompts: string[] = [];
      page.once('dialog', async (d) => {
        prompts.push(d.message());
        await d.dismiss();
      });
      await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(1);
      expect(prompts).toHaveLength(1);
      expect(prompts[0]).toMatch(/âm/);
      expect(await snapshot(page)).toEqual(before);
      page.once('dialog', async (d) => {
        prompts.push(d.message());
        await d.accept();
      });
      await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const data = await snapshot(page);
      expect(data.transactions).toHaveLength(1);
      expect(data.transactions[0]).toMatchObject({
        amount,
        walletId: 'a',
        type: type === 'Chi tiêu' ? 'expense' : 'transfer',
      });
      await nav(page, 'Ví');
      await expect(
        page
          .locator('.wallet-row')
          .filter({ has: page.locator('strong').filter({ hasText: /^Ngân hàng$/ }) }),
      ).toContainText(type === 'Chi tiêu' ? '-100.000 ₫' : '-50.000 ₫');
    },
  );
test('@e2e LED-019 exact zero wallet save never raises negative confirmation', async ({ page }) => {
  const s = normal();
  s.wallets[0].openingBalance = 1000000;
  s.obligations = [];
  s.reserves = [];
  await boot(page, s);
  const prompts: string[] = [];
  page.on('dialog', async (d) => {
    prompts.push(d.message());
    await d.dismiss();
  });
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('1000000');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(prompts).toEqual([]);
  expect((await snapshot(page)).transactions).toHaveLength(1);
  await nav(page, 'Ví');
  await expect(
    page
      .locator('.wallet-row')
      .filter({ has: page.locator('strong').filter({ hasText: /^Ngân hàng$/ }) }),
  ).toContainText('0 ₫');
});

test('@e2e LED-008 REG-0029 edit existing transfer reverse cancel then confirm exact ledger', async ({
  page,
}) => {
  const s = normal();
  s.wallets[0].openingBalance = 1000000;
  s.wallets[1].openingBalance = 0;
  s.wallets[1].protected = false;
  s.obligations = [];
  s.reserves = [];
  await boot(page, s);
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('200000');
  await page.getByRole('combobox', { name: 'Ví nhận', exact: true }).selectOption('b');
  await fillTransactionNote(page, 'Đảo chiều để kiểm thử');
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const before = await snapshot(page);
  expect(before.transactions).toHaveLength(1);
  await page.getByRole('button', { name: /Đảo chiều để kiểm thử/ }).click();
  await page.getByRole('button', { name: 'Sửa giao dịch', exact: true }).click();
  await page.getByRole('combobox', { name: 'Ví nguồn', exact: true }).selectOption('b');
  await page.getByRole('combobox', { name: 'Ví nhận', exact: true }).selectOption('a');
  const prompts: string[] = [];
  page.once('dialog', async (d) => {
    prompts.push(d.message());
    await d.dismiss();
  });
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect.poll(() => prompts.length).toBe(1);
  expect(prompts[0]).toMatch(/âm/);
  expect(prompts[0]).toContain('-200.000');
  expect(await snapshot(page)).toEqual(before);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  page.once('dialog', async (d) => {
    prompts.push(d.message());
    await d.accept();
  });
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const after = await snapshot(page);
  expect(after.transactions).toHaveLength(1);
  expect(after.transactions[0]).toMatchObject({
    id: (before.transactions[0] as { id: string }).id,
    type: 'transfer',
    walletId: 'b',
    toWalletId: 'a',
    amount: 200000,
    revision: 2,
  });
  expect(after.receipts.length).toBe(before.receipts.length + 1);
  expect(prompts).toHaveLength(2);
  await nav(page, 'Ví');
  await expect(
    page
      .locator('.wallet-row')
      .filter({ has: page.locator('strong').filter({ hasText: /^Ngân hàng$/ }) }),
  ).toContainText('1.200.000 ₫');
  await expect(
    page
      .locator('.wallet-row')
      .filter({ has: page.locator('strong').filter({ hasText: /^Tiết kiệm$/ }) }),
  ).toContainText('-200.000 ₫');
  await expect(page.locator('.wallet-total')).toContainText('1.000.000 ₫');
  await page.screenshot({
    path: 'artifacts/redesign/screenshots/REG-0029-after.png',
    fullPage: true,
  });
});
