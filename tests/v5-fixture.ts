import { fixture, tx } from './fixture';
export const v5Now = '2026-12-12T03:00:00.000Z';
export function v5Golden() {
  const s = fixture();
  s.periods = [
    { id: '2026-12-01', start: '2026-12-01', endExclusive: '2027-01-01', flexibleLimit: 4500000 },
  ];
  s.obligations[0] = { ...s.obligations[0], periodId: '2026-12-01', dueDate: '2026-12-05' };
  s.reserves[0] = { ...s.reserves[0], periodId: '2026-12-01' };
  s.transactions = [
    tx({
      id: 'rent-paid',
      operationId: 'rent-paid',
      date: '2026-12-12',
      createdAt: v5Now,
      updatedAt: v5Now,
      amount: 3000000,
      budgetClass: 'fixed',
      obligationId: 'rent',
      note: 'Tiền nhà',
    }),
    tx({
      id: 'reserve-paid',
      operationId: 'reserve-paid',
      type: 'transfer',
      toWalletId: 'b',
      date: '2026-12-12',
      createdAt: v5Now,
      updatedAt: v5Now,
      amount: 1000000,
      reserveId: 'reserve',
      note: 'Dành tiết kiệm',
    }),
    tx({
      id: 'lunch',
      operationId: 'lunch',
      date: '2026-12-12',
      createdAt: v5Now,
      updatedAt: v5Now,
      amount: 50000,
      note: 'Ăn trưa',
    }),
  ];
  return s;
}
