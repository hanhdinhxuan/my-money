import { MoneyText } from '../../components/Amount';
import {
  ReceiptText,
  ShieldCheck,
  Repeat2,
  ChartNoAxesCombined,
  ShoppingBag,
  Plus,
  Clock,
} from 'lucide-react';
import {
  sum,
  MoneyError,
  type Snapshot,
  type Period,
  type Obligation,
  type Reserve,
} from '../../domain/model';
import { balances, report, obligationPaid, reserveFulfilled } from '../../domain/finance';
import { money, dayLabel } from '../../shared/format';
import type { EntityIntent } from '../EntityForms';
import { AllocationRow } from '../../components/AllocationRow';
import { MenuRow, EmptyState } from '../../components/UI';
const safeTotal = (values: Iterable<number>) => {
  try {
    return money(sum(values));
  } catch (error) {
    if (!(error instanceof MoneyError)) throw error;
    return 'Không thể tính tổng';
  }
};
export type PlanPage = 'plan' | 'bills' | 'reserve' | 'recurring';
export function PlanScreens({
  page,
  s,
  p,
  isCurrent,
  edit,
  go,
  pay,
  contribute,
  waive,
  remove,
  toggleTemplate,
}: {
  page: PlanPage;
  s: Snapshot;
  p: Period;
  isCurrent: boolean;
  edit: (store: EntityIntent['store'], id?: string) => void;
  go: (page: 'bills' | 'reserve' | 'recurring' | 'reports' | 'wishlist') => void;
  pay: (o: Obligation) => void;
  contribute: (r: Reserve) => void;
  waive: (o: Obligation) => void;
  remove: (store: 'obligations' | 'reserves' | 'categoryCaps', id: string) => void;
  toggleTemplate: (id: string) => void;
}) {
  const r = report(s, p),
    obligations = s.obligations.filter(
      (o) => s.periods.find((x) => x.id === o.periodId)!.start <= p.start,
    ),
    reserves = s.reserves.filter((x) => x.periodId === p.id);
  const paidById = new Map(obligations.map((o) => [o.id, obligationPaid(s, o.id)]));
  const status = (o: Obligation) =>
    o.waivedAt ? 2 : paidById.get(o.id)! >= o.plannedAmount ? 1 : 0;
  obligations.sort(
    (a, b) =>
      status(a) - status(b) || a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id),
  );
  const context = !isCurrent ? (
    <p className="notice">Bạn đang xem và chỉnh sửa kế hoạch kỳ quá khứ.</p>
  ) : null;
  if (page === 'plan') {
    const caps = s.categoryCaps.filter((c) => c.periodId === p.id);
    return (
      <>
        {context}
        <section className="panel budget-card">
          <p className="budget-label">Ngân sách chi tiêu còn lại</p>
          <div
            className={
              'plan-amount ' +
              (p.flexibleLimit !== null && r.flexibleSpend > p.flexibleLimit ? 'danger' : '')
            }
          >
            <MoneyText
              text={
                p.flexibleLimit === null
                  ? 'Chưa đặt giới hạn'
                  : money(p.flexibleLimit - r.flexibleSpend)
              }
            />
          </div>
          {p.flexibleLimit !== null && (
            <progress
              aria-label="Ngân sách đã dùng"
              value={Math.max(0, Math.min(r.flexibleSpend, p.flexibleLimit))}
              max={p.flexibleLimit || 1}
            />
          )}
          <p className="hint">
            Đã chi <MoneyText text={money(r.flexibleSpend)} />
            <MoneyText text={p.flexibleLimit === null ? '' : ' / ' + money(p.flexibleLimit)} />
          </p>
          <p className="hint budget-explanation">
            Giới hạn chi tiêu trong kỳ, không phải số dư ví.
          </p>
        </section>
        <section className="panel category-allocation" aria-label="Giới hạn danh mục">
          {caps.map((c) => (
            <div key={c.id}>
              <MenuRow
                title={s.categories.find((x) => x.id === c.categoryId)?.name ?? 'Danh mục'}
                value={money(r.categories[c.categoryId] ?? 0) + ' / ' + money(c.limit)}
                onClick={() => edit('categoryCaps', c.id)}
              />
              <progress
                aria-label={
                  'Chi danh mục ' + (s.categories.find((x) => x.id === c.categoryId)?.name ?? '')
                }
                value={Math.max(0, Math.min(1, (r.categories[c.categoryId] ?? 0) / (c.limit || 1)))}
                max={1}
              />
              {(r.categories[c.categoryId] ?? 0) > c.limit && (
                <p className="hint danger">Đã vượt giới hạn gợi ý.</p>
              )}
            </div>
          ))}
          <AllocationRow cap={p.flexibleLimit} caps={caps} />
        </section>
        <details className="category-plan-actions">
          <summary>Quản lý giới hạn danh mục</summary>
          <button className="text-button" onClick={() => edit('categoryCaps')}>
            <Plus size={16} />
            Thêm giới hạn
          </button>
          {caps.map((c) => (
            <div className="row" key={c.id}>
              <span>{s.categories.find((x) => x.id === c.categoryId)?.name ?? 'Danh mục'}</span>
              <button className="text-button danger" onClick={() => remove('categoryCaps', c.id)}>
                Xóa giới hạn
              </button>
            </div>
          ))}
          <p className="hint">Chỉ để nhắc nhở, không trừ thêm ngân sách.</p>
        </details>
        <section className="panel menu-panel plan-menu">
          <MenuRow
            icon={ReceiptText}
            title="Khoản cố định"
            description="Xem hóa đơn"
            value={
              'Đã trả ' +
              safeTotal(
                obligations.filter((o) => o.periodId === p.id).map((o) => paidById.get(o.id)!),
              )
            }
            onClick={() => go('bills')}
          />
          <MenuRow
            icon={ShieldCheck}
            title="Dành tiết kiệm"
            value={
              safeTotal(reserves.map((target) => reserveFulfilled(s, target.id))) +
              ' / ' +
              safeTotal(reserves.map((target) => target.plannedAmount))
            }
            onClick={() => go('reserve')}
          />
          <MenuRow icon={Clock} title="Khoản định kỳ" onClick={() => go('recurring')} />
          <MenuRow
            icon={ChartNoAxesCombined}
            title="Báo cáo thu chi"
            onClick={() => go('reports')}
          />
          <MenuRow icon={ShoppingBag} title="Cân nhắc mua sắm" onClick={() => go('wishlist')} />
        </section>
        <button className="secondary budget-adjust" onClick={() => edit('periods', p.id)}>
          Điều chỉnh ngân sách
        </button>
      </>
    );
  }
  if (page === 'bills')
    return (
      <>
        {context}
        <div className="summary-grid">
          <div className="balance-summary">
            <span>Chưa thanh toán</span>
            <strong>
              <MoneyText
                text={money(
                  sum(
                    obligations
                      .filter((o) => !o.waivedAt)
                      .map((o) => Math.max(0, o.plannedAmount - paidById.get(o.id)!)),
                  ),
                )}
              />
            </strong>
          </div>
          <div className="balance-summary">
            <span>Đã thanh toán</span>
            <strong>
              <MoneyText text={money(sum(obligations.map((o) => paidById.get(o.id)!)))} />
            </strong>
          </div>
        </div>
        <p className="hint">
          Bao gồm nghĩa vụ chưa trả của các kỳ trước. Chỉ thanh toán thực tế mới làm thay đổi tiền.
        </p>
        {obligations.length ? (
          obligations.map((o, index) => {
            const paid = paidById.get(o.id)!,
              remaining = Math.max(0, o.plannedAmount - paid);
            return (
              <div key={o.id}>
                {(index === 0 || status(obligations[index - 1]) !== status(o)) && (
                  <h2 className="bill-group-title">
                    {o.waivedAt ? 'Đã miễn' : remaining > 0 ? 'Chưa thanh toán' : 'Đã thanh toán'}
                  </h2>
                )}
                <article className="panel">
                  <div className="row bill-heading">
                    <div>
                      <h2>{o.name}</h2>
                      <p className="hint">Hạn {dayLabel(o.dueDate)}</p>
                    </div>
                    <strong className={remaining > 0 && !o.waivedAt ? 'warn' : ''}>
                      <MoneyText
                        text={
                          o.waivedAt ? 'Đã miễn' : remaining === 0 ? 'Đã trả' : money(remaining)
                        }
                      />
                    </strong>
                  </div>
                  <p className="hint">
                    Đã trả <MoneyText text={money(paid)} /> /{' '}
                    <MoneyText text={money(o.plannedAmount)} />
                    <MoneyText
                      text={
                        paid > o.plannedAmount ? ' · Trả dư ' + money(paid - o.plannedAmount) : ''
                      }
                    />
                  </p>
                  {o.waivedAt && <p className="hint">Lý do miễn: {o.waiverReason}</p>}
                  {!o.waivedAt && remaining > 0 && (
                    <button className="secondary bill-pay" onClick={() => pay(o)}>
                      Ghi thanh toán
                    </button>
                  )}
                  <details className="bill-options">
                    <summary>Tùy chọn khoản này</summary>
                    <div className="actions">
                      <button onClick={() => edit('obligations', o.id)}>Sửa</button>
                      <button onClick={() => waive(o)}>
                        {o.waivedAt ? 'Bỏ miễn' : 'Miễn có lý do'}
                      </button>
                      <button className="danger" onClick={() => remove('obligations', o.id)}>
                        Xóa
                      </button>
                    </div>
                  </details>
                </article>
              </div>
            );
          })
        ) : (
          <EmptyState icon={ReceiptText} title="Chưa có khoản cố định">
            Thêm tiền nhà, hóa đơn hoặc khoản cần trả.
          </EmptyState>
        )}
        <div className="page-footer">
          <button className="primary" onClick={() => edit('obligations')}>
            <Plus size={18} />
            Thêm khoản cố định
          </button>
        </div>
      </>
    );
  const protectedCash = sum(
    s.wallets.filter((w) => w.protected).map((w) => balances(s).get(w.id)!),
  );
  const totalReservesFulfilled = sum(reserves.map((target) => reserveFulfilled(s, target.id)));
  if (page === 'reserve')
    return (
      <>
        {context}
        <section className="panel reserve-cash">
          <div className="row">
            <span>Tiền trong ví để dành</span>
            <strong>
              <MoneyText text={money(protectedCash)} />
            </strong>
          </div>
        </section>
        <p className="hint">
          Mục tiêu theo dõi đóng góp trong kỳ. Tiền thật nằm trong ví để dành; không có số dư tiết
          kiệm ảo.
        </p>
        {totalReservesFulfilled > protectedCash && (
          <p className="notice">Tiền để riêng hiện chưa đủ mục tiêu này.</p>
        )}
        {reserves.length ? (
          reserves.map((target) => {
            const fulfilled = reserveFulfilled(s, target.id);
            return (
              <article className="panel" key={target.id}>
                <div className="row">
                  <h2>{target.name}</h2>
                  <button className="text-button" onClick={() => edit('reserves', target.id)}>
                    Sửa
                  </button>
                </div>
                <div className="plan-amount">
                  <MoneyText text={money(fulfilled)} />
                </div>
                <p className="hint">
                  Mục tiêu <MoneyText text={money(target.plannedAmount)} /> · Còn{' '}
                  <MoneyText text={money(Math.max(0, target.plannedAmount - fulfilled))} />
                </p>
                <progress
                  aria-label={'Đóng góp ' + target.name}
                  value={Math.min(fulfilled, target.plannedAmount)}
                  max={target.plannedAmount}
                />
                <button className="primary" onClick={() => contribute(target)}>
                  Chuyển vào ví để dành
                </button>
                <details className="reserve-options">
                  <summary>Quản lý mục tiêu</summary>
                  <button
                    className="text-button danger"
                    onClick={() => remove('reserves', target.id)}
                  >
                    Xóa mục tiêu
                  </button>
                </details>
              </article>
            );
          })
        ) : (
          <EmptyState icon={ShieldCheck} title="Chưa có mục tiêu kỳ này">
            Đặt mục tiêu trước, chỉ ghi đóng góp khi thực sự chuyển tiền.
          </EmptyState>
        )}
        <button className="secondary" onClick={() => edit('reserves')}>
          <Plus size={18} />
          Thêm mục tiêu
        </button>
      </>
    );
  return (
    <>
      {context}
      <p className="hint">Tạo nghĩa vụ ở kỳ tiếp theo, không tự ghi chi hoặc trừ tiền.</p>
      <section className="panel menu-panel">
        {s.templates.map((t) => (
          <div key={t.id}>
            <MenuRow
              icon={Repeat2}
              title={t.name}
              value={money(t.defaultAmount)}
              description={'Ngày ' + t.dayOfMonth + ' · ' + (t.active ? 'Đang dùng' : 'Tạm dừng')}
              onClick={() => edit('templates', t.id)}
            />
            <button className="text-button" onClick={() => toggleTemplate(t.id)}>
              {t.active ? 'Tạm dừng' : 'Bật lại'}
            </button>
          </div>
        ))}
        {!s.templates.length && <EmptyState icon={Repeat2} title="Chưa có khoản định kỳ" />}
      </section>
      <div className="page-footer">
        <button className="primary" onClick={() => edit('templates')}>
          <Plus size={18} />
          Thêm khoản định kỳ
        </button>
      </div>
    </>
  );
}
