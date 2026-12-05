# Implementation: dashboard "À traiter", figures and deadlines

Branch `feature/dashboard-todo`, from `feature/invoice-preview` (stacked: nothing here depends on the preview, but both wait to be merged).

## Step 1: Deadline rules in the domain ✅

- Files: `packages/domain/src/deadlines.ts` (+ test), `packages/domain/src/index.ts`, `apps/web/src/lib/deadline.ts`
- Change:
  - Move `monthlyDeadline` into the domain. Dates become ISO strings (`YYYY-MM-DD`), so the logic doesn't depend on the time zone.
  - Add `DEADLINE_RULES`: `code`, `label`, `frequency` (`monthly` | `quarterly` | `yearly`), the day and month, an optional `when` profile flag, and a `source` URL.
  - Add `upcomingDeadlines(today, profile, count)`: the next `count` deadlines sorted by date, with `daysLeft` and the period covered ("novembre 2026", "T4 2026", "exercice 2026").
  - The web `lib/deadline.ts` re-exports the domain functions and keeps `monthName`.
- Verify: domain unit tests; the existing dashboard tests still pass.
- Tests: U-301 … U-307

## Step 2: To-do items from counts ✅

- Files: `packages/domain/src/todo.ts` (+ test), `packages/domain/src/schemas/dashboard.ts`, `index.ts`
- Change:
  - Add `DashboardSchema` (zod): `todo` counts, `declaration` `{ month, status, draftCount, earlierOpenMonths[], warnings[] }`, `figures` (balances and taxes as millime strings), and `bankAccounts` `{ id, label, unmatched }[]`.
  - Add `buildTodo(dashboard, today)`: the ordered `TodoItem[]` `{ code, count, month?, bankAccountId?, tone: 'block' | 'todo' | 'ready' }` following D3. Zero counts are dropped.
- Verify: unit tests.
- Tests: U-311 … U-316

## Step 3: `GET /dashboard` to-do and declaration ✅

- Files: `apps/api/src/modules/dashboard/queries.ts`, `routes.ts`, registered in `app.ts`; test `apps/api/test/dashboard.test.ts`
- Change:
  - In one `tenantTx`, count:
    - drafts (all, and those in the month to declare);
    - TEIF imports with `entry_id IS NULL`;
    - unmatched bank lines per bank account;
    - whether today's fiscal year exists;
    - earlier open months that have entries (the same rule as `lock.ts`).
  - Reuse `monthTaxSummary` for the month to declare (status and warnings).
  - `month` defaults to the month to declare. An optional `?today=YYYY-MM-DD` is accepted only when `NODE_ENV=test`, for tests.
- Verify: integration tests on a real database.
- Tests: I-321 … I-326

## Step 4: `GET /dashboard` figures ✅

- Files: `apps/api/src/modules/dashboard/queries.ts` (+ test)
- Change: add balances by role (D6). One SQL statement: posted lines up to today, joined to accounts whose code starts with the role account's code. Bank = accounts linked to `bank_accounts` plus `BANK_DEFAULT`, without double counting. Taxes come from the month's summary. Amounts go through Money.
- Verify: integration tests, including the comparison with the trial balance.
- Tests: I-331 … I-335

## Step 5: "À traiter" card ✅

- Files: `apps/web/src/pages/dashboard/TodoCard.tsx` (+ test), `pages/Dashboard.tsx`, `dashboard/queries.ts`, `i18n/fr.ts` (`dashboard.todo`), `styles/global.css`
- Change:
  - Fetch `/dashboard` and render `buildTodo`: one row per item with an icon by tone, a sentence, a count, and a link to the screen that fixes it.
  - When nothing is open: "Rien à traiter", plus the next deadline.
  - Loading and error states use `Loading` and `QueryErrorBanner`.
  - Before writing UI code, load the `frontend-design` and `design:ux-copy` skills and follow `docs/design.md`.
- Verify: web tests.
- Tests: W-341 … W-345

## Step 6: Figures row ✅

- Files: `apps/web/src/pages/dashboard/Figures.tsx` (+ test), `Dashboard.tsx`, fr.ts, CSS
- Change: five figures: Banque, Caisse, Clients, Fournisseurs, À payer le 28 (or Crédit de TVA). Each has a hint line with the date and what the figure is, and a link: the balance or grand livre filtered on the account, and the declaration for taxes. Amounts use tabular figures, and negatives are shown plainly.
- Verify: web tests.
- Tests: W-351 … W-354

## Step 7: "Prochaines échéances" card ✅

- Files: `apps/web/src/pages/dashboard/Deadlines.tsx` (+ test), `Dashboard.tsx`, fr.ts, CSS
- Change: replaces the TVA card. The nearest deadline keeps the countdown and the month track (urgent within 5 days, in the coral used for deadlines). The next four are listed with their date and the period they cover. A footnote says to check the official dates.
- Verify: web tests.
- Tests: W-361 … W-363

## Step 8: Setup checklist folds once done ✅

- Files: `Dashboard.tsx`, test `app.test.tsx` or `dashboard.test.tsx`, fr.ts, CSS
- Change: when all five steps are done, show a single line "Mise en place terminée" with "Revoir" to expand it. The layout puts "À traiter" first. Update `docs/design.md` with the new dashboard layout.
- Verify: web tests.
- Tests: W-371 … W-372

## Step 9: End-to-end tests and screenshots ✅

- Files: `e2e/tests/dashboard.spec.ts`, `e2e/tests/screenshots.spec.ts`
- Change:
  - e2e: a company with a draft, a pending TEIF file and unmatched bank lines sees the three items. Clicking each lands on the right screen. After posting the draft, the count drops.
  - Screenshots, light and dark: a busy dashboard, an all-done dashboard, and the 390 px phone width.
- Verify: `pnpm test:e2e`; screenshots reviewed.
- Tests: E-381 … E-382
