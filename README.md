# Tiền của tôi (My Money)

An offline-first personal finance app for Android, built with React, TypeScript and Capacitor.
Track spending in VND, plan a monthly budget, and see what is safe to spend after bills and
savings. The UI is in Vietnamese.

There is no backend, account or telemetry, and the Android build removes the `INTERNET`
permission altogether: your ledger stays on your phone.

<p>
  <img src="docs/screenshots/home.png" width="23%" alt="Overview: amount available to spend, budget and recent transactions">
  <img src="docs/screenshots/add.png" width="23%" alt="Adding an expense">
  <img src="docs/screenshots/plan.png" width="23%" alt="Plan: budget, bills and savings">
  <img src="docs/screenshots/report.png" width="23%" alt="Income and expense report">
</p>

_Screenshots use sample data._

## Features

- Expenses, income, wallet transfers, refunds and balance adjustments
- Monthly budget with a configurable start day, recurring bills and savings goals
- "Available to spend", which already accounts for unpaid bills and planned savings
- Reports by category and subcategory, with drill-down to the transactions behind each number
- A wishlist with a cooling-off period before buying
- JSON backup and restore with preview, plus CSV export
- Hidden amounts, and a showcase mode for sharing a report without exposing private details

## Architecture

```
src/
├── domain/          Pure rules: schemas, validation, balances, budgets, reports
├── application/     Commands: every write goes through here
├── infrastructure/  SQLite (Android), IndexedDB (browser), backup, drafts
├── features/        Screens and forms
├── components/      Shared UI
└── app/             Shell, navigation, startup
```

The domain layer knows nothing about React or storage. Commands depend on a small
[`MoneyRepository`](src/infrastructure/persistence.ts) interface with two implementations: native
SQLite on Android, and IndexedDB (Dexie) in the browser, which is what makes the whole app testable
with Playwright.

## Design decisions

**Money is an integer.** Amounts are whole VND from input to storage, so there is no floating-point
rounding to reason about. Grouping separators exist only in the display layer.

**Totals are derived, not stored.** Balances and budget figures are computed from the transactions,
so a cached total can never drift away from the ledger.

**Every write is one atomic transaction.** A command reads a snapshot, applies the change, validates
the _entire_ resulting ledger, and only then commits. A rule violation or crash leaves the previous
state intact.

**Saving a transaction is idempotent.** Android can kill the app after a save commits but before the
UI hears about it. Each transaction carries an operation ID that is persisted with the draft first,
so retrying returns the original result instead of recording the expense twice. Onboarding and
balance corrections use the same mechanism.

**The SQLite plugin is patched at install time.** The upstream plugin could leave a transaction open
when Android recreated the activity. [`patch-native-sqlite.mjs`](scripts/patch-native-sqlite.mjs)
rolls it back on the owning thread, and refuses to run against any plugin version it was not
written for.

### Trade-offs

- Each command validates the whole ledger. That is simple and safe for one person's data, but it
  would not suit a large multi-user dataset.
- Nothing syncs, so losing the phone means losing any data that was not backed up.
- Backup files are plain, unencrypted JSON. Their checksum detects corruption, not tampering.

## Getting started

Requires Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

### Android

Requires JDK 21 and the Android SDK (API 36).

```sh
npm run android:sync
cd android && ./gradlew :app:assembleDebug
```

`npm run android:build` produces a signed release APK. On first use it generates a signing key in
`~/.config/tien-cua-toi`, outside the repository. Back that key up: updates must be signed with it.

## Testing

| Command                                                    | What it covers                                                       |
| ---------------------------------------------------------- | -------------------------------------------------------------------- |
| `npm run check`                                            | Formatting, types, lint, unit to component tests, production build   |
| `npm run test:property`                                    | Random operation sequences checked against ledger rules (fast-check) |
| `npm run test:mutation`                                    | Breaks eight key financial rules and expects the tests to notice     |
| `npm run build && npx playwright test --grep-invert @perf` | End-to-end, accessibility, offline, recovery and visual flows        |
| `npm run build && npm run test:perf`                       | Performance budgets; run it on an otherwise idle machine             |

Browser tests need `npx playwright install` once.

## License

[MIT](LICENSE)
