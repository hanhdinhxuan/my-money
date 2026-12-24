import { useEffect, useRef, useState } from 'react';
import { ChartPie, X } from 'lucide-react';
import './share-report.css';

type Slice = { name: string; amount: number };
type Props = { period: string; total: number; categories: Slice[] };
const palette = ['#165740', '#369681', '#e7ae4b', '#b56b50', '#6983ad', '#9476aa', '#91a889'];
function distribution(categories: Slice[], total: number) {
  // A net refund in a category cannot be represented by a nonnegative pie.
  if (total <= 0 || categories.some((c) => c.amount < 0)) return [];
  const rows = categories.filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount);
  if (rows.length > palette.length) {
    const rest = rows.splice(palette.length - 1);
    rows.push({ name: 'Còn lại', amount: rest.reduce((sum, c) => sum + c.amount, 0) });
  }
  let end = 0;
  return rows.map(({ name, amount }, i) => {
    const start = end;
    end += (amount / total) * 100;
    return { name, start, end, color: palette[i], percent: (amount / total) * 100 };
  });
}

export function ShareReport({ period, total, categories }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(false);
  const [chart, setChart] = useState(false);
  const slices = distribution(categories, total);
  useEffect(() => {
    const close = (event: Event) => {
      if (dialog.current?.open) {
        event.preventDefault();
        dialog.current.close();
      }
    };
    window.addEventListener('money-back-request', close);
    return () => window.removeEventListener('money-back-request', close);
  }, []);
  return (
    <>
      <button
        type="button"
        className="secondary share-preview"
        onClick={() => {
          setOpened(true);
          setChart(false);
          dialog.current?.showModal();
          dialog.current?.scrollTo(0, 0);
        }}
      >
        <ChartPie size={18} /> Xem bản chia sẻ · hiện tổng chi
      </button>
      <dialog
        className="share-report"
        ref={dialog}
        aria-label="Bản chia sẻ chi tiêu"
        onClose={() => setOpened(false)}
      >
        {opened && (
          <div className="share-inner">
            <header>
              <strong>Tiền của tôi</strong>
              <button
                autoFocus
                className="icon-button"
                aria-label="Đóng bản chia sẻ"
                onClick={() => dialog.current?.close()}
              >
                <X size={22} />
              </button>
            </header>
            <div className="share-card">
              <p>{period}</p>
              <h2>Chi tiêu kỳ này</h2>
              <strong>{total.toLocaleString('vi-VN')}&nbsp;₫</strong>
              <small>Đã trừ hoàn tiền</small>
            </div>
            {slices.length > 0 && (
              <>
                <div className="share-tabs">
                  {['Chỉ tổng chi', 'Theo danh mục'].map((label, i) => (
                    <button
                      type="button"
                      key={label}
                      aria-pressed={chart === Boolean(i)}
                      onClick={() => setChart(Boolean(i))}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {chart && (
                  <section className="share-split" aria-label="Tỷ lệ chi theo danh mục">
                    <div
                      className="share-ring"
                      aria-hidden="true"
                      style={{
                        background:
                          'conic-gradient(' +
                          slices
                            .map((s) => s.color + ' ' + s.start + '% ' + s.end + '%')
                            .join(',') +
                          ')',
                      }}
                    />
                    {slices.map(({ name, color, percent }, i) => (
                      <div className="share-line" key={i}>
                        <i style={{ background: color }} />
                        <span>{name}</span>
                        <strong>
                          {percent < 0.1
                            ? '<0,1'
                            : percent.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}
                          %
                        </strong>
                      </div>
                    ))}
                  </section>
                )}
              </>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}
