import { MoneyError, sum, type Snapshot } from '../domain/model';

export type AdvisoryCap = Pick<Snapshot['categoryCaps'][number], 'limit'>;

/** Advisory allocation only. This never changes cash, ledger or backup validity. */
export function planAllocation(
  cap: number | null,
  caps: readonly AdvisoryCap[],
): { ok: true; allocated: number; unallocated: number | null } | { ok: false } {
  try {
    const allocated = sum(caps.map((c) => c.limit));
    return { ok: true, allocated, unallocated: cap === null ? null : sum([cap, -allocated]) };
  } catch (error) {
    if (!(error instanceof MoneyError)) throw error;
    return { ok: false };
  }
}
