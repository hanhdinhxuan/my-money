import { ShareReport } from './ShareReport';
import { Amount, MoneyText } from '../../components/Amount';
import { useMemo, type ReactNode } from 'react';
import { ChartNoAxesCombined } from 'lucide-react';
import { inPeriod, type Snapshot, type Period } from '../../domain/model';
import { report } from '../../domain/finance';
import {
  selectReportRows,
  reportRowTotals,
  reportMetricLabels,
  type ReportQuery,
  type ReportMetric,
} from '../../domain/report-query';
import { money, dayLabel } from '../../shared/format';
import { EmptyState } from '../../components/UI';

type ReportTotals = ReturnType<typeof report>;
const metrics: ReportMetric[] = ['income', 'expense', 'refund', 'netExpense'];
const necessityLabels = {
  essential: 'Cần thiết',
  discretionary: 'Không thiết yếu',
  unknown: 'Chưa phân loại',
};
function previousDay(value: string) {
  const d = new Date(value + 'T12:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
const deltaText = (n: number) => (n > 0 ? '+' : '') + money(n);
const metricValue = (
  r: Pick<ReportTotals, 'grossIncome' | 'grossExpense' | 'refunds' | 'netExpense'>,
  metric: ReportMetric,
) =>
  metric === 'income'
    ? r.grossIncome
    : metric === 'expense'
      ? r.grossExpense
      : metric === 'refund'
        ? r.refunds
        : r.netExpense;

export function ReportScreens({
  page,
  s,
  p,
  periodIndex,
  totals,
  periodPicker,
  onCompare,
  onBackToReport,
  onOpen,
  expandedCategories,
  onToggleCategory,
}: {
  page: 'reports' | 'comparison';
  s: Snapshot;
  p: Period;
  periodIndex: number;
  totals: ReportTotals;
  periodPicker: ReactNode;
  onCompare: () => void;
  onBackToReport: () => void;
  onOpen: (q: ReportQuery) => void;
  expandedCategories: string[];
  onToggleCategory: (id: string) => void;
}) {
  const prev = periodIndex > 0 ? s.periods[periodIndex - 1] : undefined;
  const comparison = useMemo(() => (prev ? report(s, prev) : undefined), [s, prev]);
  const prevHasTx = prev ? s.transactions.some((t) => inPeriod(t.date, prev)) : false;
  const incomeRows = useMemo(() => selectReportRows(s, p, { metric: 'income' }), [s, p]);
  const incomeCategories = useMemo(() => {
    const sums = new Map<string, number>();
    for (const t of incomeRows)
      if ('categoryId' in t) sums.set(t.categoryId, (sums.get(t.categoryId) ?? 0) + t.amount);
    return sums;
  }, [incomeRows]);
  const childRows = (categoryId: string, metric: 'income' | 'netExpense') => {
    const parent = s.categories.find((c) => c.id === categoryId);
    const rows = selectReportRows(s, p, { metric, categoryId });
    const ids = [
      ...new Set(rows.map((t) => ('subcategoryId' in t ? (t.subcategoryId ?? '') : ''))),
    ];
    return ids.map((id) => {
      const child = parent?.subcategories?.find((c) => c.id === id);
      const value = metricValue(
        reportRowTotals(
          rows.filter((t) => ('subcategoryId' in t ? (t.subcategoryId ?? '') : '') === id),
        ),
        metric,
      );
      return (
        <button
          type="button"
          className="row report-link report-child"
          key={id}
          aria-label={
            'Xem giao dịch ' +
            (child?.name ?? 'Không chọn mục con') +
            (child?.archivedAt ? ' · Đã lưu trữ' : '') +
            ' ' +
            money(value)
          }
          onClick={() => onOpen({ periodId: p.id, metric, categoryId, subcategoryId: id })}
        >
          <span>
            {child?.name ?? 'Không chọn mục con'}
            {child?.archivedAt ? ' · Đã lưu trữ' : ''}
          </span>{' '}
          <strong>
            <Amount value={value} />
          </strong>
        </button>
      );
    });
  };
  const categoryRow = (id: string, n: number, metric: 'income' | 'netExpense') => {
    const c = s.categories.find((c) => c.id === id);
    const expanded = expandedCategories.includes(id);
    return (
      <div className="report-category" key={id}>
        <button
          type="button"
          className="report-link report-category-link"
          aria-label={
            'Xem giao dịch ' +
            (c?.name ?? 'Danh mục') +
            (c?.archivedAt ? ' · Đã lưu trữ' : '') +
            ' ' +
            money(n)
          }
          onClick={() => onOpen({ periodId: p.id, metric, categoryId: id })}
        >
          <span className="row">
            <span>
              {c?.name}
              {c?.archivedAt ? ' · Đã lưu trữ' : ''}
            </span>{' '}
            <strong>
              <Amount value={n} />
            </strong>
          </span>
          {metric === 'netExpense' && (
            <span className="bar-track" aria-hidden="true">
              <span
                style={{
                  width:
                    Math.max(0, Math.min(100, (n / Math.max(1, totals.grossExpense)) * 100)) + '%',
                }}
              />
            </span>
          )}
        </button>
        <button
          type="button"
          className="text-button"
          aria-expanded={expanded}
          aria-label={'Mục con ' + c?.name}
          onClick={() => onToggleCategory(id)}
        >
          {expanded ? 'Ẩn mục con' : 'Mục con'}
        </button>
        {expanded && <div className="report-children">{childRows(id, metric)}</div>}
      </div>
    );
  };
  if (page === 'comparison')
    return (
      <>
        {periodPicker}
        <div className="chips-row">
          <button type="button" className="chip-button" onClick={onBackToReport}>
            Báo cáo kỳ
          </button>
          <button type="button" className="chip-button active" aria-pressed="true">
            So sánh kỳ
          </button>
        </div>
        <section className="panel comparison-periods">
          <div className="row small-row">
            <span>Kỳ đang xem</span>{' '}
            <strong>
              {dayLabel(p.start)} – {dayLabel(previousDay(p.endExclusive))}
            </strong>
          </div>
          <div className="row small-row">
            <span>Kỳ trước</span>{' '}
            <strong>
              {prev
                ? `${dayLabel(prev.start)} – ${dayLabel(previousDay(prev.endExclusive))}`
                : 'Chưa có dữ liệu'}
            </strong>
          </div>
        </section>
        {comparison && prev ? (
          <>
            <section className="panel report-totals comparison-totals">
              {metrics.map((metric) => {
                const curr = metricValue(totals, metric),
                  old = metricValue(comparison, metric),
                  label = reportMetricLabels[metric];
                return (
                  <div className="row" key={metric}>
                    <div>
                      <strong>{label}</strong>
                      <p className="hint">
                        <button
                          type="button"
                          className="report-link comparison-value"
                          aria-label={'Xem ' + label + ' kỳ trước · Kỳ trước: ' + money(old)}
                          onClick={() => onOpen({ periodId: prev.id, metric })}
                        >
                          Kỳ trước: <Amount value={old} />
                        </button>
                      </p>
                    </div>
                    <div className="tx-amount">
                      <button
                        type="button"
                        className="report-link comparison-value"
                        aria-label={'Xem ' + label + ' kỳ đang xem ' + money(curr)}
                        onClick={() => onOpen({ periodId: p.id, metric })}
                      >
                        <strong>
                          <Amount value={curr} />
                        </strong>
                      </button>
                      <span>
                        Chênh: {curr - old > 0 ? '+' : ''}
                        <Amount value={curr - old} />
                      </span>
                    </div>
                  </div>
                );
              })}
            </section>
            {!prevHasTx && (
              <p className="hint">Kỳ trước không có giao dịch thu chi nào (tổng 0 ₫).</p>
            )}
          </>
        ) : (
          <EmptyState icon={ChartNoAxesCombined} title="Chưa đủ dữ liệu so sánh">
            Ghi nhận thêm một kỳ trước đó để xem chênh lệch giữa hai kỳ.
          </EmptyState>
        )}
        <p className="hint">Số dư đầu, chuyển ví và điều chỉnh không tính vào thu chi.</p>
      </>
    );
  return (
    <>
      {periodPicker}
      <div className="chips-row">
        <button type="button" className="chip-button active" aria-pressed="true">
          Kỳ đang xem
        </button>
        <button type="button" className="chip-button" onClick={onCompare}>
          So sánh các kỳ
        </button>
      </div>
      <ShareReport
        key={p.id}
        period={dayLabel(p.start) + ' – ' + dayLabel(previousDay(p.endExclusive))}
        total={totals.netExpense}
        categories={Object.entries(totals.categories).map(([id, amount]) => ({
          name: s.categories.find((c) => c.id === id)?.name ?? 'Khác',
          amount,
        }))}
      />
      <div className="panel report-totals">
        {metrics.map((metric) => (
          <button
            type="button"
            className="row report-link"
            key={metric}
            aria-label={
              'Xem giao dịch ' +
              reportMetricLabels[metric] +
              ' ' +
              money(metricValue(totals, metric))
            }
            onClick={() => onOpen({ periodId: p.id, metric })}
          >
            <span>{reportMetricLabels[metric]}</span>{' '}
            <strong>
              <MoneyText text={money(metricValue(totals, metric))} />
            </strong>
          </button>
        ))}
      </div>
      <p className="hint">
        Bấm vào một số liệu để xem các giao dịch tương ứng. Số dư đầu, chuyển ví và điều chỉnh không
        tính vào thu chi.
      </p>
      <section className="panel">
        <h2>Thực chi theo danh mục</h2>
        {Object.entries(totals.categories)
          .sort((a, b) => b[1] - a[1])
          .map(([id, n]) => categoryRow(id, n, 'netExpense'))}
        {!Object.keys(totals.categories).length && (
          <EmptyState icon={ChartNoAxesCombined} title="Chưa có chi tiêu trong kỳ." />
        )}
      </section>
      {incomeCategories.size > 0 && (
        <section className="panel">
          <h2>Thu nhập theo danh mục</h2>
          {[...incomeCategories]
            .sort((a, b) => b[1] - a[1])
            .map(([id, n]) => categoryRow(id, n, 'income'))}
        </section>
      )}
      <section className="panel">
        <h2>Mức cần thiết</h2>
        {Object.entries(totals.necessities).map(([key, n]) => (
          <button
            type="button"
            className="row report-link"
            key={key}
            aria-label={
              'Xem giao dịch ' +
              necessityLabels[key as keyof typeof necessityLabels] +
              ' ' +
              money(n)
            }
            onClick={() =>
              onOpen({
                periodId: p.id,
                metric: 'netExpense',
                necessity: key as keyof typeof necessityLabels,
              })
            }
          >
            <span>{necessityLabels[key as keyof typeof necessityLabels]}</span>{' '}
            <strong>
              <Amount value={n} />
            </strong>
          </button>
        ))}
        <p className="hint">Các nhóm hiển thị số thực chi, đã trừ hoàn tiền.</p>
      </section>
      <section className="panel">
        <div className="row">
          <h2>So với kỳ trước</h2>
          <button type="button" className="text-button" onClick={onCompare}>
            Xem chi tiết
          </button>
        </div>
        <p>
          <MoneyText
            text={
              comparison && prevHasTx && comparison.netExpense !== 0
                ? `Thực chi thay đổi ${deltaText(totals.netExpense - comparison.netExpense)} (kỳ trước ${money(comparison.netExpense)}).`
                : 'Chưa có cơ sở so sánh với kỳ trước.'
            }
          />
        </p>
      </section>
    </>
  );
}
