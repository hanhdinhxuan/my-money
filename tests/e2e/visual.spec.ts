import { transactionSaveName } from '../transaction-ui';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir } from 'node:fs/promises';
import { boot, normal, nav } from './helpers';
import { tx } from '../fixture';
const screens = [
  'Onboarding',
  'Home',
  'Add/edit',
  'History',
  'Plan',
  'Reports',
  'Wallets',
  'Wishlist',
  'Settings',
];
const viewports = [
  { width: 320, height: 568 },
  { width: 360, height: 800 },
  { width: 393, height: 852 },
  { width: 412, height: 915 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];
for (let group = 1; group <= 9; group++)
  for (let variant = 1; variant <= 10; variant++)
    test(`@visual VIS${group}-${String(variant).padStart(3, '0')} ${screens[group - 1]}`, async ({
      page,
      context,
      browser,
    }, info) => {
      const viewport = viewports[variant <= 6 ? variant - 1 : 2];
      await page.setViewportSize(viewport);
      const s = normal();
      s.categories.push(
        ...['Đi chợ', 'Di chuyển', 'Sinh hoạt', 'Giải trí', 'Mua sắm', 'Khác'].map((name, i) => ({
          ...s.categories[0],
          id: 'cat-' + i,
          name,
          sortOrder: i + 2,
        })),
      );
      if (group === 8 && variant !== 7) {
        s.wishlist = [
          {
            id: 'pending',
            name:
              variant === 10
                ? 'Một món đồ với tên rất dài để cân nhắc trước khi mua và kiểm tra số tiền lớn'
                : 'Tai nghe',
            estimatedAmount: variant === 10 ? 1e12 : 500000,
            createdAt: '2026-11-28T03:00:00.000Z',
            reviewAfter: '2026-12-02T03:00:00.000Z',
            status: 'pending',
          },
          {
            id: 'ready',
            name: 'Sách học',
            estimatedAmount: 150000,
            createdAt: '2026-11-25T03:00:00.000Z',
            reviewAfter: '2026-11-27T03:00:00.000Z',
            status: 'pending',
          },
          {
            id: 'dismissed',
            name: 'Món đã bỏ qua',
            estimatedAmount: 100000,
            createdAt: '2026-11-25T03:00:00.000Z',
            reviewAfter: '2026-11-27T03:00:00.000Z',
            status: 'dismissed',
          },
        ];
      }
      if (variant === 7) {
        s.transactions = [];
        s.obligations = [];
        s.reserves = [];
      } else
        s.transactions = [
          tx({
            note:
              variant === 10
                ? 'Một ghi chú tiếng Việt rất dài cần hiển thị mà không làm số tiền bị tràn ra ngoài màn hình'
                : 'Ăn trưa',
            amount: variant === 10 ? 1e12 : 50000,
          }),
        ];
      if (variant === 10) {
        s.wallets[0].name = 'Ví ngân hàng với tên rất dài để kiểm tra hiển thị và xuống dòng';
        s.wallets[0].openingBalance = 1e12;
        if (group === 7) s.transactions = [];
      }
      await boot(page, group === 1 ? undefined : s);
      switch (group) {
        case 1:
          if (variant === 10)
            await page
              .getByLabel('Tên ví')
              .fill('Tên ví rất dài để kiểm tra giao diện tiếng Việt trên màn hình nhỏ');
          if (variant === 8)
            await page.getByLabel('Số dư hiện tại (đ)', { exact: true }).fill('1.5');
          break;
        case 2:
          break;
        case 3:
          await nav(page, 'Thêm');
          if (variant === 8)
            await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('1.5');
          if (variant === 10)
            await page
              .getByRole('textbox', { name: 'Số tiền (đ)', exact: true })
              .fill('1000000000000');
          break;
        case 4:
          await nav(page, 'Giao dịch');
          if (variant === 8) await page.getByLabel('Tìm ghi chú hoặc danh mục').fill('khong co');
          break;
        case 5:
          await nav(page, 'Kế hoạch');
          break;
        case 6:
          await nav(page, 'Kế hoạch');
          await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
          break;
        case 7:
          await nav(page, 'Ví');
          break;
        case 8:
          await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
          break;
        case 9:
          await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
          break;
      }
      if (variant === 9) {
        await page.evaluate(() => navigator.serviceWorker.ready);
        await context.setOffline(true);
        await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
      }
      if (variant === 8 && group >= 5) {
        await page.evaluate(async () => {
          await new Promise<void>((resolve, reject) => {
            const r = indexedDB.open('tien-cua-toi', 30);
            r.onsuccess = () => {
              r.result.close();
              resolve();
            };
            r.onerror = () => reject(r.error);
          });
        });
        await expect(page.getByText(/Phiên bản dữ liệu đã thay đổi/)).toBeVisible();
      }
      await info.attach('visual-environment', {
        body: JSON.stringify({
          browser: browser.version(),
          viewport: page.viewportSize(),
          locale: 'vi-VN',
          timezone: 'Asia/Ho_Chi_Minh',
          render: await page.evaluate(() => ({
            pixelRatio: devicePixelRatio,
            font: getComputedStyle(document.body).fontFamily,
            innerWidth,
            innerHeight,
          })),
        }),
        contentType: 'application/json',
      });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      expect(overflow).toBe(false);
      const id = `VIS${group}-${String(variant).padStart(3, '0')}`;
      await mkdir('artifacts/screenshots', { recursive: true });
      await page.screenshot({ path: `artifacts/screenshots/${id}.png`, fullPage: true });
      await info.attach(id, { path: `artifacts/screenshots/${id}.png`, contentType: 'image/png' });
      await page.screenshot({ path: `artifacts/screenshots/${id}-viewport.png` });
      if (group === 3) {
        await page
          .getByRole('dialog')
          .locator('.sheet-body')
          .evaluate((el) => {
            el.scrollTop = el.scrollHeight;
          });
        await expect(
          page.getByRole('button', { name: transactionSaveName, exact: true }),
        ).toBeVisible();
      } else await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      await page.screenshot({ path: `artifacts/screenshots/${id}-bottom.png` });
    });
for (const group of [1, 2, 3, 4, 5, 6, 7, 8, 9])
  test(`@a11y UX-029 screen ${group}`, async ({ page }, info) => {
    await boot(page, group === 1 ? undefined : normal());
    if (group === 3) await nav(page, 'Thêm');
    if (group === 4) await nav(page, 'Giao dịch');
    if (group === 5 || group === 6) {
      await nav(page, 'Kế hoạch');
      if (group === 6) await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
    }
    if (group === 7) await nav(page, 'Ví');
    if (group === 8) await page.getByRole('button', { name: 'Chờ mua', exact: true }).click();
    if (group === 9) await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
    const result = await new AxeBuilder({ page }).analyze();
    await info.attach('axe', { body: JSON.stringify(result), contentType: 'application/json' });
    expect(
      result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
    ).toEqual([]);
  });
