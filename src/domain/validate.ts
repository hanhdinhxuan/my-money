import { categoryNameKey } from './category-catalog';
import { ensure, snapshotSchema, sum, inPeriod, setting, type Snapshot } from './model';
import { balances, report, obligationPaid, reserveFulfilled, overview } from './finance';
export function validate(input: unknown, today: string): Snapshot {
  const s = snapshotSchema.parse(input);
  for (const [store, rows] of Object.entries(s)) {
    const seen = new Set<string>();
    for (const r of rows) {
      const id = 'id' in r ? r.id : 'key' in r ? r.key : '';
      ensure(!seen.has(id), `ID trùng trong ${store}`);
      seen.add(id);
    }
  }
  const wallets = new Map(s.wallets.map((w) => [w.id, w])),
    cats = new Map(s.categories.map((c) => [c.id, c])),
    tx = new Map(s.transactions.map((t) => [t.id, t])),
    periods = new Map(s.periods.map((p) => [p.id, p]));
  const obligations = new Map(s.obligations.map((o) => [o.id, o])),
    reserves = new Map(s.reserves.map((r) => [r.id, r])),
    wish = new Map(s.wishlist.map((w) => [w.id, w])),
    templates = new Map(s.templates.map((t) => [t.id, t]));
  const ps = [...s.periods].sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 0; i < ps.length; i++) {
    ensure(ps[i].start < ps[i].endExclusive, 'Kỳ phải có ngày bắt đầu trước ngày kết thúc');
    if (i)
      ensure(
        ps[i - 1].endExclusive === ps[i].start,
        'Các kỳ không được trùng hoặc có khoảng trống',
      );
  }
  const unique = (items: string[], label: string) =>
    ensure(new Set(items).size === items.length, label);
  unique(
    s.transactions.map((t) => t.operationId),
    'Operation ID trùng',
  );
  unique(
    ps.map((p) => p.start),
    'Kỳ trùng',
  );
  unique(
    s.categoryCaps.map((c) => c.periodId + ':' + c.categoryId),
    'Hạn mức danh mục trùng',
  );
  unique(
    s.obligations.filter((o) => o.templateId).map((o) => o.templateId + ':' + o.periodId),
    'Nghĩa vụ định kỳ trùng',
  );
  for (const c of s.categories) {
    unique(
      (c.subcategories ?? []).map((x) => x.id),
      'ID mục con trùng',
    );
    unique(
      (c.subcategories ?? []).map((x) => categoryNameKey(x.name)),
      'Tên mục con trùng',
    );
  }
  const catalog = setting(s, 'categoryCatalogVersion');
  ensure(catalog === undefined || catalog === 1, 'Phiên bản danh mục không hợp lệ');
  for (const w of s.wallets) ensure(w.openedOn <= today, 'Ngày mở ví trong tương lai');
  for (const c of s.categoryCaps)
    ensure(
      periods.has(c.periodId) && cats.get(c.categoryId)?.type === 'expense',
      'Hạn mức tham chiếu không hợp lệ',
    );
  for (const o of s.obligations) {
    ensure(
      periods.has(o.periodId) && inPeriod(o.dueDate, periods.get(o.periodId)!),
      'Ngày đến hạn phải trong kỳ',
    );
    ensure(!o.templateId || templates.has(o.templateId), 'Template không tồn tại');
    ensure(Boolean(o.waivedAt) === Boolean(o.waiverReason), 'Miễn nghĩa vụ phải ghi lý do');
  }
  for (const r of s.reserves) ensure(periods.has(r.periodId), 'Kỳ để dành không tồn tại');
  for (const t of s.templates)
    ensure(
      !t.categoryId || cats.get(t.categoryId)?.type === 'expense',
      'Danh mục template không hợp lệ',
    );
  const refundTotals = new Map<string, number>();
  for (const t of s.transactions) {
    const w = wallets.get(t.walletId);
    ensure(w, 'Ví không tồn tại');
    ensure(t.date <= today && t.date >= w.openedOn, 'Ngày giao dịch ngoài thời gian hợp lệ');
    ensure(
      ps.some((p) => inPeriod(t.date, p)),
      'Giao dịch không thuộc kỳ nào',
    );
    if (t.type === 'transfer') {
      const to = wallets.get(t.toWalletId);
      ensure(to && to.id !== w.id && t.date >= to.openedOn, 'Ví nhận hoặc ngày không hợp lệ');
      if (t.reserveId) {
        const r = reserves.get(t.reserveId);
        ensure(
          r && !w.protected && to.protected && inPeriod(t.date, periods.get(r.periodId)!),
          'Khoản để dành cần chuyển từ ví dùng sang ví để riêng, trong cùng kỳ',
        );
      }
    }
    if (t.type === 'income' || t.type === 'expense' || t.type === 'refund') {
      ensure(
        cats.get(t.categoryId)?.type === (t.type === 'income' ? 'income' : 'expense'),
        'Danh mục không hợp lệ',
      );
      if (t.subcategoryId)
        ensure(
          cats.get(t.categoryId)?.subcategories?.some((c) => c.id === t.subcategoryId),
          'Mục con không thuộc danh mục',
        );
    }
    if (t.type === 'expense') {
      if (t.obligationId) {
        const o = obligations.get(t.obligationId);
        ensure(
          o && t.budgetClass === 'fixed' && periods.get(o.periodId)!.start <= t.date,
          'Liên kết nghĩa vụ không hợp lệ',
        );
      }
      if (t.wishlistId) {
        const w = wish.get(t.wishlistId);
        ensure(
          w?.status === 'purchased' && w.transactionId === t.id,
          'Liên kết wishlist không hợp lệ',
        );
      }
    }
    if (t.type === 'refund') {
      const original = tx.get(t.refundOf);
      ensure(original?.type === 'expense', 'Chỉ hoàn cho giao dịch chi');
      ensure(
        t.date >= original.date &&
          t.categoryId === original.categoryId &&
          t.subcategoryId === original.subcategoryId &&
          t.budgetClass === original.budgetClass &&
          t.necessity === original.necessity,
        'Hoàn tiền phải kế thừa chi gốc và không trước ngày chi',
      );
      refundTotals.set(original.id, sum([refundTotals.get(original.id) ?? 0, t.amount]));
      ensure(refundTotals.get(original.id)! <= original.amount, 'Tổng hoàn vượt số tiền chi');
    }
  }
  for (const w of s.wishlist) {
    ensure(w.reviewAfter >= w.createdAt, 'Thời gian chờ không hợp lệ');
    ensure(
      (w.status === 'purchased') === Boolean(w.transactionId),
      'Trạng thái wishlist không hợp lệ',
    );
    if (w.transactionId) {
      const t = tx.get(w.transactionId);
      ensure(t?.type === 'expense' && t.wishlistId === w.id, 'Liên kết wishlist thiếu chiều ngược');
    }
  }
  const b = balances(s);
  for (const w of s.wallets)
    ensure(
      !w.archivedAt || b.get(w.id) === 0,
      'Ví đã lưu trữ phải có số dư 0. Hãy khôi phục ví trước khi sửa.',
    );
  sum(b.values());
  sum(s.wallets.filter((w) => !w.protected).map((w) => b.get(w.id)!));
  sum(s.wallets.filter((w) => w.protected).map((w) => b.get(w.id)!));
  // Validate aggregate arithmetic even when values cancel in the final balance.
  sum(s.transactions.filter((t) => t.type === 'income').map((t) => t.amount));
  sum(s.transactions.filter((t) => t.type === 'expense').map((t) => t.amount));
  for (const p of ps) {
    report(s, p);
    sum(s.obligations.filter((o) => o.periodId === p.id).map((o) => o.plannedAmount));
    sum(s.reserves.filter((r) => r.periodId === p.id).map((r) => r.plannedAmount));
  }
  for (const o of s.obligations) obligationPaid(s, o.id);
  for (const r of s.reserves) reserveFulfilled(s, r.id);
  for (const p of ps) overview(s, p, p.start);
  const cycle = setting(s, 'cycleDay');
  ensure(
    cycle === undefined ||
      (typeof cycle === 'number' && Number.isInteger(cycle) && cycle >= 1 && cycle <= 31),
    'Ngày chu kỳ không hợp lệ',
  );
  ensure(
    setting(s, 'currency') === undefined || setting(s, 'currency') === 'VND',
    'Chỉ hỗ trợ VND',
  );
  for (const key of ['defaultWallet', 'defaultCategory']) {
    const v = setting(s, key);
    ensure(
      v === undefined ||
        (typeof v === 'string' && (key === 'defaultWallet' ? wallets.has(v) : cats.has(v))),
      'Mặc định không hợp lệ',
    );
  }
  const pending = setting(s, 'pendingCycle');
  ensure(
    pending === undefined ||
      (typeof pending === 'object' && ps.some((p) => p.endExclusive === pending.effectiveOn)),
    'Đổi chu kỳ không hợp lệ',
  );
  ensure(
    setting(s, 'onboarded') === undefined || typeof setting(s, 'onboarded') === 'boolean',
    'Trạng thái khởi tạo sai',
  );
  const backup = setting(s, 'backupAt');
  ensure(
    backup === undefined || (typeof backup === 'string' && !Number.isNaN(Date.parse(backup))),
    'Ngày sao lưu sai',
  );
  return s;
}
