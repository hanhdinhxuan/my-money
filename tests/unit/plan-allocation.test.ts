import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { planAllocation } from '../../src/features/plan-allocation';
describe('REG-0077 advisory category allocation is separate from cash', () => {
  it.each([
    [null, [], { ok: true, allocated: 0, unallocated: null }],
    [0, [], { ok: true, allocated: 0, unallocated: 0 }],
    [4500000, [1500000], { ok: true, allocated: 1500000, unallocated: 3000000 }],
    [4500000, [1500000, 3000000], { ok: true, allocated: 4500000, unallocated: 0 }],
    [4500000, [3000000, 2000000], { ok: true, allocated: 5000000, unallocated: -500000 }],
    [0, [1], { ok: true, allocated: 1, unallocated: -1 }],
  ] as const)('cap%s with limits%s', (cap, limits, expected) => {
    const caps = limits.map((limit) => ({ limit }));
    const before = structuredClone(caps);
    expect(planAllocation(cap, caps)).toEqual(expected);
    expect(caps).toEqual(before);
  });
  it('a valid individual-cap collection with unsafe aggregate has an explicit fallback', () => {
    const caps = Array.from({ length: 10000 }, () => ({ limit: 1000000000000 }));
    expect(planAllocation(4500000, caps)).toEqual({ ok: false });
    expect(caps.every((c) => c.limit === 1000000000000)).toBe(true);
  });
  it('1000 independent BigInt allocation oracles retain signed remainder and immutable inputs', () => {
    fc.assert(
      fc.property(
        fc.option(fc.integer({ min: 0, max: 1000000000000 }), { nil: null }),
        fc.array(fc.integer({ min: 0, max: 1000000000000 }), { maxLength: 256 }),
        (cap, limits) => {
          const total = limits.reduce((a, n) => a + BigInt(n), 0n);
          const caps = limits.map((limit) => ({ limit }));
          expect(planAllocation(cap, caps)).toEqual({
            ok: true,
            allocated: Number(total),
            unallocated: cap === null ? null : Number(BigInt(cap) - total),
          });
          expect(caps.map((c) => c.limit)).toEqual(limits);
        },
      ),
      { numRuns: 1000, seed: 20261130 },
    );
  });
});
