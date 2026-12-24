import { transactionSaveName } from '../transaction-ui';
import { test, expect, type Page } from '@playwright/test';
import { boot, completeOnboarding, fillTransactionNote, nav, snapshot } from './helpers';

/** One new user, two months, only visible controls. The expected figures are kept in a hand-written ledger
 * here (never production calculations) and compared with every screen that shows them after each step. */
const vnd = (n: number) =>
  (n < 0 ? '-' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+$)/g, '.') + ' ₫';
type Book = {
  income: number;
  gross: number;
  refunds: number;
  spend: number;
  save: number;
  rows: number;
};
const row = (page: Page, scope: string, label: string) =>
  page.locator(scope + ' .row').filter({ has: page.getByText(label, { exact: true }) });
const modalGone = (page: Page) => expect(page.getByRole('dialog')).toHaveCount(0);
const submit = async (page: Page) => {
  await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
  await modalGone(page);
};
async function record(
  page: Page,
  type: 'Chi tiêu' | 'Thu nhập',
  amount: number,
  note: string,
  category?: string,
) {
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: type, exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill(String(amount));
  if (category)
    await page.getByRole('dialog').getByRole('button', { name: category, exact: true }).click();
  await fillTransactionNote(page, note);
  await submit(page);
}
async function everyScreenAgrees(page: Page, b: Book, step: string) {
  await test.step('mọi màn khớp: ' + step, async () => {
    const net = b.gross - b.refunds;
    await nav(page, 'Tổng quan');
    await expect(page.locator('.tracking-spending .available-amount')).toHaveText(vnd(net));
    for (const [label, value] of [
      ['Thu nhập', b.income],
      ['Tổng chi', b.gross],
      ['Hoàn tiền', b.refunds],
    ] as const)
      await expect(row(page, '.tracking-totals', label)).toContainText(vnd(value));
    await expect(
      page.locator('.balance-summary').filter({ hasText: 'Trong ví chi tiêu' }),
    ).toContainText(vnd(b.spend));
    await expect(
      page.locator('.balance-summary').filter({ hasText: 'Trong ví để dành' }),
    ).toContainText(vnd(b.save));
    await nav(page, 'Ví');
    await expect(page.locator('.wallet-total .available-amount')).toHaveText(vnd(b.spend + b.save));
    await nav(page, 'Giao dịch');
    await expect(page.locator('main')).toContainText(`Tổng chi (${b.rows} giao dịch)`);
    await nav(page, 'Kế hoạch');
    await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
    for (const [label, value] of [
      ['Thu nhập', b.income],
      ['Tổng chi', b.gross],
      ['Hoàn tiền', b.refunds],
      ['Thực chi', net],
    ] as const)
      await expect(row(page, '.report-totals', label)).toContainText(vnd(value));
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
  });
}

test('@e2e JOURNEY-001 người dùng mới qua hai tháng: mọi màn luôn khớp nhau, đổi máy không mất gì', async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.accept();
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const b: Book = { income: 0, gross: 0, refunds: 0, spend: 0, save: 0, rows: 0 };
  // Day one: skips the balance, just records.
  await boot(page);
  await completeOnboarding(page);
  await record(page, 'Chi tiêu', 45000, 'Phở sáng', 'Ăn uống');
  await record(page, 'Chi tiêu', 320000, 'Siêu thị', 'Đi chợ');
  expect(dialogs).toEqual([]);
  await expect(page.locator('main')).toContainText('Chưa nhập số dư');
  // Then enters what the wallet really holds.
  await nav(page, 'Tổng quan');
  await page.getByRole('button', { name: 'Nhập số dư', exact: true }).click();
  await page.getByLabel('Số dư thực tế (đ)').fill('3000000');
  await page.getByRole('button', { name: 'Xác nhận số dư', exact: true }).click();
  await modalGone(page);
  Object.assign(b, { gross: 365000, spend: 3000000, rows: 3 });
  await everyScreenAgrees(page, b, 'nhập số dư sau');
  // Salary, savings wallet, transfer.
  await record(page, 'Thu nhập', 12000000, 'Lương');
  b.income += 12000000;
  b.spend += 12000000;
  b.rows++;
  await nav(page, 'Ví');
  await page.getByRole('button', { name: 'Thêm ví', exact: true }).click();
  await page.getByLabel('Tên ví', { exact: true }).fill('Heo đất');
  await page.getByRole('combobox', { name: 'Mục đích', exact: true }).selectOption('true');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await modalGone(page);
  const savings = (await snapshot(page)).wallets.find(
    (w) => (w as { name: string }).name === 'Heo đất',
  ) as { id: string };
  await nav(page, 'Thêm');
  await page.getByRole('button', { name: 'Chuyển ví', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('2000000');
  await page.getByRole('combobox', { name: 'Ví nhận', exact: true }).selectOption(savings.id);
  await submit(page);
  b.spend -= 2000000;
  b.save += 2000000;
  b.rows++;
  await everyScreenAgrees(page, b, 'lương và để dành');
  // Mistyped amount, corrected; returned item, refunded; wrong entry, deleted.
  await record(page, 'Chi tiêu', 5500000, 'Đôi giày', 'Sinh hoạt');
  b.gross += 5500000;
  b.spend -= 5500000;
  b.rows++;
  await nav(page, 'Giao dịch');
  await page.getByRole('button', { name: /Đôi giày/ }).click();
  await page.getByRole('button', { name: 'Sửa giao dịch', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('550000');
  await submit(page);
  b.gross -= 4950000;
  b.spend += 4950000;
  await everyScreenAgrees(page, b, 'sửa số gõ nhầm');
  await nav(page, 'Giao dịch');
  await page.getByRole('button', { name: /Đôi giày/ }).click();
  await page.getByRole('button', { name: 'Ghi hoàn tiền', exact: true }).click();
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('200000');
  await submit(page);
  b.refunds += 200000;
  b.spend += 200000;
  b.rows++;
  await everyScreenAgrees(page, b, 'hoàn tiền một phần');
  await record(page, 'Chi tiêu', 99000, 'Ghi trùng');
  await nav(page, 'Giao dịch');
  await page.getByRole('button', { name: /Ghi trùng/ }).click();
  await page.getByRole('button', { name: /^Xóa/ }).click();
  const confirm = page.getByRole('dialog').getByRole('button', { name: /^(Xóa|Xác nhận xóa)/ });
  if (await confirm.count()) await confirm.last().click();
  await modalGone(page);
  await everyScreenAgrees(page, b, 'xoá khoản ghi trùng');
  // App killed and reopened.
  await page.reload();
  await everyScreenAgrees(page, b, 'mở lại app');
  // Next month starts from zero spending; money and history carry over.
  const november = { ...b };
  await page.clock.setSystemTime(new Date('2026-12-02T03:00:00Z'));
  await page.reload();
  const d: Book = { income: 0, gross: 0, refunds: 0, spend: b.spend, save: b.save, rows: 0 };
  await everyScreenAgrees(page, d, 'sang tháng 12');
  await record(page, 'Chi tiêu', 70000, 'Cà phê đầu tháng');
  d.gross += 70000;
  d.spend -= 70000;
  d.rows++;
  await everyScreenAgrees(page, d, 'chi đầu tháng 12');
  await nav(page, 'Tổng quan');
  const period = page.getByRole('combobox', { name: 'Kỳ đang xem' });
  await period.selectOption({ index: 0 });
  await expect(page.locator('.tracking-spending .available-amount')).toHaveText(
    vnd(november.gross - november.refunds),
  );
  await expect(row(page, '.tracking-totals', 'Thu nhập')).toContainText(vnd(november.income));
  await period.selectOption({ index: 1 });
  // New phone: export, restore on a clean profile, then keep using it.
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất backup JSON', exact: true }).click();
  const file = (await (await dl).path())!;
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
  });
  const phone = await context.newPage();
  phone.on('dialog', (x) => void x.accept());
  phone.on('pageerror', (e) => errors.push(e.message));
  await phone.clock.install({ time: new Date('2026-12-02T04:00:00Z') });
  await phone.goto(page.url());
  await phone.getByRole('button', { name: 'Bắt đầu', exact: true }).click();
  await completeOnboarding(phone);
  await phone.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await phone.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  await phone.getByRole('button', { name: 'Khôi phục từ JSON', exact: true }).click();
  await phone.locator('input[type=file]').setInputFiles(file);
  const safety = phone.waitForEvent('download');
  await phone.getByRole('button', { name: 'Tải backup dữ liệu hiện tại', exact: true }).click();
  await safety;
  await phone.getByLabel('Tôi đã lưu file backup hiện tại').check();
  await phone.getByRole('button', { name: 'Xác nhận thay thế dữ liệu', exact: true }).click();
  await modalGone(phone);
  await phone.reload();
  await everyScreenAgrees(phone, d, 'máy mới sau khôi phục');
  expect((await snapshot(phone)).transactions).toEqual((await snapshot(page)).transactions);
  await record(phone, 'Chi tiêu', 30000, 'Gửi xe');
  d.gross += 30000;
  d.spend -= 30000;
  d.rows++;
  await everyScreenAgrees(phone, d, 'dùng tiếp trên máy mới');
  expect(errors).toEqual([]);
  await context.close();
});
