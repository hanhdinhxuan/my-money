import { it, expect } from 'vitest';
import { fixture, tx, now } from '../fixture';
import { validate } from '../../src/domain/validate';
import { setSetting, emptySnapshot, type Snapshot } from '../../src/domain/model';
const invalid: [string, (s: Snapshot) => void][] = [
  ['duplicate IDs', (s) => s.wallets.push(s.wallets[0])],
  ['opened future', (s) => (s.wallets[0].openedOn = '2026-12-01')],
  [
    'caps missing period',
    (s) => s.categoryCaps.push({ id: 'c', periodId: 'no', categoryId: 'food', limit: 1 }),
  ],
  [
    'caps income category',
    (s) =>
      s.categoryCaps.push({ id: 'c', periodId: s.periods[0].id, categoryId: 'salary', limit: 1 }),
  ],
  ['obligation missing period', (s) => (s.obligations[0].periodId = 'no')],
  ['obligation due outside', (s) => (s.obligations[0].dueDate = '2026-12-01')],
  ['obligation missing template', (s) => (s.obligations[0].templateId = 'no')],
  ['waived without reason', (s) => (s.obligations[0].waivedAt = now)],
  ['reason without waiver', (s) => (s.obligations[0].waiverReason = 'reason')],
  ['reserve missing period', (s) => (s.reserves[0].periodId = 'no')],
  [
    'template income category',
    (s) =>
      (s.templates = [
        {
          id: 't',
          name: 'Template',
          dayOfMonth: 1,
          defaultAmount: 1,
          active: true,
          categoryId: 'salary',
        },
      ]),
  ],
  ['transaction missing wallet', (s) => (s.transactions = [tx({ walletId: 'none' })])],
  ['transaction missing period', (s) => (s.transactions = [tx({ date: '2026-01-01' })])],
  [
    'transfer missing destination',
    (s) => (s.transactions = [tx({ type: 'transfer', toWalletId: 'no' })]),
  ],
  [
    'transfer destination opened after date',
    (s) => {
      s.wallets[1].openedOn = '2026-11-30';
      s.transactions = [tx({ type: 'transfer', toWalletId: 'b', date: '2026-11-29' })];
    },
  ],
  [
    'reserve missing target',
    (s) => (s.transactions = [tx({ type: 'transfer', toWalletId: 'b', reserveId: 'no' })]),
  ],
  [
    'reserve source protected',
    (s) =>
      (s.transactions = [
        tx({ type: 'transfer', walletId: 'b', toWalletId: 'a', reserveId: 'reserve' }),
      ]),
  ],
  [
    'reserve destination liquid',
    (s) => {
      s.wallets[1].protected = false;
      s.transactions = [tx({ type: 'transfer', toWalletId: 'b', reserveId: 'reserve' })];
    },
  ],
  [
    'obligation missing link',
    (s) => (s.transactions = [tx({ budgetClass: 'fixed', obligationId: 'no' })]),
  ],
  ['flexible with obligation', (s) => (s.transactions = [tx({ obligationId: 'rent' })])],
  [
    'future obligation link',
    (s) => {
      s.periods.push({
        id: 'dec',
        start: '2026-12-01',
        endExclusive: '2027-01-01',
        flexibleLimit: null,
      });
      s.obligations[0].periodId = 'dec';
      s.obligations[0].dueDate = '2026-12-05';
      s.transactions = [tx({ budgetClass: 'fixed', obligationId: 'rent' })];
    },
  ],
  ['expense missing wishlist', (s) => (s.transactions = [tx({ wishlistId: 'no' })])],
  ['refund original missing', (s) => (s.transactions = [tx({ type: 'refund', refundOf: 'no' })])],
  [
    'refund category mismatch',
    (s) => {
      s.categories.push({ ...s.categories[0], id: 'other' });
      s.transactions = [
        tx({ id: 'e' }),
        tx({ type: 'refund', refundOf: 'e', categoryId: 'other' }),
      ];
    },
  ],
  [
    'wishlist invalid time',
    (s) =>
      (s.wishlist = [
        {
          id: 'w',
          name: 'Wish',
          estimatedAmount: 1,
          createdAt: now,
          reviewAfter: '2026-01-01T00:00:00.000Z',
          status: 'pending',
        },
      ]),
  ],
  [
    'purchased without tx',
    (s) =>
      (s.wishlist = [
        {
          id: 'w',
          name: 'Wish',
          estimatedAmount: 1,
          createdAt: now,
          reviewAfter: now,
          status: 'purchased',
        },
      ]),
  ],
  [
    'purchased wrong reverse',
    (s) => {
      s.transactions = [tx({ id: 'e' })];
      s.wishlist = [
        {
          id: 'w',
          name: 'Wish',
          estimatedAmount: 1,
          createdAt: now,
          reviewAfter: now,
          status: 'purchased',
          transactionId: 'e',
        },
      ];
    },
  ],
  ['cycle wrong type', (s) => setSetting(s, 'cycleDay', '31')],
  ['cycle out of bounds', (s) => setSetting(s, 'cycleDay', 32)],
  ['currency foreign', (s) => setSetting(s, 'currency', 'USD')],
  ['default missing wallet', (s) => setSetting(s, 'defaultWallet', 'no')],
  ['default missing category', (s) => setSetting(s, 'defaultCategory', 'no')],
  ['pending cycle wrong scalar', (s) => setSetting(s, 'pendingCycle', true)],
  [
    'pending cycle wrong date',
    (s) => setSetting(s, 'pendingCycle', { day: 15, effectiveOn: '2026-11-02' }),
  ],
  ['onboard wrong type', (s) => setSetting(s, 'onboarded', 'true')],
  ['backup timestamp malformed', (s) => setSetting(s, 'backupAt', 'no')],
  ['backup timestamp type', (s) => setSetting(s, 'backupAt', true)],
  ['period backwards', (s) => (s.periods[0].endExclusive = '2026-10-01')],
];
for (const [index, [name, change]] of invalid.entries())
  it('EXT-' + String(100 + index).padStart(4, '0') + ' semantic rejection: ' + name, () => {
    const s = fixture();
    change(s);
    expect(() => validate(s, '2026-11-30')).toThrow();
  });
it('EXT-0138 valid optional references, purchased wishlist reciprocal, archive zero and all setting branches', () => {
  const s = fixture();
  s.wallets.push({ ...s.wallets[0], id: 'archived', openingBalance: 0, archivedAt: now });
  s.templates = [
    {
      id: 't',
      name: 'Template',
      defaultAmount: 1,
      dayOfMonth: 31,
      active: true,
      categoryId: 'food',
    },
  ];
  s.obligations[0].templateId = 't';
  s.obligations[0].waivedAt = now;
  s.obligations[0].waiverReason = 'Miễn';
  s.wishlist = [
    {
      id: 'w',
      name: 'Wish',
      estimatedAmount: 1,
      createdAt: now,
      reviewAfter: now,
      status: 'purchased',
      transactionId: 'e',
    },
  ];
  s.transactions = [
    tx({ id: 'e', wishlistId: 'w' }),
    tx({ type: 'transfer', toWalletId: 'b', reserveId: 'reserve', amount: 1 }),
    tx({ type: 'income', amount: 1 }),
    tx({ type: 'adjustment', amount: 1, adjustmentSign: -1 }),
  ];
  setSetting(s, 'defaultWallet', 'a');
  setSetting(s, 'defaultCategory', 'food');
  setSetting(s, 'pendingCycle', { day: 15, effectiveOn: '2026-12-01' });
  setSetting(s, 'backupAt', now);
  expect(validate(s, '2026-11-30')).toBeDefined();
  expect(validate(emptySnapshot(), '2026-11-30')).toEqual(emptySnapshot());
});
