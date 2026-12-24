import { inspectMoneyLayout } from '../money-layout';
import { test, expect } from '@playwright/test';
import { tx } from '../fixture';
import { boot, normal, nav, snapshot } from './helpers';
for (const width of [320, 360, 393, 412])
  test('@e2e REG-0078 section rhythm and intact money groups ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 852 });
    await boot(page, normal());
    const before = await snapshot(page);
    await nav(page, 'Thêm');
    await page.getByRole('button', { name: 'Tất cả', exact: true }).click();
    const gaps = await page.evaluate(() => {
      const h = document.querySelector('.picker-group>h2')!,
        chips = h.nextElementSibling!,
        search = document.querySelector('input[placeholder="Tìm kiếm…"]')!;
      return {
        top: h.parentElement!.getBoundingClientRect().top - search.getBoundingClientRect().bottom,
        content: chips.getBoundingClientRect().top - h.getBoundingClientRect().bottom,
      };
    });
    expect(gaps.top).toBeGreaterThanOrEqual(20);
    expect(gaps.content).toBeGreaterThanOrEqual(10);
    await page.getByRole('button', { name: 'Xong', exact: true }).click();
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    await nav(page, 'Ví');
    await page.getByRole('button', { name: /^Ngân hàng/ }).click();
    await page.getByRole('button', { name: 'Cập nhật số dư', exact: true }).click();
    const balance = page.locator('.reconcile-balance .money-amount');
    await expect(balance).toHaveText('8.000.000 ₫');
    expect(
      await balance
        .locator('.money-group')
        .evaluateAll((groups) =>
          groups.every(
            (g) => getComputedStyle(g).whiteSpace === 'nowrap' && g.getClientRects().length === 1,
          ),
        ),
    ).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(await snapshot(page)).toEqual(before);
  });
test('@e2e REG-0079 backup status uses readable full-width description and invalid restore has one specific error', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 852 });
  await boot(page, normal());
  const before = await snapshot(page);
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  const helper = page.locator('.backup-status .row').first().locator('.hint');
  expect((await helper.boundingBox())!.width).toBeGreaterThanOrEqual(180);
  await page.getByRole('button', { name: 'Khôi phục từ JSON', exact: true }).click();
  await page.getByLabel('Chọn file JSON').setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  });
  await expect(page.locator('dialog .panel.error')).toHaveCount(1);
  await expect(page.locator('dialog .panel.error .error')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toContainText('Dữ liệu hiện tại chưa thay đổi.');
  await expect(page.getByRole('dialog')).toContainText('Chọn một file backup JSON hợp lệ khác');
  expect(await snapshot(page)).toEqual(before);
});
test('@e2e REG-0081 category rows stack name over type and every disclosure shows an affordance with compact rhythm', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 852 });
  await boot(page, normal());
  const before = await snapshot(page);
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Danh mục/ }).click();
  const rows = page.locator('.category-edit');
  expect(await rows.count()).toBeGreaterThan(0);
  for (const row of await rows.all()) {
    const name = (await row.locator('strong').boundingBox())!,
      type = (await row.locator('.hint').boundingBox())!;
    expect(type.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
    expect(Math.abs(type.x - name.x)).toBeLessThanOrEqual(1);
  }
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  const summaries = page.locator('dialog summary');
  expect(await summaries.count()).toBeGreaterThanOrEqual(2);
  for (const summary of await summaries.all()) {
    const after = await summary.evaluate((el) => {
      const s = getComputedStyle(el, '::after');
      return { content: s.content, width: parseFloat(s.width), border: s.borderRightStyle };
    });
    expect(after.content).toBe('""');
    expect(after.width).toBeGreaterThan(0);
    expect(after.border).toBe('solid');
  }
  const gap = await page.evaluate(() => {
    const plan = [...document.querySelectorAll('dialog details')].find(
        (d) => !d.classList.contains('draft-actions'),
      )!,
      draft = document.querySelector('dialog details.draft-actions')!;
    return draft.getBoundingClientRect().top - plan.getBoundingClientRect().bottom;
  });
  expect(gap).toBeLessThanOrEqual(24);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await snapshot(page)).toEqual(before);
});
for (const width of [320, 393])
  test(
    '@e2e REG-0082 save failure is one titled notice near the form and onboarding keeps reference rhythm ' +
      width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 852 });
      await boot(page);
      await page.getByLabel('Số dư hiện tại (đ)', { exact: true }).fill('1000000');
      await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
      await expect(
        page.getByRole('heading', { name: 'Sẵn sàng sử dụng', exact: true }),
      ).toBeVisible();
      await expect(page.locator('.onboarding-advice')).toHaveCount(0);
      await expect(page.locator('.wizard-main .notice')).toHaveCount(0);
      await page.getByRole('button', { name: 'Vào ứng dụng', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
      const before = await snapshot(page);
      await nav(page, 'Thêm');
      await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('50000');
      await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        (window as unknown as { __restorePut: () => void }).__restorePut = () => {
          IDBObjectStore.prototype.put = put;
        };
        IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore['put']>) {
          if (this.name === 'receipts')
            throw new DOMException('Synthetic full disk', 'QuotaExceededError');
          return put.apply(this, args);
        };
      });
      await page.locator('.transaction-save').click();
      const alert = page.getByRole('dialog').getByRole('alert');
      await expect(alert).toHaveCount(1);
      await expect(alert.locator('.error-title')).toHaveText('Chưa lưu được giao dịch');
      await expect(alert).toContainText('Dữ liệu cũ được giữ nguyên');
      await expect(alert).toContainText('Bản nháp được giữ để thử lại cùng thao tác.');
      await expect(page.locator('.transaction-save')).toHaveText('Thử lại lưu');
      const gap = await page.evaluate(() => {
        const a = document.querySelector('dialog [role=alert]')!,
          rows = [...document.querySelectorAll('dialog .transaction-menu .menu-row')];
        return a.getBoundingClientRect().top - rows.at(-1)!.getBoundingClientRect().bottom;
      });
      expect(gap).toBeGreaterThanOrEqual(8);
      expect(gap).toBeLessThanOrEqual(24);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(await snapshot(page)).toEqual(before);
      // DOM-R05: once storage recovers, the same operation commits exactly once and clears the draft.
      await page.evaluate(() => (window as unknown as { __restorePut: () => void }).__restorePut());
      await page.locator('.transaction-save').click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const after = await snapshot(page);
      expect(after.transactions).toHaveLength(before.transactions.length + 1);
      expect(after.receipts).toHaveLength(before.receipts.length + 1);
      const ids = new Set((before.transactions as { id: string }[]).map((x) => x.id));
      expect((after.transactions as { id: string }[]).filter((x) => !ids.has(x.id))).toMatchObject([
        { type: 'expense', amount: 50000 },
      ]);
      await expect(page.locator('.available-amount')).toHaveText('50.000 ₫');
      expect(await page.evaluate(() => localStorage.getItem('money-draft:transaction'))).toBeNull();
    },
  );
async function splitMoney(page: import('@playwright/test').Page) {
  return page.evaluate(inspectMoneyLayout, false);
}
test('@e2e REG-0083 money values never split across lines in label/value rows at 320', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 852 });
  const s = normal();
  s.wishlist = [
    {
      id: 'w',
      name: 'Tai nghe mới',
      estimatedAmount: 1800000,
      createdAt: '2026-11-01T00:00:00.000Z',
      reviewAfter: '2026-11-03T00:00:00.000Z',
      status: 'pending',
    },
  ];
  await boot(page, s);
  const before = await snapshot(page);
  await page.getByRole('button', { name: 'Giải thích cách tính', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('₫');
  expect(await splitMoney(page)).toEqual([]);
  await page.getByRole('button', { name: 'Đóng', exact: true }).last().click();
  await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
  await page.getByRole('button', { name: 'Xem xét lại', exact: true }).first().click();
  await expect(page.getByRole('dialog')).toContainText('Nếu mua');
  expect(await splitMoney(page)).toEqual([]);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^(Quay lại|Đóng)$/ })
    .first()
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Cân nhắc mua sắm', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  await nav(page, 'Kế hoạch');
  await page.getByRole('button', { name: /^Dành tiết kiệm/ }).click();
  await expect(page.getByRole('heading', { name: 'Dành tiết kiệm', exact: true })).toBeVisible();
  await expect(page.locator('main')).toContainText('₫');
  expect(await splitMoney(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await snapshot(page)).toEqual(before);
});

for (const width of [320, 360, 393, 412])
  test(
    '@e2e REG-0086 plan menu titles retain readable width and whole money ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 852 });
      const s = normal();
      s.transactions = [
        tx({ id: 'rent-paid', amount: 3000000, budgetClass: 'fixed', obligationId: 'rent' }),
        tx({
          id: 'reserve-paid',
          type: 'transfer',
          amount: 1000000,
          toWalletId: 'b',
          reserveId: 'reserve',
        }),
      ];
      await boot(page, s);
      const before = await snapshot(page);
      await nav(page, 'Kế hoạch');
      const rows = page.locator('.plan-menu .menu-row');
      await expect(rows).toHaveCount(5);
      await expect(rows.locator('.menu-value')).toHaveCount(2);
      await expect(rows.locator('.menu-value').last()).toHaveText('1.000.000 ₫ / 1.000.000 ₫');
      for (const row of await rows.all()) {
        const title = row.locator('.menu-copy strong');
        const lines = await title.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return new Set(
            [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)),
          ).size;
        });
        expect(lines, (await title.textContent()) ?? '').toBe(1);
        const value = row.locator('.menu-value');
        if (await value.count()) {
          const copyBox = (await row.locator('.menu-copy').boundingBox())!,
            valueBox = (await value.boundingBox())!;
          expect(valueBox.y).toBeGreaterThanOrEqual(copyBox.y + copyBox.height);
        }
      }
      expect(await splitMoney(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(await snapshot(page)).toEqual(before);
      await page.screenshot({
        path: 'artifacts/regressions/REG-0086/plan-' + width + '.png',
        fullPage: true,
      });
    },
  );
