import { MoneyError } from '../domain/model';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
const native = Capacitor.isNativePlatform(),
  storageKey = 'money-draft-state-v1';
const cache = new Map<string, string>();
// Browser fallback holds only failed mutations; successful reads stay authoritative in localStorage.
const browserPending = new Map<string, string | null>();
const signalDraftError = () => window.dispatchEvent(new Event('money-draft-error'));
function persistBrowser(key: string, value: string | null) {
  const hadFailure = failure !== undefined;
  browserPending.set(key, value);
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    browserPending.delete(key);
  } catch (error) {
    failure = error;
    signalDraftError();
    return;
  }
  if (!browserPending.size) {
    failure = undefined;
    if (hadFailure) window.dispatchEvent(new Event('money-draft-saved'));
  }
}
let pending: Promise<void> = Promise.resolve();
let failure: unknown;
let sequence = 0;
/** Android host object: commits to device storage before returning. Absent on other platforms. */
declare global {
  interface Window {
    MoneyDraftStore?: { save(value: string): boolean };
  }
}
let queued = 0;
function saveNow(value: string) {
  try {
    return window.MoneyDraftStore?.save(value) === true;
  } catch {
    return false;
  }
}
function persist() {
  const value = JSON.stringify(Object.fromEntries(cache)),
    issued = ++sequence;
  // Never overtake a queued write: it would land later and restore older text.
  if (!queued && saveNow(value)) {
    const hadFailure = failure !== undefined;
    failure = undefined;
    if (hadFailure) window.dispatchEvent(new Event('money-draft-saved'));
    return;
  }
  queued++;
  pending = pending
    .then(() => Preferences.set({ key: storageKey, value }))
    .then(
      () => {
        queued--;
        if (issued === sequence) {
          const hadFailure = failure !== undefined;
          failure = undefined;
          if (hadFailure) window.dispatchEvent(new Event('money-draft-saved'));
        }
      },
      (error) => {
        queued--;
        failure = error;
        window.dispatchEvent(new Event('money-draft-error'));
      },
    );
}
export class DraftStorageError extends Error {
  constructor() {
    super(
      'Không đọc được bản nháp trên thiết bị. Giao dịch đã ghi vẫn được giữ nguyên. Bạn có thể xuất backup dữ liệu trước khi khôi phục bản nháp.',
    );
  }
}
function parseEnvelope(raw: string) {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new DraftStorageError();
  const next = new Map<string, string>();
  for (const [key, value] of Object.entries(parsed)) {
    if (!key.startsWith('money-draft:') || typeof value !== 'string') throw new DraftStorageError();
    const draft: unknown = JSON.parse(value);
    if (
      !draft ||
      typeof draft !== 'object' ||
      Array.isArray(draft) ||
      Object.values(draft).some((v) => typeof v !== 'string')
    )
      throw new DraftStorageError();
    const fields = draft as Record<string, string>;
    if ('saveAttempted' in fields && fields.saveAttempted !== 'true') throw new DraftStorageError();
    if (
      fields.saveAttempted === 'true' &&
      (!fields.operationId?.trim() ||
        (key.startsWith('money-draft:entity:') && !fields._entityId?.trim()))
    )
      throw new DraftStorageError();
    next.set(key, value);
  }
  return next;
}
export async function initializeDrafts() {
  if (!native) return;
  try {
    const { value } = await Preferences.get({ key: storageKey });
    if (value !== null) {
      const next = parseEnvelope(value);
      cache.clear();
      for (const [key, entry] of next) cache.set(key, entry);
    } else {
      const raw = Object.fromEntries(
        Object.keys(localStorage)
          .filter((key) => key.startsWith('money-draft:'))
          .map((key) => [key, localStorage.getItem(key)]),
      );
      const next = parseEnvelope(JSON.stringify(raw));
      cache.clear();
      for (const [key, entry] of next) cache.set(key, entry);
      if (cache.size) {
        persist();
        await flushDrafts();
      }
    }
  } catch {
    throw new DraftStorageError();
  }
}
/** Explicit recovery only: preserve the exact unreadable envelope before replacing it. */
export async function quarantineNativeDraft() {
  if (!native) throw new DraftStorageError();
  await pending;
  const { value: active } = await Preferences.get({ key: storageKey });
  const legacy = () =>
    Object.fromEntries(
      Object.keys(localStorage)
        .filter((key) => key.startsWith('money-draft:'))
        .sort()
        .map((key) => [key, localStorage.getItem(key)]),
    );
  const raw = active === null ? JSON.stringify(legacy()) : active;
  let invalid = false;
  try {
    parseEnvelope(raw);
  } catch {
    invalid = true;
  }
  if (!invalid)
    throw new MoneyError(
      'conflict',
      'Bản nháp đã đọc được hoặc đã thay đổi. Hãy thử mở lại dữ liệu trước.',
    );
  const key = 'money-draft-recovery:' + crypto.randomUUID();
  await Preferences.set({ key, value: raw });
  if ((await Preferences.get({ key })).value !== raw)
    throw new MoneyError(
      'storage',
      'Chưa xác nhận được bản sao bản nháp lỗi. Bản nháp đang dùng chưa thay đổi.',
    );
  if (
    (await Preferences.get({ key: storageKey })).value !== active ||
    (active === null && JSON.stringify(legacy()) !== raw)
  )
    throw new MoneyError('conflict', 'Bản nháp đã thay đổi. Hãy thử lại để giữ dữ liệu mới nhất.');
  await Preferences.set({ key: storageKey, value: '{}' });
  if ((await Preferences.get({ key: storageKey })).value !== '{}') throw new DraftStorageError();
  cache.clear();
  failure = undefined;
  sequence++;
}

export function readDraft(key: string) {
  if (native) return cache.get(key) ?? null;
  if (browserPending.has(key)) return browserPending.get(key) ?? null;
  try {
    return localStorage.getItem(key);
  } catch (error) {
    signalDraftError();
    throw error;
  }
}
export function writeDraft(key: string, value: string) {
  if (!native) {
    persistBrowser(key, value);
    return;
  }
  cache.set(key, value);
  persist();
}
export function removeDraft(key: string) {
  if (!native) {
    persistBrowser(key, null);
    return;
  }
  cache.delete(key);
  persist();
}
export async function flushDrafts() {
  if (!native) {
    for (const [key, value] of [...browserPending]) persistBrowser(key, value);
    if (browserPending.size) throw failure;
    return;
  }
  await pending;
  if (failure) {
    persist();
    await pending;
  }
  if (failure) throw failure;
}
export async function clearDrafts() {
  if (native) {
    cache.clear();
    persist();
    await flushDrafts();
  } else {
    const keys = new Set([...Object.keys(localStorage), ...browserPending.keys()]);
    for (const key of keys) if (key.startsWith('money-draft:')) removeDraft(key);
    await flushDrafts();
  }
}
export function readDraftObject(key: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(readDraft(key) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const result = Object.fromEntries(
      Object.entries(value).filter(([, v]) => typeof v === 'string'),
    ) as Record<string, string>;
    if (result.saveAttempted !== 'true') {
      delete result.operationId;
      delete result._entityId;
    }
    return result;
  } catch {
    return {};
  }
}

/** Snapshot separately stored drafts before a destructive data operation. Never ledger data. */
export function snapshotDrafts(): Record<string, string> {
  if (native) return Object.fromEntries(cache);
  const result: Record<string, string> = Object.create(null);
  for (const key of new Set([...Object.keys(localStorage), ...browserPending.keys()])) {
    if (!key.startsWith('money-draft:')) continue;
    const value = readDraft(key);
    if (value !== null) result[key] = value;
  }
  return result;
}
export async function restoreDrafts(snapshot: Record<string, string>) {
  if (native) {
    cache.clear();
    for (const [key, value] of Object.entries(snapshot)) cache.set(key, value);
    persist();
  } else for (const [key, value] of Object.entries(snapshot)) writeDraft(key, value);
  await flushDrafts();
}
