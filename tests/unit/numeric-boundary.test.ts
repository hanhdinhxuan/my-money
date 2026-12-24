import { it, expect } from 'vitest';
import fc from 'fast-check';
import { sum } from '../../src/domain/model';
import { validate } from '../../src/domain/validate';
import { report } from '../../src/domain/finance';
import { fixture, tx } from '../fixture';
it('REG-0100 checked sums agree with BigInt around MAX_SAFE_INTEGER for 1000 biased boundaries', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 0, max: 1000000 }),
      fc.integer({ min: -2, max: 2 }),
      (headroom, offset) => {
        const a = Number.MAX_SAFE_INTEGER - headroom,
          b = headroom + offset,
          expected = BigInt(a) + BigInt(b);
        if (expected > BigInt(Number.MAX_SAFE_INTEGER)) expect(() => sum([a, b])).toThrow();
        else expect(sum([a, b])).toBe(Number(expected));
      },
    ),
    { numRuns: 1000, seed: 20261204 },
  );
});
for (const offset of [-2, -1, 0, 1, 2])
  it('REG-0100 full ledger aggregate safe boundary offset ' + offset, () => {
    const s = fixture(),
      base = 9007n * 1000000000000n,
      remaining = BigInt(Number.MAX_SAFE_INTEGER) - base + BigInt(offset);
    s.obligations = [];
    s.reserves = [];
    s.transactions = Array.from({ length: 9007 }, (_, i) =>
      tx({ id: 'large-' + i, amount: 1000000000000 }),
    );
    s.transactions.push(tx({ id: 'boundary', amount: Number(remaining) }));
    const before = JSON.stringify(s);
    if (offset > 0) expect(() => validate(s, '2026-11-30')).toThrow();
    else {
      expect(validate(s, '2026-11-30').transactions).toHaveLength(9008);
      expect(report(s, s.periods[0]).grossExpense).toBe(Number(base + remaining));
    }
    expect(JSON.stringify(s)).toBe(before);
  });
