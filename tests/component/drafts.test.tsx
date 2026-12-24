// @vitest-environment jsdom
import { transactionSaveName } from '../transaction-ui';
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { writeDraft, readDraft, removeDraft, flushDrafts } from '../../src/infrastructure/drafts';
import { TransactionForm } from '../../src/features/TransactionForm';
import { Commands } from '../../src/application/commands';
import { MoneyDB } from '../../src/infrastructure/db';
import { fixture, clock } from '../fixture';
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await flushDrafts();
  localStorage.clear();
});
it('REG-0031 quota preserves latest draft in memory; flush fails until real persistence recovers', async () => {
  const key = 'money-draft:quota-test';
  const events = vi.fn();
  window.addEventListener('money-draft-error', events);
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Synthetic quota', 'QuotaExceededError');
  });
  try {
    expect(() => writeDraft(key, 'first')).not.toThrow();
    expect(() => writeDraft(key, 'latest')).not.toThrow();
    expect(readDraft(key)).toBe('latest');
    expect(localStorage.getItem(key)).toBeNull();
    await expect(flushDrafts()).rejects.toThrow();
    expect(events).toHaveBeenCalled();
    set.mockRestore();
    await flushDrafts();
    expect(localStorage.getItem(key)).toBe('latest');
    expect(readDraft(key)).toBe('latest');
    removeDraft(key);
    expect(readDraft(key)).toBeNull();
  } finally {
    set.mockRestore();
    await flushDrafts();
    window.removeEventListener('money-draft-error', events);
  }
});
it('REG-0031 denied draft removal remains pending and retries without resurrecting visible draft', async () => {
  const key = 'money-draft:remove-test';
  writeDraft(key, 'old');
  const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new DOMException('Synthetic denied', 'SecurityError');
  });
  try {
    expect(() => removeDraft(key)).not.toThrow();
    expect(readDraft(key)).toBeNull();
    expect(localStorage.getItem(key)).toBe('old');
    await expect(flushDrafts()).rejects.toThrow();
    remove.mockRestore();
    await flushDrafts();
    expect(localStorage.getItem(key)).toBeNull();
  } finally {
    remove.mockRestore();
    await flushDrafts();
  }
});
it('REG-0031 field edits remain visible; failed metadata flush blocks ledger and retry saves once', async () => {
  const db = new MoneyDB('draft-denial-' + crypto.randomUUID()),
    commands = new Commands(db, clock);
  await commands.replace(fixture());
  const saved = vi.fn();
  const write = vi.spyOn(commands, 'saveTransaction');
  render(
    <TransactionForm
      s={fixture()}
      commands={commands}
      intent={{}}
      onSaved={saved}
      onDirty={() => {}}
    />,
  );
  const before = await db.snapshot();
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Synthetic quota', 'QuotaExceededError');
  });
  try {
    fireEvent.change(screen.getByRole('textbox', { name: 'Số tiền (đ)' }), {
      target: { value: '50000' },
    });
    expect(screen.getByRole('textbox', { name: 'Số tiền (đ)' })).toHaveValue('50.000');
    fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
    await screen.findByRole('alert');
    expect(write).not.toHaveBeenCalled();
    expect(await db.snapshot()).toEqual(before);
    expect(JSON.parse(readDraft('money-draft:transaction')!).saveAttempted).toBe('true');
    set.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: transactionSaveName }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(write).toHaveBeenCalledTimes(1);
    const after = await db.snapshot();
    expect(after.transactions).toHaveLength(1);
    expect(after.transactions[0].amount).toBe(50000);
  } finally {
    set.mockRestore();
    await flushDrafts();
    db.close();
    await db.delete();
  }
});
