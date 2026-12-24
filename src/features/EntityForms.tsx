import { SubcategoryManager } from './SubcategoryManager';
import { supplementCategoryCatalog, categoryPath } from '../domain/category-catalog';
import { Amount } from '../components/Amount';
import { AllocationRow } from '../components/AllocationRow';
import { MoneyInput } from '../components/MoneyInput';
import { replaceData } from '../application/replace-data';
import { FormError } from '../components/FormError';
import { ModalFooter, useModalBusy } from '../components/Modal';
import { readDraftObject, writeDraft, removeDraft, flushDrafts } from '../infrastructure/drafts';
import {
  useRef,
  useState,
  useEffect,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SubmitEvent,
} from 'react';
import {
  sum,
  type Snapshot,
  type Store,
  type Wallet,
  type Transaction,
  type Period,
  type Obligation,
  emptySnapshot,
  validDate,
} from '../domain/model';
import { balances, walletsWithoutBalance, reserveFulfilled, report } from '../domain/finance';
import { type Commands } from '../application/commands';
import { money, errorMessage, dayLabel } from '../shared/format';
import { parseBackupWithMeta, exportJSON, download } from '../infrastructure/backup';

export type EntityIntent = {
  store: Exclude<Store, 'transactions' | 'settings' | 'receipts'>;
  id?: string;
};

function intCheck(value: string, min: number, max: number, allowBlank = false) {
  if (value === '') return allowBlank;
  return (
    /^-?\d+$/.test(value) &&
    Number.isSafeInteger(Number(value)) &&
    Number(value) >= min &&
    Number(value) <= max
  );
}
function previousDay(value: string) {
  const d = new Date(value + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function EntityForm({
  s,
  p,
  commands,
  intent,
  onSaved,
  onDirty,
}: {
  s: Snapshot;
  p: Period;
  commands: Commands;
  intent: EntityIntent;
  onSaved: () => void;
  onDirty: (dirty?: boolean) => void;
}) {
  const formId = useId();
  const initialOld = (s[intent.store] as { id: string }[]).find(
    (r) => r.id === intent.id,
  ) as unknown as Record<string, unknown> | undefined;
  const draftKey = 'money-draft:entity:' + intent.store + ':' + (intent.id ?? p.id);
  const [v, setV] = useState<Record<string, string>>(() => {
    try {
      const saved = readDraftObject(draftKey);
      if (Object.keys(saved).length) return saved;
    } catch {
      /* ignore damaged nonledger draft */
    }
    return Object.fromEntries(
      Object.entries(initialOld ?? {}).map(([k, x]) => [k, String(x ?? '')]),
    );
  });
  const [childPending, setChildPending] = useState(false);
  const [error, setError] = useState(''),
    [pending, setPending] = useState(false),
    [committed, setCommitted] = useState(false);
  const committedRef = useRef(false);
  useModalBusy(pending || childPending);
  const busy = useRef(false);
  const [id] = useState(() => intent.id ?? v._entityId ?? crypto.randomUUID());
  const recoveryId = v.saveAttempted === 'true' ? v._entityId : undefined;
  const old = (s[intent.store] as { id: string }[]).find(
    (r) => r.id === (intent.id ?? recoveryId),
  ) as unknown as Record<string, unknown> | undefined;
  useEffect(() => {
    writeDraft(draftKey, JSON.stringify({ ...v, _entityId: id }));
  }, [draftKey, v, id]);
  const update = (k: string, x: string) => {
    if (busy.current || committedRef.current) return;
    const next = { ...v, [k]: x };
    writeDraft(draftKey, JSON.stringify({ ...next, _entityId: id }));
    setV(next);
    onDirty();
  };
  const input = (k: string, label: string, props: InputHTMLAttributes<HTMLInputElement> = {}) => {
    if (
      [
        'openingBalance',
        'flexibleLimit',
        'limit',
        'plannedAmount',
        'defaultAmount',
        'estimatedAmount',
      ].includes(k)
    ) {
      const { type: _type, value: override, ...rest } = props;
      return (
        <label>
          {label}
          <MoneyInput
            {...rest}
            value={String(override ?? v[k] ?? '')}
            onValueChange={(raw) => update(k, raw)}
          />
        </label>
      );
    }
    return (
      <label>
        {label}
        <input value={v[k] ?? ''} onChange={(e) => update(k, e.target.value)} {...props} />
      </label>
    );
  };
  const select = (k: string, label: string, options: [string, string][], fallback: string) => (
    <label>
      {label}
      <select value={v[k] ?? fallback} onChange={(e) => update(k, e.target.value)}>
        {options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );

  const today = commands.today();
  const periodEnd = previousDay(p.endExclusive);
  const hasWalletHistory = Boolean(
    old &&
    s.transactions.some(
      (t) => t.walletId === old.id || (t.type === 'transfer' && t.toWalletId === old.id),
    ),
  );
  const openingStr = v.openingBalance ?? '0';
  const openedOnStr = v.openedOn ?? today;
  const dueDateStr = v.dueDate ?? p.start;
  const dayOfMonthStr = v.dayOfMonth ?? '1';
  const catIdStr =
    v.categoryId ?? s.categories.find((c) => c.type === 'expense' && !c.archivedAt)?.id ?? '';
  const nameOk = Boolean((v.name ?? '').trim()) && (v.name ?? '').trim().length <= 200;
  const limitStr = v.flexibleLimit ?? '';

  let valid = true;
  if (intent.store === 'wallets') {
    valid =
      nameOk &&
      intCheck(openingStr, -1e12, 1e12, true) &&
      validDate(openedOnStr) &&
      openedOnStr <= today;
  } else if (intent.store === 'categories') {
    valid = nameOk;
  } else if (intent.store === 'periods') {
    valid = intCheck(limitStr, 0, 1e12, true);
  } else if (intent.store === 'categoryCaps') {
    valid = Boolean(catIdStr) && intCheck(v.limit ?? '', 0, 1e12, false);
  } else if (intent.store === 'obligations') {
    valid =
      nameOk &&
      intCheck(v.plannedAmount ?? '', 1, 1e12, false) &&
      validDate(dueDateStr) &&
      dueDateStr >= p.start &&
      dueDateStr <= periodEnd;
  } else if (intent.store === 'reserves') {
    valid = nameOk && intCheck(v.plannedAmount ?? '', 1, 1e12, false);
  } else if (intent.store === 'templates') {
    valid =
      nameOk &&
      intCheck(v.defaultAmount ?? '', 1, 1e12, false) &&
      intCheck(dayOfMonthStr, 1, 31, false);
  } else if (intent.store === 'wishlist') {
    valid = nameOk && intCheck(v.estimatedAmount ?? '', 1, 1e12, false);
  }

  const finishDraft = async () => {
    removeDraft(draftKey);
    await flushDrafts();
    onSaved();
  };
  const save = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy.current || childPending || (!committedRef.current && !valid)) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      if (committedRef.current) {
        await finishDraft();
        return;
      }
      const instant = commands.clock.now();
      const now = instant.toISOString();
      let entity: Record<string, unknown> = { ...old, id };
      switch (intent.store) {
        case 'wallets':
          entity = {
            ...entity,
            name: v.name ?? '',
            kind: v.kind ?? 'bank',
            protected: v.protected === 'true',
            openingBalance: Number(v.openingBalance || 0),
            openedOn: openedOnStr,
            createdAt: old?.createdAt ?? now,
          };
          break;
        case 'categories':
          entity = {
            ...entity,
            name: v.name ?? '',
            icon: 'tag',
            type: v.type ?? 'expense',
            defaultBudgetClass: v.defaultBudgetClass ?? 'flexible',
            defaultNecessity: v.defaultNecessity ?? 'unknown',
            sortOrder: old?.sortOrder ?? s.categories.length,
          };
          break;
        case 'periods':
          entity = { ...entity, flexibleLimit: limitStr === '' ? null : Number(limitStr) };
          break;
        case 'obligations':
          entity = {
            ...entity,
            periodId: old?.periodId ?? p.id,
            name: v.name ?? '',
            plannedAmount: Number(v.plannedAmount),
            dueDate: dueDateStr,
          };
          break;
        case 'reserves':
          entity = {
            ...entity,
            periodId: old?.periodId ?? p.id,
            name: v.name ?? '',
            plannedAmount: Number(v.plannedAmount),
          };
          break;
        case 'templates':
          entity = {
            ...entity,
            name: v.name ?? '',
            defaultAmount: Number(v.defaultAmount),
            dayOfMonth: Number(dayOfMonthStr),
            active: (v.active ?? 'true') === 'true',
          };
          break;
        case 'categoryCaps':
          entity = {
            ...entity,
            periodId: old?.periodId ?? p.id,
            categoryId: catIdStr,
            limit: Number(v.limit),
          };
          break;
        case 'wishlist':
          entity = {
            ...entity,
            name: v.name ?? '',
            estimatedAmount: Number(v.estimatedAmount),
            createdAt: old?.createdAt ?? now,
            reviewAfter:
              old?.reviewAfter ?? new Date(instant.getTime() + 48 * 3600000).toISOString(),
            status: old?.status ?? 'pending',
          };
          break;
      }
      // The runtime schema validates the store-specific shape before anything is committed.
      const attempted = { ...v, _entityId: id, saveAttempted: 'true' };
      writeDraft(draftKey, JSON.stringify(attempted));
      setV(attempted);
      await flushDrafts();
      await commands.saveEntity(intent.store, entity as never);
      committedRef.current = true;
      setCommitted(true);
      onDirty(false);
      await finishDraft();
    } catch (err) {
      setError(
        committedRef.current
          ? 'Đã lưu thay đổi. Chưa thể dọn bản nháp. Thử hoàn tất; không lưu lặp.'
          : errorMessage(err),
      );
    } finally {
      setPending(false);
      busy.current = false;
    }
  };

  const moneyHint = (raw: string, min: number, allowBlank = false, extra = '') => {
    if (raw === '' && allowBlank)
      return <p className="hint">{extra || 'Để trống nếu chưa thiết lập.'}</p>;
    if (!intCheck(raw, min, 1e12, allowBlank))
      return (
        <p className="field-error">
          Nhập số nguyên từ {min.toLocaleString('vi-VN')} đến 1.000.000.000.000 ₫.
        </p>
      );
    return (
      <p className="hint">
        {money(Number(raw || 0))}
        {extra ? ' · ' + extra : ''}
      </p>
    );
  };

  let fields: ReactNode;
  if (intent.store === 'wallets') {
    fields = (
      <>
        {input('name', 'Tên ví', {
          required: true,
          maxLength: 200,
          'aria-invalid': v.name !== undefined && !nameOk,
        })}
        {v.name !== undefined && !nameOk && (
          <p className="field-error">Nhập tên ví (1–200 ký tự).</p>
        )}
        {select(
          'kind',
          'Loại ví',
          [
            ['bank', 'Ngân hàng'],
            ['cash', 'Tiền mặt'],
            ['ewallet', 'Ví điện tử'],
            ['other', 'Khác'],
          ],
          'bank',
        )}
        {input('openingBalance', 'Số dư đầu (đ)', {
          inputMode: 'numeric',
          type: 'text',
          placeholder: '0',
          disabled: hasWalletHistory,
          'aria-invalid': !intCheck(openingStr, -1e12, 1e12, true),
        })}
        {moneyHint(openingStr, -1e12, true, 'Số dư đầu không phải thu nhập. Số âm được ghi nhận.')}
        {input('openedOn', 'Ngày mở ví', {
          type: 'date',
          max: today,
          value: openedOnStr,
          disabled: hasWalletHistory,
        })}
        {(!validDate(openedOnStr) || openedOnStr > today) && (
          <p className="field-error">Ngày mở ví không được ở tương lai.</p>
        )}
        {select(
          'protected',
          'Mục đích',
          [
            ['false', 'Chi tiêu'],
            ['true', 'Để dành, không tiêu'],
          ],
          'false',
        )}
      </>
    );
  } else if (intent.store === 'categories') {
    fields = (
      <>
        {input('name', 'Tên danh mục', {
          required: true,
          maxLength: 200,
          'aria-invalid': v.name !== undefined && !nameOk,
        })}
        {v.name !== undefined && !nameOk && (
          <p className="field-error">Nhập tên danh mục (1–200 ký tự).</p>
        )}
        {select(
          'type',
          'Loại',
          [
            ['expense', 'Chi tiêu'],
            ['income', 'Thu nhập'],
          ],
          'expense',
        )}
        {select(
          'defaultBudgetClass',
          'Loại chi mặc định',
          [
            ['flexible', 'Linh hoạt'],
            ['fixed', 'Cố định'],
          ],
          'flexible',
        )}
        {select(
          'defaultNecessity',
          'Mức cần thiết mặc định',
          [
            ['unknown', 'Chưa phân loại'],
            ['essential', 'Cần thiết'],
            ['discretionary', 'Không thiết yếu'],
          ],
          'unknown',
        )}
        {old ? (
          <SubcategoryManager
            category={s.categories.find((c) => c.id === id)!}
            commands={commands}
            onDirty={() => onDirty()}
            onBusy={setChildPending}
          />
        ) : (
          <p className="hint">Lưu danh mục trước, sau đó mở lại để thêm các mục con.</p>
        )}
      </>
    );
  } else if (intent.store === 'periods') {
    const periodCaps = s.categoryCaps.filter((c) => c.periodId === p.id);
    const periodReport = report(s, p);
    fields = (
      <>
        <section className="panel">
          <div className="row">
            <span>Kỳ đang chỉnh</span>
            <strong>
              {dayLabel(p.start)} – {dayLabel(periodEnd)}
            </strong>
          </div>
          <p className="hint">Để trống nếu không dùng ngân sách; 0 là giới hạn bằng 0.</p>
        </section>
        {input('flexibleLimit', 'Ngân sách chi tiêu (đ)', {
          type: 'text',
          inputMode: 'numeric',
          placeholder: 'Để trống nếu không đặt giới hạn',
          'aria-invalid': !intCheck(limitStr, 0, 1e12, true),
        })}
        {moneyHint(limitStr, 0, true, 'Giới hạn chi tiêu trong kỳ, không phải số dư ví.')}
        {periodCaps.length > 0 && (
          <section className="panel">
            <h3>Giới hạn theo danh mục</h3>
            {periodCaps.map((c) => (
              <div className="row" key={c.id}>
                <span>{s.categories.find((x) => x.id === c.categoryId)?.name ?? 'Danh mục'}</span>
                <strong>
                  {money(periodReport.categories[c.categoryId] ?? 0)} / {money(c.limit)}
                </strong>
              </div>
            ))}
            {limitStr === '' || intCheck(limitStr, 0, 1e12) ? (
              <AllocationRow cap={limitStr === '' ? null : Number(limitStr)} caps={periodCaps} />
            ) : (
              <p role="status" className="hint">
                Nhập ngân sách hợp lệ để xem phần chưa phân bổ.
              </p>
            )}
            <p className="hint">
              Giới hạn danh mục chỉ để theo dõi, không trừ thêm khỏi tiền có thể tiêu.
            </p>
          </section>
        )}
      </>
    );
  } else if (intent.store === 'categoryCaps') {
    const expenseCats = s.categories.filter((c) => c.type === 'expense' && !c.archivedAt);
    fields = (
      <>
        {select(
          'categoryId',
          'Danh mục',
          expenseCats.map((c) => [c.id, c.name]),
          catIdStr,
        )}
        {input('limit', 'Giới hạn gợi ý (đ)', {
          type: 'text',
          inputMode: 'numeric',
          required: true,
          placeholder: '0',
          'aria-invalid': v.limit !== undefined && !intCheck(v.limit ?? '', 0, 1e12, false),
        })}
        {v.limit !== undefined ? (
          moneyHint(v.limit, 0, false, 'Chỉ nhắc nhở; không trừ thêm vào tiền có thể dùng.')
        ) : (
          <p className="hint">Chỉ nhắc nhở; không trừ thêm vào tiền có thể dùng.</p>
        )}
      </>
    );
  } else {
    const amountKey =
      intent.store === 'wishlist'
        ? 'estimatedAmount'
        : intent.store === 'templates'
          ? 'defaultAmount'
          : 'plannedAmount';
    const amountLabel = intent.store === 'wishlist' ? 'Giá dự kiến (đ)' : 'Số tiền dự kiến (đ)';
    const currentFulfilled =
      intent.store === 'reserves' && old ? reserveFulfilled(s, String(old.id)) : 0;
    const targetNum = intCheck(v[amountKey] ?? '', 1, 1e12, false) ? Number(v[amountKey]) : 0;
    fields = (
      <>
        {input('name', intent.store === 'wishlist' ? 'Món đang cân nhắc' : 'Tên', {
          required: true,
          maxLength: 200,
          'aria-invalid': v.name !== undefined && !nameOk,
        })}
        {v.name !== undefined && !nameOk && <p className="field-error">Nhập tên (1–200 ký tự).</p>}
        {input(amountKey, amountLabel, {
          type: 'text',
          inputMode: 'numeric',
          required: true,
          placeholder: '0',
          'aria-invalid':
            v[amountKey] !== undefined && !intCheck(v[amountKey] ?? '', 1, 1e12, false),
        })}
        {v[amountKey] !== undefined && moneyHint(v[amountKey], 1, false)}
        {intent.store === 'obligations' && (
          <>
            {input('dueDate', 'Ngày đến hạn', {
              type: 'date',
              required: true,
              min: p.start,
              max: periodEnd,
              value: dueDateStr,
            })}
            {(!validDate(dueDateStr) || dueDateStr < p.start || dueDateStr > periodEnd) && (
              <p className="field-error">
                Ngày đến hạn phải nằm trong kỳ {dayLabel(p.start)} – {dayLabel(periodEnd)}.
              </p>
            )}
            <p className="hint">Đây là kế hoạch, chưa phải giao dịch chi tiêu.</p>
          </>
        )}
        {intent.store === 'reserves' && old && (
          <section className="panel">
            <div className="row">
              <span>Đã chuyển vào ví để dành</span>
              <strong>{money(currentFulfilled)}</strong>
            </div>
            <div className="row">
              <span>Cần dành thêm</span>
              <strong>{money(Math.max(0, targetNum - currentFulfilled))}</strong>
            </div>
            <p className="hint">
              Tiến độ dựa trên giao dịch chuyển được liên kết, không tạo tiền ảo.
            </p>
          </section>
        )}
        {intent.store === 'templates' && (
          <>
            {input('dayOfMonth', 'Ngày trong tháng', {
              type: 'text',
              inputMode: 'numeric',
              value: dayOfMonthStr,
              'aria-invalid': !intCheck(dayOfMonthStr, 1, 31, false),
            })}
            {!intCheck(dayOfMonthStr, 1, 31, false) && (
              <p className="field-error">Nhập ngày từ 1 đến 31.</p>
            )}
            {select(
              'active',
              'Trạng thái',
              [
                ['true', 'Đang dùng'],
                ['false', 'Tạm dừng'],
              ],
              'true',
            )}
            <section className="panel">
              <div className="row">
                <span>Bắt đầu từ kỳ</span>
                <strong>
                  {old && typeof old.startsOn === 'string'
                    ? dayLabel(old.startsOn)
                    : dayLabel(p.endExclusive)}
                </strong>
              </div>
              <p className="hint">
                Tạo nghĩa vụ từ kỳ chưa được khởi tạo tiếp theo. Không tự ghi chi.
              </p>
            </section>
          </>
        )}
        {intent.store === 'wishlist' && (
          <p className="hint">
            Chờ 48 giờ để xem lại nhu cầu. Không cần ảnh, không tự động mua hoặc ghi chi.
          </p>
        )}
      </>
    );
  }

  return (
    <form id={formId} aria-busy={pending} onSubmit={save}>
      <fieldset disabled={pending || committed || childPending} className="transaction-inputs">
        {fields}
      </fieldset>
      {error && <FormError message={error} />}
      <ModalFooter>
        <div className="sticky-save">
          <button
            form={formId}
            className="primary"
            disabled={(!valid && !committed) || pending || childPending}
          >
            {pending ? 'Đang lưu…' : committed ? 'Hoàn tất thay đổi đã ghi' : 'Lưu thay đổi'}
          </button>
        </div>
      </ModalFooter>
    </form>
  );
}

export function ReconcileForm({
  s,
  wallet,
  commands,
  onSaved,
}: {
  s: Snapshot;
  wallet: Wallet;
  commands: Commands;
  onSaved: () => void;
}) {
  const formId = useId();
  const [actual, setActual] = useState(''),
    [expected, setExpected] = useState(balances(s).get(wallet.id)!),
    [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  const unset = walletsWithoutBalance(s).has(wallet.id);
  useModalBusy(pending);
  const busy = useRef(false),
    op = useRef(crypto.randomUUID());
  const validActual = intCheck(actual, -1e12, 1e12, false);
  const n = Number(actual);
  return (
    <form
      id={formId}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy.current || !validActual) return;
        busy.current = true;
        setPending(true);
        try {
          await commands.reconcile(wallet.id, n, expected, op.current);
          onSaved();
        } catch (err) {
          setError(errorMessage(err));
          setExpected(balances(await commands.db.snapshot()).get(wallet.id)!);
          op.current = crypto.randomUUID();
        } finally {
          busy.current = false;
          setPending(false);
        }
      }}
    >
      <section className="panel">
        <div className="row reconcile-balance">
          <span>Số dư trên app · {wallet.name}</span>
          <strong>{unset ? 'Chưa nhập' : <Amount value={expected} />}</strong>
        </div>
      </section>
      <label>
        Số dư thực tế (đ)
        <MoneyInput
          required
          placeholder="Nhập số dư bạn kiểm tra"
          aria-invalid={Boolean(actual) && !validActual}
          value={actual}
          onValueChange={setActual}
        />
      </label>
      {actual && !validActual && (
        <p className="field-error">Nhập số nguyên trong giới hạn ±1.000.000.000.000 ₫.</p>
      )}
      {validActual && (
        <section className="panel">
          {!unset && (
            <div className="row">
              <span>Chênh lệch</span>
              <strong className={n - expected < 0 ? 'danger' : n - expected > 0 ? 'positive' : ''}>
                {n - expected > 0 ? '+' : ''}
                <Amount value={n - expected} />
              </strong>
            </div>
          )}
          <div className="row">
            <span>Sau khi cập nhật</span>
            <strong>
              <Amount value={n} />
            </strong>
          </div>
          <p className="hint">
            {unset
              ? 'Nhập đúng số tiền ví đang có lúc này. Không tính vào thu nhập hoặc chi tiêu.'
              : 'Ghi điều chỉnh hôm nay, không tính vào thu nhập hoặc chi tiêu.'}
          </p>
        </section>
      )}
      {error && <FormError message={error + ' Xác nhận lại chênh lệch mới để tiếp tục.'} />}
      <ModalFooter>
        <button form={formId} className="primary" disabled={!validActual || pending}>
          {pending ? 'Đang lưu…' : 'Xác nhận số dư'}
        </button>
      </ModalFooter>
    </form>
  );
}

export function RestoreForm({
  commands,
  reset,
  onSaved,
}: {
  commands: Commands;
  reset?: boolean;
  onSaved: () => void;
}) {
  const [preview, setPreview] = useState<{
    fileName: string;
    snapshot: Snapshot;
    version: 1 | 2 | 3 | 4;
    checksumVerified: boolean;
    added?: { categories: number; subcategories: number };
  }>();
  const [saved, setSaved] = useState(false),
    [backed, setBacked] = useState(false),
    [typed, setTyped] = useState(''),
    [error, setError] = useState(''),
    [errorPhase, setErrorPhase] = useState<'file' | 'storage'>('file'),
    [pending, setPending] = useState(false);
  useModalBusy(pending);
  const backup = async () => {
    const data = await commands.db.snapshot();
    await download(
      exportJSON(data, new Date()),
      'tien-cua-toi-truoc-thay-doi-' + Date.now() + '.json',
    );
    setBacked(true);
  };
  return (
    <div>
      {reset ? (
        <section className="panel error">
          <strong className="danger">Không thể hoàn tác</strong>
          <p>
            Toàn bộ ví, giao dịch và kế hoạch trên thiết bị sẽ bị xóa. Hãy xuất bản sao lưu trước
            khi tiếp tục.
          </p>
        </section>
      ) : (
        <p className="notice">
          Bản sao lưu là văn bản không mã hóa. Giữ file ở nơi riêng tư. Thao tác này thay thế toàn
          bộ dữ liệu trên thiết bị.
        </p>
      )}
      {!reset && (
        <label>
          Chọn file JSON
          <input
            type="file"
            accept="application/json,.json"
            onChange={async (e) => {
              setError('');
              setErrorPhase('file');
              setPreview(undefined);
              setSaved(false);
              setBacked(false);
              try {
                const f = e.target.files?.[0];
                if (f) {
                  const meta = parseBackupWithMeta(await f.text(), commands.today());
                  const added =
                    meta.version < 4 ? supplementCategoryCatalog(meta.snapshot) : undefined;
                  setPreview({ fileName: f.name, ...meta, added });
                }
              } catch (err) {
                setError(errorMessage(err));
              }
            }}
          />
        </label>
      )}
      {preview && (
        <section className="panel">
          <h3>Xem trước khôi phục</h3>
          <p className="hint">
            {preview.snapshot.wallets.length} ví · {preview.snapshot.transactions.length} giao dịch
            · {preview.snapshot.periods.length} kỳ
          </p>
          {preview.added && (preview.added.categories > 0 || preview.added.subcategories > 0) && (
            <p className="hint">
              Bản sao cũ: sẽ bổ sung {preview.added.categories} danh mục và{' '}
              {preview.added.subcategories} mục con gợi ý; giao dịch cũ giữ nguyên.
            </p>
          )}
          <div className="row small-row">
            <span>Tệp</span>
            <strong>{preview.fileName}</strong>
          </div>
          <div className="row small-row">
            <span>Định dạng</span>
            <strong className={preview.checksumVerified ? 'positive' : ''}>
              {preview.checksumVerified
                ? 'Hợp lệ (v' + preview.version + ' · SHA-256)'
                : 'Hợp lệ (v' + preview.version + ' · không có checksum)'}
            </strong>
          </div>
          <div className="row small-row">
            <span>Tổng tài sản</span>
            <strong>
              {money([...balances(preview.snapshot).values()].reduce((a, b) => a + b, 0))}
            </strong>
          </div>
        </section>
      )}
      {error && !reset && (
        <section className="panel error">
          <strong className="danger">
            {errorPhase === 'file' ? 'File không hợp lệ' : 'Chưa thể khôi phục dữ liệu'}
          </strong>
          <p>Dữ liệu hiện tại chưa thay đổi.</p>
          <FormError
            className="restore-error-detail"
            message={
              errorPhase === 'file'
                ? (error.startsWith('Chưa thể xác nhận')
                    ? 'Tệp không đúng định dạng backup được hỗ trợ.'
                    : error) + ' Chọn một file backup JSON hợp lệ khác để thử lại.'
                : error
            }
          />
        </section>
      )}
      {error && reset && <FormError message={error} />}
      {(reset || preview) && (
        <>
          <button
            type="button"
            className="secondary"
            onClick={() =>
              void backup().catch((err) => {
                setErrorPhase('storage');
                setError(errorMessage(err));
              })
            }
          >
            Tải backup dữ liệu hiện tại
          </button>
          <label className="check">
            <input
              type="checkbox"
              disabled={!backed}
              checked={saved}
              onChange={(e) => setSaved(e.target.checked)}
            />
            Tôi đã lưu file backup hiện tại
          </label>
          {reset && (
            <label>
              Nhập XÓA DỮ LIỆU để xác nhận
              <input value={typed} onChange={(e) => setTyped(e.target.value)} />
            </label>
          )}
          <ModalFooter>
            <button
              type="button"
              className="primary danger-button"
              disabled={!saved || pending || Boolean(reset && typed !== 'XÓA DỮ LIỆU')}
              onClick={async () => {
                setPending(true);
                try {
                  await replaceData(commands, reset ? emptySnapshot() : preview!.snapshot);
                  onSaved();
                } catch (err) {
                  setErrorPhase('storage');
                  setError(errorMessage(err));
                } finally {
                  setPending(false);
                }
              }}
            >
              {pending
                ? 'Đang thực hiện…'
                : reset
                  ? 'Xóa dữ liệu trên thiết bị'
                  : 'Xác nhận thay thế dữ liệu'}
            </button>
          </ModalFooter>
        </>
      )}
    </div>
  );
}
const txTypeLabels: Record<Transaction['type'], string> = {
  expense: 'Chi tiêu',
  income: 'Thu nhập',
  transfer: 'Chuyển ví',
  refund: 'Hoàn tiền',
  adjustment: 'Điều chỉnh',
};
const budgetClassLabels: Record<string, string> = { flexible: 'Linh hoạt', fixed: 'Cố định' };
const necessityLabels: Record<string, string> = {
  essential: 'Cần thiết',
  discretionary: 'Không thiết yếu',
  unknown: 'Chưa phân loại',
};

export function TransactionDetail({
  s,
  t,
  onEdit,
  onRefund,
  onDelete,
}: {
  s: Snapshot;
  t: Transaction;
  onEdit: () => void;
  onRefund: () => void;
  onDelete: () => void;
}) {
  const wallet = s.wallets.find((w) => w.id === t.walletId);
  const destWallet =
    t.type === 'transfer' ? s.wallets.find((w) => w.id === t.toWalletId) : undefined;
  const category = 'categoryId' in t ? s.categories.find((c) => c.id === t.categoryId) : undefined;
  const incoming =
    t.type === 'income' ||
    t.type === 'refund' ||
    (t.type === 'adjustment' && t.adjustmentSign === 1);
  const sign = t.type === 'transfer' ? '' : incoming ? '+' : '−';
  const linkedRefunds =
    t.type === 'expense'
      ? s.transactions.filter((r) => r.type === 'refund' && r.refundOf === t.id)
      : [];
  const linkedObligation =
    t.type === 'expense' && t.obligationId
      ? s.obligations.find((o) => o.id === t.obligationId)
      : undefined;
  const linkedReserve =
    t.type === 'transfer' && t.reserveId ? s.reserves.find((r) => r.id === t.reserveId) : undefined;
  const linkedWish =
    t.type === 'expense' && t.wishlistId
      ? s.wishlist.find((w) => w.id === t.wishlistId)
      : undefined;
  const refundSource =
    t.type === 'refund' ? s.transactions.find((o) => o.id === t.refundOf) : undefined;
  return (
    <div className="tx-detail">
      <section className="panel">
        <p className="hint">
          {txTypeLabels[t.type]}
          {category
            ? ' · ' +
              categoryPath(s, category.id, 'subcategoryId' in t ? t.subcategoryId : undefined) +
              (category.archivedAt ? ' (đã lưu trữ)' : '')
            : ''}
        </p>
        <p className={'detail-amount ' + (incoming ? 'positive' : '')}>
          {sign}
          {money(t.amount)}
        </p>
        <div className="row">
          <span>{t.type === 'transfer' ? 'Ví nguồn' : 'Ví'}</span>
          <strong>
            {wallet?.name}
            {wallet?.archivedAt ? ' (đã lưu trữ)' : ''}
          </strong>
        </div>
        {destWallet && (
          <div className="row">
            <span>Ví nhận</span>
            <strong>
              {destWallet.name}
              {destWallet.archivedAt ? ' (đã lưu trữ)' : ''}
            </strong>
          </div>
        )}
        <div className="row">
          <span>Ngày</span>
          <strong>{dayLabel(t.date)}</strong>
        </div>
        {'budgetClass' in t && (
          <div className="row">
            <span>Nhóm</span>
            <strong>
              {budgetClassLabels[t.budgetClass]} · {necessityLabels[t.necessity]}
            </strong>
          </div>
        )}
        {linkedObligation && (
          <div className="row">
            <span>Khoản cố định</span>
            <strong>{linkedObligation.name}</strong>
          </div>
        )}
        {linkedReserve && (
          <div className="row">
            <span>Mục tiêu tiết kiệm</span>
            <strong>{linkedReserve.name}</strong>
          </div>
        )}
        {linkedWish && (
          <div className="row">
            <span>Cân nhắc mua sắm</span>
            <strong>{linkedWish.name}</strong>
          </div>
        )}
        {refundSource && (
          <div className="row">
            <span>Hoàn cho khoản chi</span>
            <strong>
              {money(refundSource.amount)} ({dayLabel(refundSource.date)})
            </strong>
          </div>
        )}
        <div className="row">
          <span>Ghi chú</span>
          <strong>{t.note || 'Không có'}</strong>
        </div>
      </section>
      {linkedRefunds.length > 0 && (
        <p className="notice">
          Khoản chi này có {linkedRefunds.length} giao dịch hoàn tiền (tổng{' '}
          {money(sum(linkedRefunds.map((r) => r.amount)))}). Cần xóa các khoản hoàn trước khi xóa
          chi gốc.
        </p>
      )}
      <button type="button" className="primary" onClick={onEdit}>
        Sửa giao dịch
      </button>
      {t.type === 'expense' && (
        <button type="button" className="secondary" onClick={onRefund}>
          Ghi hoàn tiền
        </button>
      )}
      <button type="button" className="text-button danger wide" onClick={onDelete}>
        Xóa giao dịch {money(t.amount)}
      </button>
    </div>
  );
}

export function DeleteTransactionConfirm({
  s,
  t,
  commands,
  onCancel,
  onDeleted,
}: {
  s: Snapshot;
  t: Transaction;
  commands: Commands;
  onCancel: () => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  useModalBusy(pending);
  const wallet = s.wallets.find((w) => w.id === t.walletId);
  const destWallet =
    t.type === 'transfer' ? s.wallets.find((w) => w.id === t.toWalletId) : undefined;
  const linkedRefunds =
    t.type === 'expense'
      ? s.transactions.filter((r) => r.type === 'refund' && r.refundOf === t.id)
      : [];
  const linkedObligation =
    t.type === 'expense' && t.obligationId
      ? s.obligations.find((o) => o.id === t.obligationId)
      : undefined;
  const linkedReserve =
    t.type === 'transfer' && t.reserveId ? s.reserves.find((r) => r.id === t.reserveId) : undefined;
  const linkedWish =
    t.type === 'expense' && t.wishlistId
      ? s.wishlist.find((w) => w.id === t.wishlistId)
      : undefined;
  const blocked = linkedRefunds.length > 0;
  const incoming =
    t.type === 'income' ||
    t.type === 'refund' ||
    (t.type === 'adjustment' && t.adjustmentSign === 1);
  const impact =
    t.type === 'transfer'
      ? `Ví ${wallet?.name ?? ''} sẽ tăng ${money(t.amount)} và ví ${destWallet?.name ?? ''} sẽ giảm ${money(t.amount)}.`
      : `Ví ${wallet?.name ?? ''} sẽ ${incoming ? 'giảm' : 'tăng'} ${money(t.amount)}. Báo cáo và ngân sách được tính lại.`;
  return (
    <div>
      <section className="panel error">
        <strong>
          {t.note || txTypeLabels[t.type]} · {money(t.amount)}
        </strong>
        <p>{impact}</p>
        {blocked && (
          <p>
            Đang bị chặn bởi {linkedRefunds.length} giao dịch hoàn tiền (tổng{' '}
            {money(sum(linkedRefunds.map((r) => r.amount)))}). Hãy xóa các khoản hoàn trước.
          </p>
        )}
        {linkedObligation && (
          <p>
            Liên kết phụ thuộc: Khoản cố định «{linkedObligation.name}» sẽ tăng lại số còn phải trả.
          </p>
        )}
        {linkedReserve && (
          <p>Liên kết phụ thuộc: Mục tiêu «{linkedReserve.name}» sẽ giảm số tiền đã đóng góp.</p>
        )}
        {linkedWish && (
          <p>Liên kết phụ thuộc: Món «{linkedWish.name}» sẽ trở về trạng thái đang chờ.</p>
        )}
      </section>
      {error && <FormError message={error} />}
      <button type="button" className="secondary" disabled={pending} onClick={onCancel}>
        Giữ giao dịch
      </button>
      <p className="hint danger">Chỉ xóa nếu giao dịch ghi sai.</p>
      <ModalFooter>
        <button
          type="button"
          className="primary danger-button"
          disabled={blocked || pending}
          onClick={async () => {
            setPending(true);
            setError('');
            try {
              await commands.deleteTransaction(t.id, t.revision);
              onDeleted();
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setPending(false);
            }
          }}
        >
          {pending ? 'Đang xóa…' : 'Xác nhận xóa'}
        </button>
      </ModalFooter>
    </div>
  );
}

export function DeleteEntityConfirm({
  s,
  store,
  id,
  commands,
  onCancel,
  onDeleted,
}: {
  s: Snapshot;
  store:
    | 'wallets'
    | 'categories'
    | 'obligations'
    | 'reserves'
    | 'templates'
    | 'categoryCaps'
    | 'wishlist';
  id: string;
  commands: Commands;
  onCancel: () => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  useModalBusy(pending);
  const item = s[store].find((x) => x.id === id);
  if (!item) return <p className="hint">Dữ liệu đã thay đổi. Hãy đóng để tải lại.</p>;
  let title: string,
    amountText = '',
    dependency = '',
    blocked = false;
  if (store === 'wallets') {
    const w = item as Wallet;
    title = w.name;
    const count = s.transactions.filter(
      (t) => t.walletId === w.id || (t.type === 'transfer' && t.toWalletId === w.id),
    ).length;
    if (count > 0) {
      blocked = true;
      dependency = `Ví đang có ${count} giao dịch liên quan nên không thể xóa. Hãy lưu trữ thay vì xóa.`;
    }
  } else if (store === 'obligations') {
    const o = item as Obligation;
    title = o.name;
    amountText = money(o.plannedAmount);
    const count = s.transactions.filter(
      (t) => t.type === 'expense' && t.obligationId === o.id,
    ).length;
    if (count > 0) dependency = `Đã có ${count} giao dịch thanh toán gắn với khoản cố định này.`;
  } else if (store === 'reserves') {
    const r = item as Snapshot['reserves'][number];
    title = r.name;
    amountText = money(r.plannedAmount);
    const count = s.transactions.filter(
      (t) => t.type === 'transfer' && t.reserveId === r.id,
    ).length;
    if (count > 0) dependency = `Đã có ${count} giao dịch chuyển tiền gắn với mục tiêu này.`;
  } else if (store === 'categoryCaps') {
    const c = item as Snapshot['categoryCaps'][number];
    title = s.categories.find((x) => x.id === c.categoryId)?.name ?? 'Giới hạn danh mục';
    amountText = money(c.limit);
  } else if (store === 'templates') {
    const tm = item as Snapshot['templates'][number];
    title = tm.name;
    amountText = money(tm.defaultAmount);
  } else if (store === 'wishlist') {
    const w = item as Snapshot['wishlist'][number];
    title = w.name;
    amountText = money(w.estimatedAmount);
    if (w.transactionId) dependency = 'Món này đã gắn giao dịch chi tiêu thực tế.';
  } else {
    title = (item as Snapshot['categories'][number]).name;
  }
  return (
    <div>
      <section className="panel error">
        <strong>
          {title}
          {amountText ? ' · ' + amountText : ''}
        </strong>
        <p>{dependency || 'Xóa mục này khỏi danh sách trên thiết bị.'}</p>
      </section>
      {error && <FormError message={error} />}
      <button type="button" className="secondary" disabled={pending} onClick={onCancel}>
        Giữ lại
      </button>
      <ModalFooter>
        <button
          type="button"
          className="primary danger-button"
          disabled={blocked || pending}
          onClick={async () => {
            setPending(true);
            setError('');
            try {
              await commands.deleteEntity(store, id);
              onDeleted();
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setPending(false);
            }
          }}
        >
          {pending ? 'Đang xóa…' : 'Xác nhận xóa'}
        </button>
      </ModalFooter>
    </div>
  );
}

export function WaiveObligationForm({
  obligation,
  commands,
  onSaved,
}: {
  obligation: Obligation;
  commands: Commands;
  onSaved: () => void;
}) {
  const formId = useId();
  const [reason, setReason] = useState(''),
    [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  useModalBusy(pending);
  const valid = reason.trim().length > 0 && reason.trim().length <= 500;
  return (
    <form
      id={formId}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || pending) return;
        setPending(true);
        setError('');
        try {
          await commands.saveEntity('obligations', {
            ...obligation,
            waivedAt: new Date().toISOString(),
            waiverReason: reason.trim(),
          });
          onSaved();
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setPending(false);
        }
      }}
    >
      <section className="panel">
        <div className="row">
          <span>{obligation.name}</span>
          <strong>{money(obligation.plannedAmount)}</strong>
        </div>
      </section>
      <label>
        Lý do miễn nghĩa vụ
        <input
          autoFocus
          required
          maxLength={500}
          placeholder="Ví dụ: Không sử dụng kỳ này"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={!valid}
        />
      </label>
      <p className="hint">Lý do sẽ được lưu lại để đối chiếu trong kế hoạch kỳ này.</p>
      {error && <FormError message={error} />}
      <ModalFooter>
        <button form={formId} className="primary" disabled={!valid || pending}>
          {pending ? 'Đang lưu…' : 'Xác nhận miễn'}
        </button>
      </ModalFooter>
    </form>
  );
}
