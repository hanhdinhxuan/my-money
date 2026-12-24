import { test, expect } from '@playwright/test';
import { boot, normal, snapshot } from './helpers';
import { now } from '../fixture';
test('@e2e TIME-016 actual two-tab rollover and recurring template creates exactly one interval obligation and receipt', async ({
  page,
  context,
}) => {
  const s = normal();
  s.obligations = [];
  s.reserves = [];
  s.templates = [
    {
      id: 'monthly',
      name: 'Điện tháng',
      defaultAmount: 123456,
      dayOfMonth: 10,
      active: true,
      startsOn: '2026-12-01',
    },
  ];
  await boot(page, s);
  const other = await context.newPage();
  await other.clock.install({ time: new Date(now) });
  await other.goto('/');
  await expect(other.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  for (const p of [page, other]) await p.clock.setFixedTime(new Date('2026-12-01T03:00:00Z'));
  await Promise.all([
    page.evaluate(() => window.dispatchEvent(new Event('focus'))),
    other.evaluate(() => window.dispatchEvent(new Event('focus'))),
  ]);
  await expect.poll(async () => (await snapshot(page)).obligations.length).toBe(1);
  // specs/03-DOMAIN.md: new periods start with cap null, not the old period's cap.
  const data = await snapshot(page);
  expect(data.periods).toHaveLength(2);
  expect(data.periods).toContainEqual({
    id: '2026-12-01',
    start: '2026-12-01',
    endExclusive: '2027-01-01',
    flexibleLimit: null,
    cycleDay: 1,
  });
  expect(data.obligations[0]).toMatchObject({
    templateId: 'monthly',
    periodId: '2026-12-01',
    plannedAmount: 123456,
    dueDate: '2026-12-10',
  });
  expect(data.transactions).toEqual([]);
  expect(data.receipts).toEqual([
    { id: 'generated:monthly:2026-12-01', resultId: '', fingerprint: 'generated' },
  ]);
  await Promise.all([page.reload(), other.reload()]);
  await expect(page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  await expect(other.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  expect(await snapshot(other)).toEqual(data);
  expect(await snapshot(page)).toEqual(data);
});
