import { test, expect, type Page } from '@playwright/test';
import { boot, normal, nav, snapshot } from './helpers';
import { tx } from '../fixture';

const secrets =
  /Ghi chú riêng|Người thân|Ngân hàng|Tiết kiệm|Tiền nhà|Dự phòng|Sức khỏe|Trả nợ|bạn A|Thu nhập|Số dư|Giao dịch gần đây|••|Tai nghe|7\.654\.321|1\.234\.000|765\.000|432\.100|8\.000\.000|40\.000\.000|4\.500\.000|3\.000\.000/;
const total = '2.931.100';
function ledger() {
  const s = normal(),
    category = (id: string, name: string, sortOrder: number) => ({
      ...s.categories[0],
      id,
      name,
      sortOrder,
    });
  s.categories.push(
    category('move', 'Di chuyển', 3),
    category('shop', 'Mua sắm', 4),
    category('fun', 'Giải trí', 5),
    category('health', 'Sức khỏe', 6),
    category('debt', 'Trả nợ bạn A', 7),
  );
  s.wishlist = [
    {
      id: 'w',
      name: 'Tai nghe',
      estimatedAmount: 765_000,
      createdAt: '2026-11-01T00:00:00.000Z',
      reviewAfter: '2026-11-02T00:00:00.000Z',
      status: 'pending',
    },
  ];
  s.transactions = [
    tx({ id: '1', amount: 1_234_000, date: '2026-11-07', note: 'Ghi chú riêng' }),
    tx({ id: '2', amount: 432_100, date: '2026-11-12', categoryId: 'move', note: 'Người thân' }),
    tx({ id: '3', amount: 765_000, date: '2026-11-21', categoryId: 'shop' }),
    tx({ id: '4', amount: 300_000, date: '2026-11-27', categoryId: 'fun' }),
    tx({ id: '5', amount: 120_000, date: '2026-11-18', categoryId: 'health' }),
    tx({ id: '6', amount: 80_000, date: '2026-11-29', categoryId: 'debt' }),
    tx({ id: '7', amount: 7_654_321, type: 'income', date: '2026-11-05' }),
  ];
  return s;
}
const enable = async (page: Page) => {
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('switch', { name: /Chế độ trình diễn/ }).click();
};
const disable = enable;
const noSecrets = async (page: Page) =>
  expect(
    await page
      .locator('body')
      .evaluate(
        (b) =>
          (b as HTMLElement).innerText +
          [...b.querySelectorAll('*')]
            .flatMap((e) => [...e.attributes].map((a) => a.value))
            .join(' '),
      ),
  ).not.toMatch(secrets);

test('@e2e Trình diễn: mọi màn chỉ có tổng chi và tỷ lệ, không lộ, không ghi sổ hay bản nháp', async ({
  page,
}) => {
  await boot(page, ledger());
  // An existing private draft must survive untouched.
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('91827');
  await page.getByLabel('Ghi chú (không bắt buộc)').fill('Ghi chú riêng');
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const draft = () =>
    page.evaluate(() =>
      JSON.stringify(
        Object.entries(localStorage)
          .filter(([k]) => k.startsWith('money-draft'))
          .sort(),
      ),
    );
  const before = await snapshot(page),
    draftBefore = await draft();
  expect(draftBefore).toContain('91827');
  await enable(page);
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  const main = page.locator('main');
  await expect(main).toContainText(total);
  await expect(main).toContainText('Ăn uống');
  await expect(main).toContainText('42%');
  await noSecrets(page);
  await page.screenshot({ path: 'artifacts/showcase/home.png' });
  await expect(page.getByRole('navigation').getByRole('button')).toHaveText([
    'Tổng quan',
    'Thêm',
    'Kế hoạch',
    'Báo cáo',
  ]);

  await nav(page, 'Thêm');
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('textbox')).toHaveValue('');
  await sheet.getByRole('textbox').fill('45000');
  await sheet.getByRole('button', { name: 'Ăn uống', exact: true }).click();
  await sheet.getByRole('button', { name: 'Cà phê', exact: true }).click();
  await noSecrets(page);
  await expect(sheet).not.toContainText(/Ví|Lưu ·/);
  await page.screenshot({ path: 'artifacts/showcase/add.png' });
  await sheet.getByRole('button', { name: 'Xong · không lưu vào sổ' }).click();
  await expect(sheet).toHaveCount(0);

  await nav(page, 'Kế hoạch');
  await expect(main).toContainText('30 / 30 ngày');
  await noSecrets(page);
  await page.screenshot({ path: 'artifacts/showcase/plan.png' });
  await nav(page, 'Báo cáo');
  await noSecrets(page);
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'artifacts/showcase/report-bar.png' });
  await page.getByRole('button', { name: 'Biểu đồ tròn' }).click();
  await expect(page.locator('.sc-donut-center')).toContainText(total);
  await expect(page.locator('.sc-legend li')).toHaveText([
    'Ăn uống42%',
    'Mua sắm26%',
    'Di chuyển15%',
    'Giải trí10%',
    'Khác7%',
  ]);
  await expect(page.locator('.sc-legend button,.sc-donut button')).toHaveCount(0); // no drill-down
  await noSecrets(page);
  await page.waitForTimeout(900);
  await page.screenshot({ path: 'artifacts/showcase/report-donut.png' });
  expect(await snapshot(page)).toEqual(before);
  expect(await draft()).toBe(draftBefore);
});

for (const hidden of [true, false])
  test(
    '@e2e Trình diễn khôi phục đúng thiết lập ' + (hidden ? 'ẩn' : 'hiện') + ' số tiền trước đó',
    async ({ page }) => {
      await boot(page, ledger());
      if (hidden) await page.getByRole('button', { name: 'Ẩn số tiền', exact: true }).click();
      const before = await page.locator('.available-amount').innerText();
      await enable(page);
      await expect(page.locator('main')).toContainText(total);
      await page.getByRole('navigation').getByRole('button', { name: 'Thêm' }).click();
      await expect(page.getByRole('textbox', { name: 'Số tiền (đ)' })).toHaveAttribute(
        'type',
        'text',
      );
      await page.getByRole('button', { name: 'Đóng', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await disable(page);
      await expect(
        page.getByRole('button', { name: hidden ? 'Hiện số tiền' : 'Ẩn số tiền', exact: true }),
      ).toBeVisible();
      await expect(page.locator('.available-amount')).toHaveText(before);
      await expect(page.locator('main')).toContainText('Giao dịch gần đây');
    },
  );

test('@e2e Trình diễn: khởi động lại, chuyển màn và nút Back không có khung hình nào lộ dữ liệu', async ({
  page,
}) => {
  await boot(page, ledger());
  await enable(page);
  // Inspect every DOM mutation, including states that last less than a frame, from the first script on.
  await page.addInitScript(() => {
    const seen = ((window as unknown as { __seen: string[] }).__seen = []) as string[];
    new MutationObserver(() => {
      const text = document.body?.innerText;
      if (text && text !== seen.at(-1)) seen.push(text);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  const before = await snapshot(page);
  await page.reload();
  await expect(page.locator('main')).toContainText(total);
  for (const name of ['Kế hoạch', 'Báo cáo', 'Thêm']) {
    await nav(page, name);
  }
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Báo cáo', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Kế hoạch', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  const seen = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
  expect(seen.length).toBeGreaterThan(4);
  for (const text of seen) expect(text).not.toMatch(secrets);
  expect(await snapshot(page)).toEqual(before);
});

test('@e2e Trình diễn không tạo kỳ mới hay sửa sổ khi sang tháng; thoát ra mới cập nhật', async ({
  page,
}) => {
  await boot(page, ledger());
  await enable(page);
  await expect(page.locator('main')).toContainText(total);
  const before = await snapshot(page);
  await page.clock.setFixedTime(new Date('2026-12-02T03:00:00.000Z'));
  await page.reload();
  await expect(page.locator('main')).toContainText(total);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(300);
  expect(await snapshot(page)).toEqual(before);
  await disable(page);
  await expect.poll(async () => (await snapshot(page)).periods.length).toBe(2);
});

for (const width of [320, 366, 430])
  test('@e2e Trình diễn vừa khung ' + width + 'px, nút đủ 44px', async ({ page }) => {
    await page.setViewportSize({ width, height: 813 });
    const s = ledger();
    s.transactions.push(tx({ id: 'big', amount: 987_654_321_000, date: '2026-11-15' }));
    await boot(page, s);
    await enable(page);
    for (const name of ['Tổng quan', 'Kế hoạch', 'Báo cáo']) {
      await nav(page, name);
      if (name === 'Báo cáo') await page.getByRole('button', { name: 'Biểu đồ tròn' }).click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);
      const small = await page.locator('button:visible').evaluateAll((all) =>
        all
          .filter((b) => {
            const r = b.getBoundingClientRect();
            return r.width < 44 || r.height < 44;
          })
          .map((b) => b.textContent),
      );
      expect(small).toEqual([]);
    }
    const inside = await page.locator('.sc-donut-center').evaluate((e) => {
      const a = e.getBoundingClientRect(),
        b = e.querySelector('strong')!.getBoundingClientRect();
      return b.left >= a.left - 8 && b.right <= a.right + 8;
    });
    expect(inside).toBe(true);
  });
