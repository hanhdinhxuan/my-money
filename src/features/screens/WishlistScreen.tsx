import { MoneyText } from '../../components/Amount';
import { useState } from 'react';
import { ShoppingBag, Plus } from 'lucide-react';
import { sum, type Snapshot, type Period, type Wish } from '../../domain/model';
import { type overview } from '../../domain/finance';
import { money } from '../../shared/format';
import { EmptyState } from '../../components/UI';
import { ModalFooter } from '../../components/Modal';

type Totals = ReturnType<typeof overview>;
type Tab = 'all' | 'waiting' | 'ready' | 'processed';

export function WishlistReviewSheet({
  wish,
  totals,
  period,
  nowMs,
  onBuy,
  onDismiss,
  onEdit,
}: {
  wish: Wish;
  totals?: Totals;
  period?: Period;
  nowMs: number;
  onBuy: () => void;
  onDismiss: () => void;
  onEdit: () => void;
}) {
  const ready = nowMs >= Date.parse(wish.reviewAfter);
  const hoursLeft = Math.max(1, Math.ceil((Date.parse(wish.reviewAfter) - nowMs) / 3600000));
  const availableNow = totals?.available ?? null;
  const cashAfter = totals ? totals.cashAfterCommitments - wish.estimatedAmount : null;
  const capAfter =
    totals && period && period.flexibleLimit !== null && totals.flexibleRemaining !== null
      ? totals.flexibleRemaining - wish.estimatedAmount
      : null;
  return (
    <div>
      <section className="panel">
        <p className="hint">{wish.name}</p>
        <div className="plan-amount">
          <MoneyText text={money(wish.estimatedAmount)} />
        </div>
        <span className="status-label">
          {wish.status === 'purchased'
            ? 'Đã mua'
            : wish.status === 'dismissed'
              ? 'Đã bỏ qua'
              : ready
                ? 'Đã đến hạn xem xét'
                : `Đang chờ · còn ${hoursLeft} giờ`}
        </span>
      </section>
      <section className="panel">
        <div className="row">
          <span>Tiền có thể tiêu hiện tại</span>
          <strong>
            <MoneyText text={availableNow === null ? 'Không áp dụng' : money(availableNow)} />
          </strong>
        </div>
        <div className="row">
          <span>Nếu mua (tiền có thể tiêu)</span>
          <strong>
            <MoneyText
              text={
                availableNow === null
                  ? 'Không áp dụng'
                  : money(Math.max(0, availableNow - wish.estimatedAmount))
              }
            />
          </strong>
        </div>
        <div className="row">
          <span>Tiền sau cam kết nếu chi</span>
          <strong className={cashAfter !== null && cashAfter < 0 ? 'danger' : ''}>
            <MoneyText text={cashAfter === null ? 'Không áp dụng' : money(cashAfter)} />
          </strong>
        </div>
        <div className="row">
          <span>Ngân sách kỳ còn nếu chi</span>
          <strong className={capAfter !== null && capAfter < 0 ? 'danger' : ''}>
            <MoneyText text={capAfter === null ? 'Chưa đặt ngân sách' : money(capAfter)} />
          </strong>
        </div>
        <p className="hint">
          Dự báo giả định nếu chi từ ví sử dụng. Tiền thật chỉ thay đổi khi bạn xác nhận ghi chi
          tiêu.
        </p>
      </section>
      {wish.status === 'pending' && (
        <>
          <button type="button" className="secondary" onClick={onDismiss}>
            Bỏ qua món này
          </button>
          <button type="button" className="text-button wide" onClick={onEdit}>
            Chỉnh sửa thông tin món
          </button>
          <ModalFooter>
            <button type="button" className="secondary" onClick={onBuy}>
              Đã mua · Ghi giao dịch
            </button>
          </ModalFooter>
        </>
      )}
    </div>
  );
}

export function WishlistScreen({
  s,
  currentPeriod,
  currentTotals,
  nowMs,
  onAdd,
  onReview,
}: {
  s: Snapshot;
  currentPeriod?: Period;
  currentTotals?: Totals;
  nowMs: number;
  onAdd: () => void;
  onEdit: (id: string) => void;
  onReview: (w: Wish) => void;
  onBuy: (w: Wish) => void;
  onDismiss: (w: Wish) => void;
}) {
  const [tab, setTab] = useState<Tab>('all');
  const pending = s.wishlist.filter((w) => w.status === 'pending');
  const pendingTotal = sum(pending.map((w) => w.estimatedAmount));
  const availableNow = currentTotals?.available ?? null;
  const shortfall = availableNow !== null ? pendingTotal - availableNow : null;
  const items = s.wishlist.filter((w) => {
    if (tab === 'all') return true;
    if (tab === 'processed') return w.status !== 'pending';
    const ready = nowMs >= Date.parse(w.reviewAfter);
    return w.status === 'pending' && (tab === 'ready' ? ready : !ready);
  });

  return (
    <div className="wishlist-page">
      <section className="panel">
        <p className="hint">Đang cân nhắc · {pending.length} món</p>
        <div className="plan-amount">
          <MoneyText text={money(pendingTotal)} />
        </div>
        <p className="muted">
          <MoneyText
            text={
              pending.length === 0
                ? 'Cho mình 48 giờ trước khi quyết định. Tiền chỉ thay đổi khi bạn ghi chi.'
                : shortfall !== null && shortfall > 0
                  ? `Chưa tính vào chi tiêu. Vượt tiền có thể tiêu ${money(shortfall)}.`
                  : 'Chưa tính vào chi tiêu. Đang nằm trong tiền có thể tiêu hiện tại.'
            }
          />
        </p>
      </section>
      <div className="chips-row">
        {(
          [
            ['all', 'Tất cả'],
            ['waiting', 'Đang chờ'],
            ['ready', 'Đến hạn'],
            ['processed', 'Đã xử lý'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={'chip-button' + (tab === id ? ' active' : '')}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {items.length ? (
        items.map((w) => {
          const ready = nowMs >= Date.parse(w.reviewAfter);
          const hours = Math.max(1, Math.ceil((Date.parse(w.reviewAfter) - nowMs) / 3600000));
          const cashAfter = currentTotals
            ? currentTotals.cashAfterCommitments - w.estimatedAmount
            : null;
          const capAfter =
            currentTotals &&
            currentPeriod &&
            currentPeriod.flexibleLimit !== null &&
            currentTotals.flexibleRemaining !== null
              ? currentTotals.flexibleRemaining - w.estimatedAmount
              : null;
          return (
            <article className="panel wishlist-card" key={w.id}>
              <div className="row">
                <div className="menu-row-lead">
                  <span className="icon-tile">
                    <ShoppingBag size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h2>{w.name}</h2>
                    <span className="status-label">
                      {w.status === 'purchased'
                        ? 'Đã mua'
                        : w.status === 'dismissed'
                          ? 'Đã bỏ qua'
                          : ready
                            ? 'Đã đủ thời gian cân nhắc'
                            : `Đang chờ · ${hours} giờ`}
                    </span>
                  </div>
                </div>
                <strong>
                  <MoneyText text={money(w.estimatedAmount)} />
                </strong>
              </div>
              {currentTotals && (
                <div className="wishlist-forecast">
                  <div className="row small-row">
                    <span>Nếu chi (tiền sau cam kết)</span>
                    <strong className={cashAfter !== null && cashAfter < 0 ? 'danger' : ''}>
                      <MoneyText text={cashAfter === null ? '—' : money(cashAfter)} />
                    </strong>
                  </div>
                  <div className="row small-row">
                    <span>Ngân sách kỳ còn</span>
                    <strong className={capAfter !== null && capAfter < 0 ? 'danger' : ''}>
                      <MoneyText
                        text={capAfter === null ? 'Chưa đặt ngân sách' : money(capAfter)}
                      />
                    </strong>
                  </div>
                </div>
              )}
              {w.status === 'pending' && (
                <button
                  type="button"
                  className="secondary wish-review-action"
                  onClick={() => onReview(w)}
                >
                  Xem xét lại
                </button>
              )}
            </article>
          );
        })
      ) : (
        <EmptyState icon={ShoppingBag} title="Chưa có món nào trong mục này">
          Thêm món cần cân nhắc 48 giờ trước khi quyết định chi.
        </EmptyState>
      )}
      <div className="page-footer">
        <button type="button" className="primary" onClick={onAdd}>
          <Plus size={18} />
          Thêm món đang cân nhắc
        </button>
      </div>
    </div>
  );
}
