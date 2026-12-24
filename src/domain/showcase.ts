import { daysBetween, inPeriod, type Period, type Snapshot } from './model';
import { report } from './finance';
import { categoryNameKey, categoryPresets } from './category-catalog';

/**
 * The only data the showcase screens ever receive. Everything except the net total is a rounded
 * proportion: no wallet, balance, income, transaction, note, bill, or category amount is carried.
 */
export type ShowcaseShare = { name: string; percent: number; other: boolean };
export type ShowcaseBar = {
  label: string;
  /** 0–100, relative to the tallest bar */ height: number;
  percent: number;
  future: boolean;
};
export type ShowcaseReport = {
  periodId: string;
  start: string;
  lastDay: string;
  total: number;
  dailyAverage: number;
  elapsedDays: number;
  totalDays: number;
  isCurrent: boolean;
  shares: ShowcaseShare[];
  weekdays: ShowcaseBar[];
  weeks: ShowcaseBar[];
  hasRefunds: boolean;
};

export const otherLabel = 'Khác';
// Names a stranger may see. Health, gifts, and anything the user named themselves join "Khác".
const privatePresets = new Set(['Sức khỏe', 'Quà tặng', otherLabel].map(categoryNameKey));
export const showcaseCategories = categoryPresets
  .filter(([name, type]) => type === 'expense' && !privatePresets.has(categoryNameKey(name)))
  .map(([name, , children]) => ({ name, children }));
const publicNames = new Map(
  [...showcaseCategories.map((c) => c.name), 'Cà phê', 'Du lịch'].map((name) => [
    categoryNameKey(name),
    name,
  ]),
);
const maxNamed = 6;

const addDays = (day: string, n: number) => {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Whole percentages that always add up to 100 (largest remainder). */
export function wholePercents(values: readonly number[]) {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return values.map(() => 0);
  const exact = values.map((v) => (v / total) * 100),
    result = exact.map(Math.floor);
  const order = exact.map((v, i) => [v - result[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const missing = 100 - result.reduce((a, b) => a + b, 0);
  for (let i = 0; i < missing; i++) result[order[i][1]]++;
  return result;
}

function shares(s: Snapshot, categories: Record<string, number>): ShowcaseShare[] {
  const groups = new Map<string, number>();
  for (const [id, amount] of Object.entries(categories)) {
    const name =
      publicNames.get(categoryNameKey(s.categories.find((c) => c.id === id)?.name ?? '')) ??
      otherLabel;
    groups.set(name, (groups.get(name) ?? 0) + amount);
  }
  // A net refund cannot be drawn as part of a whole, so show no split rather than a wrong one.
  if ([...groups.values()].some((n) => n < 0)) return [];
  const total = [...groups.values()].reduce((a, b) => a + b, 0);
  if (total <= 0) return [];
  let other = groups.get(otherLabel) ?? 0;
  const named = [...groups]
    .filter(([name, n]) => name !== otherLabel && n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'));
  const kept = named.filter(([, n], i) => i < maxNamed && n / total >= 0.01);
  for (const row of named) if (!kept.includes(row)) other += row[1];
  const rows = [
    ...kept.map(([name, n]) => ({ name, n, other: false })),
    ...(other > 0 ? [{ name: otherLabel, n: other, other: true }] : []),
  ];
  const percents = wholePercents(rows.map((r) => r.n));
  return rows.map((r, i) => ({ name: r.name, percent: percents[i], other: r.other }));
}

function bars(rows: { label: string; amount: number; future: boolean }[]): ShowcaseBar[] {
  const top = Math.max(0, ...rows.map((r) => r.amount)),
    percents = wholePercents(rows.map((r) => r.amount));
  return rows.map((r, i) => ({
    label: r.label,
    height: top > 0 ? Math.round((r.amount / top) * 100) : 0,
    percent: percents[i],
    future: r.future,
  }));
}

export function showcaseReport(s: Snapshot, p: Period, today: string): ShowcaseReport {
  const r = report(s, p),
    isCurrent = inPeriod(today, p),
    totalDays = daysBetween(p.start, p.endExclusive);
  const elapsedDays = isCurrent ? daysBetween(p.start, today) + 1 : today < p.start ? 0 : totalDays;
  const spent = new Map<string, number>();
  for (const t of s.transactions)
    if (t.type === 'expense' && inPeriod(t.date, p))
      spent.set(t.date, (spent.get(t.date) ?? 0) + t.amount);
  const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((label) => ({
    label,
    amount: 0,
    future: false,
  }));
  const weeks = Array.from({ length: Math.ceil(totalDays / 7) }, (_, i) => {
    const from = addDays(p.start, i * 7),
      to = addDays(p.start, Math.min(totalDays, (i + 1) * 7) - 1);
    return {
      label: `${Number(from.slice(8))}–${Number(to.slice(8))}`,
      amount: 0,
      future: from > today,
    };
  });
  for (const [day, amount] of spent) {
    weekdays[(new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7].amount += amount;
    weeks[Math.floor(daysBetween(p.start, day) / 7)].amount += amount;
  }
  return {
    periodId: p.id,
    start: p.start,
    lastDay: addDays(p.endExclusive, -1),
    total: r.netExpense,
    dailyAverage: elapsedDays ? Math.round(r.netExpense / elapsedDays) : 0,
    elapsedDays,
    totalDays,
    isCurrent,
    shares: shares(s, r.categories),
    weekdays: bars(weekdays),
    weeks: bars(weeks),
    hasRefunds: r.refunds > 0,
  };
}
