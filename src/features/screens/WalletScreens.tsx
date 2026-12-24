import { MoneyText } from '../../components/Amount';
import { Amount } from '../../components/Amount';
import {
  Wallet as WalletIcon,
  ShieldCheck,
  Plus,
  ArrowLeftRight,
  Archive,
  Trash2,
  Banknote,
  Landmark,
  Smartphone,
} from 'lucide-react';
import { sum, type Snapshot, type Wallet } from '../../domain/model';
import { money, dayLabel } from '../../shared/format';
import { MenuRow, SectionTitle, EmptyState } from '../../components/UI';
const kindIcons = { bank: Landmark, cash: Banknote, ewallet: Smartphone, other: WalletIcon };
const kindLabel = { bank: 'Ngân hàng', cash: 'Tiền mặt', ewallet: 'Ví điện tử', other: 'Ví khác' };
export function WalletScreens({
  s,
  balances,
  unset,
  selectedId,
  open,
  add,
  edit,
  reconcile,
  transfer,
  showHistory,
  archive,
  remove,
}: {
  s: Snapshot;
  balances: Map<string, number>;
  unset: Set<string>;
  selectedId?: string;
  open: (id: string) => void;
  add: () => void;
  edit: (id: string) => void;
  reconcile: (id: string) => void;
  transfer: (id?: string) => void;
  showHistory: (id: string) => void;
  archive: (w: Wallet) => void;
  remove: (w: Wallet) => void;
  settings: () => void;
}) {
  const selected = selectedId ? s.wallets.find((w) => w.id === selectedId) : undefined;
  if (selectedId && !selected)
    return (
      <EmptyState icon={WalletIcon} title="Ví đã thay đổi">
        Quay lại danh sách ví để xem dữ liệu mới nhất.
      </EmptyState>
    );
  if (selected)
    return (
      <>
        <section className="available-card wallet-total">
          <div className="hero-label">Số dư ghi nhận</div>
          <strong className="available-amount">
            {unset.has(selected.id) ? (
              <span className="balance-unset">Chưa nhập số dư</span>
            ) : (
              <Amount value={balances.get(selected.id)!} />
            )}
          </strong>
          <p>
            {kindLabel[selected.kind]} · {selected.protected ? 'Ví để dành' : 'Ví chi tiêu'}
            {selected.archivedAt ? ' · Đã lưu trữ' : ''}
          </p>
        </section>
        {unset.has(selected.id) ? (
          <p className="notice">
            Bạn chưa cho biết ví này đang có bao nhiêu. Thu chi vẫn được ghi đủ; nhập số dư khi nào
            tiện.
          </p>
        ) : (
          balances.get(selected.id)! < 0 && (
            <p className="notice">Ví đang âm. Kiểm tra lại số dư thực tế khi thuận tiện.</p>
          )
        )}
        <div className="wallet-detail-actions">
          <button className="primary" onClick={() => reconcile(selected.id)}>
            {unset.has(selected.id) ? 'Nhập số dư' : 'Cập nhật số dư'}
          </button>
          <button
            className="secondary"
            disabled={Boolean(selected.archivedAt)}
            onClick={() => transfer(selected.id)}
          >
            Chuyển tiền
          </button>
        </div>
        <section className="wallet-detail-menu">
          <MenuRow
            title="Chỉnh sửa tên và loại ví"
            description={kindLabel[selected.kind]}
            onClick={() => edit(selected.id)}
          />
          <MenuRow title="Lịch sử ví" onClick={() => showHistory(selected.id)} />
          <MenuRow
            icon={Archive}
            title={selected.archivedAt ? 'Khôi phục ví' : 'Lưu trữ ví'}
            description={
              selected.archivedAt
                ? 'Đưa ví trở lại danh sách sử dụng'
                : 'Chỉ lưu trữ khi số dư bằng 0'
            }
            onClick={() => archive(selected)}
          />
        </section>
        <p className="hint">
          Mở ngày {dayLabel(selected.openedOn)} · Số dư đầu{' '}
          <MoneyText text={money(selected.openingBalance)} />
        </p>
        <p className="hint">
          Xóa chỉ áp dụng cho ví chưa có lịch sử. Các ví đã dùng được giữ để đối chiếu giao dịch.
        </p>
        {!s.transactions.some(
          (t) =>
            t.walletId === selected.id || (t.type === 'transfer' && t.toWalletId === selected.id),
        ) ? (
          <button className="text-button danger" onClick={() => remove(selected)}>
            <Trash2 size={18} />
            Xóa ví chưa sử dụng
          </button>
        ) : (
          <p className="hint">Ví có lịch sử nên không thể xóa. Có thể lưu trữ khi số dư bằng 0.</p>
        )}
      </>
    );
  const total = sum([...balances].filter(([id]) => !unset.has(id)).map(([, value]) => value));
  const active = s.wallets.filter((w) => !w.archivedAt);
  const allUnset = unset.size > 0 && active.every((w) => unset.has(w.id));
  return (
    <>
      <section className="available-card wallet-total">
        <span>Tổng tiền thực tế</span>
        <strong className="available-amount">
          {allUnset ? (
            <span className="balance-unset">Chưa nhập số dư</span>
          ) : (
            <Amount value={total} />
          )}
        </strong>
        <p>
          {unset.size
            ? allUnset
              ? 'Chọn ví bên dưới để nhập số dư.'
              : 'Chưa gồm ví chưa nhập số dư.'
            : 'Gồm ví chi tiêu và ví để dành'}
        </p>
      </section>
      {[false, true].map((protectedWallet) => (
        <section key={String(protectedWallet)}>
          <SectionTitle>{protectedWallet ? 'Ví để dành' : 'Ví chi tiêu'}</SectionTitle>
          <div className="panel menu-panel">
            {s.wallets
              .filter((w) => !w.archivedAt && w.protected === protectedWallet)
              .map((w) => (
                <div className="wallet-row" key={w.id}>
                  <MenuRow
                    icon={protectedWallet ? ShieldCheck : kindIcons[w.kind]}
                    title={w.name}
                    description={kindLabel[w.kind]}
                    value={
                      unset.has(w.id) ? (
                        'Chưa nhập số dư'
                      ) : (
                        <span className={balances.get(w.id)! < 0 ? 'danger' : ''}>
                          {<Amount value={balances.get(w.id)!} />}
                        </span>
                      )
                    }
                    onClick={() => open(w.id)}
                  />
                  {!unset.has(w.id) && balances.get(w.id)! < 0 && (
                    <p className="hint danger">Ví đang âm</p>
                  )}
                </div>
              ))}
            {!s.wallets.some((w) => !w.archivedAt && w.protected === protectedWallet) && (
              <p className="hint">Chưa có ví trong nhóm này.</p>
            )}
          </div>
        </section>
      ))}
      <div className="wallet-list-actions">
        <button className="secondary" onClick={add}>
          <Plus size={18} />
          Thêm ví
        </button>
        <button className="primary" onClick={() => transfer()}>
          <ArrowLeftRight size={18} />
          Chuyển tiền
        </button>
      </div>
      {s.wallets.some((w) => w.archivedAt) && (
        <details className="panel">
          <summary>Ví đã lưu trữ</summary>
          {s.wallets
            .filter((w) => w.archivedAt)
            .map((w) => (
              <MenuRow
                key={w.id}
                title={w.name}
                value={<Amount value={balances.get(w.id)!} />}
                onClick={() => open(w.id)}
              />
            ))}
        </details>
      )}
    </>
  );
}
