import { useMemo } from 'react';
import type { Snapshot } from '../../domain/model';
import {
  selectReportRows,
  reportRowTotals,
  reportMetricLabels,
  type ReportQuery,
} from '../../domain/report-query';
import { categoryPath } from '../../domain/category-catalog';
import { Amount } from '../../components/Amount';
import { dayLabel } from '../../shared/format';
import { TransactionRow } from './HistoryScreen';
export function ReportTransactionsScreen({
  s,
  query,
  limit,
  onMore,
  onOpen,
}: {
  s: Snapshot;
  query: ReportQuery;
  limit: number;
  onMore: () => void;
  onOpen: (id: string) => void;
}) {
  const period = s.periods.find((p) => p.id === query.periodId);
  const rows = useMemo(
    () =>
      period
        ? selectReportRows(s, period, query).sort(
            (a, b) =>
              b.date.localeCompare(a.date) ||
              b.createdAt.localeCompare(a.createdAt) ||
              b.id.localeCompare(a.id),
          )
        : [],
    [s, period, query],
  );
  const totals = useMemo(() => reportRowTotals(rows), [rows]);
  if (!period) return <p role="alert">Kỳ báo cáo không còn tồn tại. Quay lại để chọn kỳ khác.</p>;
  const last = new Date(period.endExclusive + 'T12:00:00Z');
  last.setUTCDate(last.getUTCDate() - 1);
  const scope = query.categoryId
    ? categoryPath(s, query.categoryId, query.subcategoryId) +
      (query.subcategoryId === '' ? ' › Không chọn mục con' : '')
    : query.necessity
      ? { essential: 'Cần thiết', discretionary: 'Không thiết yếu', unknown: 'Chưa phân loại' }[
          query.necessity
        ]
      : 'Tất cả danh mục';
  return (
    <>
      <p className="report-scope">
        {scope}
        <br />
        Kỳ {dayLabel(period.start)} – {dayLabel(last.toISOString().slice(0, 10))}
      </p>
      <section className="panel report-drill-totals" aria-label="Tổng giao dịch từ báo cáo">
        {(query.metric === 'income'
          ? ([['Thu nhập', totals.grossIncome]] as const)
          : query.metric === 'expense'
            ? ([['Tổng chi', totals.grossExpense]] as const)
            : query.metric === 'refund'
              ? ([['Hoàn tiền', totals.refunds]] as const)
              : ([
                  ['Tổng chi', totals.grossExpense],
                  ['Hoàn tiền', totals.refunds],
                  ['Thực chi', totals.netExpense],
                ] as const)
        ).map(([label, value]) => (
          <div className="row" key={label}>
            <span>{label}</span>
            <strong>
              <Amount value={value} />
            </strong>
          </div>
        ))}
        <p className="hint">
          {rows.length} giao dịch · {reportMetricLabels[query.metric]}
        </p>
      </section>
      <div className="list-panel report-transaction-list">
        {rows.slice(0, limit).map((t, i) => (
          <div key={t.id}>
            {(!i || rows[i - 1].date !== t.date) && (
              <h2 className="date-group">{dayLabel(t.date)}</h2>
            )}
            <TransactionRow s={s} t={t} open={() => onOpen(t.id)} />
          </div>
        ))}
      </div>
      {!rows.length && <p className="empty">Không có giao dịch trong nhóm này.</p>}
      {rows.length > limit && (
        <button type="button" className="secondary" onClick={onMore}>
          Xem thêm 100 giao dịch
        </button>
      )}
    </>
  );
}
