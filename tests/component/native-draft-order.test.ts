// @vitest-environment jsdom
import { it, expect, vi } from 'vitest';
const calls = vi.hoisted(() => ({ set: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor/preferences', () => ({
  Preferences: { set: calls.set, get: vi.fn().mockResolvedValue({ value: null }) },
}));
import { writeDraft, removeDraft, readDraft, flushDrafts } from '../../src/infrastructure/drafts';
it('REG-0044 native draft writes are ordered; failed older write is superseded only by actual latest persistence', async () => {
  const releases: { resolve: () => void; reject: (error: Error) => void }[] = [];
  calls.set.mockImplementation(
    () => new Promise<void>((resolve, reject) => releases.push({ resolve, reject })),
  );
  const events: string[] = [];
  const failed = () => events.push('failed'),
    saved = () => events.push('saved');
  window.addEventListener('money-draft-error', failed);
  window.addEventListener('money-draft-saved', saved);
  try {
    writeDraft('money-draft:ordered', 'one');
    writeDraft('money-draft:ordered', 'two');
    await vi.waitFor(() => expect(calls.set).toHaveBeenCalledTimes(1));
    expect(JSON.parse(calls.set.mock.calls[0][0].value)).toEqual({ 'money-draft:ordered': 'one' });
    expect(readDraft('money-draft:ordered')).toBe('two');
    releases[0].reject(new Error('Synthetic older native write failed'));
    await vi.waitFor(() => expect(calls.set).toHaveBeenCalledTimes(2));
    expect(events).toEqual(['failed']);
    expect(JSON.parse(calls.set.mock.calls[1][0].value)).toEqual({ 'money-draft:ordered': 'two' });
    releases[1].resolve();
    await flushDrafts();
    expect(events).toEqual(['failed', 'saved']);
    removeDraft('money-draft:ordered');
    await vi.waitFor(() => expect(calls.set).toHaveBeenCalledTimes(3));
    expect(JSON.parse(calls.set.mock.calls[2][0].value)).toEqual({});
    releases[2].resolve();
    await flushDrafts();
    expect(readDraft('money-draft:ordered')).toBeNull();
  } finally {
    for (const release of releases) release.resolve();
    await flushDrafts();
    window.removeEventListener('money-draft-error', failed);
    window.removeEventListener('money-draft-saved', saved);
  }
});
