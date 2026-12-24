import { emptySnapshot, type Snapshot, type Transaction } from '../src/domain/model';
export const now = '2026-11-30T03:00:00.000Z';
export const clock = { now: () => new Date(now) };
export function fixture(): Snapshot {
  const s = emptySnapshot();
  s.wallets = [
    {
      id: 'a',
      name: 'Ngân hàng',
      kind: 'bank',
      protected: false,
      openingBalance: 8e6,
      openedOn: '2026-01-01',
      createdAt: now,
    },
    {
      id: 'b',
      name: 'Tiết kiệm',
      kind: 'bank',
      protected: true,
      openingBalance: 40e6,
      openedOn: '2026-01-01',
      createdAt: now,
    },
  ];
  s.categories = [
    {
      id: 'food',
      name: 'Ăn uống',
      icon: 'tag',
      type: 'expense',
      defaultBudgetClass: 'flexible',
      defaultNecessity: 'essential',
      sortOrder: 0,
    },
    {
      id: 'salary',
      name: 'Lương',
      icon: 'tag',
      type: 'income',
      defaultBudgetClass: 'flexible',
      defaultNecessity: 'unknown',
      sortOrder: 1,
    },
  ];
  s.periods = [
    { id: '2026-11-01', start: '2026-11-01', endExclusive: '2026-12-01', flexibleLimit: 4.5e6 },
  ];
  s.obligations = [
    {
      id: 'rent',
      periodId: s.periods[0].id,
      name: 'Tiền nhà',
      plannedAmount: 3e6,
      dueDate: '2026-11-05',
    },
  ];
  s.reserves = [{ id: 'reserve', periodId: s.periods[0].id, name: 'Dự phòng', plannedAmount: 1e6 }];
  s.settings = [
    { key: 'categoryCatalogVersion', value: 1 },
    { key: 'currency', value: 'VND' },
    { key: 'cycleDay', value: 1 },
    { key: 'onboarded', value: true },
  ];
  return s;
}
export function tx(input: Record<string, unknown>): Transaction {
  const id = String(input.id ?? crypto.randomUUID());
  const type = String(input.type ?? 'expense');
  const specific =
    type === 'expense' || type === 'refund'
      ? { categoryId: 'food', budgetClass: 'flexible', necessity: 'essential' }
      : type === 'income'
        ? { categoryId: 'salary' }
        : {};
  return Object.fromEntries(
    Object.entries({
      id,
      operationId: id,
      type,
      amount: 50000,
      walletId: 'a',
      date: '2026-11-30',
      createdAt: now,
      updatedAt: now,
      revision: 1,
      ...specific,
      ...input,
    }).filter(([, v]) => v !== undefined),
  ) as Transaction;
}

export function payload(t: Transaction): Record<string, unknown> {
  const { id: _id, operationId: _op, createdAt: _c, updatedAt: _u, revision: _r, ...p } = t;
  return p;
}
