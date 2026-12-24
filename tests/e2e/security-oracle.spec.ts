import { origin } from './origin';
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { boot, normal, snapshot } from './helpers';
import { exportJSON } from '../../src/infrastructure/backup';
import { now, tx } from '../fixture';
test('@e2e SEC-003 valid backup envelopes with nested dangerous keys reject without prototype or storage mutation', async ({
  page,
}) => {
  const s = normal();
  s.transactions = [tx({ note: 'Prototype sentinel' })];
  await boot(page, s);
  const before = await snapshot(page),
    raw = exportJSON(s, new Date(now));
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  await page.getByRole('button', { name: 'Khôi phục từ JSON' }).click();
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const malicious = raw.replace(
      '"note": "Prototype sentinel"',
      `"note": "Prototype sentinel", "${key}": {"polluted": "SENTINEL_ATTACK"}`,
    );
    expect(malicious).not.toBe(raw);
    await page.getByLabel('Chọn file JSON').setInputFiles({
      name: key + '.json',
      mimeType: 'application/json',
      buffer: Buffer.from(malicious),
    });
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('không an toàn');
    await expect(page.getByText('Xem trước khôi phục', { exact: true })).toHaveCount(0);
    expect(await snapshot(page)).toEqual(before);
    expect(
      await page.evaluate(() => ({
        own: Object.hasOwn(Object.prototype, 'polluted'),
        value: ({} as { polluted?: string }).polluted ?? null,
        prototypeUnchanged: Object.getPrototypeOf({}) === Object.prototype,
      })),
    ).toEqual({ own: false, value: null, prototypeUnchanged: true });
  }
});
test('@e2e SEC-008 plaintext warning actual local JSON download and no upload', async ({
  page,
}) => {
  const requests: { url: string; method: string }[] = [];
  page.on('request', (r) => requests.push({ url: r.url(), method: r.method() }));
  const s = normal();
  s.transactions = [tx({ note: 'LOCAL_PLAINTEXT_SENTINEL' })];
  await boot(page, s);
  await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
  await expect(page.getByText(/Backup JSON là văn bản không mã hóa/)).toBeVisible();
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất backup JSON', exact: true }).click();
  const downloaded = await event;
  expect(downloaded.suggestedFilename()).toMatch(/\.json$/);
  const raw = await readFile((await downloaded.path())!, 'utf8');
  expect(raw).toContain('LOCAL_PLAINTEXT_SENTINEL');
  expect(JSON.parse(raw).data.transactions).toEqual(s.transactions);
  for (const r of requests) {
    expect(new URL(r.url).origin).toBe(origin);
    expect(r.method).toBe('GET');
    expect(r.url).not.toContain('LOCAL_PLAINTEXT_SENTINEL');
  }
});
