import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Home,
  Plus,
  CalendarDays,
  ChartPie,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  ShieldCheck,
  ReceiptText,
  PiggyBank,
  Repeat2,
  ShoppingBag,
  ChartNoAxesCombined,
  CalendarRange,
  TrendingUp,
} from 'lucide-react';
import { showcaseCategories, type ShowcaseBar, type ShowcaseReport } from '../../domain/showcase';
import { BottomNavigation } from '../../components/BottomNavigation';
import { CategoryIcon } from '../../components/CategoryIcon';
import { EmptyState, MenuRow, PageHeader } from '../../components/UI';
import { Modal, ModalFooter } from '../../components/Modal';
import { MoneyInput } from '../../components/MoneyInput';
import { ShowcaseSwitch } from '../../components/ShowcaseSwitch';
import { dayLabel } from '../../shared/format';
import './showcase.css';

/**
 * A separate screen tree. It receives rounded aggregates only and has no access to the ledger,
 * drafts or commands, so nothing private can be rendered and nothing can be saved from here.
 */
type Screen = 'home' | 'plan' | 'report' | 'settings';
type Period = { id: string; label: string };
type Props = {
  report: ShowcaseReport;
  periods: Period[];
  onPeriod: (id: string) => void;
  onExit: () => void;
};
const vnd = (n: number) => n.toLocaleString('vi-VN') + '\u00a0₫';
// Checked for colour-vision separation; every slice also carries a visible name and value.
const palette = ['#1c7a58', '#e2a22e', '#4a86c5', '#cc6547', '#2ba6a0', '#8d66b5'];
const colorOf = (row: { other: boolean }, index: number) =>
  row.other ? '#a9cbb9' : palette[index];
const percentText = (n: number) => (n === 0 ? '<1' : n) + '%';

// Weekday bars omit percentages: one weekday can hold a single purchase, whose price could be worked back.
function Bars({
  rows,
  label,
  values = false,
}: {
  rows: ShowcaseBar[];
  label: string;
  values?: boolean;
}) {
  const peak = rows.findIndex((r) => r.height === 100);
  return (
    <div
      className="sc-bars"
      role="img"
      aria-label={
        label +
        (values
          ? ': ' +
            rows
              .filter((r) => !r.future)
              .map((r) => r.label + ' ' + r.percent + '%')
              .join(', ')
          : peak >= 0
            ? ': cao nhất ' + rows[peak].label
            : '')
      }
    >
      {rows.map((r, i) => (
        <div
          className={'sc-bar' + (i === peak ? ' peak' : '') + (r.future ? ' future' : '')}
          key={r.label}
        >
          {values && <span className="sc-bar-value">{r.percent > 0 ? r.percent + '%' : ''}</span>}
          <span className="sc-bar-plot">
            <i
              style={{
                height: (r.height > 0 ? Math.max(3, r.height) : 0) + '%',
                animationDelay: i * 35 + 'ms',
              }}
            />
          </span>
          <span className="sc-bar-label">{r.label}</span>
        </div>
      ))}
    </div>
  );
}

function Donut({ report }: { report: ShowcaseReport }) {
  const gap = report.shares.length > 1 ? 0.7 : 0;
  const arcs = report.shares.map((s, i) => ({
    ...s,
    start: report.shares.slice(0, i).reduce((n, x) => n + x.percent, 0),
    color: colorOf(s, i),
  }));
  return (
    <>
      <div className="sc-donut">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <g transform="rotate(-90 60 60)">
            {arcs.map(
              (a) =>
                a.percent > 0 && (
                  <circle
                    key={a.name}
                    cx="60"
                    cy="60"
                    r="49"
                    pathLength={100}
                    fill="none"
                    stroke={a.color}
                    strokeWidth="15"
                    strokeDasharray={Math.max(0.4, a.percent - gap) + ' 100'}
                    strokeDashoffset={-a.start}
                  />
                ),
            )}
          </g>
        </svg>
        <div className="sc-donut-center">
          <span>Tổng chi</span>
          <strong className={vnd(report.total).length > 13 ? 'long' : undefined}>
            {vnd(report.total)}
          </strong>
        </div>
      </div>
      <ul className="sc-legend">
        {arcs.map((a) => (
          <li key={a.name}>
            <i style={{ background: a.color }} />
            <span>{a.name}</span>
            <strong>{percentText(a.percent)}</strong>
          </li>
        ))}
      </ul>
    </>
  );
}

function AddSheet({ onClose }: { onClose: () => void }) {
  // Local state only: the real form's saved draft is neither read nor replaced.
  const [amount, setAmount] = useState(''),
    [category, setCategory] = useState(showcaseCategories[0].name),
    [child, setChild] = useState('');
  const children = showcaseCategories.find((c) => c.name === category)!.children;
  return (
    <div className="transaction-form sc-form">
      <label className="amount-label">
        <span className="sr-only">Số tiền (đ)</span>
        <span className="amount-entry">
          <MoneyInput
            masked={false}
            maxLength={15}
            className="amount-input"
            style={{
              width:
                Math.max(1, amount.length + Math.floor(Math.max(0, amount.length - 1) / 3) * 0.45) +
                'ch',
            }}
            aria-label="Số tiền (đ)"
            placeholder="0"
            value={amount}
            onValueChange={setAmount}
          />
          <span className="amount-unit" aria-hidden="true">
            ₫
          </span>
        </span>
      </label>
      <h2 className="sc-form-title">Danh mục</h2>
      <div className="category-grid sc-categories">
        {showcaseCategories.slice(0, 9).map((c) => (
          <button
            type="button"
            key={c.name}
            className={c.name === category ? 'selected' : ''}
            aria-pressed={c.name === category}
            onClick={() => {
              setCategory(c.name);
              setChild('');
            }}
          >
            <CategoryIcon name={c.name} />
            <span>{c.name}</span>
          </button>
        ))}
      </div>
      <h2 className="sc-form-title">Mục con</h2>
      <div className="category-grid sc-children">
        {children.map((name) => (
          <button
            type="button"
            key={name}
            className={name === child ? 'selected' : ''}
            aria-pressed={name === child}
            onClick={() => setChild(child === name ? '' : name)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="row sc-form-date">
        <span>Ngày</span>
        <strong>Hôm nay</strong>
      </div>
      <ModalFooter>
        <button type="button" className="primary" onClick={onClose}>
          Xong · không lưu vào sổ
        </button>
      </ModalFooter>
    </div>
  );
}

const features = [
  { icon: ReceiptText, title: 'Khoản cố định', text: 'Nhà cửa, hóa đơn đúng hạn' },
  { icon: PiggyBank, title: 'Dành tiết kiệm', text: 'Đặt mục tiêu cho từng kỳ' },
  { icon: Repeat2, title: 'Khoản định kỳ', text: 'Tự chuẩn bị cho kỳ sau' },
  { icon: ShoppingBag, title: 'Cân nhắc mua sắm', text: 'Chờ thêm một chút rồi hãy mua' },
];
const titles: Record<Screen, string> = {
  home: 'Tổng quan',
  plan: 'Kế hoạch',
  report: 'Báo cáo',
  settings: 'Cài đặt',
};

export function ShowcaseApp({ report: r, periods, onPeriod, onExit }: Props) {
  const [screen, setScreen] = useState<Screen>('home'),
    [sheet, setSheet] = useState(false),
    [chart, setChart] = useState<'bar' | 'donut'>('bar');
  const here = useRef({ screen, sheet });
  here.current = { screen, sheet };
  useEffect(() => {
    const pop = (event: PopStateEvent) => {
      setSheet(Boolean(event.state?.showcaseSheet));
      setScreen(event.state?.showcase ?? 'home');
      window.scrollTo(0, 0);
    };
    const back = (event: Event) => {
      if (here.current.sheet || here.current.screen !== 'home') {
        event.preventDefault();
        history.back();
      }
    };
    window.addEventListener('popstate', pop);
    window.addEventListener('money-back-request', back);
    return () => {
      window.removeEventListener('popstate', pop);
      window.removeEventListener('money-back-request', back);
    };
  }, []);
  // route stays "home" so the regular app is already on its overview when showcase mode ends.
  const go = (to: Screen) => {
    if (to === screen) return;
    history.pushState({ route: 'home', showcase: to }, '');
    setScreen(to);
    window.scrollTo(0, 0);
  };
  const openSheet = () => {
    history.pushState({ route: 'home', showcase: screen, showcaseSheet: true }, '');
    setSheet(true);
  };
  const index = periods.findIndex((p) => p.id === r.periodId);
  const range = `${dayLabel(r.start).slice(0, 5)} – ${dayLabel(r.lastDay)}`;
  const top = r.shares.find((x) => !x.other);
  const peak = r.weekdays.findIndex((x) => x.height === 100);
  const empty = (
    <EmptyState icon={ChartNoAxesCombined} title="Chưa đủ dữ liệu cho biểu đồ">
      Chọn một kỳ khác để xem tỷ lệ chi tiêu.
    </EmptyState>
  );
  let body: ReactNode;
  if (screen === 'home')
    body = (
      <>
        <p className="sc-range">Kỳ {range}</p>
        <section className="available-card sc-hero" aria-label="Chi tiêu kỳ này">
          <div className="hero-label">Chi tiêu {r.isCurrent ? 'kỳ này' : 'trong kỳ'}</div>
          <strong className="available-amount">{vnd(r.total)}</strong>
          {r.shares.length > 0 && (
            <div className="sc-strip" aria-hidden="true">
              {r.shares.map((x, i) => (
                <i
                  key={x.name}
                  style={{ flexGrow: Math.max(1, x.percent), background: colorOf(x, i) }}
                />
              ))}
            </div>
          )}
        </section>
        <div className="summary-grid sc-tiles">
          <div className="balance-summary">
            <span>
              <TrendingUp size={16} />
              Trung bình ngày
            </span>
            <strong>{vnd(r.dailyAverage)}</strong>
          </div>
          <div className="balance-summary">
            <span>
              <CalendarRange size={16} />
              {r.isCurrent ? 'Tiến độ kỳ' : 'Độ dài kỳ'}
            </span>
            <strong>
              {r.isCurrent ? `${r.elapsedDays} / ${r.totalDays} ngày` : `${r.totalDays} ngày`}
            </strong>
          </div>
        </div>
        {r.shares.length > 0 && (
          <section className="panel sc-top">
            <div className="section-heading">
              <h2>Chi nhiều cho</h2>
              <button type="button" className="text-button" onClick={() => go('report')}>
                Xem báo cáo
              </button>
            </div>
            {r.shares
              .map((x, i) => ({ ...x, color: colorOf(x, i) }))
              .filter((x) => !x.other)
              .slice(0, 3)
              .map((x) => (
                <div className="sc-share" key={x.name}>
                  <span className="icon-tile">
                    <CategoryIcon name={x.name} />
                  </span>
                  <div>
                    <p>
                      <span>{x.name}</span>
                      <strong>{percentText(x.percent)}</strong>
                    </p>
                    <span className="bar-track">
                      <span style={{ width: x.percent + '%', background: x.color }} />
                    </span>
                  </div>
                </div>
              ))}
          </section>
        )}
        {peak >= 0 && (
          <section className="panel">
            <h2>Nhịp chi trong tuần</h2>
            <Bars rows={r.weekdays} label="Nhịp chi theo thứ" />
          </section>
        )}
        <p className="local-foot">
          <ShieldCheck size={14} />
          Chỉ lưu trên thiết bị của bạn
        </p>
      </>
    );
  else if (screen === 'plan')
    body = (
      <>
        <p className="sc-range">Kỳ {range}</p>
        <section className="available-card sc-period">
          <div className="hero-label">{r.isCurrent ? 'Kỳ này đã đi được' : 'Kỳ đã kết thúc'}</div>
          <strong className="available-amount">
            {r.elapsedDays} <small>/ {r.totalDays} ngày</small>
          </strong>
          <div className="sc-days" aria-hidden="true">
            {Array.from({ length: r.totalDays }, (_, i) => (
              <i key={i} className={i < r.elapsedDays ? 'done' : ''} />
            ))}
          </div>
          {r.isCurrent && (
            <p className="daily-line">
              {r.totalDays > r.elapsedDays
                ? `Còn ${r.totalDays - r.elapsedDays} ngày để cân đối chi tiêu`
                : 'Hôm nay là ngày cuối kỳ'}
            </p>
          )}
        </section>
        <div className="sc-features">
          {features.map(({ icon: Icon, title, text }) => (
            <section className="panel" key={title}>
              <span className="icon-tile">
                <Icon size={21} />
              </span>
              <h2>{title}</h2>
              <p className="hint">{text}</p>
            </section>
          ))}
        </div>
        <section className="panel menu-panel">
          <MenuRow
            icon={ChartPie}
            title="Báo cáo thu chi"
            description={top ? `${top.name} đang chiếm ${percentText(top.percent)}` : undefined}
            onClick={() => go('report')}
          />
        </section>
      </>
    );
  else if (screen === 'report')
    body = (
      <>
        <div className="period-picker">
          <button
            type="button"
            className="icon-button"
            aria-label="Kỳ trước"
            disabled={index <= 0}
            onClick={() => onPeriod(periods[index - 1].id)}
          >
            <ChevronLeft size={18} />
          </button>
          <select
            aria-label="Kỳ đang xem"
            value={r.periodId}
            onChange={(e) => onPeriod(e.target.value)}
          >
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="icon-button"
            aria-label="Kỳ sau"
            disabled={index === periods.length - 1}
            onClick={() => onPeriod(periods[index + 1].id)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <div className="sc-tabs">
          {(
            [
              ['bar', 'Biểu đồ cột'],
              ['donut', 'Biểu đồ tròn'],
            ] as const
          ).map(([id, label]) => (
            <button type="button" key={id} aria-pressed={chart === id} onClick={() => setChart(id)}>
              {label}
            </button>
          ))}
        </div>
        {chart === 'donut' ? (
          <section className="panel sc-chart" key="donut" aria-label="Tỷ lệ chi theo danh mục">
            {r.shares.length ? <Donut report={r} /> : empty}
          </section>
        ) : (
          <div className="sc-chart" key="bar">
            <section className="panel sc-total">
              <span>Tổng chi trong kỳ</span>
              <strong>{vnd(r.total)}</strong>
            </section>
            {peak >= 0 ? (
              <>
                <section className="panel">
                  <h2>Theo tuần</h2>
                  <Bars rows={r.weeks} label="Tỷ lệ chi theo tuần" values />
                </section>
                <section className="panel">
                  <h2>Theo thứ</h2>
                  <Bars rows={r.weekdays} label="Nhịp chi theo thứ" />
                </section>
              </>
            ) : (
              <section className="panel">{empty}</section>
            )}
          </div>
        )}
        {r.hasRefunds && (
          <p className="hint">Tổng chi đã trừ hoàn tiền. Biểu đồ cột tính theo khoản chi.</p>
        )}
      </>
    );
  else
    body = (
      <>
        <section className="panel menu-panel">
          <ShowcaseSwitch checked onChange={onExit} />
        </section>
        <p className="hint">
          Tắt để trở lại sổ của bạn với đúng thiết lập ẩn hoặc hiện số tiền trước đó.
        </p>
      </>
    );
  return (
    <>
      <main className="app-shell showcase">
        <PageHeader
          title={titles[screen]}
          onBack={screen === 'settings' ? () => history.back() : undefined}
          action={
            screen === 'home' ? (
              <button
                type="button"
                className="icon-button"
                aria-label="Cài đặt"
                onClick={() => go('settings')}
              >
                <SlidersHorizontal size={21} />
              </button>
            ) : undefined
          }
        />
        <div className="sc-screen" key={screen}>
          {body}
        </div>
      </main>
      {screen !== 'settings' && (
        <BottomNavigation>
          {(
            [
              { id: 'home', label: 'Tổng quan', Icon: Home },
              { id: 'add', label: 'Thêm', Icon: Plus },
              { id: 'plan', label: 'Kế hoạch', Icon: CalendarDays },
              { id: 'report', label: 'Báo cáo', Icon: ChartPie },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              type="button"
              key={id}
              className={(id === 'add' ? 'add-nav ' : '') + (screen === id ? 'active' : '')}
              aria-current={screen === id ? 'page' : undefined}
              onClick={() => (id === 'add' ? openSheet() : go(id))}
            >
              <span>
                <Icon size={22} />
              </span>
              <span>{label}</span>
            </button>
          ))}
        </BottomNavigation>
      )}
      {sheet && (
        <Modal title="Giao dịch mới" onClose={() => history.back()}>
          <AddSheet onClose={() => history.back()} />
        </Modal>
      )}
    </>
  );
}
