// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const calls = vi.hoisted(() => ({ set: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor/preferences', () => ({
  Preferences: { set: calls.set, get: vi.fn().mockResolvedValue({ value: null }) },
}));
import { clearDrafts, flushDrafts, readDraft, writeDraft } from '../../src/infrastructure/drafts';
const key = 'money-draft:transaction';
beforeEach(() => {
  calls.set.mockReset().mockResolvedValue(undefined);
});
afterEach(async () => {
  delete window.MoneyDraftStore;
  calls.set.mockReset().mockResolvedValue(undefined);
  await clearDrafts();
});
it('REG-0123 each keystroke is stored before writeDraft returns, without the queued bridge', async () => {
  const disk: string[] = [];
  window.MoneyDraftStore = {
    save: (v) => {
      disk.push(v);
      return true;
    },
  };
  for (const text of ['g', 'gh', 'ghi']) {
    writeDraft(key, text);
    expect(JSON.parse(disk.at(-1)!)).toEqual({ [key]: text });
  }
  await flushDrafts();
  expect(calls.set).not.toHaveBeenCalled();
});
it.each([
  ['refuses', () => false],
  [
    'throws',
    () => {
      throw new Error('gone');
    },
  ],
])(
  'REG-0123 when the host %s, the queued write takes over and later text never regresses',
  async (_, save) => {
    let disk = '';
    let release = () => {};
    calls.set.mockImplementation(
      ({ value }: { value: string }) =>
        new Promise<void>((done) => {
          release = () => {
            disk = value;
            done();
          };
        }),
    );
    window.MoneyDraftStore = { save };
    writeDraft(key, 'cũ');
    await vi.waitFor(() => expect(calls.set).toHaveBeenCalledTimes(1));
    // The host works again while the older write is still in flight.
    window.MoneyDraftStore = {
      save: (v) => {
        disk = v;
        return true;
      },
    };
    writeDraft(key, 'mới');
    expect(readDraft(key)).toBe('mới');
    release();
    await vi.waitFor(() => expect(calls.set).toHaveBeenCalledTimes(2));
    release();
    await flushDrafts();
    expect(JSON.parse(disk)).toEqual({ [key]: 'mới' });
    calls.set.mockReset().mockResolvedValue(undefined);
    writeDraft(key, 'cuối');
    expect(JSON.parse(disk)).toEqual({ [key]: 'cuối' });
    expect(calls.set).not.toHaveBeenCalled();
  },
);
it('REG-0123 a direct save clears an earlier failure and reports recovery once', async () => {
  const events: string[] = [];
  const failed = () => events.push('failed'),
    saved = () => events.push('saved');
  window.addEventListener('money-draft-error', failed);
  window.addEventListener('money-draft-saved', saved);
  calls.set.mockRejectedValue(new Error('full'));
  writeDraft(key, 'a');
  await vi.waitFor(() => expect(events).toEqual(['failed']));
  window.MoneyDraftStore = { save: () => true };
  writeDraft(key, 'ab');
  expect(events).toEqual(['failed', 'saved']);
  await flushDrafts();
  window.removeEventListener('money-draft-error', failed);
  window.removeEventListener('money-draft-saved', saved);
});
