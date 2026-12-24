import { inspectMoneyLayout } from '../money-layout';
import { test, expect } from '@playwright/test';
import { boot, normal, nav, snapshot } from './helpers';
import { tx } from '../fixture';
for (const wake of ['timer', 'focus'])
  test('@e2e REG-0106 real midnight rollover with open draft ' + wake, async ({ page }) => {
    const s = normal();
    s.obligations = [];
    s.reserves = [];
    s.templates = [
      {
        id: 'monthly',
        name: 'Điện thử nghiệm',
        defaultAmount: 100000,
        dayOfMonth: 10,
        active: true,
        startsOn: '2026-12-01',
      },
    ];
    await boot(page, s);
    await page.clock.setSystemTime(new Date('2026-11-30T16:59:59Z'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await nav(page, 'Thêm');
    await page.getByRole('textbox', { name: 'Số tiền (đ)' }).fill('50000');
    const draftBefore = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('money-draft:transaction')!),
    );
    expect(draftBefore.date).toBe('2026-11-30');
    if (wake === 'timer') await page.clock.runFor(61001);
    else {
      await page.clock.setFixedTime(new Date('2026-11-30T17:00:01Z'));
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    }
    await expect.poll(async () => (await snapshot(page)).periods.length).toBe(2);
    const next = await snapshot(page);
    expect(next.transactions).toHaveLength(0);
    expect(next.periods).toContainEqual({
      id: '2026-12-01',
      start: '2026-12-01',
      endExclusive: '2027-01-01',
      flexibleLimit: null,
      cycleDay: 1,
    });
    expect(next.obligations).toMatchObject([
      { templateId: 'monthly', periodId: '2026-12-01', plannedAmount: 100000 },
    ]);
    expect(next.receipts).toEqual([
      { id: 'generated:monthly:2026-12-01', resultId: '', fingerprint: 'generated' },
    ]);
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem('money-draft:transaction')!)),
    ).toEqual(draftBefore);
    await page.locator('.transaction-save').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const after = await snapshot(page);
    expect(after.transactions).toMatchObject([{ amount: 50000, date: '2026-11-30' }]);
    expect(after.receipts).toHaveLength(2);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
    expect(await snapshot(page)).toEqual(after);
  });
test('@e2e REG-0090 actual cold-open clock rollback allows unchanged backup and recovers without deleting ledger', async ({
  page,
}) => {
  const s = normal();
  s.transactions = [tx({ id: 'recorded', amount: 50000 })];
  await boot(page, s);
  const before = await snapshot(page);
  await page.clock.setFixedTime(new Date('2026-11-29T03:00:00Z'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Khôi phục truy cập dữ liệu' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('ngày giờ');
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất backup dữ liệu' }).click();
  const file = await event;
  const { readFile } = await import('node:fs/promises');
  expect(JSON.parse(await readFile((await file.path())!, 'utf8')).data).toEqual(before);
  expect(await snapshot(page)).toEqual(before);
  await page.screenshot({
    path: 'artifacts/regressions/REG-0090/browser-clock-recovery.png',
    fullPage: true,
  });
  await page.clock.setFixedTime(new Date('2026-11-30T03:00:00Z'));
  await page.getByRole('button', { name: 'Thử lại' }).click();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  expect(await snapshot(page)).toEqual(before);
});
for (const action of ['Escape', 'Back', 'close'])
  test('@e2e REG-0102 real queued save holds modal against ' + action, async ({ page }) => {
    await boot(page, normal());
    const before = await snapshot(page);
    await nav(page, 'Thêm');
    await page.getByRole('textbox', { name: 'Số tiền (đ)' }).fill('50000');
    // Hold an actual competing IndexedDB readwrite transaction; do not mock the save command.
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const request = indexedDB.open('tien-cua-toi');
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const db = request.result,
              t = db.transaction([...db.objectStoreNames], 'readwrite'),
              store = t.objectStore('settings');
            Object.assign(window, { __saveBlock: { release: false, done: false } });
            const state = (
              window as unknown as { __saveBlock: { release: boolean; done: boolean } }
            ).__saveBlock;
            const spin = () => {
              const get = store.get('currency');
              get.onsuccess = () => {
                if (!state.release) spin();
              };
            };
            spin();
            t.oncomplete = () => {
              state.done = true;
              db.close();
            };
            resolve();
          };
        }),
    );
    await page.locator('.transaction-save').click();
    await expect(page.locator('.transaction-save')).toHaveText('Đang lưu…');
    await expect(page.locator('.transaction-save')).toBeDisabled();
    if (action === 'Escape') await page.keyboard.press('Escape');
    else if (action === 'Back') await page.evaluate(() => history.back());
    else {
      const close = page.getByRole('button', { name: 'Đóng', exact: true });
      await expect(close).toBeDisabled();
      const box = (await close.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Số tiền (đ)' })).toHaveValue('50.000');
    await page.evaluate(() => {
      (window as unknown as { __saveBlock: { release: boolean } }).__saveBlock.release = true;
    });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const after = await snapshot(page);
    expect(after.transactions).toHaveLength(before.transactions.length + 1);
    expect(after.receipts).toHaveLength(before.receipts.length + 1);
    expect(after.transactions).toMatchObject([{ type: 'expense', amount: 50000 }]);
    expect(await page.evaluate(() => localStorage.getItem('money-draft:transaction'))).toBeNull();
    await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  });

test('@e2e REG-0103 full-amount range oracle catches multi-span line breaks and enforces group integrity', async ({
  page,
}) => {
  await page.setContent(
    '<div style="width:100px;font:32px Arial"><span class="money-amount"><span class="money-group" style="white-space:nowrap">1.</span><wbr><span class="money-group" style="white-space:nowrap">234.</span><wbr><span class="money-group" style="white-space:nowrap">567\u00a0₫</span></span></div>',
  );
  const strict = await page.evaluate(inspectMoneyLayout, false);
  expect(strict.some((r) => r.owner === 'money-amount' && r.lines > 1)).toBe(true);
  expect(await page.evaluate(inspectMoneyLayout, true)).toEqual([]);
  await page
    .locator('.money-group')
    .nth(1)
    .evaluate((e) => {
      const element = e as HTMLElement;
      element.style.whiteSpace = 'normal';
      element.style.display = 'inline-block';
      element.style.width = '20px';
      element.style.wordBreak = 'break-all';
    });
  expect(
    (await page.evaluate(inspectMoneyLayout, true)).some(
      (r) => r.owner === 'money-group' && r.lines > 1,
    ),
  ).toBe(true);
});

for (const [width, zoom, large] of [
  [320, 1, true],
  [320, 2, false],
  [393, 2, true],
  [412, 1, true],
] as const)
  for (const screen of ['plan', 'bills', 'reserve', 'wishlist', 'wallets'])
    test(
      '@e2e REG-0107 narrow large-text money layout ' + [screen, width, zoom, large].join('-'),
      async ({ page }) => {
        await page.setViewportSize({ width, height: 852 });
        const s = normal(),
          name = 'Tên dài tiếng Việt để kiểm tra khả năng hiển thị và thao tác trên màn hình hẹp';
        s.wallets[0].name = name;
        s.categories[0].name = name;
        s.obligations[0].name = name;
        s.reserves[0].name = name;
        if (large) {
          s.wallets[0].openingBalance = 1e12;
          s.periods[0].flexibleLimit = 1e12;
          s.obligations[0].plannedAmount = 1e12;
          s.reserves[0].plannedAmount = 1e12;
        }
        s.categoryCaps = [
          {
            id: 'cap',
            periodId: s.periods[0].id,
            categoryId: 'food',
            limit: large ? 1e12 : 1500000,
          },
        ];
        s.wishlist = [
          {
            id: 'long',
            name,
            estimatedAmount: large ? 1e12 : 50000,
            status: 'pending',
            createdAt: '2026-11-25T03:00:00Z',
            reviewAfter: '2026-11-27T03:00:00Z',
          },
        ];
        await boot(page, s);
        const before = await snapshot(page);
        if (screen === 'wallets') await nav(page, 'Ví');
        else if (screen === 'wishlist')
          await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
        else {
          await nav(page, 'Kế hoạch');
          if (screen === 'bills')
            await page.getByRole('button', { name: /^Khoản cố định/ }).click();
          if (screen === 'reserve')
            await page.getByRole('button', { name: /^Dành tiết kiệm/ }).click();
        }
        if (zoom === 2)
          await page.evaluate(() => {
            const sizes = [...document.querySelectorAll('*')]
              .filter((e) => e instanceof HTMLElement)
              .map((e) => ({ e, size: parseFloat(getComputedStyle(e).fontSize) }));
            for (const { e, size } of sizes) (e as HTMLElement).style.fontSize = size * 2 + 'px';
          });
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        expect(await page.evaluate(inspectMoneyLayout, true)).toEqual([]);
        for (const button of await page.locator('main button:visible').all()) {
          if (!(await button.isEnabled())) continue;
          await button.scrollIntoViewIfNeeded();
          const hit = await button.evaluate((e) => {
            const r = e.getBoundingClientRect(),
              top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return { width: r.width, height: r.height, reachable: Boolean(top && e.contains(top)) };
          });
          expect(hit.width).toBeGreaterThanOrEqual(44);
          expect(hit.height).toBeGreaterThanOrEqual(44);
          expect(hit.reachable).toBe(true);
        }
        expect(await snapshot(page)).toEqual(before);
        await page.screenshot({
          path: 'artifacts/regressions/REG-0107/' + [screen, width, zoom, large].join('-') + '.png',
          fullPage: true,
        });
      },
    );

for (const [width, zoom, amount] of [
  [320, 1, 1e12],
  [320, 2, 50000],
  [393, 2, 1e12],
  [412, 1, 1e12],
] as const)
  test(
    '@e2e REG-0109 wishlist title and amount never overlap ' + [width, zoom, amount].join('-'),
    async ({ page }) => {
      await page.setViewportSize({ width, height: 852 });
      const s = normal(),
        name = 'Tên dài tiếng Việt để kiểm tra khả năng hiển thị và thao tác trên màn hình hẹp';
      s.wishlist = [
        {
          id: 'long',
          name,
          estimatedAmount: amount,
          status: 'pending',
          createdAt: '2026-11-25T03:00:00Z',
          reviewAfter: '2026-11-27T03:00:00Z',
        },
      ];
      await boot(page, s);
      const before = await snapshot(page);
      await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
      if (zoom === 2)
        await page.evaluate(() => {
          const sizes = [...document.querySelectorAll('*')]
            .filter((e) => e instanceof HTMLElement)
            .map((e) => ({ e, size: parseFloat(getComputedStyle(e).fontSize) }));
          for (const { e, size } of sizes) (e as HTMLElement).style.fontSize = size * 2 + 'px';
        });
      const header = page.locator('.wishlist-card>.row').first(),
        title = header.locator('h2'),
        money = header.locator(':scope>strong');
      await expect(title).toHaveText(name);
      await expect(money).toHaveText(amount === 1e12 ? '1.000.000.000.000 ₫' : '50.000 ₫');
      const a = (await title.boundingBox())!,
        b = (await money.boundingBox())!;
      expect(
        a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y,
      ).toBe(true);
      expect(a.width).toBeGreaterThanOrEqual(150);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(await snapshot(page)).toEqual(before);
      await page.screenshot({
        path: 'artifacts/regressions/REG-0109/wishlist-' + [width, zoom, amount].join('-') + '.png',
        fullPage: true,
      });
    },
  );
