import { categoryPath } from '../../domain/category-catalog';
import { MoneyText } from '../../components/Amount';
import { useState, type ReactNode } from 'react';
import { SlidersHorizontal, ArrowLeftRight, ArrowDownLeft, ArrowUpRight, Tag } from 'lucide-react';
import { sum, inPeriod, type Snapshot, type Period, type Transaction } from '../../domain/model';
import { money, dayLabel, normalize } from '../../shared/format';
import { EmptyState } from '../../components/UI';
import { ModalFooter } from '../../components/Modal';
import { CategoryIcon } from '../../components/CategoryIcon';

export type HistoryFilter = {
  search: string;
  type: string;
  wallet: string;
  category: string;
  subcategory?: string;
  from: string;
  to: string;
};
export const emptyFilter: HistoryFilter = {
  search: '',
  type: '',
  wallet: '',
  category: '',
  from: '',
  to: '',
};

const labels: Record<string, string> = {
  expense: 'Chi tiêu',
  income: 'Thu nhập',
  transfer: 'Chuyển ví',
  refund: 'Hoàn tiền',
  adjustment: 'Điều chỉnh',
};

export function TransactionRow({ s, t, open }: { s: Snapshot; t: Transaction; open: () => void }) {
  const name =
    'categoryId' in t ? s.categories.find((c) => c.id === t.categoryId)?.name : labels[t.type];
  const incoming =
    t.type === 'income' ||
    t.type === 'refund' ||
    (t.type === 'adjustment' && t.adjustmentSign === 1);
  const walletName = s.wallets.find((w) => w.id === t.walletId)?.name ?? '';
  const destName =
    t.type === 'transfer' ? (s.wallets.find((w) => w.id === t.toWalletId)?.name ?? '') : '';
  const childName =
    'categoryId' in t
      ? s.categories
          .find((c) => c.id === t.categoryId)
          ?.subcategories?.find((c) => c.id === t.subcategoryId)?.name
      : undefined;
  const subtitle =
    t.type === 'transfer'
      ? `${walletName} → ${destName}`
      : `${'categoryId' in t ? categoryPath(s, t.categoryId, t.subcategoryId) : (name ?? '')} · ${walletName}`;
  return (
    <button type="button" className="transaction-row" onClick={open}>
      <span className={'tx-icon ' + (incoming ? 'incoming' : '')}>
        {t.type === 'transfer' ? (
          <ArrowLeftRight size={20} />
        ) : name && 'categoryId' in t ? (
          <CategoryIcon name={name} />
        ) : incoming ? (
          <ArrowDownLeft size={20} />
        ) : (
          <ArrowUpRight size={20} />
        )}
      </span>
      <span className="tx-copy">
        <strong>{t.note || childName || name}</strong>
        <span>{subtitle}</span>
      </span>
      <span className={'tx-amount ' + (incoming ? 'positive' : '')}>
        <strong>
          {t.type === 'transfer' ? '' : incoming ? '+' : '−'}
          <MoneyText text={money(t.amount)} />
        </strong>
        <span>{dayLabel(t.date)}</span>
      </span>
    </button>
  );
}

export function FilterSheet({
  s,
  filter,
  onApply,
  onClear,
}: {
  s: Snapshot;
  filter: HistoryFilter;
  onApply: (next: HistoryFilter) => void;
  onClear: () => void;
}) {
  const [draft, setDraft] = useState<HistoryFilter>(filter);
  const set = (key: keyof HistoryFilter, value: string) =>
    setDraft((v) => ({ ...v, [key]: value, ...(key === 'category' ? { subcategory: '' } : {}) }));
  return (
    <div className="filter-sheet">
      <div className="form-grid">
        <label>
          Từ ngày
          <input type="date" value={draft.from} onChange={(e) => set('from', e.target.value)} />
        </label>
        <label>
          Đến ngày
          <input type="date" value={draft.to} onChange={(e) => set('to', e.target.value)} />
        </label>
      </div>
      <label>
        Loại
        <select value={draft.type} onChange={(e) => set('type', e.target.value)}>
          <option value="">Tất cả</option>
          {Object.entries(labels).map(([v, l]) => (
            <option value={v} key={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label>
        Ví
        <select value={draft.wallet} onChange={(e) => set('wallet', e.target.value)}>
          <option value="">Tất cả</option>
          {s.wallets.map((w) => (
            <option value={w.id} key={w.id}>
              {w.name}
              {w.archivedAt ? ' (đã lưu trữ)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label>
        Danh mục
        <select value={draft.category} onChange={(e) => set('category', e.target.value)}>
          <option value="">Tất cả</option>
          {s.categories.map((c) => (
            <option value={c.id} key={c.id}>
              {c.name}
              {c.archivedAt ? ' (đã lưu trữ)' : ''}
            </option>
          ))}
        </select>
      </label>
      {draft.category && (
        <label>
          Mục con
          <select
            value={draft.subcategory ?? ''}
            onChange={(e) => set('subcategory', e.target.value)}
          >
            <option value="">Tất cả mục con</option>
            {s.categories
              .find((c) => c.id === draft.category)
              ?.subcategories?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.archivedAt ? ' (đã lưu trữ)' : ''}
                </option>
              ))}
          </select>
        </label>
      )}
      <button type="button" className="secondary" onClick={onClear}>
        Xóa bộ lọc
      </button>
      <ModalFooter>
        <button type="button" className="primary" onClick={() => onApply(draft)}>
          Áp dụng
        </button>
      </ModalFooter>
    </div>
  );
}

export function HistoryScreen({
  s,
  p,
  sorted,
  periodPicker,
  filter,
  limit,
  today,
  onToday,
  onSearch,
  onOpenFilter,
  onClearFilter,
  onOpenTx,
  onAddTx,
  onMore,
}: {
  s: Snapshot;
  p: Period;
  sorted: Transaction[];
  periodPicker: ReactNode;
  filter: HistoryFilter;
  limit: number;
  today: string;
  onToday: () => void;
  onSearch: (q: string) => void;
  onOpenFilter: () => void;
  onClearFilter: () => void;
  onOpenTx: (id: string) => void;
  onAddTx: () => void;
  onMore: () => void;
}) {
  const periodRows = sorted.filter((t) => inPeriod(t.date, p));
  const rows = periodRows.filter(
    (t) =>
      (!filter.type || t.type === filter.type) &&
      (!filter.wallet ||
        t.walletId === filter.wallet ||
        (t.type === 'transfer' && t.toWalletId === filter.wallet)) &&
      (!filter.category || ('categoryId' in t && t.categoryId === filter.category)) &&
      (!filter.subcategory || ('categoryId' in t && t.subcategoryId === filter.subcategory)) &&
      (!filter.from || t.date >= filter.from) &&
      (!filter.to || t.date <= filter.to) &&
      normalize(
        (t.note ?? '') +
          ' ' +
          ('categoryId' in t ? categoryPath(s, t.categoryId, t.subcategoryId) : ''),
      ).includes(normalize(filter.search)),
  );
  const grossIncome = sum(rows.filter((t) => t.type === 'income').map((t) => t.amount));
  const grossExpense = sum(rows.filter((t) => t.type === 'expense').map((t) => t.amount));
  const refunds = sum(rows.filter((t) => t.type === 'refund').map((t) => t.amount));
  const netExpense = sum([grossExpense, -refunds]);
  const hasActiveFilter = Boolean(
    filter.search ||
    filter.type ||
    filter.wallet ||
    filter.category ||
    filter.subcategory ||
    filter.from ||
    filter.to,
  );
  const activeCount = [
    filter.type,
    filter.wallet,
    filter.category,
    filter.subcategory,
    filter.from || filter.to,
  ].filter(Boolean).length;

  return (
    <>
      {periodPicker}
      <label htmlFor="search">Tìm ghi chú hoặc danh mục</label>
      <div className="search-row">
        <input
          id="search"
          placeholder="Tìm ghi chú, danh mục…"
          value={filter.search}
          onChange={(e) => onSearch(e.target.value)}
        />
      </div>
      <div className="chips-row">
        <button
          type="button"
          className={
            'chip-button' + (filter.from === today && filter.to === today ? ' active' : '')
          }
          aria-pressed={filter.from === today && filter.to === today}
          onClick={onToday}
        >
          Ngày hiện tại
        </button>
        <button
          type="button"
          className={'chip-button' + (activeCount > 0 ? ' active' : '')}
          onClick={onOpenFilter}
        >
          {activeCount > 0 ? `Đang lọc (${activeCount})` : 'Tất cả loại'}
        </button>
        <button type="button" className="chip-button" aria-label="Bộ lọc" onClick={onOpenFilter}>
          <SlidersHorizontal size={18} />
          Bộ lọc
        </button>
        {hasActiveFilter && rows.length > 0 && (
          <button type="button" className="text-button" onClick={onClearFilter}>
            Xóa bộ lọc
          </button>
        )}
      </div>
      {rows.length > 0 && (
        <section className="panel report-totals">
          <div className="row small-row">
            <span>Tổng chi ({rows.length} giao dịch)</span>
            <strong>
              <MoneyText text={money(grossExpense)} />
            </strong>
          </div>
          <div className="row small-row">
            <span>Tổng thu</span>
            <strong>
              <MoneyText text={money(grossIncome)} />
            </strong>
          </div>
          <div className="row small-row">
            <span>Hoàn tiền</span>
            <strong>
              <MoneyText text={money(refunds)} />
            </strong>
          </div>
          <div className="row small-row">
            <span>Thực chi theo bộ lọc</span>
            <strong>
              <MoneyText text={money(netExpense)} />
            </strong>
          </div>
        </section>
      )}
      {rows.length ? (
        <div className="list-panel">
          {rows.slice(0, limit).map((t, i) => (
            <div key={t.id}>
              {(!i || rows[i - 1].date !== t.date) && (
                <h2 className="date-group">{dayLabel(t.date)}</h2>
              )}
              <TransactionRow s={s} t={t} open={() => onOpenTx(t.id)} />
            </div>
          ))}
        </div>
      ) : !periodRows.length && !hasActiveFilter ? (
        <EmptyState
          icon={Tag}
          title="Chưa có giao dịch trong kỳ này"
          action={
            <button type="button" className="secondary" onClick={onAddTx}>
              Ghi giao dịch đầu tiên
            </button>
          }
        >
          Bắt đầu từ một khoản nhỏ.
        </EmptyState>
      ) : (
        <EmptyState
          icon={Tag}
          title="Không có giao dịch phù hợp."
          action={
            <button type="button" className="text-button" onClick={onClearFilter}>
              Xóa bộ lọc
            </button>
          }
        >
          Thử đổi từ khóa hoặc xóa bộ lọc.
        </EmptyState>
      )}
      {rows.length === 0 && (
        <details className="history-empty-totals">
          <summary>Xem tổng theo bộ lọc</summary>
          <section className="panel report-totals">
            <div className="row small-row">
              <span>Tổng chi ({rows.length} giao dịch)</span>
              <strong>
                <MoneyText text={money(grossExpense)} />
              </strong>
            </div>
            <div className="row small-row">
              <span>Tổng thu</span>
              <strong>
                <MoneyText text={money(grossIncome)} />
              </strong>
            </div>
            <div className="row small-row">
              <span>Hoàn tiền</span>
              <strong>
                <MoneyText text={money(refunds)} />
              </strong>
            </div>
            <div className="row small-row">
              <span>Thực chi theo bộ lọc</span>
              <strong>
                <MoneyText text={money(netExpense)} />
              </strong>
            </div>
          </section>
        </details>
      )}
      {rows.length > limit && (
        <button type="button" className="secondary" onClick={onMore}>
          Xem thêm 100 giao dịch
        </button>
      )}
    </>
  );
}
