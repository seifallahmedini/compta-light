# Build notes: Accounting MVP (in progress)

## Branch

`feature/accounting-mvp` (from `main`, which holds the brainstorm and plan docs)

## Steps completed

| Step                              | Commit                   | Tests                      |
| --------------------------------- | ------------------------ | -------------------------- |
| 1 Monorepo scaffold               | `accounting-mvp: step 1` | T-001                      |
| 2 Money + lint rule               | `accounting-mvp: step 2` | U-002-01..09               |
| 3 Postgres, Drizzle, test harness | `accounting-mvp: step 3` | I-003-01..02               |
| 4 Fastify skeleton                | `accounting-mvp: step 4` | I-004-01..03               |
| 5 Auth + sessions                 | `accounting-mvp: step 5` | U-005-01..03, I-005-01..07 |
| 6 Tenant context + RLS            | `accounting-mvp: step 6` | I-006-01..04               |
| 7 Web skeleton + design direction | `accounting-mvp: step 7` | W-007-01..03               |
| 8 Playwright harness + e2e CI     | `accounting-mvp: step 8` | E-008-01, I-008-01         |
| 9 SCE account code rules          | `accounting-mvp: step 9` | U-009-01..06               |

## Deviations from the plan

- **Zod v4** instead of v3: `fastify-type-provider-zod` v7 requires it.
- **Runtime role via `SET LOCAL ROLE app_user`** instead of a second login role: one connection string; every tenant-scoped transaction switches to `app_user` (no BYPASSRLS, owns nothing), so RLS always applies. RLS is ENABLEd but not FORCEd, because the owner connection is the deliberate "system" path for sign-up and sessions. `users` and `sessions` are revoked from `app_user`.
- **Test database:** each test file gets its own freshly migrated database. It uses `TEST_DATABASE_URL` when set (CI service container, local server) and falls back to Testcontainers when Docker is available. The build sandbox had no Docker registry access, so tests ran against a local Postgres 16. CI uses Postgres 17.
- **E2E DB setup** happens in the API's `start:e2e` script (ensure DB → migrate → start), because Playwright starts web servers before `globalSetup`.
- **Playwright pinned to 1.63.0** to match the browser build available in the sandbox. Bump freely in CI.
- **`@vitejs/plugin-react` v5** (v6 needs Vite 8).
- Added tests beyond the spec: atomic sign-up rollback, session token stored only as a hash, cross-tenant insert blocked, `app_user` can't read `users`, post-login redirect regression (web).
- No `test-writer` subagent exists in this environment, so tests were written first by the main agent, step by step.

- **Step 10:** 16 system roles instead of the 9 in the plan (default revenue and expense, TVA on fixed assets, TVA credit and payable, timbre on both sides, cash). The chart seed runs inside the sign-up transaction, so a company never exists without its chart. The seed is still `sce-chart.draft.csv`, pending the accountant's review; a trigger guarantees every role points to a postable, non-archived account of the same company.
- **Step 11:** creating a sub-account under a system account (e.g. 53211 BIAT under 5321 Banque) moves the role to the new sub-account instead of refusing, because that is the most common case. Search and class filtering happen in the browser (601 rows). The "parent has entry lines" check is deferred to step 14, when entry lines exist.
- **Step 12:** the dashboard's setup checklist now reads real data: step 2 ticks itself once a fiscal year exists, and the next step links to its screen.
- **UI passes:** five visual iterations with the user (see `docs/design.md`); the current direction is "clear ledger" with light and dark themes.

## Design decisions

- `docs/design.md` created at step 7 (ledger-book direction: ruled rows, double rule under final totals, ink blue, red ink for problems, olive for balanced). Olive darkened to `#4E6E31` to pass AA on the sidebar background.
- Screens reviewed via screenshots; fixed the mobile shell height and a too-faint margin rule.

## Known issues or follow-ups

- **Open question 2:** the NC 01 draft chart is seeded, but the accountant still has to confirm the "Comptes clés" (shared sheet). Changing a default later is a settings change per company.
- Open questions 3–5 block steps 20, 23 and 26.

## Test results

Unit + integration + web: 97 passed. E2E: 2 passed (screenshot helpers skipped unless `SCREENSHOTS=1`).
