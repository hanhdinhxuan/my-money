import { supplementCategoryCatalog } from '../domain/category-catalog';
import { assertDeviceDate } from './device-date';
import { assertTransactionExpectation, type FinancialExpectation } from './transaction-expectation';
import {
  type Wallet,
  type Clock,
  type Snapshot,
  type Transaction,
  type Store,
  systemClock,
  ensure,
  localDay,
  setting,
  setSetting,
  periodFor,
  nextAnchor,
  anchor,
  inPeriod,
  sum,
  MoneyError,
} from '../domain/model';
import { validate } from '../domain/validate';
import { balances } from '../domain/finance';
import type { MoneyRepository } from '../infrastructure/persistence';
const uid = () => crypto.randomUUID();
export function materialize(s: Snapshot, today: string, earliest = today) {
  let cycle = Number(setting(s, 'cycleDay') ?? 1);
  s.periods.sort((a, b) => a.start.localeCompare(b.start));
  if (!s.periods.length) s.periods.push(periodFor(earliest, cycle));
  while (earliest < s.periods[0].start) {
    const end = s.periods[0].start;
    const previous = new Date(end + 'T12:00:00Z');
    previous.setUTCDate(previous.getUTCDate() - 1);
    const first = s.periods[0];
    const historicalCycle =
      first.cycleDay ??
      Math.max(Number(first.start.slice(-2)), Number(first.endExclusive.slice(-2)));
    const before = periodFor(previous.toISOString().slice(0, 10), historicalCycle);
    before.endExclusive = end;
    s.periods.unshift(before);
  }
  while (s.periods.at(-1)!.endExclusive <= today) {
    const start = s.periods.at(-1)!.endExclusive;
    const pending = setting(s, 'pendingCycle');
    if (typeof pending === 'object' && pending.effectiveOn <= start) {
      cycle = pending.day;
      setSetting(s, 'cycleDay', cycle);
      s.settings = s.settings.filter((x) => x.key !== 'pendingCycle');
    }
    s.periods.push({
      id: start,
      start,
      endExclusive: nextAnchor(start, cycle),
      flexibleLimit: null,
      cycleDay: cycle,
    });
  }
  for (const p of s.periods) {
    for (const t of s.templates) {
      if (
        !t.active ||
        (t.startsOn && p.start < t.startsOn) ||
        s.obligations.some((o) => o.templateId === t.id && o.periodId === p.id)
      )
        continue;
      // A template starts generating at creation's current/future periods; materialized periods are never re-generated on edit.
      const marker = `generated:${t.id}:${p.id}`;
      if (s.receipts.some((r) => r.id === marker)) continue;
      const [y, m] = p.start.split('-').map(Number);
      let due = anchor(y, m, t.dayOfMonth);
      if (due < p.start) due = anchor(y, m + 1, t.dayOfMonth);
      if (due >= p.endExclusive) {
        const d = new Date(p.endExclusive + 'T12:00:00Z');
        d.setUTCDate(d.getUTCDate() - 1);
        due = d.toISOString().slice(0, 10);
      }
      s.obligations.push({
        id: uid(),
        periodId: p.id,
        name: t.name,
        plannedAmount: t.defaultAmount,
        dueDate: due,
        templateId: t.id,
      });
      s.receipts.push({ id: marker, resultId: '', fingerprint: 'generated' });
    }
  }
}
export const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );
export class Commands {
  constructor(
    public db: MoneyRepository,
    public clock: Clock = systemClock,
  ) {}
  today() {
    return localDay(this.clock.now());
  }
  async saveSubcategory(categoryId: string, id: string, name: string) {
    return this.mutate((s) => {
      const parent = s.categories.find((c) => c.id === categoryId);
      ensure(parent && !parent.archivedAt, 'Danh mục đã lưu trữ hoặc không tồn tại');
      const children = parent.subcategories ?? [],
        old = children.find((c) => c.id === id);
      const child = old
        ? { ...old, name }
        : { id, name, sortOrder: Math.max(-1, ...children.map((c) => c.sortOrder)) + 1 };
      s.categories = s.categories.map((c) =>
        c.id === categoryId
          ? { ...c, subcategories: [...children.filter((x) => x.id !== id), child] }
          : c,
      );
    });
  }
  async archiveSubcategory(categoryId: string, id: string, archived: boolean) {
    return this.mutate((s) => {
      const parent = s.categories.find((c) => c.id === categoryId);
      ensure(
        parent?.subcategories?.some((c) => c.id === id),
        'Mục con không tồn tại',
      );
      s.categories = s.categories.map((c) =>
        c.id === categoryId
          ? {
              ...c,
              subcategories: c.subcategories!.map((child) => {
                if (child.id !== id) return child;
                const { archivedAt: _old, ...rest } = child;
                return archived ? { ...rest, archivedAt: this.clock.now().toISOString() } : rest;
              }),
            }
          : c,
      );
    });
  }
  async moveCategory(id: string, direction: -1 | 1, childId?: string) {
    return this.mutate((s) => {
      const parent = s.categories.find((c) => c.id === id);
      ensure(parent, 'Danh mục không tồn tại');
      const list = (
        childId ? (parent.subcategories ?? []) : s.categories.filter((c) => c.type === parent.type)
      )
        .filter((c) => !c.archivedAt)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'));
      const index = list.findIndex((c) => c.id === (childId ?? id)),
        other = list[index + direction];
      if (index < 0 || !other) return;
      const order = new Map(list.map((c, i) => [c.id, i]));
      order.set(list[index].id, index + direction);
      order.set(other.id, index);
      if (childId)
        s.categories = s.categories.map((c) =>
          c.id === id
            ? {
                ...c,
                subcategories: c.subcategories!.map((x) =>
                  order.has(x.id) ? { ...x, sortOrder: order.get(x.id)! } : x,
                ),
              }
            : c,
        );
      else
        s.categories = s.categories.map((c) =>
          order.has(c.id) ? { ...c, sortOrder: order.get(c.id)! } : c,
        );
    });
  }
  async mutate<T>(action: (s: Snapshot) => T): Promise<T> {
    return this.db.atomic(async (session) => {
      const before = await session.snapshot();
      assertDeviceDate(before, this.today());
      for (const rows of Object.values(before))
        for (const row of rows) {
          if ('value' in row && row.value && typeof row.value === 'object')
            Object.freeze(row.value);
          if ('subcategories' in row && Array.isArray(row.subcategories)) {
            for (const child of row.subcategories) Object.freeze(child);
            Object.freeze(row.subcategories);
          }
          Object.freeze(row);
        }
      const next = Object.fromEntries(
        Object.entries(before).map(([key, rows]) => [
          key,
          key === 'wishlist' || key === 'periods' ? rows.map((row) => ({ ...row })) : rows.slice(),
        ]),
      ) as Snapshot;
      const result = action(next);
      const valid = validate(next, this.today());
      for (const k of Object.keys(valid) as Store[]) {
        const key = k === 'settings' ? 'key' : 'id';
        const a = new Map(
          (before[k] as unknown as Record<string, unknown>[]).map((r) => [r[key] as string, r]),
        );
        const after = next[k] as unknown as Record<string, unknown>[];
        const ids = new Set(after.map((r) => r[key] as string));
        const removed = [...a.keys()].filter((id) => !ids.has(id));
        if (removed.length) await session.table(k).bulkDelete(removed);
        const changed = after.filter((r) => {
          const old = a.get(r[key] as string);
          return (
            old !== r &&
            (!old || (k !== 'wishlist' && k !== 'periods') || canonical(old) !== canonical(r))
          );
        });
        if (changed.length) {
          const changedIds = new Set(changed.map((r) => r[key]));
          await session
            .table(k)
            .bulkPut(
              (valid[k] as unknown as Record<string, unknown>[]).filter((r) =>
                changedIds.has(r[key]),
              ),
            );
        }
      }
      return result;
    });
  }
  async ensureCategoryCatalog() {
    return this.mutate((s) => {
      if (setting(s, 'onboarded')) return supplementCategoryCatalog(s);
    });
  }
  async tick() {
    return this.mutate((s) => {
      if (s.wallets.length) materialize(s, this.today());
    });
  }
  async onboard(
    name: string,
    openingBalance: number,
    cap: number | null,
    operationId: string,
    options?: { kind: Wallet['kind']; protected: boolean; cycleDay?: number },
  ) {
    const kind = options?.kind ?? 'bank',
      protectedWallet = options?.protected ?? false,
      cycleDay = options?.cycleDay ?? 1;
    const fingerprint = canonical(
      kind === 'bank' && !protectedWallet && cycleDay === 1
        ? [name, openingBalance, cap]
        : [name, openingBalance, cap, kind, protectedWallet, cycleDay],
    );
    return this.mutate((s) => {
      const receipt = s.receipts.find((r) => r.id === operationId);
      if (receipt) {
        ensure(receipt.fingerprint === fingerprint, 'Operation ID đã dùng cho thao tác khác');
        return receipt.resultId;
      }
      ensure(!setting(s, 'onboarded'), 'Đã thiết lập xong');
      ensure(
        Number.isInteger(cycleDay) && cycleDay >= 1 && cycleDay <= 31,
        'Ngày chu kỳ từ 1 đến 31',
      );
      const now = this.clock.now().toISOString(),
        id = uid();
      s.wallets.push({
        id,
        name,
        kind,
        protected: protectedWallet,
        openingBalance,
        openedOn: this.today(),
        createdAt: now,
      });
      const names = [
        'Ăn uống',
        'Đi chợ',
        'Nhà ở',
        'Di chuyển',
        'Sinh hoạt',
        'Sức khỏe',
        'Học tập',
        'Giải trí',
        'Mua sắm',
        'Khác',
      ];
      s.categories.push(
        ...names.map((name, i) => ({
          id: uid(),
          name,
          icon: 'tag',
          type: 'expense' as const,
          defaultBudgetClass: 'flexible' as const,
          defaultNecessity: 'unknown' as const,
          sortOrder: i,
        })),
        {
          id: uid(),
          name: 'Thu nhập',
          icon: 'income',
          type: 'income',
          defaultBudgetClass: 'flexible',
          defaultNecessity: 'unknown',
          sortOrder: 10,
        },
      );
      setSetting(s, 'currency', 'VND');
      setSetting(s, 'cycleDay', cycleDay);
      setSetting(s, 'onboarded', true);
      supplementCategoryCatalog(s);
      setSetting(s, 'defaultWallet', id);
      materialize(s, this.today());
      s.periods[0].flexibleLimit = cap;
      s.receipts.push({ id: operationId, resultId: id, fingerprint });
      return id;
    });
  }
  async saveTransaction(
    input: unknown,
    operationId: string,
    existing?: { id: string; revision: number },
    expected?: FinancialExpectation,
  ) {
    return this.mutate((s) => {
      const fingerprint = canonical({ input, existing });
      const receipt = s.receipts.find((r) => r.id === operationId);
      if (receipt) {
        ensure(receipt.fingerprint === fingerprint, 'Operation ID đã dùng cho thao tác khác');
        return receipt.resultId;
      }
      const now = this.clock.now().toISOString();
      ensure(input && typeof input === 'object' && !Array.isArray(input), 'Giao dịch không hợp lệ');
      const old = existing ? s.transactions.find((t) => t.id === existing.id) : undefined;
      if (existing && (!old || old.revision !== existing.revision))
        throw new MoneyError('conflict', 'Giao dịch đã thay đổi. Hãy mở lại trước khi sửa.');
      const t = {
        ...input,
        id: old?.id ?? uid(),
        operationId: old?.operationId ?? operationId,
        createdAt: old?.createdAt ?? now,
        updatedAt: now,
        revision: (old?.revision ?? 0) + 1,
      } as Transaction;
      if (expected) assertTransactionExpectation(s, expected, t, old);
      const wallet = s.wallets.find((w) => w.id === t.walletId);
      ensure(
        wallet && (!wallet.archivedAt || old?.walletId === wallet.id),
        'Chọn ví đang hoạt động',
      );
      if (t.type === 'transfer') {
        const dest = s.wallets.find((w) => w.id === t.toWalletId);
        ensure(
          dest && (!dest.archivedAt || (old?.type === 'transfer' && old.toWalletId === dest.id)),
          'Chọn ví nhận đang hoạt động',
        );
      }
      if ('categoryId' in t) {
        const cat = s.categories.find((c) => c.id === t.categoryId);
        ensure(
          cat &&
            (!cat.archivedAt ||
              (old && 'categoryId' in old && old.categoryId === cat.id) ||
              (t.type === 'refund' &&
                s.transactions.some(
                  (o) => o.id === t.refundOf && 'categoryId' in o && o.categoryId === cat.id,
                ))),
          'Chọn danh mục đang hoạt động',
        );
      }
      if ('subcategoryId' in t && t.subcategoryId) {
        const child = s.categories
          .find((c) => c.id === t.categoryId)
          ?.subcategories?.find((c) => c.id === t.subcategoryId);
        ensure(
          child &&
            (!child.archivedAt ||
              (old &&
                'categoryId' in old &&
                old.categoryId === t.categoryId &&
                old.subcategoryId === t.subcategoryId) ||
              (t.type === 'refund' &&
                s.transactions.some(
                  (o) =>
                    o.id === t.refundOf &&
                    'categoryId' in o &&
                    o.categoryId === t.categoryId &&
                    o.subcategoryId === t.subcategoryId,
                ))),
          'Chọn mục con đang hoạt động',
        );
      }
      if (
        old?.type === 'expense' &&
        s.transactions.some((r) => r.type === 'refund' && r.refundOf === old.id)
      ) {
        ensure(
          t.type === 'expense' &&
            t.categoryId === old.categoryId &&
            t.subcategoryId === old.subcategoryId &&
            t.budgetClass === old.budgetClass &&
            t.necessity === old.necessity,
          'Hãy xóa hoàn tiền trước khi đổi danh mục, tính chất hoặc loại chi gốc',
        );
      }
      if (old?.type === 'expense' && old.wishlistId)
        ensure(
          t.type === 'expense' && t.wishlistId === old.wishlistId,
          'Không đổi liên kết món đã mua',
        );
      if (t.type === 'expense' && t.wishlistId) {
        const w = s.wishlist.find((w) => w.id === t.wishlistId);
        ensure(w && (!w.transactionId || w.transactionId === t.id), 'Món này đã được ghi chi');
        w.status = 'purchased';
        w.transactionId = t.id;
      }
      materialize(s, this.today(), t.date);
      s.transactions = s.transactions.filter((x) => x.id !== t.id);
      s.transactions.push(t);
      if (!wallet.archivedAt) setSetting(s, 'defaultWallet', t.walletId);
      if (t.type === 'expense' && !s.categories.find((c) => c.id === t.categoryId)?.archivedAt)
        setSetting(s, 'defaultCategory', t.categoryId);
      s.receipts.push({ id: operationId, resultId: t.id, fingerprint });
      return t.id;
    });
  }
  async deleteTransaction(
    id: string,
    revision: number,
    operationId = 'delete:' + id + ':' + revision,
  ) {
    return this.mutate((s) => {
      const receipt = s.receipts.find((r) => r.id === operationId);
      if (receipt) {
        ensure(
          receipt.fingerprint === canonical([id, revision]),
          'Operation ID đã dùng cho thao tác khác',
        );
        return;
      }
      const t = s.transactions.find((t) => t.id === id);
      if (!t || t.revision !== revision)
        throw new MoneyError('conflict', 'Giao dịch đã thay đổi. Hãy tải lại.');
      ensure(
        !s.transactions.some((r) => r.type === 'refund' && r.refundOf === id),
        'Hãy xóa các khoản hoàn trước khi xóa chi gốc',
      );
      s.transactions = s.transactions.filter((t) => t.id !== id);
      if (t.type === 'expense' && t.wishlistId) {
        const w = s.wishlist.find((w) => w.id === t.wishlistId)!;
        w.status = 'pending';
        delete w.transactionId;
      }
      s.receipts.push({ id: operationId, resultId: id, fingerprint: canonical([id, revision]) });
    });
  }
  async saveEntity<K extends Exclude<Store, 'transactions' | 'receipts'>>(
    store: K,
    entity: Snapshot[K][number],
  ) {
    return this.mutate((s) => {
      const value = entity as unknown as Record<string, unknown>;
      const key = store === 'settings' ? 'key' : 'id';
      const old = (s[store] as unknown as Record<string, unknown>[]).find(
        (r) => r[key] === value[key],
      );
      if (store === 'wallets' && old && old.openingBalance !== value.openingBalance)
        ensure(
          !s.transactions.some(
            (t) => t.walletId === value.id || (t.type === 'transfer' && t.toWalletId === value.id),
          ),
          'Không đổi số dư đầu khi ví đã có giao dịch',
        );
      if (store === 'wallets' && old && old.openedOn !== value.openedOn)
        ensure(
          !s.transactions.some(
            (t) => t.walletId === value.id || (t.type === 'transfer' && t.toWalletId === value.id),
          ),
          'Không đổi ngày mở ví đã có giao dịch',
        );
      if (store === 'templates') {
        for (const p of s.periods)
          s.receipts.push(
            ...(s.receipts.some((r) => r.id === `generated:${value.id}:${p.id}`)
              ? []
              : [{ id: `generated:${value.id}:${p.id}`, resultId: '', fingerprint: 'generated' }]),
          );
      }
      (s[store] as unknown[]) = (s[store] as unknown as Record<string, unknown>[]).filter(
        (r) => r[key] !== value[key],
      );
      const stored =
        store === 'categories' && old
          ? { ...entity, ...(old.subcategories ? { subcategories: old.subcategories } : {}) }
          : store === 'templates'
            ? {
                ...entity,
                startsOn: old
                  ? old.startsOn
                  : (s.periods.find((p) => inPeriod(this.today(), p))?.endExclusive ??
                    nextAnchor(this.today(), Number(setting(s, 'cycleDay') ?? 1))),
              }
            : store === 'wishlist' && old
              ? { ...entity, createdAt: old.createdAt, reviewAfter: old.reviewAfter }
              : entity;
      (s[store] as unknown[]).push(stored);
      if (store === 'wallets' && value.archivedAt && setting(s, 'defaultWallet') === value.id) {
        s.settings = s.settings.filter((x) => x.key !== 'defaultWallet');
        const fallback = s.wallets.find((w) => !w.archivedAt);
        if (fallback) setSetting(s, 'defaultWallet', fallback.id);
      }
      if (store === 'categories' && value.archivedAt && setting(s, 'defaultCategory') === value.id)
        s.settings = s.settings.filter((x) => x.key !== 'defaultCategory');
    });
  }
  async deleteEntity(
    store:
      | 'wallets'
      | 'categories'
      | 'obligations'
      | 'reserves'
      | 'templates'
      | 'categoryCaps'
      | 'wishlist',
    id: string,
  ) {
    return this.mutate((s) => {
      if (store === 'wallets')
        ensure(
          !s.transactions.some(
            (t) => t.walletId === id || (t.type === 'transfer' && t.toWalletId === id),
          ),
          'Ví đã có lịch sử: hãy lưu trữ thay vì xóa',
        );
      if (store === 'categories')
        ensure(
          !s.transactions.some((t) => 'categoryId' in t && t.categoryId === id),
          'Danh mục đã dùng: hãy lưu trữ',
        );
      (s[store] as unknown[]) = (s[store] as { id: string }[]).filter((x) => x.id !== id);
      for (const k of ['defaultWallet', 'defaultCategory'] as const)
        if (setting(s, k) === id) s.settings = s.settings.filter((x) => x.key !== k);
    });
  }
  async reconcile(walletId: string, actual: number, expected: number, operationId: string) {
    return this.mutate((s) => {
      const receipt = s.receipts.find((r) => r.id === operationId);
      if (receipt) {
        ensure(
          receipt.fingerprint === canonical([walletId, actual, expected]),
          'Operation ID đã dùng cho thao tác khác',
        );
        return receipt.resultId;
      }
      ensure(
        Number.isSafeInteger(actual) && Math.abs(actual) <= 1e12,
        'Số dư thực tế không hợp lệ',
      );
      const balance = balances(s).get(walletId);
      ensure(balance !== undefined, 'Không tìm thấy ví');
      if (balance !== expected)
        throw new MoneyError(
          'conflict',
          `Số dư đã thay đổi thành ${balance}. Hãy xem và xác nhận chênh lệch mới.`,
        );
      const delta = sum([actual, -balance]);
      if (delta === 0) return '';
      const now = this.clock.now().toISOString(),
        id = uid();
      s.transactions.push({
        id,
        operationId,
        type: 'adjustment',
        amount: Math.abs(delta),
        adjustmentSign: delta > 0 ? 1 : -1,
        walletId,
        date: this.today(),
        createdAt: now,
        updatedAt: now,
        revision: 1,
      });
      materialize(s, this.today());
      s.receipts.push({
        id: operationId,
        resultId: id,
        fingerprint: canonical([walletId, actual, expected]),
      });
      return id;
    });
  }
  async changeCycle(day: number) {
    return this.mutate((s) => {
      ensure(Number.isInteger(day) && day >= 1 && day <= 31, 'Ngày chu kỳ từ 1 đến 31');
      materialize(s, this.today());
      const p = s.periods.find((p) => inPeriod(this.today(), p))!;
      setSetting(s, 'pendingCycle', { day, effectiveOn: p.endExclusive });
    });
  }
  async replace(data: unknown) {
    const valid = validate(data, this.today());
    return this.db.atomic(async (session) => {
      for (const k of Object.keys(valid) as Store[]) {
        await session.table(k).clear();
        if (valid[k].length)
          await session.table(k).bulkPut(valid[k] as unknown as Record<string, unknown>[]);
      }
    });
  }
}
