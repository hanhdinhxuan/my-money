import { DeviceDateError } from '../application/device-date';
import { Amount } from '../components/Amount';
import { MoneyInput } from '../components/MoneyInput';
import {
  transactionExpectation,
  transactionBudgetWarnings,
} from '../application/transaction-expectation';
import { FormError } from '../components/FormError';
import { ModalFooter, useModalBusy, useModalControls } from '../components/Modal';
import { CategoryIcon } from '../components/CategoryIcon';
import { MenuRow } from '../components/UI';
import { readDraftObject, writeDraft, removeDraft, flushDrafts } from '../infrastructure/drafts';
import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  type InputHTMLAttributes,
} from 'react';
import { Landmark, Banknote, Smartphone, Wallet as WalletIcon, ChevronLeft } from 'lucide-react';
import {
  type Snapshot,
  type Transaction,
  type Wallet,
  MoneyError,
  setting,
  sum,
  transactionSchema,
} from '../domain/model';
import {
  balances,
  projectTransactionBalances,
  walletsWithoutBalance,
  obligationPaid,
  reserveFulfilled,
} from '../domain/finance';
import { type Commands } from '../application/commands';
import { money, errorMessage, dayLabel, normalize } from '../shared/format';

export type TransactionIntent = {
  edit?: Transaction;
  refund?: Transaction;
  wishId?: string;
  type?: 'expense' | 'income' | 'transfer';
  walletId?: string;
  obligationId?: string;
  reserveId?: string;
};
type SubView = 'main' | 'category' | 'wallet' | 'toWallet' | 'options' | 'overbudget';

const kindIcons = { bank: Landmark, cash: Banknote, ewallet: Smartphone, other: WalletIcon };
const typeLabels: Record<string, string> = {
  expense: 'Chi tiêu',
  income: 'Thu nhập',
  transfer: 'Chuyển ví',
  refund: 'Hoàn tiền',
  adjustment: 'Điều chỉnh',
};
const budgetLabels: Record<string, string> = { flexible: 'Linh hoạt', fixed: 'Cố định' };
const necessityLabels: Record<string, string> = {
  essential: 'Cần thiết',
  discretionary: 'Không thiết yếu',
  unknown: 'Chưa phân loại',
};

export function TransactionForm({
  s,
  commands,
  intent,
  onSaved,
  onDirty,
}: {
  s: Snapshot;
  commands: Commands;
  intent: TransactionIntent;
  onSaved: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const formId = useId(),
    validationId = formId + '-amount-validation';
  const modal = useModalControls();
  const old = intent.edit,
    original = intent.refund;
  const bill = s.obligations.find((o) => o.id === intent.obligationId);
  const reserve = s.reserves.find((r) => r.id === intent.reserveId);
  const wish = s.wishlist.find((w) => w.id === intent.wishId);
  const draftKey = old
    ? 'edit:' + old.id
    : original
      ? 'refund:' + original.id
      : wish
        ? 'wish:' + wish.id
        : bill
          ? 'bill:' + bill.id
          : reserve
            ? 'reserve:' + reserve.id
            : intent.type
              ? 'new:' + intent.type + ':' + (intent.walletId ?? 'default')
              : 'transaction';
  const firstCategory = (type: string) =>
    s.categories
      .filter((c) => c.type === type && !c.archivedAt)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'))[0];

  const initial = () => {
    let saved: Record<string, string> = {};
    try {
      saved = readDraftObject('money-draft:' + draftKey);
    } catch {
      /* Invalid draft is not ledger data. */
    }
    const base: Record<string, string> = {
      type: old?.type ?? (original ? 'refund' : reserve ? 'transfer' : (intent.type ?? 'expense')),
      amount: String(
        old?.amount ??
          wish?.estimatedAmount ??
          (bill
            ? Math.max(0, bill.plannedAmount - obligationPaid(s, bill.id))
            : reserve
              ? Math.max(0, reserve.plannedAmount - reserveFulfilled(s, reserve.id))
              : ''),
      ),
      walletId:
        old?.walletId ??
        intent.walletId ??
        (reserve ? s.wallets.find((w) => !w.archivedAt && !w.protected)?.id : undefined) ??
        String(setting(s, 'defaultWallet') ?? s.wallets.find((w) => !w.archivedAt)?.id ?? ''),
      categoryId:
        old && 'categoryId' in old
          ? old.categoryId
          : String(setting(s, 'defaultCategory') ?? firstCategory('expense')?.id ?? ''),
      toWalletId:
        old?.type === 'transfer'
          ? old.toWalletId
          : (s.wallets.find(
              (w) =>
                !w.archivedAt &&
                (reserve ? w.protected : w.id !== (intent.walletId ?? setting(s, 'defaultWallet'))),
            )?.id ?? ''),
      date: old?.date ?? commands.today(),
      note: old?.note ?? wish?.name ?? bill?.name ?? reserve?.name ?? '',
      budgetClass: old && 'budgetClass' in old ? old.budgetClass : 'flexible',
      necessity: old && 'necessity' in old ? old.necessity : 'unknown',
      obligationId: old?.type === 'expense' ? (old.obligationId ?? '') : (bill?.id ?? ''),
      reserveId: old?.type === 'transfer' ? (old.reserveId ?? '') : (reserve?.id ?? ''),
      adjustmentSign: old?.type === 'adjustment' ? String(old.adjustmentSign) : '1',
      operationId: crypto.randomUUID(),
      baseRevision: old ? String(old.revision) : '',
      ...saved,
    };
    if (old && 'subcategoryId' in old && old.subcategoryId) base.subcategoryId = old.subcategoryId;
    else if (original?.type === 'expense' && original.subcategoryId)
      base.subcategoryId = original.subcategoryId;
    if (!s.wallets.some((w) => w.id === base.walletId && !w.archivedAt) && !old)
      base.walletId = s.wallets.find((w) => !w.archivedAt)?.id ?? '';
    if (
      !old &&
      !s.categories.some(
        (c) =>
          c.id === base.categoryId &&
          !c.archivedAt &&
          c.type === (base.type === 'income' ? 'income' : 'expense'),
      )
    )
      base.categoryId = firstCategory(base.type === 'income' ? 'income' : 'expense')?.id ?? '';
    if (wish) {
      base.type = 'expense';
      if (
        !s.categories.some((c) => c.id === base.categoryId && c.type === 'expense' && !c.archivedAt)
      )
        base.categoryId = firstCategory('expense')?.id ?? '';
    }
    const chosen = s.categories.find((c) => c.id === base.categoryId);
    if (!old && !saved.budgetClass)
      base.budgetClass = chosen?.defaultBudgetClass ?? base.budgetClass;
    if (!old && !saved.necessity) base.necessity = chosen?.defaultNecessity ?? base.necessity;
    if (
      !old &&
      (!s.wallets.some((w) => w.id === base.toWalletId && !w.archivedAt) ||
        base.toWalletId === base.walletId)
    )
      base.toWalletId =
        s.wallets.find((w) => !w.archivedAt && w.id !== base.walletId && (!reserve || w.protected))
          ?.id ?? '';
    if (bill && !old) base.budgetClass = 'fixed';
    return base;
  };

  const [v, setV] = useState<Record<string, string>>(initial);
  const [view, setView] = useState<SubView>('main');
  const [catSearch, setCatSearch] = useState('');
  const [showAllChildren, setShowAllChildren] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = noteRef.current;
    if (field) {
      field.style.height = 'auto';
      field.style.height = Math.min(180, Math.max(76, field.scrollHeight)) + 'px';
    }
  }, [v.note, v.type, view]);
  const [error, setError] = useState('');
  // Which phase failed decides what the notice may truthfully claim (not saved vs. outcome unknown; draft on device vs. only in memory).
  const [errorKind, setErrorKind] = useState<'definite' | 'storage' | 'draft' | 'unknown'>(
    'definite',
  );
  const [pending, setPending] = useState(false),
    [committed, setCommitted] = useState(false);
  const committedRef = useRef(false);
  const [overbudgetInfo, setOverbudgetInfo] = useState<
    ReturnType<typeof transactionBudgetWarnings>
  >([]);
  useModalBusy(pending);
  const busy = useRef(false),
    op = useRef(v.operationId ?? crypto.randomUUID());

  useEffect(() => {
    if (!modal) return;
    if (view === 'main')
      modal.setPresentation(
        v.type === 'transfer' && !old ? { title: 'Chuyển tiền', back: false } : undefined,
      );
    else if (view === 'category')
      modal.setPresentation({ title: 'Chọn danh mục', back: true, onBack: () => setView('main') });
    else if (view === 'wallet' || view === 'toWallet')
      modal.setPresentation({
        title: view === 'toWallet' ? 'Chọn ví nhận' : 'Chọn ví',
        back: true,
        onBack: () => setView('main'),
      });
    else if (view === 'options')
      modal.setPresentation({
        title: 'Thông tin bổ sung',
        back: true,
        onBack: () => setView('main'),
      });
    else if (view === 'overbudget')
      modal.setPresentation({
        title: 'Vượt ngân sách kỳ',
        back: true,
        onBack: () => setView('main'),
      });
    return () => modal.setPresentation(undefined);
  }, [modal, view, v.type, old]);

  const update = (key: string, value: string) => {
    if (busy.current || committedRef.current) return;
    const next = { ...v, [key]: value };
    writeDraft('money-draft:' + draftKey, JSON.stringify(next));
    setV(next);
    onDirty(true);
  };
  useEffect(() => {
    writeDraft('money-draft:' + draftKey, JSON.stringify(v));
  }, [v, draftKey]);

  const chooseCategory = (id: string, childId?: string) => {
    if (busy.current || committedRef.current) return;
    const category = s.categories.find((c) => c.id === id);
    if (!category) return;
    setShowAllChildren(false);
    const next = {
      ...v,
      categoryId: id,
      subcategoryId: childId ?? (v.categoryId === id ? (v.subcategoryId ?? '') : ''),
      budgetClass: bill ? 'fixed' : category.defaultBudgetClass,
      necessity: category.defaultNecessity,
    };
    writeDraft('money-draft:' + draftKey, JSON.stringify(next));
    setV(next);
    onDirty(true);
  };
  const categories = useMemo(
    () =>
      s.categories
        .filter(
          (c) =>
            (!c.archivedAt || (old && 'categoryId' in old && c.id === old.categoryId)) &&
            c.type === (v.type === 'income' ? 'income' : 'expense'),
        )
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi')),
    [s.categories, v.type, old],
  );
  const quickCategories = useMemo(() => {
    const latest = new Map<string, string>();
    for (const t of s.transactions) {
      if (t.type !== v.type || !('categoryId' in t)) continue;
      if (t.updatedAt > (latest.get(t.categoryId) ?? '')) latest.set(t.categoryId, t.updatedAt);
    }
    const recent = [...categories]
      .sort(
        (a, b) =>
          (latest.get(b.id) ?? '').localeCompare(latest.get(a.id) ?? '') ||
          a.sortOrder - b.sortOrder ||
          a.name.localeCompare(b.name, 'vi'),
      )
      .slice(0, 8);
    const selected = categories.find((c) => c.id === v.categoryId);
    if (selected && !recent.some((c) => c.id === selected.id)) {
      if (recent.length === 8) recent.pop();
      recent.push(selected);
    }
    return recent;
  }, [categories, s.transactions, v.type, v.categoryId]);
  const wallets = s.wallets.filter(
    (w) =>
      !w.archivedAt ||
      old?.walletId === w.id ||
      (old?.type === 'transfer' && old.toWalletId === w.id),
  );
  const walletBalances = useMemo(() => balances(s), [s]);
  const unsetWallets = useMemo(() => walletsWithoutBalance(s), [s]);

  const switchType = (type: string) => {
    if (busy.current || committedRef.current) return;
    const category = firstCategory(type === 'income' ? 'income' : 'expense');
    const next = {
      ...v,
      type,
      subcategoryId: '',
      categoryId: category?.id ?? '',
      budgetClass: category?.defaultBudgetClass ?? 'flexible',
      necessity: category?.defaultNecessity ?? 'unknown',
      obligationId: '',
      reserveId: '',
    };
    writeDraft('money-draft:' + draftKey, JSON.stringify(next));
    setV(next);
    onDirty(true);
  };
  const [purchaseConfirmed, setPurchaseConfirmed] = useState(false);
  const amount = Number(v.amount);
  const amountValid =
    /^\d+$/.test(v.amount) && Number.isSafeInteger(amount) && amount > 0 && amount <= 1e12;
  const valid =
    amountValid &&
    Boolean(v.walletId) &&
    Boolean(v.date) &&
    v.date <= commands.today() &&
    (!['expense', 'income'].includes(v.type) || categories.some((c) => c.id === v.categoryId)) &&
    (v.type !== 'transfer' || (Boolean(v.toWalletId) && v.toWalletId !== v.walletId)) &&
    (!wish || purchaseConfirmed);
  const validationMessage = !amountValid
    ? 'Nhập số tiền nguyên từ 1 đến 1.000.000.000.000 ₫.'
    : !v.walletId
      ? 'Chọn ví để ghi giao dịch.'
      : ['expense', 'income'].includes(v.type) && !categories.some((c) => c.id === v.categoryId)
        ? 'Chọn danh mục đang dùng để ghi giao dịch.'
        : !v.date
          ? 'Chọn ngày giao dịch.'
          : v.date > commands.today()
            ? 'Ngày giao dịch không được ở tương lai.'
            : wish && !purchaseConfirmed
              ? 'Chỉ ghi chi sau khi bạn xác nhận đã thực sự mua.'
              : 'Chọn ví nhận khác ví nguồn.';
  const editProjection = useMemo(() => {
    if (!old || !amountValid) return undefined;
    const candidate = transactionSchema.safeParse({
      ...old,
      amount,
      walletId: v.walletId,
      date: v.date,
      ...(old.type === 'transfer' ? { toWalletId: v.toWalletId } : {}),
      ...(old.type === 'adjustment' ? { adjustmentSign: Number(v.adjustmentSign) } : {}),
    });
    if (!candidate.success) return undefined;
    try {
      return projectTransactionBalances(s, candidate.data, old.id);
    } catch {
      return undefined;
    }
  }, [s, old, amount, amountValid, v.walletId, v.toWalletId, v.date, v.adjustmentSign]);
  const field = (
    name: string,
    label: string,
    props: InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label>
      {label}
      <input
        name={name}
        value={v[name] ?? ''}
        onChange={(e) => update(name, e.target.value)}
        {...props}
      />
    </label>
  );

  const finishDraft = async () => {
    removeDraft('money-draft:' + draftKey);
    await flushDrafts();
    onDirty(false);
    onSaved();
  };
  const commit = async (allowOverbudget = false) => {
    if (busy.current || (!committedRef.current && !valid)) return;
    busy.current = true;
    setPending(true);
    setError('');
    let phase: 'prepare' | 'draft' | 'save' = 'prepare';
    try {
      if (committedRef.current) {
        await finishDraft();
        return;
      }
      const input: Record<string, unknown> = {
        type: v.type,
        amount,
        walletId: v.walletId,
        date: v.date,
        note: v.note,
      };
      if (v.type === 'expense' || v.type === 'income') {
        input.categoryId = v.categoryId;
        if (v.subcategoryId) input.subcategoryId = v.subcategoryId;
      }
      if (v.type === 'expense') {
        input.budgetClass = v.budgetClass;
        input.necessity = v.necessity;
        if (v.obligationId) input.obligationId = v.obligationId;
        if (wish || (old?.type === 'expense' && old.wishlistId))
          input.wishlistId = wish?.id ?? (old?.type === 'expense' ? old.wishlistId : undefined);
      }
      if (v.type === 'transfer') {
        input.toWalletId = v.toWalletId;
        if (v.reserveId) input.reserveId = v.reserveId;
      }
      if (v.type === 'refund') {
        const source =
          original ??
          s.transactions.find((t) => t.id === (old?.type === 'refund' ? old.refundOf : ''));
        if (!source || source.type !== 'expense') throw new Error('No expense');
        input.refundOf = source.id;
        input.categoryId = source.categoryId;
        if (source.subcategoryId) input.subcategoryId = source.subcategoryId;
        input.budgetClass = source.budgetClass;
        input.necessity = source.necessity;
      }
      if (v.type === 'adjustment') input.adjustmentSign = Number(v.adjustmentSign);
      const now = commands.clock.now().toISOString();
      const candidate = transactionSchema.parse({
        ...input,
        id: old?.id ?? op.current,
        operationId: old?.operationId ?? op.current,
        createdAt: old?.createdAt ?? now,
        updatedAt: now,
        revision: (old?.revision ?? 0) + 1,
      });
      const hasReceipt = s.receipts.some((receipt) => receipt.id === op.current);
      if (!hasReceipt && !allowOverbudget) {
        const warnings = transactionBudgetWarnings(s, candidate, old);
        if (warnings.length) {
          setOverbudgetInfo(warnings);
          setView('overbudget');
          return;
        }
      }
      // A committed operation retry has no new financial effect. Commands still checks its exact fingerprint.
      if (!hasReceipt) {
        const projection = projectTransactionBalances(s, candidate, old?.id);
        // A wallet whose balance was never entered cannot meaningfully "go negative".
        const unset = walletsWithoutBalance({
          ...s,
          transactions: [...s.transactions.filter((t) => t.id !== old?.id), candidate],
        });
        const negative = projection.worsenedNegativeWallets.filter((w) => !unset.has(w.walletId));
        if (
          negative.length &&
          !window.confirm(
            'Giao dịch sẽ làm số dư ví âm. Bạn xác nhận đây là số tiền thực tế?\n' +
              negative
                .map(
                  (w) =>
                    `${s.wallets.find((wallet) => wallet.id === w.walletId)!.name}: ${money(w.before)} → ${money(w.after)}`,
                )
                .join('\n'),
          )
        )
          return;
      }
      const attempted = { ...v, operationId: op.current, saveAttempted: 'true' };
      writeDraft('money-draft:' + draftKey, JSON.stringify(attempted));
      setV(attempted);
      phase = 'draft';
      await flushDrafts();
      phase = 'save';
      await commands.saveTransaction(
        input,
        op.current,
        old ? { id: old.id, revision: Number(v.baseRevision || old.revision) } : undefined,
        hasReceipt ? undefined : transactionExpectation(s, candidate, old),
      );
      committedRef.current = true;
      setCommitted(true);
      onDirty(false);
      await finishDraft();
    } catch (err) {
      if (!committedRef.current) {
        const message = errorMessage(err);
        setErrorKind(
          phase === 'save' && err instanceof DeviceDateError
            ? 'unknown'
            : phase === 'save' &&
                err instanceof MoneyError &&
                message === 'Operation ID đã dùng cho thao tác khác'
              ? 'unknown'
              : phase === 'draft'
                ? 'draft'
                : phase !== 'save' || (err instanceof MoneyError && err.code !== 'storage')
                  ? 'definite'
                  : err instanceof MoneyError || message.startsWith('Không thể lưu hoặc mở')
                    ? 'storage'
                    : 'unknown',
        );
      }
      setError(
        committedRef.current
          ? 'Đã lưu giao dịch. Chưa thể dọn bản nháp. Thử hoàn tất; không ghi thêm giao dịch.'
          : errorMessage(err),
      );
      setView('main');
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const draftActions = (
    <details className="draft-actions">
      <summary>Quản lý bản nháp</summary>
      <button
        type="button"
        className="text-button wide"
        disabled={pending || committed}
        onClick={async () => {
          if (busy.current || committedRef.current) return;
          if (!confirm('Bỏ bản nháp này và tải lại dữ liệu đã lưu?')) return;
          removeDraft('money-draft:' + draftKey);
          try {
            await flushDrafts();
            onDirty(false);
            location.reload();
          } catch (err) {
            setError(errorMessage(err));
          }
        }}
      >
        Bỏ bản nháp và tải lại
      </button>
    </details>
  );

  const subHead = (heading: string) =>
    modal ? null : (
      <div className="subview-head">
        <button
          type="button"
          className="icon-button"
          aria-label="Quay lại"
          onClick={() => setView('main')}
        >
          <ChevronLeft size={20} />
        </button>
        <h3>{heading}</h3>
      </div>
    );

  if (view === 'category') {
    const query = normalize(catSearch);
    const filtered = categories.filter(
      (c) =>
        !query ||
        normalize(c.name).includes(query) ||
        c.subcategories?.some((x) => !x.archivedAt && normalize(x.name).includes(query)),
    );
    return (
      <div className="transaction-form">
        {subHead('Chọn danh mục')}
        <label>
          Tìm danh mục
          <input
            data-initial-focus
            placeholder="Tìm kiếm…"
            value={catSearch}
            onChange={(e) => setCatSearch(e.target.value)}
          />
        </label>
        {!query && quickCategories.length > 0 && (
          <section className="picker-group">
            <h2>Thường dùng</h2>
            <div className="category-grid">
              {quickCategories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={v.categoryId === c.id ? 'selected' : ''}
                  aria-pressed={v.categoryId === c.id}
                  onClick={() => {
                    chooseCategory(c.id);
                    setView('main');
                  }}
                >
                  <CategoryIcon name={c.name} />
                  <span>{c.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        <section className="panel menu-panel">
          {filtered.length ? (
            filtered.map((c) => (
              <div key={c.id}>
                <MenuRow
                  leading={<CategoryIcon name={c.name} />}
                  title={c.name}
                  description={c.id === v.categoryId ? 'Đang chọn' : undefined}
                  onClick={() => {
                    chooseCategory(c.id);
                    setView('main');
                  }}
                />
                {query &&
                  c.subcategories
                    ?.filter((child) => !child.archivedAt && normalize(child.name).includes(query))
                    .map((child) => (
                      <button
                        key={child.id}
                        type="button"
                        className="text-button child-search-result"
                        onClick={() => {
                          chooseCategory(c.id, child.id);
                          setView('main');
                        }}
                      >
                        {c.name} › {child.name}
                      </button>
                    ))}
              </div>
            ))
          ) : (
            <p className="hint">Không tìm thấy danh mục phù hợp.</p>
          )}
        </section>
        <ModalFooter>
          <button type="button" className="primary" onClick={() => setView('main')}>
            Xong
          </button>
        </ModalFooter>
      </div>
    );
  }

  if (view === 'wallet' || view === 'toWallet') {
    const target = view === 'toWallet' ? 'toWalletId' : 'walletId';
    const list = view === 'toWallet' ? wallets.filter((w) => w.id !== v.walletId) : wallets;
    return (
      <div className="transaction-form">
        {subHead(view === 'toWallet' ? 'Chọn ví nhận' : 'Chọn ví')}
        <section className="panel menu-panel">
          {list.map((w: Wallet) => (
            <MenuRow
              key={w.id}
              icon={kindIcons[w.kind]}
              title={w.name}
              description={
                (v[target] === w.id ? 'Đang chọn' : w.protected ? 'Ví để dành' : 'Ví chi tiêu') +
                (w.archivedAt ? ' · Đã lưu trữ' : '')
              }
              value={
                unsetWallets.has(w.id) ? 'Chưa nhập số dư' : money(walletBalances.get(w.id) ?? 0)
              }
              onClick={() => {
                update(target, w.id);
                setView('main');
              }}
            />
          ))}
        </section>
        <ModalFooter>
          <button type="button" className="primary" onClick={() => setView('main')}>
            Xong
          </button>
        </ModalFooter>
      </div>
    );
  }

  if (view === 'options') {
    return (
      <div className="transaction-form">
        {subHead('Thông tin bổ sung')}
        {field('date', 'Ngày', { type: 'date', required: true, max: commands.today() })}
        <p className="hint">Ngày thực tế không được sau hôm nay ({dayLabel(commands.today())}).</p>
        {v.type === 'expense' && (
          <>
            <label>
              Loại chi
              <select
                disabled={Boolean(bill)}
                value={v.budgetClass}
                onChange={(e) => update('budgetClass', e.target.value)}
              >
                <option value="flexible">Linh hoạt</option>
                <option value="fixed">Cố định</option>
              </select>
            </label>
            <label>
              Mức cần thiết
              <select value={v.necessity} onChange={(e) => update('necessity', e.target.value)}>
                <option value="essential">Cần thiết</option>
                <option value="discretionary">Không thiết yếu</option>
                <option value="unknown">Chưa phân loại</option>
              </select>
            </label>
            {v.budgetClass === 'fixed' && (
              <label>
                Nghĩa vụ liên quan
                <select
                  disabled={Boolean(bill)}
                  value={v.obligationId}
                  onChange={(e) => update('obligationId', e.target.value)}
                >
                  <option value="">Không liên kết</option>
                  {s.obligations
                    .filter((o) => s.periods.find((p) => p.id === o.periodId)!.start <= v.date)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name} · {o.dueDate}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {v.budgetClass === 'fixed' && !v.obligationId && (
              <p className="notice">Chi cố định chưa liên kết sẽ không giảm nghĩa vụ đang chờ.</p>
            )}
          </>
        )}
        {draftActions}
        <ModalFooter>
          <button type="button" className="primary" onClick={() => setView('main')}>
            Áp dụng
          </button>
        </ModalFooter>
      </div>
    );
  }

  if (view === 'overbudget' && overbudgetInfo.length) {
    return (
      <div className="transaction-form">
        {subHead('Vượt ngân sách kỳ')}
        <section className="panel notice">
          <strong>Chi tiêu sẽ vượt ngân sách kỳ</strong>
          {overbudgetInfo.map((info) => (
            <p key={info.id}>
              Kỳ bắt đầu {dayLabel(info.start)}: sau giao dịch này, chi tiêu tính vào ngân sách đạt{' '}
              {money(info.next)} so với giới hạn {money(info.limit)}. Bạn vẫn có thể ghi nhận chi
              tiêu thực tế.
            </p>
          ))}
        </section>
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={() => setView('main')}
        >
          Quay lại sửa
        </button>
        <ModalFooter>
          <button
            type="button"
            className="primary"
            disabled={pending}
            onClick={() => void commit(true)}
          >
            {pending ? 'Đang lưu…' : 'Xác nhận ghi thực tế'}
          </button>
        </ModalFooter>
      </div>
    );
  }

  const quickMode =
    !old && !original && !bill && !reserve && (v.type === 'expense' || v.type === 'income');
  const saveText = old
    ? 'Lưu thay đổi'
    : original
      ? 'Lưu hoàn tiền'
      : bill
        ? 'Xác nhận đã trả'
        : v.type === 'income'
          ? 'Lưu thu nhập'
          : v.type === 'transfer'
            ? 'Lưu chuyển tiền'
            : amountValid
              ? 'Lưu · ' + money(amount)
              : 'Lưu chi tiêu';
  const selectedWallet = s.wallets.find((w) => w.id === v.walletId);
  const selectedCategory = s.categories.find((c) => c.id === v.categoryId);
  const children = (selectedCategory?.subcategories ?? [])
    .filter((c) => !c.archivedAt || (old && 'subcategoryId' in old && old.subcategoryId === c.id))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'));
  const visibleChildren = showAllChildren
    ? children
    : children.filter((c, i) => i < 8 || c.id === v.subcategoryId);
  const alreadyRefunded = original
    ? sum(
        s.transactions
          .filter((t) => t.type === 'refund' && t.refundOf === original.id)
          .map((t) => t.amount),
      )
    : 0;
  const billRemaining = bill ? Math.max(0, bill.plannedAmount - obligationPaid(s, bill.id)) : 0;
  const editChanges = editProjection
    ? [...editProjection.after].filter(([id, value]) => editProjection.before.get(id) !== value)
    : [];

  return (
    <form
      id={formId}
      aria-busy={pending}
      className="transaction-form"
      onSubmit={(e) => {
        e.preventDefault();
        void commit(false);
      }}
    >
      <fieldset disabled={pending || committed} className="transaction-inputs">
        {wish && (
          <label className="check purchase-ack">
            <input
              type="checkbox"
              checked={purchaseConfirmed}
              onChange={(e) => setPurchaseConfirmed(e.target.checked)}
              disabled={pending || committed}
            />
            Tôi xác nhận đã thực sự mua món này
          </label>
        )}
        {bill && (
          <section className="panel">
            <div className="row">
              <div>
                <strong>{bill.name}</strong>
                <p className="hint">{billRemaining === 0 ? 'Đã thanh toán' : 'Chưa trả'}</p>
              </div>
              <strong>{money(billRemaining)}</strong>
            </div>
            <p className="hint">Khoản dự trù được giải phóng theo số đã trả, không trừ hai lần.</p>
          </section>
        )}
        {reserve && (
          <p className="notice">
            Đóng góp {reserve.name} · chuyển từ ví chi tiêu sang ví để dành, không phải chi tiêu.
          </p>
        )}
        {original && (
          <section className="panel">
            <div className="row">
              <div>
                <strong>Khoản chi gốc</strong>
                <p className="hint">
                  {'categoryId' in original
                    ? s.categories.find((c) => c.id === original.categoryId)?.name
                    : ''}
                </p>
              </div>
              <strong>{money(original.amount)}</strong>
            </div>
            <div className="row">
              <span>Đã hoàn</span>
              <strong>{money(alreadyRefunded)}</strong>
            </div>
            <div className="row">
              <span>Còn có thể hoàn</span>
              <strong>{money(Math.max(0, original.amount - alreadyRefunded))}</strong>
            </div>
            <p className="hint">
              Hoàn tiền giảm số thực chi trong kỳ nhận hoàn, không tính là thu nhập.
            </p>
          </section>
        )}

        {!old && !original && !bill && !reserve && !wish && (
          <div className="segmented" aria-label="Loại giao dịch">
            {(['expense', 'income', 'transfer'] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={v.type === t}
                onClick={() => switchType(t)}
              >
                {typeLabels[t]}
              </button>
            ))}
          </div>
        )}

        <label className="amount-label">
          <span className={quickMode ? 'sr-only' : undefined}>Số tiền (đ)</span>
          <span className={quickMode ? 'amount-entry' : undefined}>
            <MoneyInput
              style={
                quickMode
                  ? {
                      width:
                        Math.max(
                          1,
                          v.amount.length + Math.floor(Math.max(0, v.amount.length - 1) / 3) * 0.45,
                        ) + 'ch',
                    }
                  : undefined
              }
              autoFocus
              className={
                quickMode
                  ? 'amount-input' + (v.amount.length > 11 ? ' amount-input-long' : '')
                  : undefined
              }
              aria-describedby={'amount-preview' + (v.amount && !valid ? ' ' + validationId : '')}
              aria-invalid={Boolean(v.amount) && !amountValid}
              name="amount"
              aria-label="Số tiền (đ)"
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              value={v.amount}
              onValueChange={(raw) => update('amount', raw)}
            />
            {quickMode && (
              <span className="amount-unit" aria-hidden="true">
                ₫
              </span>
            )}
          </span>
        </label>
        <p
          id="amount-preview"
          className={amountValid ? 'amount-preview sr-only' : 'amount-preview'}
          aria-live="polite"
        >
          {amountValid ? <Amount value={amount} /> : 'Nhập số tiền bằng đồng Việt Nam'}
        </p>
        {v.amount && !valid && (
          <p
            id={validationId}
            role="status"
            aria-live="polite"
            className={wish && !purchaseConfirmed ? 'hint' : 'field-error'}
          >
            {validationMessage}
          </p>
        )}

        {quickMode ? (
          <>
            <fieldset className="quick-categories">
              <legend className="sr-only">Danh mục</legend>
              {!categories.length && (
                <p className="hint">
                  Chưa có danh mục cho khoản này. Đóng bảng này và thêm danh mục trong Cài đặt trước
                  khi lưu.
                </p>
              )}
              <div className="category-grid">
                {quickCategories.map((c) => (
                  <button
                    type="button"
                    className={v.categoryId === c.id ? 'selected' : ''}
                    aria-pressed={v.categoryId === c.id}
                    key={c.id}
                    onClick={() => chooseCategory(c.id)}
                  >
                    <span>{c.name}</span>
                  </button>
                ))}
                {categories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCatSearch('');
                      setView('category');
                    }}
                  >
                    Tất cả
                  </button>
                )}
              </div>
              {selectedCategory && !quickCategories.some((c) => c.id === selectedCategory.id) && (
                <p className="hint">
                  Đang chọn: <strong>{selectedCategory.name}</strong>
                </p>
              )}
            </fieldset>
            {(v.type === 'expense' || v.type === 'income') && (
              <fieldset className="quick-subcategories">
                <legend>
                  Mục con <span className="hint">· không bắt buộc</span>
                </legend>
                <div className="category-grid">
                  <button
                    type="button"
                    className={!v.subcategoryId ? 'selected' : ''}
                    aria-pressed={!v.subcategoryId}
                    onClick={() => update('subcategoryId', '')}
                  >
                    Không chọn mục con
                  </button>
                  {visibleChildren.map((child) => (
                    <button
                      type="button"
                      key={child.id}
                      className={v.subcategoryId === child.id ? 'selected' : ''}
                      aria-pressed={v.subcategoryId === child.id}
                      onClick={() => update('subcategoryId', child.id)}
                    >
                      {child.name}
                      {child.archivedAt ? ' · Đã lưu trữ' : ''}
                    </button>
                  ))}
                  {children.length > 8 && !showAllChildren && (
                    <button type="button" onClick={() => setShowAllChildren(true)}>
                      Xem thêm mục con
                    </button>
                  )}
                </div>
              </fieldset>
            )}
            <div className="transaction-note">
              <label htmlFor={formId + '-note'}>Ghi chú (không bắt buộc)</label>
              <textarea
                id={formId + '-note'}
                ref={noteRef}
                name="note"
                rows={2}
                maxLength={2000}
                value={v.note ?? ''}
                placeholder="Bạn đã chi/thu khoản gì?"
                onChange={(e) => update('note', e.target.value)}
              />
            </div>
            <section className="transaction-menu" aria-label="Chi tiết giao dịch">
              <MenuRow
                title={v.type === 'income' ? 'Ví nhận' : 'Ví'}
                value={selectedWallet?.name ?? 'Chọn ví'}
                onClick={() => setView('wallet')}
              />
              <MenuRow
                title="Ngày"
                value={v.date === commands.today() ? 'Hôm nay' : dayLabel(v.date)}
                onClick={() => setView('options')}
              />
              <MenuRow
                title="Tùy chọn khác"
                description={
                  v.type === 'expense' && (v.budgetClass === 'fixed' || v.necessity !== 'essential')
                    ? budgetLabels[v.budgetClass] + ' · ' + necessityLabels[v.necessity]
                    : undefined
                }
                onClick={() => setView('options')}
              />
            </section>
          </>
        ) : (
          <>
            {(v.type === 'expense' || v.type === 'income') && (
              <label>
                Danh mục
                <select value={v.categoryId} onChange={(e) => chooseCategory(e.target.value)}>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="form-grid">
              <label>
                Ví {v.type === 'transfer' ? 'nguồn' : ''}
                <select value={v.walletId} onChange={(e) => update('walletId', e.target.value)}>
                  {wallets.map((w) => (
                    <option value={w.id} key={w.id}>
                      {w.name}
                      {w.archivedAt ? ' (đã lưu trữ)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              {v.type === 'transfer' ? (
                <label>
                  Ví nhận
                  <select
                    value={v.toWalletId}
                    onChange={(e) => update('toWalletId', e.target.value)}
                  >
                    <option value="">Chọn ví nhận</option>
                    {wallets
                      .filter((w) => w.id !== v.walletId)
                      .map((w) => (
                        <option value={w.id} key={w.id}>
                          {w.name}
                        </option>
                      ))}
                  </select>
                </label>
              ) : (
                field('date', 'Ngày', { type: 'date', required: true, max: commands.today() })
              )}
            </div>
            {v.type === 'transfer' && (
              <>
                {field('date', 'Ngày', { type: 'date', required: true, max: commands.today() })}
                <p className="hint">Chuyển nội bộ không làm thay đổi tổng tài sản hoặc tổng chi.</p>
              </>
            )}
            {(v.type === 'expense' || v.type === 'income') && (
              <fieldset className="quick-subcategories">
                <legend>
                  Mục con <span className="hint">· không bắt buộc</span>
                </legend>
                <div className="category-grid">
                  <button
                    type="button"
                    className={!v.subcategoryId ? 'selected' : ''}
                    aria-pressed={!v.subcategoryId}
                    onClick={() => update('subcategoryId', '')}
                  >
                    Không chọn mục con
                  </button>
                  {visibleChildren.map((child) => (
                    <button
                      type="button"
                      key={child.id}
                      className={v.subcategoryId === child.id ? 'selected' : ''}
                      aria-pressed={v.subcategoryId === child.id}
                      onClick={() => update('subcategoryId', child.id)}
                    >
                      {child.name}
                      {child.archivedAt ? ' · Đã lưu trữ' : ''}
                    </button>
                  ))}
                  {children.length > 8 && !showAllChildren && (
                    <button type="button" onClick={() => setShowAllChildren(true)}>
                      Xem thêm mục con
                    </button>
                  )}
                </div>
              </fieldset>
            )}
            <div className="transaction-note">
              <label htmlFor={formId + '-note'}>Ghi chú (không bắt buộc)</label>
              <textarea
                id={formId + '-note'}
                ref={noteRef}
                name="note"
                rows={2}
                maxLength={2000}
                value={v.note ?? ''}
                placeholder="Bạn đã chi/thu khoản gì?"
                onChange={(e) => update('note', e.target.value)}
              />
            </div>
            {(v.type === 'expense' || v.type === 'transfer') && (
              <details>
                <summary>Tính chất và liên kết kế hoạch</summary>
                {v.type === 'expense' ? (
                  <>
                    <label>
                      Loại chi
                      <select
                        disabled={Boolean(bill)}
                        value={v.budgetClass}
                        onChange={(e) => update('budgetClass', e.target.value)}
                      >
                        <option value="flexible">Linh hoạt</option>
                        <option value="fixed">Cố định</option>
                      </select>
                    </label>
                    <label>
                      Mức cần thiết
                      <select
                        value={v.necessity}
                        onChange={(e) => update('necessity', e.target.value)}
                      >
                        <option value="essential">Cần thiết</option>
                        <option value="discretionary">Không thiết yếu</option>
                        <option value="unknown">Chưa phân loại</option>
                      </select>
                    </label>
                    {v.budgetClass === 'fixed' && (
                      <label>
                        Nghĩa vụ liên quan
                        <select
                          disabled={Boolean(bill)}
                          value={v.obligationId}
                          onChange={(e) => update('obligationId', e.target.value)}
                        >
                          <option value="">Không liên kết</option>
                          {s.obligations
                            .filter(
                              (o) => s.periods.find((p) => p.id === o.periodId)!.start <= v.date,
                            )
                            .map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name} · {o.dueDate}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                    {v.budgetClass === 'fixed' && !v.obligationId && (
                      <p className="notice">
                        Chi cố định chưa liên kết sẽ không giảm nghĩa vụ đang chờ.
                      </p>
                    )}
                  </>
                ) : (
                  <label>
                    Khoản để dành
                    <select
                      disabled={Boolean(reserve)}
                      value={v.reserveId}
                      onChange={(e) => update('reserveId', e.target.value)}
                    >
                      <option value="">Không liên kết</option>
                      {s.reserves.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </details>
            )}
          </>
        )}
      </fieldset>
      {old && (
        <section className="panel edit-projection">
          <div className="row">
            <span>Số tiền cũ</span>
            <strong>{money(old.amount)}</strong>
          </div>
          {editProjection &&
            (editChanges.length ? (
              editChanges.map(([id, after]) => {
                const before = editProjection.before.get(id)!,
                  delta = after - before;
                return (
                  <div className="row" key={id}>
                    <span>
                      Số dư ví {s.wallets.find((w) => w.id === id)?.name}
                      <small className="hint">
                        {money(before)} → {money(after)}
                      </small>
                    </span>
                    <strong className={delta < 0 ? 'danger' : 'positive'}>
                      {delta > 0 ? '+' : ''}
                      {money(delta)}
                    </strong>
                  </div>
                );
              })
            ) : (
              <p className="hint">Không thay đổi số dư ví.</p>
            ))}
        </section>
      )}
      {error &&
        (committed ? (
          <FormError message={error} />
        ) : (
          <FormError
            title={
              errorKind === 'unknown' ? 'Chưa xác nhận được kết quả lưu' : 'Chưa lưu được giao dịch'
            }
            message={
              error +
              {
                definite: ' Bản nháp vẫn được giữ trên thiết bị.',
                storage: ' Bản nháp được giữ để thử lại cùng thao tác.',
                draft: ' Bản nháp chỉ còn trong phiên này; giữ ứng dụng mở rồi thử lại.',
                unknown:
                  ' Giao dịch có thể đã ghi; kiểm tra danh sách giao dịch trước khi tạo thao tác mới. Bản nháp được giữ; thử lại cùng thao tác không ghi trùng giao dịch.',
              }[errorKind]
            }
          />
        ))}
      {!quickMode && draftActions}
      <ModalFooter>
        <div className="sticky-save">
          <button
            form={formId}
            className="primary transaction-save"
            aria-label={
              old && !error && !committed && !pending ? 'Lưu thay đổi giao dịch' : undefined
            }
            disabled={(!valid && !committed) || pending}
          >
            {pending
              ? 'Đang lưu…'
              : committed
                ? 'Hoàn tất giao dịch đã ghi'
                : error && errorKind !== 'definite'
                  ? 'Thử lại lưu'
                  : saveText}
          </button>
        </div>
      </ModalFooter>
    </form>
  );
}
