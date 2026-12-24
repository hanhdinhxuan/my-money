import { test, expect } from '@playwright/test';
import { boot, normal, nav, snapshot } from './helpers';

test('@e2e REG-0071 confirmation Cancel/Back/accept preserve draft and exact history without phantom modal', async ({
  page,
}) => {
  await boot(page, normal());
  const before = await snapshot(page);
  for (let cycle = 0; cycle < 3; cycle++) {
    await nav(page, 'Thêm');
    await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('12345');
    const messages: string[] = [];
    page.once('dialog', async (d) => {
      messages.push(d.message());
      await d.dismiss();
    });
    await page.goBack();
    await expect.poll(() => messages.length).toBe(1);
    expect(messages[0]).toBe('Bạn muốn đóng? Bản nháp được giữ trên thiết bị để mở lại.');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true })).toHaveValue(
      '12.345',
    );
    expect(await page.evaluate(() => history.state.modal)).toBe(true);
    page.once('dialog', (d) => d.accept());
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => history.state.modal)).not.toBe(true);
    await nav(page, 'Ví');
    await expect(page.locator('h1')).toHaveText('Ví tiền');
    await page.goBack();
    await expect(page.locator('h1')).toHaveText('Tổng quan');
    expect(await page.evaluate(() => history.state.modal)).not.toBe(true);
  }
  await nav(page, 'Thêm');
  await expect(page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true })).toHaveValue(
    '12.345',
  );
  const ids = await page
    .locator('dialog[open]')
    .evaluateAll((ds) => ds.map((d) => d.getAttribute('aria-labelledby')));
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids[0]).toBeTruthy();
  await expect(page.getByRole('dialog', { name: 'Giao dịch mới', exact: true })).toBeVisible();
  expect(await snapshot(page)).toEqual(before);
});

test('@e2e REG-0072 web update Cancel never dispatches ACTIVATE; accepted request dispatches exactly once', async ({
  page,
}) => {
  // Controlled waiting-worker adapter tests dispatch only. Real A→B lifecycle is
  // independently exercised by PWA006/007; this adapter does not claim an update.
  await page.addInitScript(() => {
    const messages: unknown[] = [];
    Object.assign(window, { __activationMessages: messages });
    Object.defineProperty(navigator.serviceWorker, 'register', {
      value: async () => ({
        waiting: { postMessage: (message: unknown) => messages.push(message) },
        addEventListener: () => undefined,
      }),
    });
  });
  await boot(page, normal());
  const before = await snapshot(page);
  await nav(page, 'Thêm');
  await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('12345');
  const dispatch = () =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll('button'))
        .find((b) => b.textContent === 'Cập nhật khi sẵn sàng')!
        .click(),
    );
  // The banner is correctly inert under a modal. Exercise its defensive handler
  // by DOM dispatch so stale/programmatic events must also respect Cancel.
  let prompts = 0;
  page.once('dialog', async (d) => {
    prompts++;
    expect(d.message()).toBe('Lưu bản nháp và cập nhật ứng dụng?');
    await d.dismiss();
  });
  await dispatch();
  expect(prompts).toBe(1);
  expect(
    await page.evaluate(
      () => (window as unknown as { __activationMessages: unknown[] }).__activationMessages,
    ),
  ).toEqual([]);
  await expect(page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true })).toHaveValue(
    '12.345',
  );
  expect(await snapshot(page)).toEqual(before);
  page.once('dialog', (d) => d.accept());
  await dispatch();
  expect(
    await page.evaluate(
      () => (window as unknown as { __activationMessages: unknown[] }).__activationMessages,
    ),
  ).toEqual([{ type: 'ACTIVATE' }]);
  expect(await snapshot(page)).toEqual(before);
});
