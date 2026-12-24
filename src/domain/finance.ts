import { selectReportRows, reportRowTotals } from './report-query';
import {
  ensure,
  sum,
  inPeriod,
  daysBetween,
  type Snapshot,
  type Period,
  type Transaction,
} from './model';
export function balances(s: Snapshot) {
  const b = new Map(s.wallets.map((w) => [w.id, w.openingBalance]));
  const add = (id: string, n: number) => {
    ensure(b.has(id), 'Không tìm thấy ví');
    b.set(id, sum([b.get(id)!, n]));
  };
  for (const t of s.transactions) {
    add(
      t.walletId,
      t.type === 'expense' || t.type === 'transfer'
        ? -t.amount
        : t.type === 'adjustment'
          ? t.amount * t.adjustmentSign
          : t.amount,
    );
    if (t.type === 'transfer') add(t.toWalletId, t.amount);
  }
  return b;
}
/** Wallets left at a zero opening balance with nothing but spending: a negative figure there only means "not entered yet". Any transfer, in or out, needs a real balance to conserve total assets. Derived, never stored. */
export function walletsWithoutBalance(s: Snapshot) {
  const b = balances(s);
  const funded = new Set<string>();
  for (const t of s.transactions) {
    if (t.type === 'income' || t.type === 'adjustment') funded.add(t.walletId);
    if (t.type === 'transfer') {
      funded.add(t.walletId);
      funded.add(t.toWalletId);
    }
  }
  return new Set(
    s.wallets
      .filter(
        (w) =>
          !w.protected &&
          !w.archivedAt &&
          w.openingBalance === 0 &&
          !funded.has(w.id) &&
          b.get(w.id)! < 0,
      )
      .map((w) => w.id),
  );
}
/** Read-only replacement preview; the command still validates the current revision atomically. */
export function projectTransactionBalances(
  s: Snapshot,
  candidate: Transaction,
  replacesId?: string,
) {
  ensure(
    replacesId === undefined || s.transactions.some((t) => t.id === replacesId),
    'Giao dịch đã thay đổi. Hãy mở lại trước khi sửa.',
  );
  const before = balances(s);
  const after = balances({
    ...s,
    transactions: [...s.transactions.filter((t) => t.id !== replacesId), candidate],
  });
  const worsenedNegativeWallets = s.wallets.flatMap((w) => {
    const previous = before.get(w.id)!,
      next = after.get(w.id)!;
    return next < 0 && next < previous ? [{ walletId: w.id, before: previous, after: next }] : [];
  });
  return { before, after, worsenedNegativeWallets };
}
export function report(s: Snapshot, p: Period) {
  const rows = selectReportRows(s, p, { metric: 'netExpense' });
  const { grossIncome, grossExpense, refunds, netExpense } = reportRowTotals([
    ...rows,
    ...selectReportRows(s, p, { metric: 'income' }),
  ]);
  const categories: Record<string, number> = Object.create(null);
  const necessities = { essential: 0, discretionary: 0, unknown: 0 };
  let flexibleSpend = 0;
  for (const t of rows) {
    if (t.type === 'expense' || t.type === 'refund') {
      const n = t.type === 'refund' ? -t.amount : t.amount;
      categories[t.categoryId] = sum([categories[t.categoryId] ?? 0, n]);
      necessities[t.necessity] = sum([necessities[t.necessity], n]);
      if (t.budgetClass === 'flexible') flexibleSpend = sum([flexibleSpend, n]);
    }
  }
  return { grossIncome, grossExpense, refunds, netExpense, categories, necessities, flexibleSpend };
}
export function obligationPaid(s: Snapshot, id: string) {
  const payments = s.transactions.filter(
    (t): t is Extract<Transaction, { type: 'expense' }> =>
      t.type === 'expense' && t.obligationId === id,
  );
  const map = new Map(payments.map((t) => [t.id, t]));
  const refundTotal = sum(
    s.transactions
      .filter((t) => {
        if (t.type !== 'refund') return false;
        const original = map.get(t.refundOf);
        return original && s.periods.some((p) => inPeriod(original.date, p) && inPeriod(t.date, p));
      })
      .map((t) => t.amount),
  );
  return sum([sum(payments.map((t) => t.amount)), -refundTotal]);
}
export function reserveFulfilled(s: Snapshot, id: string) {
  return sum(
    s.transactions.filter((t) => t.type === 'transfer' && t.reserveId === id).map((t) => t.amount),
  );
}
export function overview(s: Snapshot, p: Period, today: string) {
  const b = balances(s);
  const liquid = sum(s.wallets.filter((w) => !w.protected).map((w) => b.get(w.id)!));
  const protectedBalance = sum(s.wallets.filter((w) => w.protected).map((w) => b.get(w.id)!));
  const periods = new Map(s.periods.map((x) => [x.id, x]));
  const obligations = sum(
    s.obligations
      .filter((o) => !o.waivedAt && periods.get(o.periodId)!.start <= p.start)
      .map((o) => Math.max(0, o.plannedAmount - obligationPaid(s, o.id))),
  );
  const reserves = sum(
    s.reserves
      .filter((r) => r.periodId === p.id)
      .map((r) => Math.max(0, r.plannedAmount - reserveFulfilled(s, r.id))),
  );
  const r = report(s, p);
  const cashAfterCommitments = sum([liquid, -obligations, -reserves]);
  const flexibleRemaining =
    p.flexibleLimit === null ? null : sum([p.flexibleLimit, -r.flexibleSpend]);
  const available = Math.max(
    0,
    flexibleRemaining === null
      ? cashAfterCommitments
      : Math.min(flexibleRemaining, cashAfterCommitments),
  );
  const current = inPeriod(today, p);
  const remainingDays = current ? daysBetween(today, p.endExclusive) : 0;
  return {
    ...r,
    liquid,
    protectedBalance,
    assets: sum([liquid, protectedBalance]),
    obligations,
    reserves,
    cashAfterCommitments,
    flexibleRemaining,
    available: current ? available : null,
    remainingDays,
    dailySuggestion:
      current && p.flexibleLimit !== null ? Math.floor(available / remainingDays) : null,
  };
}
