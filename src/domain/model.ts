import { z } from 'zod';
export class MoneyError extends Error {
  constructor(
    public code: 'validation' | 'conflict' | 'storage',
    message: string,
  ) {
    super(message);
  }
}
export function ensure(value: unknown, message: string): asserts value {
  if (!value) throw new MoneyError('validation', message);
}
export const MAX = 1_000_000_000_000;
export const integer = z.number().int().min(-MAX).max(MAX);
export const positive = integer.refine((n) => n > 0, 'Số tiền phải lớn hơn 0');
export const nonnegative = integer.refine((n) => n >= 0);
export function validDate(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return (
    y >= 1900 &&
    y <= 9999 &&
    m >= 1 &&
    m <= 12 &&
    d >= 1 &&
    d <= new Date(Date.UTC(y, m, 0)).getUTCDate()
  );
}
export const date = z.string().refine(validDate, 'Ngày không hợp lệ');
const id = z.string().min(1).max(100);
const text = z.string().trim().min(1).max(200);
const stamp = z.string().datetime();
export const budgetClass = z.enum(['flexible', 'fixed']);
export const necessity = z.enum(['essential', 'discretionary', 'unknown']);
export const walletSchema = z
  .object({
    id,
    name: text,
    kind: z.enum(['cash', 'bank', 'ewallet', 'other']),
    protected: z.boolean(),
    openingBalance: integer,
    openedOn: date,
    archivedAt: stamp.optional(),
    createdAt: stamp,
  })
  .strict();
export const subcategorySchema = z
  .object({ id, name: text, sortOrder: z.number().int(), archivedAt: stamp.optional() })
  .strict();
export const categorySchema = z
  .object({
    id,
    name: text,
    icon: z.string().max(40),
    type: z.enum(['expense', 'income']),
    defaultBudgetClass: budgetClass,
    defaultNecessity: necessity,
    sortOrder: z.number().int(),
    archivedAt: stamp.optional(),
    subcategories: z.array(subcategorySchema).optional(),
  })
  .strict();
const common = {
  id,
  operationId: id,
  amount: positive,
  walletId: id,
  date,
  note: z.string().max(2000).optional(),
  createdAt: stamp,
  updatedAt: stamp,
  revision: z.number().int().positive(),
};
export const transactionSchema = z.discriminatedUnion('type', [
  z
    .object({
      ...common,
      type: z.literal('expense'),
      categoryId: id,
      subcategoryId: id.optional(),
      budgetClass,
      necessity,
      obligationId: id.optional(),
      wishlistId: id.optional(),
    })
    .strict(),
  z
    .object({ ...common, type: z.literal('income'), categoryId: id, subcategoryId: id.optional() })
    .strict(),
  z
    .object({ ...common, type: z.literal('transfer'), toWalletId: id, reserveId: id.optional() })
    .strict(),
  z
    .object({
      ...common,
      type: z.literal('refund'),
      refundOf: id,
      categoryId: id,
      subcategoryId: id.optional(),
      budgetClass,
      necessity,
    })
    .strict(),
  z
    .object({
      ...common,
      type: z.literal('adjustment'),
      adjustmentSign: z.union([z.literal(-1), z.literal(1)]),
    })
    .strict(),
]);
export const periodSchema = z
  .object({
    id,
    start: date,
    endExclusive: date,
    flexibleLimit: nonnegative.nullable(),
    cycleDay: z.number().int().min(1).max(31).optional(),
  })
  .strict();
export const capSchema = z
  .object({ id, periodId: id, categoryId: id, limit: nonnegative })
  .strict();
export const obligationSchema = z
  .object({
    id,
    periodId: id,
    name: text,
    plannedAmount: positive,
    dueDate: date,
    waivedAt: stamp.optional(),
    waiverReason: z.string().trim().min(1).max(500).optional(),
    templateId: id.optional(),
  })
  .strict();
export const reserveSchema = z
  .object({ id, periodId: id, name: text, plannedAmount: positive })
  .strict();
export const templateSchema = z
  .object({
    id,
    name: text,
    defaultAmount: positive,
    dayOfMonth: z.number().int().min(1).max(31),
    active: z.boolean(),
    startsOn: date.optional(),
    categoryId: id.optional(),
  })
  .strict();
export const wishSchema = z
  .object({
    id,
    name: text,
    estimatedAmount: positive,
    createdAt: stamp,
    reviewAfter: stamp,
    status: z.enum(['pending', 'dismissed', 'purchased']),
    transactionId: id.optional(),
  })
  .strict();
export const settingsSchema = z
  .object({
    key: z.enum([
      'currency',
      'cycleDay',
      'pendingCycle',
      'defaultWallet',
      'defaultCategory',
      'onboarded',
      'backupAt',
      'categoryCatalogVersion',
    ]),
    value: z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.object({ day: z.number().int().min(1).max(31), effectiveOn: date }).strict(),
    ]),
  })
  .strict();
export const receiptSchema = z
  .object({ id, resultId: z.string(), fingerprint: z.string() })
  .strict();
export const snapshotSchema = z
  .object({
    wallets: z.array(walletSchema),
    categories: z.array(categorySchema),
    transactions: z.array(transactionSchema),
    periods: z.array(periodSchema),
    categoryCaps: z.array(capSchema),
    obligations: z.array(obligationSchema),
    reserves: z.array(reserveSchema),
    templates: z.array(templateSchema),
    wishlist: z.array(wishSchema),
    settings: z.array(settingsSchema),
    receipts: z.array(receiptSchema).default([]),
  })
  .strict();
export type Wallet = z.infer<typeof walletSchema>;
export type Subcategory = z.infer<typeof subcategorySchema>;
export type Category = z.infer<typeof categorySchema>;
export type Transaction = z.infer<typeof transactionSchema>;
export type Period = z.infer<typeof periodSchema>;
export type Obligation = z.infer<typeof obligationSchema>;
export type Reserve = z.infer<typeof reserveSchema>;
export type Wish = z.infer<typeof wishSchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;
export type Store = keyof Snapshot;
export type Clock = { now: () => Date };
export const systemClock: Clock = { now: () => new Date() };
export function localDay(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function emptySnapshot(): Snapshot {
  return {
    wallets: [],
    categories: [],
    transactions: [],
    periods: [],
    categoryCaps: [],
    obligations: [],
    reserves: [],
    templates: [],
    wishlist: [],
    settings: [],
    receipts: [],
  };
}
export const stores = Object.keys(emptySnapshot()) as Store[];
export function setting(s: Snapshot, key: string) {
  return s.settings.find((x) => x.key === key)?.value;
}
export function setSetting(
  s: Snapshot,
  key: Snapshot['settings'][number]['key'],
  value: Snapshot['settings'][number]['value'],
) {
  s.settings = s.settings.filter((x) => x.key !== key);
  s.settings.push({ key, value });
}
export function sum(values: Iterable<number>) {
  let result = 0;
  for (const n of values) {
    ensure(Number.isSafeInteger(n), 'Số tiền không hợp lệ');
    result += n;
    ensure(Number.isSafeInteger(result), 'Tổng tiền vượt giới hạn an toàn');
  }
  return result;
}
export function daysBetween(start: string, end: string) {
  const a = new Date(start + 'T12:00:00Z'),
    b = new Date(end + 'T12:00:00Z');
  let count = 0;
  while (a < b) {
    a.setUTCDate(a.getUTCDate() + 1);
    count++;
  }
  return count;
}
export function anchor(year: number, month: number, day: number) {
  const d = new Date(Date.UTC(year, month - 1, 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}
export function nextAnchor(start: string, day: number) {
  const [y, m] = start.split('-').map(Number);
  const a = anchor(y, m, day);
  return a > start ? a : anchor(y, m + 1, day);
}
export function periodFor(day: string, cycle = 1): Period {
  const [y, m] = day.split('-').map(Number);
  const a = anchor(y, m, cycle);
  const start = a <= day ? a : anchor(y, m - 1, cycle);
  return {
    id: start,
    start,
    endExclusive: nextAnchor(start, cycle),
    flexibleLimit: null,
    cycleDay: cycle,
  };
}
export const inPeriod = (d: string, p: Period) => d >= p.start && d < p.endExclusive;
