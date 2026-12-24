import { MoneyText } from '../../components/Amount';
import { Amount } from '../../components/Amount';
import { Info, ShieldCheck, Wallet, ReceiptText, ShoppingBag } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Period } from '../../domain/model';
import type { overview } from '../../domain/finance';
import { money } from '../../shared/format';
import { SectionTitle } from '../../components/UI';
import { ModalFooter } from '../../components/Modal';
type Totals = ReturnType<typeof overview>;
export function FormulaBreakdown({
  period,
  totals,
  isCurrent,
  onClose,
}: {
  period: Period;
  totals: Totals;
  isCurrent: boolean;
  onClose: () => void;
}) {
  return (
    <>
      <section className="panel">
        <div className="row">
          <span>Tiền trong ví sử dụng</span>
          <strong>{<Amount value={totals.liquid} />}</strong>
        </div>
        <div className="row">
          <span>Khoản cố định chưa trả</span>
          <strong>
            <MoneyText text={totals.obligations > 0 ? '−' + money(totals.obligations) : money(0)} />
          </strong>
        </div>
        <div className="row">
          <span>Tiền cần dành thêm</span>
          <strong>
            <MoneyText text={totals.reserves > 0 ? '−' + money(totals.reserves) : money(0)} />
          </strong>
        </div>
        <div className="row">
          <strong>Tiền sau cam kết</strong>
          <strong>
            <MoneyText text={money(totals.cashAfterCommitments)} />
          </strong>
        </div>
        {period.flexibleLimit !== null && (
          <div className="row">
            <span>Ngân sách còn lại</span>
            <strong className={totals.flexibleRemaining! < 0 ? 'danger' : ''}>
              <MoneyText text={money(totals.flexibleRemaining!)} />
            </strong>
          </div>
        )}
      </section>
      <section className="available-card">
        <div className="hero-label">
          <span>
            {!isCurrent
              ? 'Kỳ đã kết thúc'
              : period.flexibleLimit === null
                ? 'Tiền sau các khoản cam kết, tối thiểu 0'
                : 'Lấy số nhỏ hơn trong hai giới hạn, tối thiểu 0'}
          </span>
        </div>
        <div className="available-amount">
          {totals.available === null ? 'Không áp dụng' : <Amount value={totals.available} />}
        </div>
        <p className="daily-line">
          <MoneyText
            text={
              totals.available === null
                ? 'Kỳ quá khứ không hiển thị tiền hiện tại như số dư lịch sử.'
                : totals.dailySuggestion === null
                  ? 'Chưa đặt ngân sách nên chưa tính gợi ý mỗi ngày.'
                  : `Chia cho ${totals.remainingDays} ngày còn lại (tính cả hôm nay): ${money(totals.dailySuggestion)}/ngày.`
            }
          />
        </p>
      </section>
      <p className="hint">
        Tiền trong ví để dành không phải tiền có thể chi. Hạn mức danh mục chỉ để nhắc nhở.
      </p>
      <ModalFooter>
        <button type="button" className="primary" onClick={onClose}>
          Đóng
        </button>
      </ModalFooter>
    </>
  );
}
export function HomeScreen({
  period,
  totals,
  isCurrent,
  periodPicker,
  onExplain,
  onPlan,
  onBills,
  onWishlist,
  onHistory,
  recent,
  missingBalance,
  onSetBalance,
}: {
  period: Period;
  totals: Totals;
  isCurrent: boolean;
  periodPicker: ReactNode;
  onExplain: () => void;
  onPlan: () => void;
  onBills: () => void;
  onWishlist: () => void;
  onHistory: () => void;
  recent: ReactNode;
  /** Some spending wallet has no balance yet: `known` is what the other wallets hold, null when there are none. */ missingBalance?: {
    known: number | null;
  };
  onSetBalance: () => void;
}) {
  const liquid = missingBalance ? (
    missingBalance.known === null ? (
      <span className="balance-unset">Chưa nhập số dư</span>
    ) : (
      <Amount value={missingBalance.known} />
    )
  ) : (
    <Amount value={totals.liquid} />
  );
  const balanceNotice = missingBalance && (
    <section className="panel balance-invite">
      <p>
        {missingBalance.known === null
          ? 'Bạn chưa nhập số dư ví. Thu chi vẫn được ghi đủ.'
          : 'Có ví chưa nhập số dư nên chưa tính vào tiền trong ví.'}
      </p>
      <button className="text-button" onClick={onSetBalance}>
        Nhập số dư
      </button>
    </section>
  );
  const short = !missingBalance && totals.cashAfterCommitments < 0;
  if (period.flexibleLimit === null)
    return (
      <>
        {periodPicker}
        {!isCurrent && (
          <p className="notice">
            Đang xem kỳ quá khứ. Số dư ví là hiện tại; không phải số dư cuối kỳ.
          </p>
        )}
        <section className="available-card tracking-spending" aria-label="Chi tiêu kỳ này">
          <div className="hero-label">
            <span>Chi tiêu kỳ này</span>
          </div>
          <div className="available-amount">
            <Amount value={totals.netExpense} />
          </div>
          <p className="daily-line">Tổng chi trừ hoàn tiền trong kỳ</p>
        </section>
        <section className="panel tracking-totals" aria-label="Thu chi trong kỳ">
          <div className="row">
            <span>Thu nhập</span>
            <strong>
              <Amount value={totals.grossIncome} />
            </strong>
          </div>
          <div className="row">
            <span>Tổng chi</span>
            <strong>
              <Amount value={totals.grossExpense} />
            </strong>
          </div>
          <div className="row">
            <span>Hoàn tiền</span>
            <strong>
              <Amount value={totals.refunds} />
            </strong>
          </div>
        </section>
        <div className="summary-grid">
          <div className="balance-summary">
            <span>Trong ví chi tiêu</span>
            <strong>{liquid}</strong>
          </div>
          <div className="balance-summary">
            <span>Trong ví để dành</span>
            <strong>
              <Amount value={totals.protectedBalance} />
            </strong>
          </div>
        </div>
        {balanceNotice}
        <SectionTitle
          action={
            <button className="text-button" onClick={onHistory}>
              Xem tất cả
            </button>
          }
        >
          Giao dịch gần đây
        </SectionTitle>
        <section className="list-panel recent-list">{recent}</section>
        {(totals.obligations > 0 || totals.reserves > 0) && (
          <section className="panel tracking-commitments" aria-label="Các khoản cam kết">
            {totals.obligations > 0 && (
              <div>
                <div className="row">
                  <span>Khoản phải trả</span>
                  <strong>
                    <Amount value={totals.obligations} />
                  </strong>
                </div>
                <button className="text-button" onClick={onBills}>
                  Xem hóa đơn
                </button>
              </div>
            )}
            {totals.reserves > 0 && (
              <div>
                <div className="row">
                  <span>Cần để dành thêm</span>
                  <strong>
                    <Amount value={totals.reserves} />
                  </strong>
                </div>
                <button className="text-button" onClick={onPlan}>
                  Xem kế hoạch
                </button>
              </div>
            )}
          </section>
        )}
        {short && (
          <p className="notice">
            <MoneyText
              text={
                'Thiếu tiền sau cam kết: ' +
                money(-totals.cashAfterCommitments) +
                '. Bạn vẫn có thể ghi giao dịch thực tế.'
              }
            />
          </p>
        )}
        <p className="local-foot">
          <ShieldCheck size={14} />
          <Wallet size={14} /> Chỉ lưu trên thiết bị của bạn
        </p>
      </>
    );
  return (
    <>
      {periodPicker}
      {!isCurrent && (
        <p className="notice">
          Đang xem kỳ quá khứ. Số dư ví là hiện tại; không phải số dư cuối kỳ.
        </p>
      )}
      <section className="available-card">
        <div className="hero-label">
          <span>
            {period.flexibleLimit === null ? 'Tiền sau các khoản cam kết' : 'Tiền có thể tiêu'}
          </span>
          <button className="icon-button" aria-label="Giải thích cách tính" onClick={onExplain}>
            <Info size={20} />
          </button>
        </div>
        <div className="available-amount">
          {totals.available === null ? (
            'Kỳ đã kết thúc'
          ) : missingBalance ? (
            <span className="balance-unset">Chưa nhập số dư</span>
          ) : (
            <Amount value={totals.available} />
          )}
        </div>
        <p className="daily-line">
          {totals.dailySuggestion === null || missingBalance ? (
            'Gợi ý mỗi ngày: Chưa áp dụng'
          ) : (
            <>
              <MoneyText text={money(totals.dailySuggestion)} /> / ngày <span>· Gợi ý</span>
            </>
          )}
        </p>
      </section>
      {(short || (totals.flexibleRemaining ?? 0) < 0) && (
        <p className="notice">
          <MoneyText
            text={
              short ? 'Thiếu tiền sau cam kết: ' + money(-totals.cashAfterCommitments) + '. ' : ''
            }
          />
          <MoneyText
            text={
              (totals.flexibleRemaining ?? 0) < 0
                ? 'Đã vượt ngân sách ' +
                  money(-totals.flexibleRemaining!) +
                  '. Bạn vẫn có thể ghi giao dịch thực tế.'
                : ''
            }
          />
          <button className="secondary" onClick={onPlan}>
            Xem kế hoạch
          </button>
        </p>
      )}
      <div className="summary-grid">
        <div className="balance-summary">
          <span>Trong ví chi tiêu</span>
          <strong>{liquid}</strong>
        </div>
        <div className="balance-summary">
          <span>Trong ví để dành</span>
          <strong>{<Amount value={totals.protectedBalance} />}</strong>
        </div>
      </div>
      <section className="panel spending-panel">
        <div className="row">
          <div>
            <strong>Đã chi trong ngân sách</strong>
            <p className="hint">
              <MoneyText
                text={
                  period.flexibleLimit === null
                    ? 'Chưa đặt giới hạn'
                    : 'Giới hạn ' + money(period.flexibleLimit)
                }
              />
            </p>
          </div>
          <strong>{<Amount value={totals.flexibleSpend} />}</strong>
        </div>
        {period.flexibleLimit !== null && (
          <div className="budget-progress">
            <progress
              aria-label="Ngân sách chi tiêu đã dùng"
              value={Math.max(0, Math.min(totals.flexibleSpend, period.flexibleLimit))}
              max={period.flexibleLimit || 1}
            />
            <p className={'hint ' + (totals.flexibleRemaining! < 0 ? 'danger' : '')}>
              Ngân sách còn{' '}
              <strong>
                <MoneyText text={money(totals.flexibleRemaining!)} />
              </strong>
            </p>
          </div>
        )}
        <div className="row">
          <div>
            <strong>Khoản phải trả</strong>
          </div>
          <strong>{<Amount value={totals.obligations} />}</strong>
        </div>
        {totals.reserves > 0 && (
          <div className="row">
            <span>Cần để dành thêm</span>
            <strong>{<Amount value={totals.reserves} />}</strong>
          </div>
        )}
        <div className="row small-row">
          <span>Chi tiêu kỳ này</span>
          <strong>
            <MoneyText text={money(totals.grossExpense)} />
          </strong>
        </div>
      </section>
      <div className="shortcut-grid">
        <button className="secondary" onClick={onBills}>
          <ReceiptText size={18} />
          Hóa đơn
        </button>
        <button className="secondary" onClick={onWishlist}>
          <ShoppingBag size={18} />
          Chờ mua
        </button>
      </div>
      {balanceNotice}
      <SectionTitle
        action={
          <button className="text-button" onClick={onHistory}>
            Xem tất cả
          </button>
        }
      >
        Giao dịch gần đây
      </SectionTitle>
      <section className="list-panel recent-list">{recent}</section>
      <p className="local-foot">
        <ShieldCheck size={14} />
        <Wallet size={14} /> Chỉ lưu trên thiết bị của bạn
      </p>
    </>
  );
}
