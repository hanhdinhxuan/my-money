import { MoneyText } from './Amount';
import { useEffect, useState } from 'react';
import type { Commands } from '../application/commands';
import type { Snapshot } from '../domain/model';
import { download, exportJSON } from '../infrastructure/backup';
import { quarantineNativeDraft } from '../infrastructure/drafts';
import { dayLabel, money, errorMessage } from '../shared/format';
export function StartupRecovery({
  commands,
  message,
  draftFailure,
  onRetry,
}: {
  commands: Commands;
  message: string;
  draftFailure: boolean;
  onRetry: () => void;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>(),
    [error, setError] = useState(''),
    [backedUp, setBackedUp] = useState(false),
    [reviewed, setReviewed] = useState(false),
    [pending, setPending] = useState(false);
  useEffect(() => {
    let active = true;
    void commands.db
      .snapshot()
      .then((s) => {
        if (active) setSnapshot(s);
      })
      .catch(() => {
        if (active)
          setError(
            'Chưa đọc được dữ liệu để tạo backup. Hãy giữ ứng dụng và thử lại; không xóa dữ liệu ứng dụng.',
          );
      });
    return () => {
      active = false;
    };
  }, [commands]);
  const backup = async () => {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      const latest = await commands.db.snapshot();
      await download(
        exportJSON(latest, new Date()),
        'tien-cua-toi-phuc-hoi-' + Date.now() + '.json',
      );
      setSnapshot(latest);
      setBackedUp(true);
    } catch (err) {
      setBackedUp(false);
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  };
  const recover = async () => {
    if (pending || !backedUp || !reviewed) return;
    setPending(true);
    setError('');
    try {
      await quarantineNativeDraft();
      onRetry();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  };
  return (
    <main className="app-shell startup-recovery">
      <h1>Khôi phục truy cập dữ liệu</h1>
      <p role="alert" className="notice">
        {message}
      </p>
      <p>
        Giao dịch đã ghi được giữ nguyên. Bạn có thể xem các giao dịch gần đây và xuất backup trước
        khi thử lại.
      </p>
      {snapshot && (
        <section className="panel">
          <h2>Giao dịch đã ghi gần đây</h2>
          <p className="hint">
            Có {snapshot.transactions.length} giao dịch đã ghi. Bản nháp chưa được tính vào các số
            tiền này.
          </p>
          {[...snapshot.transactions]
            .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
            .slice(0, 10)
            .map((t) => (
              <div className="row" key={t.id}>
                <span>
                  {dayLabel(t.date)}
                  <small className="hint">
                    {
                      {
                        expense: 'Chi tiêu',
                        income: 'Thu nhập',
                        transfer: 'Chuyển ví',
                        refund: 'Hoàn tiền',
                        adjustment: 'Điều chỉnh',
                      }[t.type]
                    }
                    {t.note ? ' · ' + t.note : ''}
                  </small>
                </span>
                <strong>
                  <MoneyText
                    text={money(t.type === 'adjustment' ? t.amount * t.adjustmentSign : t.amount)}
                  />
                </strong>
              </div>
            ))}
        </section>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="primary" disabled={!snapshot || pending} onClick={() => void backup()}>
        Xuất backup dữ liệu
      </button>
      {backedUp && <p role="status">Đã xuất backup dữ liệu.</p>}
      <button className="secondary" disabled={pending} onClick={onRetry}>
        Thử lại
      </button>
      {draftFailure && (
        <section className="panel">
          <h2>Bản nháp chưa đọc được</h2>
          <p>
            Một lần lưu trước có thể đã ghi giao dịch. Kiểm tra các giao dịch đã ghi hoặc file
            backup trước khi nhập lại.
          </p>
          <p>
            Nếu tiếp tục, bản nháp lỗi sẽ được giữ riêng trên thiết bị. Giao dịch đã ghi không bị
            xóa hay ghi thêm.
          </p>
          <label>
            <input
              type="checkbox"
              checked={reviewed}
              disabled={pending}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            Tôi đã kiểm tra các giao dịch đã ghi và đã giữ file backup.
          </label>
          <button
            className="secondary"
            disabled={!backedUp || !reviewed || pending}
            onClick={() => void recover()}
          >
            Giữ riêng bản nháp lỗi và tiếp tục
          </button>
        </section>
      )}
    </main>
  );
}
