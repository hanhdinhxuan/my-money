import { type Snapshot, type Transaction, type Period, inPeriod, sum } from './model';

export type ReportMetric = 'income' | 'expense' | 'refund' | 'netExpense';
export type ReportQuery = {
  periodId: string;
  metric: ReportMetric;
  categoryId?: string;
  subcategoryId?: string;
  necessity?: 'essential' | 'discretionary' | 'unknown';
};
export const reportMetricLabels: Record<ReportMetric, string> = {
  income: 'Thu nhập',
  expense: 'Tổng chi',
  refund: 'Hoàn tiền',
  netExpense: 'Thực chi',
};

export function selectReportRows(s: Snapshot, p: Period, q: Omit<ReportQuery, 'periodId'>) {
  return s.transactions.filter(
    (t) =>
      inPeriod(t.date, p) &&
      (q.metric === 'netExpense'
        ? t.type === 'expense' || t.type === 'refund'
        : t.type === q.metric) &&
      (q.categoryId === undefined || ('categoryId' in t && t.categoryId === q.categoryId)) &&
      (q.subcategoryId === undefined ||
        ('categoryId' in t && (t.subcategoryId ?? '') === q.subcategoryId)) &&
      (q.necessity === undefined || ('necessity' in t && t.necessity === q.necessity)),
  );
}
export function reportRowTotals(rows: readonly Transaction[]) {
  const grossIncome = sum(rows.filter((t) => t.type === 'income').map((t) => t.amount));
  const grossExpense = sum(rows.filter((t) => t.type === 'expense').map((t) => t.amount));
  const refunds = sum(rows.filter((t) => t.type === 'refund').map((t) => t.amount));
  return { grossIncome, grossExpense, refunds, netExpense: sum([grossExpense, -refunds]) };
}
