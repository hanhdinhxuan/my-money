import { balances, report, projectTransactionBalances } from '../domain/finance';
import { inPeriod, type Snapshot, type Transaction, MoneyError } from '../domain/model';
type PeriodExpectation = {
  date: string;
  period: { id: string; limit: number | null; spend: number } | null;
};
export type FinancialExpectation = { wallets: [string, number][]; periods: PeriodExpectation[] };
const affectedDates = (candidate: Transaction, old?: Transaction) => [
  ...new Set([candidate.date, ...(old ? [old.date] : [])]),
];
/** Replacing a refund can increase spend in its former period, even if its new period has no cap. */
export function transactionBudgetWarnings(s: Snapshot, candidate: Transaction, old?: Transaction) {
  const dates = affectedDates(candidate, old),
    after = { ...s, transactions: [...s.transactions.filter((t) => t.id !== old?.id), candidate] };
  return s.periods
    .filter((p) => dates.some((date) => inPeriod(date, p)))
    .flatMap((p) => {
      const before = report(s, p).flexibleSpend,
        next = report(after, p).flexibleSpend;
      return p.flexibleLimit !== null && next > p.flexibleLimit && next > before
        ? [{ id: p.id, start: p.start, next, limit: p.flexibleLimit }]
        : [];
    });
}
export function transactionExpectation(
  s: Snapshot,
  candidate: Transaction,
  old?: Transaction,
): FinancialExpectation {
  const ids = new Set([
    candidate.walletId,
    ...(candidate.type === 'transfer' ? [candidate.toWalletId] : []),
    ...(old ? [old.walletId, ...(old.type === 'transfer' ? [old.toWalletId] : [])] : []),
  ]);
  const b = balances(s);
  return {
    wallets: [...ids].map((id) => [id, b.get(id)!]),
    periods: affectedDates(candidate, old).map((date) => {
      const p = s.periods.find((p) => inPeriod(date, p));
      return {
        date,
        period: p ? { id: p.id, limit: p.flexibleLimit, spend: report(s, p).flexibleSpend } : null,
      };
    }),
  };
}
export function assertTransactionExpectation(
  s: Snapshot,
  expected: FinancialExpectation,
  candidate: Transaction,
  old?: Transaction,
) {
  const b = balances(s),
    changed = expected.wallets.filter(([id, balance]) => b.get(id) !== balance);
  let negativeChanged = false;
  if (changed.length) {
    const projected = projectTransactionBalances(s, candidate, old?.id);
    negativeChanged = changed.some(
      ([id]) => projected.after.get(id)! < 0 && projected.after.get(id)! < b.get(id)!,
    );
  }
  const warnings = transactionBudgetWarnings(s, candidate, old);
  const budgetChanged = expected.periods.some(({ date, period: previous }) => {
    const p = s.periods.find((p) => inPeriod(date, p)),
      spend = p ? report(s, p).flexibleSpend : 0;
    const changed =
      previous === null
        ? Boolean(p)
        : !p ||
          p.id !== previous.id ||
          p.flexibleLimit !== previous.limit ||
          spend !== previous.spend;
    return changed && p && warnings.some((w) => w.id === p.id);
  });
  if (negativeChanged || budgetChanged)
    throw new MoneyError(
      'conflict',
      'Số dư hoặc ngân sách đã thay đổi trong lúc lưu. Hãy kiểm tra cảnh báo và bấm Lưu lại để xác nhận số liệu mới.',
    );
}
