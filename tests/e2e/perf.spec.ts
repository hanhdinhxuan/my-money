import { origin } from './origin';
import { transactionSaveName } from '../transaction-ui';
import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { boot, completeOnboarding, normal, nav, seed, snapshot } from './helpers';
import { tx } from '../fixture';
function dataset(count: number, months = 1) {
  const s = normal();
  s.wallets[0].openingBalance = 1e9;
  s.wallets[0].openedOn = '2020-01-01';
  s.wallets[1].openedOn = '2020-01-01';
  s.obligations = [];
  s.reserves = [];
  s.periods = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(2026, 10 - i, 1)),
      end = new Date(Date.UTC(2026, 11 - i, 1));
    const start = d.toISOString().slice(0, 10);
    s.periods.push({
      id: start,
      start,
      endExclusive: end.toISOString().slice(0, 10),
      flexibleLimit: null,
    });
  }
  s.transactions = Array.from({ length: count }, (_, i) =>
    tx({
      id: 't' + String(i).padStart(6, '0'),
      amount: 1,
      date: s.periods[i % months].start,
      note: 'Khoản kiểm thử ' + i,
    }),
  );
  return s;
}
for (const [count, months, id] of [
  [30, 1, 'PERF-001'],
  [360, 12, 'PERF-002'],
  [1800, 60, 'PERF-003'],
] as const)
  test(`@perf ${id} exact ${months} month dataset`, async ({ page, browser }, info) => {
    const s = dataset(count, months);
    await boot(page, s);
    const cold: number[] = [],
      warm: number[] = [];
    for (let sample = 0; sample < 7; sample++) {
      const started = performance.now();
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
      cold.push(performance.now() - started);
      await expect(
        page.getByText((count / months).toLocaleString('vi-VN') + ' ₫', { exact: true }).first(),
      ).toBeVisible();
      const navigation = performance.now();
      await nav(page, 'Giao dịch');
      await expect(page.locator('.report-totals')).toContainText(`${count / months} giao dịch`);
      warm.push(performance.now() - navigation);
      expect(cold.at(-1)!).toBeLessThan(5000);
      expect(warm.at(-1)!).toBeLessThan(2000);
      await nav(page, 'Tổng quan');
    }
    const percentile = (v: number[], p: number) =>
      [...v].sort((a, b) => a - b)[Math.ceil(v.length * p) - 1];
    const result = {
      id,
      months,
      count,
      cold,
      warm,
      coldMedian: percentile(cold, 0.5),
      coldP95: percentile(cold, 0.95),
      warmMedian: percentile(warm, 0.5),
      warmP95: percentile(warm, 0.95),
      definition:
        'Cold app mount by reload with persistent DB and potentially cached local shell; warm route navigation in mounted app. Not OS cold boot.',
      machine: {
        platform: os.platform(),
        arch: os.arch(),
        cpu: os.cpus()[0].model,
        cores: os.cpus().length,
        memory: os.totalmem(),
      },
      browser: browser.version(),
    };
    await mkdir('artifacts/test-reports/perf', { recursive: true });
    await writeFile(
      'artifacts/test-reports/perf/months-' + months + '.json',
      JSON.stringify(result, null, 2),
    );
    await info.attach('month-timings', {
      body: JSON.stringify(result),
      contentType: 'application/json',
    });
    if (months === 12) {
      await nav(page, 'Giao dịch');
      for (const period of s.periods) {
        await page.getByRole('combobox', { name: 'Kỳ đang xem' }).selectOption(period.id);
        await expect(page.locator('.transaction-row')).toHaveCount(30);
        await expect(page.locator('.report-totals')).toContainText('30 giao dịch');
        await expect(page.locator('.report-totals')).toContainText('30 ₫');
        await expect(page.locator('.transaction-row').first()).toContainText(
          period.start.slice(8) + '/' + period.start.slice(5, 7) + '/' + period.start.slice(0, 4),
        );
      }
    }
  });
test('@perf PERF-004 PERF-005 PERF-007 PERF-008 10k warm latency and navigation memory', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(120000);
  await boot(page, dataset(10000));
  const loads: number[] = [],
    saves: number[] = [],
    endToEndSaves: number[] = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    await nav(page, 'Giao dịch');
    await expect(page.getByRole('button', { name: /Khoản kiểm thử/ }).first()).toBeVisible();
    loads.push(performance.now() - start);
    await nav(page, 'Thêm');
    await page.getByRole('textbox', { name: 'Số tiền (đ)', exact: true }).fill('1');
    await page
      .getByRole('button', { name: transactionSaveName, exact: true })
      .evaluate((button) => {
        button.addEventListener(
          'click',
          () => {
            const start = performance.now();
            const observer = new MutationObserver(() => {
              if (!document.querySelector('dialog')) {
                document.documentElement.dataset.saveDuration = String(performance.now() - start);
                observer.disconnect();
              }
            });
            observer.observe(document.body, { childList: true, subtree: true });
          },
          { capture: true, once: true },
        );
      });
    const save = performance.now();
    await page.getByRole('button', { name: transactionSaveName, exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    endToEndSaves.push(performance.now() - save);
    saves.push(Number(await page.evaluate(() => document.documentElement.dataset.saveDuration)));
    await nav(page, 'Tổng quan');
  }
  const session = await page.context().newCDPSession(page);
  await session.send('HeapProfiler.collectGarbage');
  const before = await session.send('Runtime.getHeapUsage');
  const domBefore = await session.send('Memory.getDOMCounters');
  for (let i = 0; i < 50; i++) {
    await nav(page, 'Giao dịch');
    await nav(page, 'Tổng quan');
  }
  await session.send('HeapProfiler.collectGarbage');
  const after = await session.send('Runtime.getHeapUsage');
  const domAfter = await session.send('Memory.getDOMCounters');
  expect(domAfter.jsEventListeners - domBefore.jsEventListeners).toBeLessThanOrEqual(10);
  expect(domAfter.nodes - domBefore.nodes).toBeLessThanOrEqual(100);
  expect(domAfter.documents - domBefore.documents).toBeLessThanOrEqual(1);
  await nav(page, 'Giao dịch');
  await page.mouse.wheel(0, 5000);
  await expect(page.getByRole('button', { name: 'Xem thêm 100 giao dịch' })).toBeVisible();
  const percentile = (v: number[], p: number) =>
    [...v].sort((a, b) => a - b)[Math.ceil(v.length * p) - 1];
  const result = {
    machine: {
      platform: os.platform(),
      arch: os.arch(),
      cpu: os.cpus()[0].model,
      cores: os.cpus().length,
      memory: os.totalmem(),
    },
    browser: browser.version(),
    dataset: 10000,
    loads,
    saves,
    endToEndSaves,
    measurement:
      'Browser click capture to dialog removed; endToEndSaves also records Playwright RPC/poll overhead',
    loadMedian: percentile(loads, 0.5),
    loadP95: percentile(loads, 0.95),
    saveMedian: percentile(saves, 0.5),
    saveP95: percentile(saves, 0.95),
    heapBefore: before.usedSize,
    heapAfter: after.usedSize,
    domBefore,
    domAfter,
  };
  await mkdir('artifacts/test-reports/perf', { recursive: true });
  await writeFile('artifacts/test-reports/perf/10k.json', JSON.stringify(result, null, 2));
  await info.attach('measurements', {
    body: JSON.stringify(result),
    contentType: 'application/json',
  });
  expect(result.loadMedian).toBeLessThanOrEqual(1000);
  expect(result.saveMedian).toBeLessThanOrEqual(300);
  expect(after.usedSize - before.usedSize).toBeLessThan(32 * 1024 * 1024);
});
test('@perf PERF-006 100k real JSON export/preview/restore plus load/filter/report', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(120000);
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const folder = await mkdtemp(join(os.tmpdir(), 'money-100k-'));
  let targetContext: import('@playwright/test').BrowserContext | undefined;
  try {
    await boot(page);
    const s = dataset(100000, 60);
    const times: Record<string, number> = {};
    let start = performance.now();
    await seed(page, s);
    times.seed = performance.now() - start;
    start = performance.now();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
    times.load = performance.now() - start;
    await nav(page, 'Giao dịch');
    start = performance.now();
    await page.getByLabel('Tìm ghi chú hoặc danh mục').fill('Khoản kiểm thử 99959');
    await expect(page.getByRole('button', { name: /Khoản kiểm thử 99959/ })).toBeVisible();
    times.filter = performance.now() - start;
    await nav(page, 'Kế hoạch');
    start = performance.now();
    await page.getByRole('button', { name: /^Báo cáo thu chi/ }).click();
    await expect(page.locator('.report-totals .money-amount')).toHaveText([
      '0 ₫',
      '1.666 ₫',
      '0 ₫',
      '1.666 ₫',
    ]);
    await expect(page.locator('.report-category .money-amount')).toHaveText('1.666 ₫');
    await expect(
      page
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: 'Mức cần thiết', exact: true }) })
        .locator('.row .money-amount'),
    ).toHaveText(['1.666 ₫', '0 ₫', '0 ₫']);
    times.report = performance.now() - start;
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await nav(page, 'Tổng quan');
    await page.getByRole('button', { name: 'Cài đặt', exact: true }).click();
    await page.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
    start = performance.now();
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Xuất backup JSON' }).click();
    const file = join(folder, '100k.json');
    await (await downloaded).saveAs(file);
    times.jsonExport = performance.now() - start;
    const exported = JSON.parse(await readFile(file, 'utf8'));
    expect(exported.data.transactions).toHaveLength(100000);
    expect(
      exported.data.transactions.reduce((sum: number, t: { amount: number }) => sum + t.amount, 0),
    ).toBe(100000);
    await page.close();
    targetContext = await browser.newContext({
      baseURL: origin,
      viewport: { width: 393, height: 852 },
      timezoneId: 'Asia/Ho_Chi_Minh',
    });
    const target = await targetContext.newPage();
    await boot(target);
    await completeOnboarding(target);
    await target.getByRole('button', { name: 'Cài đặt', exact: true }).click();
    await target.getByRole('button', { name: /^Sao lưu và khôi phục/ }).click();
    await target.getByRole('button', { name: 'Khôi phục từ JSON' }).click();
    start = performance.now();
    await target.getByLabel('Chọn file JSON').setInputFiles(file);
    await expect(target.getByText('Xem trước khôi phục', { exact: true })).toBeVisible();
    times.jsonParsePreview = performance.now() - start;
    await expect(target.getByRole('dialog')).toContainText('2 ví · 100000 giao dịch · 60 kỳ');
    const beforeRestoreBackup = target.waitForEvent('download');
    await target.getByRole('button', { name: 'Tải backup dữ liệu hiện tại' }).click();
    await beforeRestoreBackup;
    await target.getByLabel('Tôi đã lưu file backup hiện tại').check();
    start = performance.now();
    await target.getByRole('button', { name: 'Xác nhận thay thế dữ liệu' }).click();
    await expect(target.getByRole('dialog')).toHaveCount(0);
    times.jsonAtomicRestore = performance.now() - start;
    const restored = await snapshot(target);
    expect(restored.transactions).toHaveLength(100000);
    expect(restored.wallets).toEqual(exported.data.wallets);
    expect(
      (restored.transactions as { amount: number }[]).reduce((sum, t) => sum + t.amount, 0),
    ).toBe(100000);
    await target.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await target.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await nav(target, 'Ví');
    await expect(target.getByText('1.039.900.000 ₫', { exact: true })).toBeVisible();
    const result = {
      count: 100000,
      months: 60,
      times,
      exportBytes: (await readFile(file)).byteLength,
    };
    await mkdir('artifacts/test-reports/perf', { recursive: true });
    await writeFile('artifacts/test-reports/perf/100k.json', JSON.stringify(result, null, 2));
    await info.attach('timings', { body: JSON.stringify(result), contentType: 'application/json' });
    expect(Object.values(times).every((t) => t < 30000)).toBe(true);
  } finally {
    await targetContext?.close();
    await rm(folder, { recursive: true, force: true });
  }
});
test('@perf PERF-008 actual mobile history scroll records animation-frame stalls and long tasks', async ({
  page,
}, info) => {
  await boot(page, dataset(10000));
  await nav(page, 'Giao dịch');
  await page.evaluate(() => {
    const samples: number[] = [],
      tasks: number[] = [];
    let previous = performance.now(),
      active = true;
    const frame = (now: number) => {
      samples.push(now - previous);
      previous = now;
      if (active) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    const observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) tasks.push(e.duration);
    });
    observer.observe({ type: 'longtask', buffered: false });
    Object.assign(window, {
      __scrollPerf: {
        samples,
        tasks,
        stop: () => {
          active = false;
          observer.disconnect();
        },
      },
    });
  });
  for (let i = 0; i < 12; i++) {
    await page.mouse.wheel(0, 350);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  }
  const result = await page.evaluate(() => {
    const d = (
      window as unknown as {
        __scrollPerf: { samples: number[]; tasks: number[]; stop: () => void };
      }
    ).__scrollPerf;
    d.stop();
    return { frames: d.samples, longTasks: d.tasks, scrollY };
  });
  expect(result.scrollY).toBeGreaterThan(0);
  expect(result.frames.length).toBeGreaterThanOrEqual(24);
  expect(Math.max(...result.frames)).toBeLessThan(250);
  expect(result.longTasks.filter((t) => t >= 250)).toEqual([]);
  await info.attach('scroll-frame-measurements', {
    body: JSON.stringify(result),
    contentType: 'application/json',
  });
});
