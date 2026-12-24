import { Eye, EyeOff } from 'lucide-react';
import {
  amountsHidden,
  subscribeAmountPrivacy,
  toggleAmountPrivacy,
} from '../shared/amount-privacy';
import { setShowcase, showcaseActive, subscribeShowcase } from '../shared/showcase-mode';
import { showcaseReport } from '../domain/showcase';
import { ShowcaseApp } from '../features/screens/ShowcaseApp';
import { ShowcaseSwitch } from '../components/ShowcaseSwitch';
import { ReportTransactionsScreen } from '../features/screens/ReportTransactionsScreen';
import type { ReportQuery } from '../domain/report-query';
import { StartupRecovery } from '../components/StartupRecovery';
import { assertDeviceDate, DeviceDateError } from '../application/device-date';
import { BottomNavigation } from '../components/BottomNavigation';
import { Onboarding } from '../features/Onboarding';
import { PageHeader, MenuRow, SectionTitle } from '../components/UI';
import { HomeScreen, FormulaBreakdown } from '../features/screens/HomeScreen';
import {
  HistoryScreen,
  FilterSheet,
  TransactionRow,
  emptyFilter,
  type HistoryFilter,
} from '../features/screens/HistoryScreen';
import { PlanScreens } from '../features/screens/PlanScreens';
import { WalletScreens } from '../features/screens/WalletScreens';
import { WishlistScreen, WishlistReviewSheet } from '../features/screens/WishlistScreen';
import { ReportScreens } from '../features/screens/ReportScreens';
import { CategoryIcon } from '../components/CategoryIcon';
import releaseVersion from '../../release/version.json';
import { initializeDrafts, flushDrafts, DraftStorageError } from '../infrastructure/drafts';
import { useSyncExternalStore, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Home,
  List,
  Plus,
  CalendarDays,
  Wallet as WalletIcon,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  Tag,
  WifiOff,
  Download,
  Check,
  Archive,
} from 'lucide-react';
import { db, isNative } from '../infrastructure/runtime';
import { Commands } from '../application/commands';
import {
  type Obligation,
  type Wish,
  localDay,
  inPeriod,
  setting,
  setSetting,
} from '../domain/model';
import { balances, overview, walletsWithoutBalance } from '../domain/finance';
import { dayLabel, errorMessage } from '../shared/format';
import { exportJSON, exportCSV, download } from '../infrastructure/backup';
import { Modal } from '../components/Modal';
import { TransactionForm, type TransactionIntent } from '../features/TransactionForm';
import {
  EntityForm,
  ReconcileForm,
  RestoreForm,
  TransactionDetail,
  DeleteTransactionConfirm,
  DeleteEntityConfirm,
  WaiveObligationForm,
  type EntityIntent,
} from '../features/EntityForms';
const commands = new Commands(db);
function previousDay(value: string) {
  const d = new Date(value + 'T12:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
type Route =
  | 'home'
  | 'history'
  | 'plan'
  | 'wallets'
  | 'reports'
  | 'wishlist'
  | 'settings'
  | 'bills'
  | 'reserve'
  | 'recurring'
  | 'categories'
  | 'backup'
  | 'comparison'
  | 'walletDetail'
  | 'reportTransactions';
type Overlay =
  | { kind: 'tx'; intent: TransactionIntent }
  | { kind: 'entity'; intent: EntityIntent }
  | { kind: 'detail'; id: string }
  | { kind: 'deleteTx'; id: string }
  | {
      kind: 'deleteEntity';
      store:
        | 'wallets'
        | 'categories'
        | 'obligations'
        | 'reserves'
        | 'templates'
        | 'categoryCaps'
        | 'wishlist';
      id: string;
      popAfter?: boolean;
    }
  | { kind: 'waive'; obligation: Obligation }
  | { kind: 'wishReview'; wish: Wish }
  | { kind: 'filter' }
  | { kind: 'reconcile'; id: string }
  | { kind: 'restore' }
  | { kind: 'reset' }
  | { kind: 'formula' };
function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Tag size={24} />
      </div>
      <p>{children}</p>
      {action}
    </div>
  );
}
export default function App() {
  const hidden = useSyncExternalStore(subscribeAmountPrivacy, amountsHidden);
  const showcase = useSyncExternalStore(subscribeShowcase, showcaseActive);
  const visibilityLabel = hidden ? 'Hiện số tiền' : 'Ẩn số tiền';
  const [bootAttempt, setBootAttempt] = useState(0),
    [recovery, setRecovery] = useState<'draft' | 'clock' | undefined>();
  const writable = useRef(false);
  const [ready, setReady] = useState(false),
    [loadError, setLoadError] = useState(''),
    [versionBlocked, setVersionBlocked] = useState(false),
    [loadBlocked, setLoadBlocked] = useState(false);
  const [nativeRevision, setNativeRevision] = useState(0);
  useEffect(() => {
    const change = () => setNativeRevision((n) => n + 1);
    window.addEventListener('money-native-change', change);
    return () => window.removeEventListener('money-native-change', change);
  }, []);
  const s = useLiveQuery(
    () =>
      ready
        ? db.snapshot().catch((err) => {
            setLoadError(errorMessage(err));
            return undefined;
          })
        : undefined,
    [ready, nativeRevision],
    undefined,
  );
  const [walletId, setWalletId] = useState<string>();
  const scrollPositions = useRef(new Map<string, number>());
  const [route, setRoute] = useState<Route>('home'),
    [overlay, setOverlay] = useState<Overlay>(),
    [dirty, setDirty] = useState(false),
    [notice, setNotice] = useState(''),
    [error, setError] = useState('');
  const [today, setToday] = useState(() => localDay(new Date())),
    [selected, setSelected] = useState(''),
    [online, setOnline] = useState(navigator.onLine),
    [update, setUpdate] = useState<ServiceWorkerRegistration>();
  const [filter, setFilter] = useState<HistoryFilter>(emptyFilter),
    [limit, setLimit] = useState(100),
    [catTab, setCatTab] = useState<'all' | 'expense' | 'income'>('all'),
    [storage, setStorage] = useState('Đang kiểm tra…');
  useEffect(() => {
    let mounted = true;
    writable.current = false;
    const recover = (err: unknown) => {
      writable.current = false;
      if (mounted) {
        setReady(false);
        setRecovery(
          err instanceof DraftStorageError
            ? 'draft'
            : err instanceof DeviceDateError
              ? 'clock'
              : undefined,
        );
        setLoadError(
          err instanceof DraftStorageError || err instanceof DeviceDateError
            ? err.message
            : errorMessage(err),
        );
      }
    };
    const boot = async () => {
      try {
        await db.open();
        const startup = await db.snapshot();
        assertDeviceDate(startup, commands.today());
        if (isNative) await initializeDrafts();
        /* Showcase mode only reads. Leaving it re-runs this effect and its usual upkeep. */ if (
          !showcase
        ) {
          if (setting(startup, 'onboarded') && setting(startup, 'categoryCatalogVersion') !== 1)
            await commands.ensureCategoryCatalog();
          await commands.tick();
        }
        if (mounted) {
          writable.current = !showcase;
          setToday(commands.today());
          setReady(true);
          setRecovery(undefined);
          setLoadError('');
          setLoadBlocked(false);
        }
      } catch (err) {
        recover(err);
      }
    };
    void boot();
    const version = () => setVersionBlocked(true);
    window.addEventListener('money-versionchange', version);
    const blocked = () => setLoadBlocked(true);
    const draftError = () =>
      setError('Chưa lưu được bản nháp trên thiết bị. Hãy thử lại trước khi đóng ứng dụng.');
    const draftSaved = () =>
      setError((value) =>
        value === 'Chưa lưu được bản nháp trên thiết bị. Hãy thử lại trước khi đóng ứng dụng.'
          ? ''
          : value,
      );
    window.addEventListener('money-draft-saved', draftSaved);
    window.addEventListener('money-draft-error', draftError);
    window.addEventListener('money-blocked', blocked);
    const tick = () => {
      if (showcase) {
        setToday(localDay(new Date()));
        return;
      }
      if (!writable.current) return;
      const day = localDay(new Date());
      void commands
        .tick()
        .then(() => {
          if (mounted) setToday(day);
        })
        .catch((err) => {
          if (err instanceof DeviceDateError) recover(err);
          else if (mounted) setError(errorMessage(err));
        });
    };
    const timer = setInterval(tick, 60000);
    window.addEventListener('focus', tick);
    return () => {
      mounted = false;
      writable.current = false;
      clearInterval(timer);
      window.removeEventListener('focus', tick);
      window.removeEventListener('money-versionchange', version);
      window.removeEventListener('money-blocked', blocked);
      window.removeEventListener('money-draft-error', draftError);
      window.removeEventListener('money-draft-saved', draftSaved);
    };
  }, [bootAttempt, showcase]);
  useEffect(() => {
    const change = () => setOnline(navigator.onLine);
    window.addEventListener('online', change);
    window.addEventListener('offline', change);
    if (!isNative && 'serviceWorker' in navigator && import.meta.env.PROD) {
      void navigator.serviceWorker
        .register('./sw.js')
        .then((r) => {
          if (r.waiting) setUpdate(r);
          r.addEventListener('updatefound', () =>
            r.installing?.addEventListener('statechange', () => {
              if (r.waiting && navigator.serviceWorker.controller) setUpdate(r);
            }),
          );
        })
        .catch(() =>
          setError('Chưa lưu được ứng dụng để dùng ngoại tuyến. Kết nối lại rồi tải lại để thử.'),
        );
    }
    void (async () => {
      try {
        if (isNative) {
          setStorage('SQLite native trên thiết bị · hãy sao lưu định kỳ');
          return;
        }
        const persisted = await navigator.storage?.persisted?.();
        const estimate = await navigator.storage?.estimate?.();
        setStorage(
          `${persisted ? 'Đã được bảo vệ lưu trữ' : 'Trình duyệt có thể thu hồi dữ liệu'}${estimate?.usage !== undefined ? ' · Đã dùng ' + Math.ceil(estimate.usage / 1024) + ' KB' : ''}`,
        );
      } catch {
        setStorage('Không kiểm tra được trạng thái lưu trữ');
      }
    })();
    return () => {
      window.removeEventListener('online', change);
      window.removeEventListener('offline', change);
    };
  }, []);
  const [reportQuery, setReportQuery] = useState<ReportQuery>();
  const reportQueryRef = useRef(reportQuery);
  reportQueryRef.current = reportQuery;
  const [reportLimit, setReportLimit] = useState(100);
  const [expandedReportCategories, setExpandedReportCategories] = useState<string[]>([]);
  const walletRef = useRef(walletId);
  walletRef.current = walletId;
  const routeRef = useRef(route),
    modalRef = useRef(overlay),
    dirtyRef = useRef(dirty),
    bypassPopRef = useRef(false);
  routeRef.current = route;
  modalRef.current = overlay;
  dirtyRef.current = dirty;
  const [nowMs, setNowMs] = useState(Date.now);
  useEffect(() => {
    const restoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    history.replaceState({ route: 'home' }, '');
    const pop = (event: PopStateEvent) => {
      const bypass = bypassPopRef.current;
      bypassPopRef.current = false;
      if (
        !bypass &&
        !window.dispatchEvent(
          new CustomEvent('money-before-pop', { detail: event.state, cancelable: true }),
        )
      )
        return;
      if (
        !bypass &&
        modalRef.current &&
        dirtyRef.current &&
        !window.confirm('Bạn muốn đóng? Bản nháp được giữ trên thiết bị để mở lại.')
      ) {
        history.pushState(
          {
            route: routeRef.current,
            walletId: walletRef.current,
            modal: true,
            reportQuery: reportQueryRef.current,
          },
          '',
        );
        return;
      }
      setOverlay(undefined);
      setDirty(false);
      setRoute(event.state?.route ?? 'home');
      setWalletId(event.state?.walletId);
      setReportQuery(event.state?.reportQuery);
      const key = (event.state?.route ?? 'home') + ':' + (event.state?.walletId ?? '');
      requestAnimationFrame(() => window.scrollTo(0, scrollPositions.current.get(key) ?? 0));
    };
    window.addEventListener('popstate', pop);
    return () => {
      window.removeEventListener('popstate', pop);
      history.scrollRestoration = restoration;
    };
  }, []);
  useEffect(() => {
    if (route !== 'wishlist') return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [route]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  const current = s?.periods.find((p) => inPeriod(today, p));
  const p = s?.periods.find((p) => p.id === selected) ?? current ?? s?.periods.at(-1);
  const totals = useMemo(() => (s && p ? overview(s, p, today) : undefined), [s, p, today]);
  const b = useMemo(() => (s ? balances(s) : new Map<string, number>()), [s]);
  const unset = useMemo(() => (s ? walletsWithoutBalance(s) : new Set<string>()), [s]);
  const sorted = useMemo(
    () =>
      s
        ? [...s.transactions].sort(
            (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
          )
        : [],
    [s],
  );
  const go = (to: Route, id?: string) => {
    scrollPositions.current.set(route + ':' + (walletId ?? ''), window.scrollY);
    history.pushState({ route: to, walletId: id }, '');
    setRoute(to);
    setWalletId(id);
    window.scrollTo(0, 0);
    setError('');
  };
  const open = (next: Overlay) => {
    if (!modalRef.current) {
      scrollPositions.current.set(route + ':' + (walletId ?? ''), window.scrollY);
    }
    if (!modalRef.current) history.pushState({ route, walletId, modal: true, reportQuery }, '');
    setDirty(false);
    setOverlay(next);
  };
  const close = () => {
    history.back();
  };
  const saved = () => {
    dirtyRef.current = false;
    setDirty(false);
    setNotice('Đã lưu thay đổi trên thiết bị.');
    if (modalRef.current) {
      bypassPopRef.current = true;
      history.back();
    } else setOverlay(undefined);
  };
  const run = async (action: () => Promise<unknown>, message = 'Đã lưu thay đổi.') => {
    setError('');
    try {
      await action();
      setNotice(message);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  if (loadError && recovery)
    return (
      <StartupRecovery
        commands={commands}
        message={loadError}
        draftFailure={recovery === 'draft'}
        onRetry={() => {
          setLoadError('');
          setRecovery(undefined);
          setBootAttempt((n) => n + 1);
        }}
      />
    );
  if (loadError)
    return (
      <main className="app-shell">
        <h1>Chưa mở được dữ liệu</h1>
        <p role="alert" className="error">
          {loadError}
        </p>
        <p>Ứng dụng không xóa cơ sở dữ liệu để khắc phục lỗi.</p>
        <button className="primary" onClick={() => location.reload()}>
          Thử lại
        </button>
      </main>
    );
  if (!ready || !s)
    return (
      <main className="app-shell">
        <p role="status">Đang mở dữ liệu trên thiết bị…</p>
        {loadBlocked && (
          <p role="alert" className="notice">
            Có tab khác đang mở phiên bản cũ. Đóng tab đó để tiếp tục cập nhật dữ liệu; không xóa dữ
            liệu trình duyệt.
          </p>
        )}
      </main>
    );
  if (!setting(s, 'onboarded'))
    return (
      <Onboarding
        commands={commands}
        draftWarning={error}
        onDone={() => {
          history.replaceState({ route: 'home' }, '');
          setRoute('home');
          setSelected('');
          setFilter({ search: '', type: '', wallet: '', category: '', from: '', to: '' });
          setNotice('Đã tạo ví đầu tiên.');
          setError('');
        }}
      />
    );
  if (showcase && p)
    return (
      <ShowcaseApp
        report={showcaseReport(s, p, today)}
        periods={s.periods.map((x) => ({
          id: x.id,
          label: dayLabel(x.start).slice(0, 5) + ' – ' + dayLabel(previousDay(x.endExclusive)),
        }))}
        onPeriod={setSelected}
        onExit={() => {
          setSelected('');
          setShowcase(false);
        }}
      />
    );
  if (!p || !totals)
    return (
      <main className="app-shell">
        <h1>Chưa xác định được kỳ hiện tại</h1>
        <p role="alert">{error || 'Hãy tải lại để kiểm tra dữ liệu.'}</p>
        <button onClick={() => location.reload()}>Thử lại</button>
      </main>
    );
  const add = (store: EntityIntent['store'], id?: string) =>
    open({ kind: 'entity', intent: { store, id } });
  const periodIndex = s.periods.findIndex((x) => x.id === p.id);
  const periodPicker = (
    <div className="period-picker">
      <button
        className="icon-button"
        aria-label="Kỳ trước"
        disabled={periodIndex === 0}
        onClick={() => setSelected(s.periods[periodIndex - 1].id)}
      >
        <ChevronLeft size={18} />
      </button>
      <select aria-label="Kỳ đang xem" value={p.id} onChange={(e) => setSelected(e.target.value)}>
        {s.periods.map((x) => (
          <option key={x.id} value={x.id}>
            {dayLabel(x.start).slice(0, 5)} – {dayLabel(previousDay(x.endExclusive))}
          </option>
        ))}
      </select>
      <button
        className="icon-button"
        aria-label="Kỳ sau"
        disabled={periodIndex === s.periods.length - 1}
        onClick={() => setSelected(s.periods[periodIndex + 1].id)}
      >
        <ChevronRight size={18} />
      </button>
    </div>
  );
  const heading: Record<Route, string> = {
    home: 'Tổng quan',
    history: 'Giao dịch',
    plan: 'Kế hoạch',
    wallets: 'Ví tiền',
    reports: 'Báo cáo',
    wishlist: 'Cân nhắc mua sắm',
    settings: 'Cài đặt',
    bills: 'Khoản cố định',
    reserve: 'Dành tiết kiệm',
    recurring: 'Khoản định kỳ',
    categories: 'Quản lý danh mục',
    backup: 'Sao lưu và khôi phục',
    comparison: 'So sánh các kỳ',
    reportTransactions: 'Giao dịch từ báo cáo',
    walletDetail: s.wallets.find((w) => w.id === walletId)?.name ?? 'Chi tiết ví',
  };
  const spendable = s.wallets.filter((w) => !w.protected && !w.archivedAt && !unset.has(w.id));
  const missingBalance = unset.size
    ? { known: spendable.length ? spendable.reduce((n, w) => n + b.get(w.id)!, 0) : null }
    : undefined;
  let body: ReactNode;
  if (route === 'home')
    body = (
      <HomeScreen
        missingBalance={missingBalance}
        onSetBalance={() => open({ kind: 'reconcile', id: [...unset][0] })}
        period={p}
        totals={totals}
        isCurrent={p.id === current?.id}
        periodPicker={
          <div className="home-period-picker">
            <select
              aria-label="Kỳ đang xem"
              value={p.id}
              onChange={(e) => setSelected(e.target.value)}
            >
              {s.periods.map((x) => (
                <option key={x.id} value={x.id}>
                  Kỳ {dayLabel(x.start).slice(0, 5)} – {dayLabel(previousDay(x.endExclusive))}
                </option>
              ))}
            </select>
            {p.id === current?.id && <span>Còn {totals.remainingDays} ngày</span>}
          </div>
        }
        onExplain={() => open({ kind: 'formula' })}
        onPlan={() => go('plan')}
        onBills={() => go('bills')}
        onWishlist={() => go('wishlist')}
        onHistory={() => go('history')}
        recent={
          sorted.length ? (
            sorted
              .slice(0, 5)
              .map((t) => (
                <TransactionRow
                  key={t.id}
                  s={s}
                  t={t}
                  open={() => open({ kind: 'detail', id: t.id })}
                />
              ))
          ) : (
            <Empty
              action={
                <button className="secondary" onClick={() => open({ kind: 'tx', intent: {} })}>
                  Ghi giao dịch đầu tiên
                </button>
              }
            >
              Chưa có giao dịch. Nhấn Thêm để ghi khoản thu hoặc chi đầu tiên.
            </Empty>
          )
        }
      />
    );
  else if (route === 'history')
    body = (
      <HistoryScreen
        s={s}
        p={p}
        sorted={sorted}
        periodPicker={periodPicker}
        filter={filter}
        limit={limit}
        today={today}
        onToday={() => {
          if (current) setSelected(current.id);
          setFilter((v) => ({
            ...v,
            from: v.from === today && v.to === today ? '' : today,
            to: v.from === today && v.to === today ? '' : today,
          }));
          setLimit(100);
        }}
        onSearch={(q) => {
          setFilter((v) => ({ ...v, search: q }));
          setLimit(100);
        }}
        onOpenFilter={() => open({ kind: 'filter' })}
        onClearFilter={() => {
          setFilter(emptyFilter);
          setLimit(100);
        }}
        onOpenTx={(id) => open({ kind: 'detail', id })}
        onAddTx={() => open({ kind: 'tx', intent: {} })}
        onMore={() => setLimit((n) => n + 100)}
      />
    );
  else if (route === 'plan' || route === 'bills' || route === 'reserve' || route === 'recurring')
    body = (
      <>
        {periodPicker}
        <PlanScreens
          page={route}
          s={s}
          p={p}
          isCurrent={p.id === current?.id}
          edit={add}
          go={go}
          pay={(o) => open({ kind: 'tx', intent: { obligationId: o.id } })}
          contribute={(r) => open({ kind: 'tx', intent: { reserveId: r.id } })}
          waive={(o) => {
            if (o.waivedAt) {
              const { waivedAt: _w, waiverReason: _r, ...rest } = o;
              void run(() => commands.saveEntity('obligations', rest));
            } else open({ kind: 'waive', obligation: o });
          }}
          remove={(store, id) => open({ kind: 'deleteEntity', store, id })}
          toggleTemplate={(id) => {
            const template = s.templates.find((t) => t.id === id)!;
            void run(() =>
              commands.saveEntity('templates', { ...template, active: !template.active }),
            );
          }}
        />
      </>
    );
  else if (route === 'wallets' || route === 'walletDetail')
    body = (
      <WalletScreens
        unset={unset}
        s={s}
        balances={b}
        selectedId={route === 'walletDetail' ? walletId : undefined}
        open={(id) => go('walletDetail', id)}
        add={() => add('wallets')}
        edit={(id) => add('wallets', id)}
        reconcile={(id) => open({ kind: 'reconcile', id })}
        transfer={(id) => open({ kind: 'tx', intent: { type: 'transfer', walletId: id } })}
        showHistory={(id) => {
          setFilter({ ...emptyFilter, wallet: id });
          setLimit(100);
          go('history');
        }}
        archive={(w) => {
          if (w.archivedAt) {
            const { archivedAt: _a, ...rest } = w;
            void run(() => commands.saveEntity('wallets', rest));
          } else
            void run(() =>
              commands.saveEntity('wallets', { ...w, archivedAt: new Date().toISOString() }),
            );
        }}
        remove={(w) => open({ kind: 'deleteEntity', store: 'wallets', id: w.id, popAfter: true })}
        settings={() => go('settings')}
      />
    );
  else if (route === 'reports' || route === 'comparison')
    body = (
      <ReportScreens
        page={route}
        s={s}
        p={p}
        periodIndex={periodIndex}
        totals={totals}
        periodPicker={periodPicker}
        onCompare={() => go('comparison')}
        onBackToReport={() => history.back()}
        expandedCategories={expandedReportCategories}
        onToggleCategory={(id) =>
          setExpandedReportCategories((v) =>
            v.includes(id) ? v.filter((x) => x !== id) : [...v, id],
          )
        }
        onOpen={(query) => {
          scrollPositions.current.set(route + ':' + (walletId ?? ''), window.scrollY);
          history.pushState({ route: 'reportTransactions', reportQuery: query }, '');
          setReportQuery(query);
          setReportLimit(100);
          setRoute('reportTransactions');
          setWalletId(undefined);
          window.scrollTo(0, 0);
        }}
      />
    );
  else if (route === 'reportTransactions')
    body = reportQuery ? (
      <ReportTransactionsScreen
        s={s}
        query={reportQuery}
        limit={reportLimit}
        onMore={() => setReportLimit((n) => n + 100)}
        onOpen={(id) => open({ kind: 'detail', id })}
      />
    ) : (
      <p>Quay lại báo cáo để chọn nhóm giao dịch.</p>
    );
  else if (route === 'wishlist')
    body = (
      <WishlistScreen
        s={s}
        currentPeriod={current}
        currentTotals={current ? overview(s, current, today) : undefined}
        nowMs={nowMs}
        onAdd={() => add('wishlist')}
        onEdit={(id) => add('wishlist', id)}
        onReview={(w) => open({ kind: 'wishReview', wish: w })}
        onBuy={(w) => open({ kind: 'tx', intent: { wishId: w.id } })}
        onDismiss={(w) =>
          void run(() => commands.saveEntity('wishlist', { ...w, status: 'dismissed' }))
        }
      />
    );
  else if (route === 'backup')
    body = (
      <>
        <section className="panel backup-status">
          <div className="row">
            <span className="menu-row-lead">
              <span className="icon-tile">
                <ShieldCheck size={21} />
              </span>
              <span>
                <strong>Lưu trên thiết bị</strong>
                <span className="hint">
                  {isNative ? 'SQLite native · không đồng bộ cloud' : storage}
                </span>
              </span>
            </span>
            <span>Đang sử dụng</span>
          </div>
          <div className="row">
            <span>
              <strong>Bản sao ngoài ứng dụng</strong>
              <p className="hint">
                Lần tạo / yêu cầu xuất file gần nhất:{' '}
                {typeof setting(s, 'backupAt') === 'string'
                  ? new Date(String(setting(s, 'backupAt'))).toLocaleString('vi-VN')
                  : 'Chưa xuất trên thiết bị này'}
              </p>
            </span>
            <span className="backup-external-status">Chưa xác nhận</span>
          </div>
        </section>
        <div className="settings-actions">
          <button
            className="primary"
            onClick={() =>
              void run(async () => {
                const snapshot = await db.snapshot();
                await download(
                  exportJSON(snapshot, new Date()),
                  'tien-cua-toi-' + today + '-' + Date.now() + '.json',
                );
                await commands.mutate((s) => setSetting(s, 'backupAt', new Date().toISOString()));
              }, 'Đã tạo file backup (v4 có checksum SHA-256). Hãy kiểm tra file đã lưu ngoài ứng dụng.')
            }
          >
            <Download size={18} />
            Xuất backup JSON
          </button>
          <button className="secondary" onClick={() => open({ kind: 'restore' })}>
            Khôi phục từ JSON
          </button>
          <button
            className="secondary"
            onClick={() =>
              void run(
                async () =>
                  download(
                    exportCSV(await db.snapshot()),
                    'giao-dich-' + today + '.csv',
                    'text/csv;charset=utf-8',
                  ),
                'Đã tạo CSV. CSV không thay thế backup JSON.',
              )
            }
          >
            Xuất giao dịch CSV
          </button>
          {!isNative && (
            <button
              className="text-button"
              onClick={() =>
                void run(async () => {
                  const granted = await navigator.storage?.persist?.();
                  setStorage(
                    granted
                      ? 'Đã được bảo vệ lưu trữ'
                      : 'Không được cấp hoặc không hỗ trợ lưu trữ bền vững',
                  );
                })
              }
            >
              Yêu cầu lưu trữ bền vững
            </button>
          )}
        </div>
        <p className="notice">
          {isNative
            ? 'Xóa dữ liệu ứng dụng, gỡ ứng dụng hoặc mất thiết bị có thể làm mất dữ liệu. Giữ bản backup ở nơi an toàn ngoài ứng dụng.'
            : 'Xóa dữ liệu trình duyệt, mất thiết bị hoặc đổi địa chỉ ứng dụng có thể làm mất dữ liệu.'}{' '}
          Backup JSON là văn bản không mã hóa. CSV không dùng để khôi phục toàn bộ.
        </p>
        <p className="hint">Việc tạo file không tự xác nhận đã lưu bản sao ngoài thiết bị.</p>
        {isNative && (
          <p className="hint">
            File xuất được lưu trong Documents/TienCuaToi trên điện thoại. Sao chép backup sang nơi
            an toàn trước khi gỡ ứng dụng.
          </p>
        )}
      </>
    );
  else if (route === 'categories') {
    const visibleCats = s.categories
      .filter((c) => catTab === 'all' || c.type === catTab)
      .sort(
        (a, b) =>
          a.type.localeCompare(b.type) ||
          a.sortOrder - b.sortOrder ||
          a.name.localeCompare(b.name, 'vi'),
      );
    const activeCats = visibleCats.filter((c) => !c.archivedAt);
    const archivedCats = visibleCats.filter((c) => c.archivedAt);
    body = (
      <>
        <div className="chips-row">
          {(
            [
              ['all', 'Tất cả'],
              ['expense', 'Chi tiêu'],
              ['income', 'Thu nhập'],
            ] as ['all' | 'expense' | 'income', string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={'chip-button' + (catTab === id ? ' active' : '')}
              aria-pressed={catTab === id}
              onClick={() => setCatTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="panel">
          {activeCats.map((c) => (
            <div className="category-setting" key={c.id}>
              <button
                className="category-edit menu-row-lead"
                aria-label={'Sửa ' + c.name}
                onClick={() => add('categories', c.id)}
              >
                <span className="icon-tile">
                  <CategoryIcon name={c.name} />
                </span>
                <span className="menu-copy">
                  <strong>{c.name}</strong>
                  <span className="hint">{c.type === 'income' ? 'Thu nhập' : 'Chi tiêu'}</span>
                </span>
              </button>
              <div className="actions">
                <button
                  className="text-button"
                  aria-label={'Đưa danh mục ' + c.name + ' lên'}
                  onClick={() => void run(() => commands.moveCategory(c.id, -1))}
                >
                  Lên
                </button>
                <button
                  className="text-button"
                  aria-label={'Đưa danh mục ' + c.name + ' xuống'}
                  onClick={() => void run(() => commands.moveCategory(c.id, 1))}
                >
                  Xuống
                </button>
                <button
                  className="icon-button"
                  aria-label="Lưu trữ"
                  onClick={() =>
                    void run(() =>
                      commands.saveEntity('categories', {
                        ...c,
                        archivedAt: new Date().toISOString(),
                      }),
                    )
                  }
                >
                  <Archive size={19} />
                </button>
              </div>
            </div>
          ))}
          {!activeCats.length && <p className="hint">Chưa có danh mục đang dùng trong nhóm này.</p>}
        </div>
        {archivedCats.length > 0 && (
          <details className="panel">
            <summary>Danh mục lưu trữ ({archivedCats.length})</summary>
            {archivedCats.map((c) => (
              <div className="category-setting" key={c.id}>
                <div className="menu-row-lead">
                  <span className="icon-tile">
                    <CategoryIcon name={c.name} />
                  </span>
                  <div>
                    <strong>{c.name}</strong>
                    <p className="hint">
                      {c.type === 'income' ? 'Thu nhập' : 'Chi tiêu'} · Đã lưu trữ
                    </p>
                  </div>
                </div>
                <div className="actions">
                  <button onClick={() => add('categories', c.id)}>Sửa</button>
                  <button
                    onClick={() =>
                      void run(() => {
                        const { archivedAt: _a, ...rest } = c;
                        return commands.saveEntity('categories', rest);
                      })
                    }
                  >
                    Khôi phục
                  </button>
                </div>
              </div>
            ))}
          </details>
        )}
        <div className="page-footer">
          <button className="primary" onClick={() => add('categories')}>
            <Plus size={18} />
            Thêm danh mục
          </button>
        </div>
      </>
    );
  } else
    body = (
      <>
        <section className="panel menu-panel">
          <MenuRow icon={Tag} title="Danh mục" onClick={() => go('categories')} />
        </section>
        <section className="panel settings-preferences">
          <h2 className="sr-only">Chu kỳ và mặc định</h2>
          <label>
            Ngày bắt đầu chu kỳ mới
            <select
              value={
                typeof setting(s, 'pendingCycle') === 'object'
                  ? (setting(s, 'pendingCycle') as { day: number }).day
                  : Number(setting(s, 'cycleDay') ?? 1)
              }
              onChange={(e) => void run(() => commands.changeCycle(Number(e.target.value)))}
            >
              {Array.from({ length: 31 }, (_, i) => (
                <option value={i + 1} key={i}>
                  Ngày {i + 1}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">
            Thay đổi có hiệu lực sau khi kỳ hiện tại kết thúc.
            {typeof setting(s, 'pendingCycle') === 'object'
              ? ' Đã lên lịch từ ' +
                (setting(s, 'pendingCycle') as { effectiveOn: string }).effectiveOn
              : ''}
          </p>
          <label>
            Ví mặc định
            <select
              value={String(
                setting(s, 'defaultWallet') ?? s.wallets.find((w) => !w.archivedAt)?.id ?? '',
              )}
              onChange={(e) =>
                void run(() =>
                  commands.mutate((s) => setSetting(s, 'defaultWallet', e.target.value)),
                )
              }
            >
              {s.wallets
                .filter((w) => !w.archivedAt)
                .map((w) => (
                  <option value={w.id} key={w.id}>
                    {w.name}
                  </option>
                ))}
            </select>
          </label>
        </section>
        <SectionTitle>Khi cho người khác xem</SectionTitle>
        <section className="panel menu-panel">
          <ShowcaseSwitch
            checked={false}
            onChange={() => {
              setNotice('');
              setError('');
              setSelected('');
              setRoute('home');
              history.replaceState({ route: 'home' }, '');
              window.scrollTo(0, 0);
              setShowcase(true);
            }}
          />
        </section>
        <SectionTitle>Dữ liệu trên thiết bị</SectionTitle>
        <section className="panel menu-panel">
          <MenuRow icon={ShieldCheck} title="Sao lưu và khôi phục" onClick={() => go('backup')} />
          <MenuRow
            icon={Download}
            title="Xuất CSV"
            description="CSV không thay thế backup JSON"
            onClick={() =>
              void run(
                async () =>
                  download(
                    exportCSV(await db.snapshot()),
                    'giao-dich-' + today + '.csv',
                    'text/csv;charset=utf-8',
                  ),
                'Đã tạo CSV. CSV không thay thế backup JSON.',
              )
            }
          />
          <div className="row">
            <span>Phiên bản</span>
            <strong>{releaseVersion.name}</strong>
          </div>
          <MenuRow title="Xóa toàn bộ dữ liệu" onClick={() => open({ kind: 'reset' })} />
        </section>
        <p className="hint">
          Không tài khoản, không đồng bộ ngân hàng. Dữ liệu chỉ nằm trên thiết bị.
        </p>
      </>
    );
  let modal: ReactNode,
    title = '';
  if (overlay) {
    if (overlay.kind === 'tx') {
      title = overlay.intent.edit
        ? 'Sửa giao dịch'
        : overlay.intent.refund
          ? 'Ghi hoàn tiền'
          : overlay.intent.obligationId
            ? 'Ghi thanh toán'
            : 'Giao dịch mới';
      modal = (
        <TransactionForm
          s={s}
          commands={commands}
          intent={overlay.intent}
          onSaved={saved}
          onDirty={setDirty}
        />
      );
    } else if (overlay.kind === 'entity') {
      const entityLabel = {
        wallets: 'ví',
        categories: 'danh mục',
        periods: 'ngân sách',
        categoryCaps: 'giới hạn danh mục',
        obligations: 'khoản cố định',
        reserves: 'mục tiêu tiết kiệm',
        templates: 'khoản định kỳ',
        wishlist: 'món đang cân nhắc',
      }[overlay.intent.store];
      title = (overlay.intent.id ? 'Sửa ' : 'Thêm ') + entityLabel;
      modal = (
        <EntityForm
          s={s}
          p={p}
          commands={commands}
          intent={overlay.intent}
          onSaved={saved}
          onDirty={(dirty = true) => setDirty(dirty)}
        />
      );
    } else if (overlay.kind === 'detail') {
      title = 'Chi tiết giao dịch';
      const t = s.transactions.find((t) => t.id === overlay.id);
      modal = t ? (
        <TransactionDetail
          s={s}
          t={t}
          onEdit={() => open({ kind: 'tx', intent: { edit: t } })}
          onRefund={() => open({ kind: 'tx', intent: { refund: t } })}
          onDelete={() => open({ kind: 'deleteTx', id: t.id })}
        />
      ) : (
        <p>Giao dịch đã thay đổi. Hãy đóng và tải lại.</p>
      );
    } else if (overlay.kind === 'deleteTx') {
      title = 'Xóa giao dịch?';
      const t = s.transactions.find((t) => t.id === overlay.id);
      modal = t ? (
        <DeleteTransactionConfirm
          s={s}
          t={t}
          commands={commands}
          onCancel={() => open({ kind: 'detail', id: t.id })}
          onDeleted={saved}
        />
      ) : (
        <p>Giao dịch đã thay đổi. Hãy đóng và tải lại.</p>
      );
    } else if (overlay.kind === 'deleteEntity') {
      title = 'Xác nhận xóa?';
      modal = (
        <DeleteEntityConfirm
          s={s}
          store={overlay.store}
          id={overlay.id}
          commands={commands}
          onCancel={close}
          onDeleted={() => {
            if (overlay.popAfter) {
              dirtyRef.current = false;
              setOverlay(undefined);
              setDirty(false);
              setNotice('Đã xóa trên thiết bị.');
              bypassPopRef.current = true;
              history.go(-2);
            } else saved();
          }}
        />
      );
    } else if (overlay.kind === 'waive') {
      title = 'Miễn nghĩa vụ';
      modal = (
        <WaiveObligationForm obligation={overlay.obligation} commands={commands} onSaved={saved} />
      );
    } else if (overlay.kind === 'wishReview') {
      title = 'Xem xét lại';
      const w = s.wishlist.find((x) => x.id === overlay.wish.id) ?? overlay.wish;
      modal = (
        <WishlistReviewSheet
          wish={w}
          totals={current ? overview(s, current, today) : undefined}
          period={current}
          nowMs={nowMs}
          onBuy={() => open({ kind: 'tx', intent: { wishId: w.id } })}
          onDismiss={() => {
            void run(() => commands.saveEntity('wishlist', { ...w, status: 'dismissed' }));
            close();
          }}
          onEdit={() => add('wishlist', w.id)}
        />
      );
    } else if (overlay.kind === 'filter') {
      title = 'Bộ lọc giao dịch';
      modal = (
        <FilterSheet
          s={s}
          filter={filter}
          onApply={(next) => {
            setFilter(next);
            setLimit(100);
            dirtyRef.current = false;
            setDirty(false);
            if (modalRef.current) {
              bypassPopRef.current = true;
              history.back();
            } else setOverlay(undefined);
          }}
          onClear={() => {
            setFilter(emptyFilter);
            setLimit(100);
            dirtyRef.current = false;
            setDirty(false);
            if (modalRef.current) {
              bypassPopRef.current = true;
              history.back();
            } else setOverlay(undefined);
          }}
        />
      );
    } else if (overlay.kind === 'reconcile') {
      title = 'Cập nhật số dư';
      const w = s.wallets.find((w) => w.id === overlay.id)!;
      modal = <ReconcileForm s={s} wallet={w} commands={commands} onSaved={saved} />;
    } else if (overlay.kind === 'restore' || overlay.kind === 'reset') {
      title = overlay.kind === 'reset' ? 'Xóa toàn bộ dữ liệu?' : 'Khôi phục dữ liệu';
      modal = <RestoreForm commands={commands} reset={overlay.kind === 'reset'} onSaved={saved} />;
    } else {
      title = 'Tiền có thể tiêu';
      modal = (
        <FormulaBreakdown
          period={p}
          totals={totals}
          isCurrent={p.id === current?.id}
          onClose={close}
        />
      );
    }
  }
  return (
    <>
      <main className="app-shell">
        <PageHeader
          title={heading[route]}
          onBack={
            !['home', 'history', 'plan', 'wallets'].includes(route)
              ? () => history.back()
              : undefined
          }
          action={
            <>
              <button
                type="button"
                className="icon-button"
                aria-label={visibilityLabel}
                title={visibilityLabel}
                onClick={toggleAmountPrivacy}
              >
                {hidden ? <EyeOff size={21} /> : <Eye size={21} />}
              </button>
              {['home', 'wallets'].includes(route) ? (
                <button className="icon-button" aria-label="Cài đặt" onClick={() => go('settings')}>
                  <SlidersHorizontal size={21} />
                </button>
              ) : undefined}
            </>
          }
        />
        {!online && (
          <p className="offline" role="status">
            <WifiOff size={16} />
            Đang ngoại tuyến · vẫn lưu trên thiết bị
          </p>
        )}
        {versionBlocked && (
          <p role="alert" className="error">
            Phiên bản dữ liệu đã thay đổi ở tab khác. Đóng tab cũ và tải lại để tiếp tục.
          </p>
        )}
        {!isNative && update && (
          <p className="notice">
            Có bản cập nhật. Bản nháp được giữ lại.
            <button
              className="text-button"
              onClick={() => {
                if (dirty && !confirm('Lưu bản nháp và cập nhật ứng dụng?')) return;
                update.waiting?.postMessage({ type: 'ACTIVATE' });
                navigator.serviceWorker.addEventListener(
                  'controllerchange',
                  () => location.reload(),
                  { once: true },
                );
              }}
            >
              Cập nhật khi sẵn sàng
            </button>
          </p>
        )}
        {notice && (
          <div className="success" role="status" aria-atomic="true">
            <Check size={16} />
            {notice}
            <button aria-label="Ẩn thông báo" onClick={() => setNotice('')}>
              ×
            </button>
          </div>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
            {error.includes('bản nháp') && (
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  void flushDrafts()
                    .then(() => setError(''))
                    .catch((err) => setError(errorMessage(err)))
                }
              >
                Thử lưu lại bản nháp
              </button>
            )}
            <button className="text-button" onClick={() => setError('')}>
              Đóng thông báo
            </button>
          </div>
        )}
        {body}
      </main>
      {['home', 'history', 'plan', 'wallets'].includes(route) && (
        <BottomNavigation>
          {(
            [
              { id: 'home', label: 'Tổng quan', Icon: Home },
              { id: 'history', label: 'Giao dịch', Icon: List },
              { id: 'add', label: 'Thêm', Icon: Plus },
              { id: 'plan', label: 'Kế hoạch', Icon: CalendarDays },
              { id: 'wallets', label: 'Ví', Icon: WalletIcon },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              className={(id === 'add' ? 'add-nav ' : '') + (route === id ? 'active' : '')}
              aria-current={route === id ? 'page' : undefined}
              onClick={() => (id === 'add' ? open({ kind: 'tx', intent: {} }) : go(id))}
            >
              <span>
                <Icon size={22} />
              </span>
              <span>{label}</span>
            </button>
          ))}
        </BottomNavigation>
      )}
      {overlay && (
        <Modal key={JSON.stringify(overlay)} title={title} onClose={close}>
          {modal}
        </Modal>
      )}
    </>
  );
}
