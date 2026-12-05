# Review: Accounting MVP (feature/accounting-mvp, steps 1–32)

Three independent reviewers (correctness, security, quality) read the branch at `f603125`.
Findings are merged below: duplicates folded, the highest severity kept, sorted by severity.

## Summary

| Severity | Correctness | Security | Quality | Total (merged) |
| -------- | ----------- | -------- | ------- | -------------- |
| Blocker  | 1           | 0        | 0       | 1              |
| Major    | 6           | 1        | 5       | 12 (*)         |
| Minor    | 9           | 6        | 13      | 26             |
| Note     | 3           | 6        | 6       | 15             |

(*) Correctness #4 and quality #1 are the same issue. Security #2 (CSV formula injection,
"Minor, borderline Major") was raised to Major because the text comes from external
e-invoices.

## Findings (Blockers and Majors)

| #   | Severity | Area                  | File:line                                                          | Issue                                                                                                                                                    | Status                                                                                                                                                                         | Fix commit           |
| --- | -------- | --------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| 1   | Blocker  | Correctness           | `periods/lock.ts`, `entries/routes.ts` checkDraft, posting trigger | An open month earlier than a locked month still took entries, and could be locked after later months: its TVA never reached the credit chain             | Fixed: no entries before the last locked month (API + trigger, `0026_declared_months.sql`), months lock in order                                                               | `171f3be`            |
| 2   | Major    | Security              | `app.ts` `trustProxy: true`                                        | Any client picked its own IP via `X-Forwarded-For`, so every rate limit was bypassable (unlimited password guessing)                                     | Fixed: `TRUST_PROXY` setting (default off, `true` refused); 5 wrong passwords lock an account for 15 min whatever the IP (login and invitation accept); sign-up limited per IP | `ad38699`            |
| 3   | Major    | Correctness           | `bank/matching.ts` loadLine / markMatched                          | Two concurrent clicks booked the same bank operation twice                                                                                               | Fixed: line locked `FOR UPDATE`, status update guarded; transfer locks both lines in id order                                                                                  | `8f72bb5`            |
| 4   | Major    | Correctness           | `imports/teif.ts` confirmTeif                                      | Double confirm created two purchase entries                                                                                                              | Fixed: import row locked `FOR UPDATE`                                                                                                                                          | `8f72bb5`            |
| 5   | Major    | Correctness + Quality | `entries/routes.ts` reverse vs `bank/matching.ts` unmatch          | Reversing a bank-matched entry or a settled invoice from the entries screen left the line "matched" and the lettering; a later unmatch failed with a 500 | Fixed: 409 `BANK_MATCHED` / `LETTERED` with the way out; the entry page offers "Annuler dans Banque"; unmatch tolerates an existing reversal                                   | `7c51056`            |
| 6   | Major    | Correctness           | `bank/matching.ts` transferLines_                                  | Transfer pairing booked any gap as an exchange result, even TND→TND; two foreign currencies shared one rate                                              | Fixed: same-currency transfers need equal amounts, cross-currency (USD→EUR) refused, gap capped                                                                                | `75c1157`, `67d6313` |
| 7   | Major    | Correctness           | domain `bank/matching.ts` paymentLines                             | A foreign receipt settled invoices in full whatever the shortfall (partial payment booked as exchange loss)                                              | Fixed: exchange difference capped at 5 % (`EXCHANGE_TOO_LARGE`)                                                                                                                | `75c1157`, `67d6313` |
| 8   | Major    | Correctness           | `entries/quick.ts` duplicate check                                 | A reversed invoice blocked re-entering it corrected                                                                                                      | Fixed: reversed invoices and reversals ignored                                                                                                                                 | `6737492`            |
| 9   | Major    | Security              | `domain/csv.ts`                                                    | CSV formula injection from supplier names in imported e-invoices                                                                                         | Fixed: cells starting `= + - @` tab CR get a leading apostrophe; amounts untouched                                                                                             | `d1eac76`            |
| 10  | Major    | Quality               | `plugins/errors.ts`                                                | Fastify/plugin errors reached users in English ("Rate limit exceeded…"); 500s echoed SQLSTATE                                                            | Fixed: French titles per status, `RATE_LIMITED`, `INTERNAL` code on 500                                                                                                        | `b11e710`            |
| 11  | Major    | Quality               | web pages                                                          | Failed requests spun forever; a missing entry and unknown URLs rendered blank                                                                            | Fixed: shared `Loading` (error + retry, not found, screen-reader text) on every page, catch-all route                                                                          | `8de830f`            |
| 12  | Major    | Quality               | `EntriesList.tsx`, `entries/repo.ts`                               | The list stopped at 300 rows silently, no period filter                                                                                                  | Fixed: period filter (fiscal years and months) and a notice when cut at 300                                                                                                    | `4877904`            |
| 13  | Major    | Quality               | six dialogs                                                        | Copied modal markup, no focus trap or focus return                                                                                                       | Fixed: one `Modal` component (Escape, backdrop, Tab trapped, focus restored) used by all                                                                                       | `bae078b`            |

Each fix has a test (API, domain or web) named "review fix: …", written to show the problem.

## Follow-ups (Minors and Notes, not fixed)

Correctness

- Assign-with-VAT accepts an RS code as `vatCode` and picks TVA collected/deductible from the money direction, not the target account; an unknown code gives a 500.
- Journal listing over two fiscal years orders by sequence only: entries of two years interleave.
- Line immutability trigger checks only the NEW entry's status on UPDATE (moving a line out of a posted entry).
- Unlocking month N while month N+1 is being locked can race (both pass their checks).
- Owners can remove each other concurrently and leave no owner.
- TEIF lines with zero/negative HT and `InvoiceAlc` discounts are refused or fail on rounding.
- Suppliers identified by a CIN (no matricule fiscal) are created again on every import.
- BIAT parser: label continuation lines at the top of a new page are dropped; statements without IBAN create a new bank account each time.
- Notes: a draft created during a lock can end up dated in the locked month (deletable); rates looked up at month end; a trial balance over two fiscal years adds both years' class 6/7.

Security

- PDF parsing runs on the event loop inside a DB transaction (DoS with crafted PDFs): move to a worker with a timeout.
- Invitation tokens appear in access logs (token in the URL path): redact or move to the body.
- `app_user` can write `memberships` and `tenants` (defence in depth: revoke).
- Account oracle via invitation preview and sign-up; no email verification (squatting an address).
- Notes: CSRF rests on `SameSite=Lax` (add an Origin check or custom header) and no security headers (`@fastify/helmet`); 30-day sessions without idle timeout or cleanup; `SESSION_SECRET` required but unused, example connects as superuser; bank PDFs downloaded as `application/xml`; `%`/`_` not escaped in searches.
- The per-account login lock is in memory: move it to Postgres or Redis before running several API instances.

Quality

- Test spec out of date for bank import (CSV → BIAT PDF), I-027 IDs renumbered; no `dedupeKeys` test with identical rows.
- `postEntry` callers in TEIF/bank skip `validateForPosting`; trigger errors there still become 500s (map `check_violation`).
- Month names and `monthLabel` defined four times; amount/date formatting duplicated across web, API PDF and domain; `dueDateOf` hardcodes 28.
- `ImportInvoicesPage` sums TVA with `Number()`.
- Members audit wrapper cast to `Db`; revoke update and audit not in one transaction.
- `checkDraft` and the reversal logic live in a routes module (move to `entries/service.ts`).
- Silent caps: open items 500, bank lines 1000, imports 100.
- MatchPanel and chart tabs use `role="tab"` with `aria-pressed`, no tabpanel or arrow keys.
- README lacks e2e and migration instructions; build-notes "Steps completed" table stops at step 9; unused `@fastify/swagger`; `listBankAccounts` N+1; no react-hooks / jsx-a11y lint plugins; `global.css` and `fr.ts` are very large.

## Re-review result

One combined re-review of `f603125..2e47b1c` (domain 117/117 and API 145/145 run against Postgres):

- 12 of 13 findings confirmed fixed; #11 was partly fixed (bank, imports, dashboard, system accounts and account pickers still went blank on a failed load). Completed with the page banner (`ae95c65`).
- New issues found and fixed in the re-check commit:
  - N1 (Minor): a first entry in an empty earlier month and a later month's lock could both pass unseen. `lockPeriod` now locks the earlier months `FOR UPDATE`, which the posting trigger's `FOR SHARE` waits on.
  - N2 (Minor): five wrong passwords from anywhere locked the real owner out. Now counted per (account, address), with a 50-failure cap per account across addresses.
  - N3 (Minor): undoing both sides of a transfer at once could deadlock (500). Lines of the entry are now locked in id order first.
  - N10 (Note): read-only suggestions no longer take the line's write lock.
  - N7 (part): the generic 429 text no longer promises "one minute".
- Left as follow-ups (Notes): undo falls back to today, which fails if no fiscal year covers today; the reverse dialog's default date can hit `LATER_PERIOD_LOCKED` (clear message); `TRUST_PROXY` refuses only `true`, not `0.0.0.0/0` or `*`; Escape in a picker closes the partner dialog; CSV cells starting with a space or a fullwidth `＝` are not defused; settled invoices still show "Extourner" (the 409 explains what to do); the 300-row notice also shows at exactly 300.
