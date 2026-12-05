# Test spec: Accounting MVP ("Compta-light")

Prefixes: **U** = unit (Vitest, `packages/domain`), **I** = API/DB integration (Vitest + Fastify `inject` + Testcontainers Postgres), **W** = web component (Vitest + React Testing Library), **E** = end-to-end (Playwright), **T** = tooling.
Amounts are written in TND with 3 decimals.

## Unit tests

| ID       | Step | Behaviour                                                     | Input                                           | Expected                                                                             |
| -------- | ---- | ------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------ |
| T-001    | 1    | Workspace tooling runs                                        | `pnpm lint && pnpm typecheck` on scaffold       | Exit 0                                                                               |
| U-002-01 | 2    | Parse a string to Money                                       | `"1234.567"`                                    | 1234567n millimes                                                                    |
| U-002-02 | 2    | Parse with fewer decimals                                     | `"12.5"`                                        | 12500n                                                                               |
| U-002-03 | 2    | Reject more than 3 decimals                                   | `"1.2345"`                                      | throws `InvalidMoney`                                                                |
| U-002-04 | 2    | Reject non-numeric / float input                              | `"abc"`, `0.1` (number)                         | throws; `number` doesn't compile                                                     |
| U-002-05 | 2    | Exact addition                                                | `0.100 + 0.200`                                 | `"0.300"`                                                                            |
| U-002-06 | 2    | Percentage, half-up to the millime                            | 1000.005 × 19 %                                 | 190.001                                                                              |
| U-002-07 | 2    | Negative values and neg()                                     | `-5.000`.neg()                                  | 5.000                                                                                |
| U-002-08 | 2    | French formatting                                             | 1234567.891                                     | `1 234 567,891 DT`                                                                   |
| U-002-09 | 2    | Lint rule flags number money fields                           | `{ amount: number }`                            | ESLint error                                                                         |
| U-005-01 | 5    | Sign-up schema requires a valid email and password ≥ 10 chars | `pwd="short"`                                   | validation error on `password`                                                       |
| U-005-02 | 5    | Matricule fiscal required at sign-up                          | missing MF                                      | validation error                                                                     |
| U-005-03 | 5    | Email normalised                                              | `" Seif@X.TN "`                                 | `seif@x.tn`                                                                          |
| U-009-01 | 9    | Valid account code                                            | `"411"`, `"5321"`                               | ok                                                                                   |
| U-009-02 | 9    | Reject a class outside 1–7                                    | `"811"`, `"0"`                                  | error                                                                                |
| U-009-03 | 9    | Reject non-digits / length                                    | `"41A"`, `"1"`, 11 digits                       | error                                                                                |
| U-009-04 | 9    | Class from code                                               | `"6061"`                                        | class 6                                                                              |
| U-009-05 | 9    | Parent code                                                   | `"4111"`                                        | `"411"`                                                                              |
| U-009-06 | 9    | Normal balance                                                | class 6 / class 7                               | debit / credit                                                                       |
| U-012-01 | 12   | FY creates 12 monthly periods                                 | year 2027                                       | Jan–Dec, first/last days correct (Feb 28)                                            |
| U-012-02 | 12   | Leap year                                                     | 2028                                            | Feb 29                                                                               |
| U-012-03 | 12   | findPeriod by date                                            | 2027-03-31                                      | March period                                                                         |
| U-013-01 | 13   | Balanced entry passes                                         | D 607 100 / C 401 100                           | no errors                                                                            |
| U-013-02 | 13   | Unbalanced entry fails                                        | D 100 / C 99.999                                | `UNBALANCED` with diff 0.001                                                         |
| U-013-03 | 13   | Fewer than 2 lines fails                                      | 1 line                                          | `TOO_FEW_LINES`                                                                      |
| U-013-04 | 13   | Line with both debit and credit fails                         | D 10 C 10 on one line                           | `LINE_BOTH_SIDES`                                                                    |
| U-013-05 | 13   | Zero or negative line fails                                   | D 0 / D -5                                      | `LINE_AMOUNT`                                                                        |
| U-013-06 | 13   | Non-postable (parent) account fails                           | account 41                                      | `ACCOUNT_NOT_POSTABLE`                                                               |
| U-013-07 | 13   | Archived account fails                                        | archived 6xx                                    | `ACCOUNT_ARCHIVED`                                                                   |
| U-013-08 | 13   | Date in a locked period fails                                 | locked March                                    | `PERIOD_LOCKED`                                                                      |
| U-013-09 | 13   | Date outside any FY fails                                     | 2030-01-01 with no FY                           | `NO_PERIOD`                                                                          |
| U-013-10 | 13   | reverse() swaps the sides and links the original              | entry E                                         | lines mirrored, `reversesEntryId=E`                                                  |
| U-018-01 | 18   | CSV uses `;`, comma decimals and a BOM                        | 1234.5                                          | `1234,500`, file starts with BOM                                                     |
| U-020-01 | 20   | Rate lookup by date                                           | TVA19 at 2026-06-01                             | 1900 bp                                                                              |
| U-020-02 | 20   | Rate validity boundaries                                      | date = valid_to + 1 day                         | next version or `RATE_NOT_FOUND`                                                     |
| U-020-03 | 20   | TVA line rounding                                             | base 60852.101 @19 %                            | 11561.899                                                                            |
| U-020-04 | 20   | 0 % and exempt give zero tax but keep the base                | 535.000 @TVA0                                   | tax 0.000, base 535.000                                                              |
| U-020-05 | 20   | Unknown code                                                  | `TVA21`                                         | `RATE_NOT_FOUND`                                                                     |
| U-021-01 | 21   | Matricule fiscal valid format accepted                        | sample valid MF                                 | ok, normalised (upper case, no spaces)                                               |
| U-021-02 | 21   | Invalid MF rejected                                           | wrong length / letters                          | error                                                                                |
| U-021-03 | 21   | Equal after normalisation                                     | `"1234567r/a/m/000"` vs `1234567RAM000`         | equal                                                                                |
| U-022-01 | 22   | Simple sale                                                   | HT 1000 @19 %, timbre 1                         | D 411 1191.000 / C 70x 1000 / C TVA_COLL 190 (tax_code TVA19, base 1000) / C STAMP 1 |
| U-022-02 | 22   | Simple purchase                                               | HT 500 @19 %                                    | D 60x 500 / D TVA_DED 95 / C 401 595                                                 |
| U-022-03 | 22   | **i20 golden case**                                           | lines 60852.101 @19 % + 535.000 @TVA0, timbre 1 | TVA 11561.899; 401 credit 72950.000; balanced                                        |
| U-022-04 | 22   | Multi-rate split                                              | 100 @19 % + 100 @7 %                            | two TVA lines, codes and bases preserved                                             |
| U-022-05 | 22   | RS on a purchase                                              | TTC 1190, RS code (rate per seed)               | RS_PAYABLE credit = rate × base; 401 reduced by the same                             |
| U-022-06 | 22   | Rounding ≤ 0.005 per rate goes to ROUNDING                    | lines that create a 0.001 diff                  | ROUNDING line 0.001                                                                  |
| U-022-07 | 22   | Larger rounding gap rejected                                  | user-forced TTC off by 0.010                    | `ROUNDING_TOO_LARGE`                                                                 |
| U-023-01 | 23   | Parse a fixture (v1.8.8)                                      | `fixtures/teif/v188-simple.xml`                 | supplier MF, number, date, lines, taxes, TTC match the expected JSON                 |
| U-023-02 | 23   | Multi-rate invoice                                            | `v188-multirate.xml`                            | taxes per code with bases                                                            |
| U-023-03 | 23   | Second supported version                                      | `v187-comma.xml`                                  | parsed equally                                                                       |
| U-023-04 | 23   | Unsupported version                                           | version attr `9.9`                              | `TEIF_UNSUPPORTED_VERSION`                                                           |
| U-023-05 | 23   | Malformed XML / not TEIF                                      | random XML, broken XML                          | `TEIF_INVALID` with reason                                                           |
| U-023-06 | 23   | Internal consistency check                                    | Σlines + taxes + stamp ≠ TTC                    | `TEIF_TOTALS_MISMATCH`                                                               |
| U-024-01 | 24   | TEIF → purchase draft                                         | parsed v188-simple                              | balanced Achat with tax metadata, source=teif                                        |
| U-024-02 | 24   | Buyer MF must be the tenant's                                 | buyer MF ≠ tenant MF                            | `TEIF_WRONG_BUYER`                                                                   |
| U-024-03 | 24   | Default expense account per supplier used                     | supplier with default 6061                      | lines on 6061                                                                        |
| U-024-04 | 24   | Fallback expense account when none                            | new supplier                                    | system default expense, flagged for review                                           |
| U-024-05 | 24   | Stamp duty mapped                                             | stamp 1.000                                     | STAMP line                                                                           |
| U-026-01 | 26   | BIAT preset parses the sample                                 | sample CSV                                      | N lines, dates/amounts correct, signs right                                          |
| U-026-02 | 26   | Generic mapping with a signed amount column                   | custom mapping                                  | debits negative, credits positive                                                    |
| U-026-03 | 26   | Decimal comma and thousands separator                         | `"1.234,500"`                                   | 1234.500                                                                             |
| U-026-04 | 26   | Bad date format reported per row                              | `"31/13/2026"`                                  | row error, other rows kept                                                           |
| U-026-05 | 26   | Duplicate lines in the same file kept distinct                | two identical rows                              | 2 lines (index differs)                                                              |
| U-027-01 | 27   | Exact amount within ±10 days suggested                        | bank -595 on day 5, supplier item 595 on day 1  | suggested                                                                            |
| U-027-02 | 27   | Outside the window not suggested                              | 15 days apart                                   | not suggested                                                                        |
| U-027-03 | 27   | Ranking: partner name in label wins                           | two equal candidates                            | named partner first                                                                  |
| U-027-04 | 27   | Already matched items excluded                                | lettered item                                   | not suggested                                                                        |
| U-028-01 | 28   | Collected vs deductible by rate                               | 2 sales @19 %, 1 purchase @19 %, 1 @7 %         | per-rate bases and taxes correct                                                     |
| U-028-02 | 28   | Net due                                                       | collected 380, deductible 95                    | due 285.000                                                                          |
| U-028-03 | 28   | Credit carried forward                                        | collected 50, deductible 200                    | newCredit 150.000, due 0                                                             |
| U-028-04 | 28   | Previous credit used                                          | previous credit 150, net 100                    | due 0, newCredit 50                                                                  |
| U-028-05 | 28   | Reversed entries cancel out                                   | entry + its reversal                            | zero contribution                                                                    |
| U-028-06 | 28   | RS list per rate and partner                                  | 2 RS lines                                      | totals per rate, partner list                                                        |

## Edge and error cases

- **Money:** very large amounts (999 999 999 999.999) survive the DB round trip without loss (I-014-07). The value `-0.000` normalises to `0.000`.
- **Concurrency:** two simultaneous posts in the same journal get consecutive numbers with no gaps or duplicates (I-014-05).
- **Tenancy:** every list or get endpoint returns 404 (not 403) for another tenant's ids, so ids can't be enumerated (I-006-03).
- **Locked periods:** you can't post, edit drafts dated in the period, confirm imports dated in it, or reverse _into_ it (reversal goes to an open date) (I-015-07, I-029-03).
- **Imports:** file > 2 MB, wrong extension, or the same file twice (hash) are each rejected with a clear French message (I-025-02..04).
- **Sessions:** expired session → 401 and the web redirects to login (W-007-02).
- **Archiving:** you can't archive an account that has lines (I-011-04).
- **Unicode:** French and Arabic supplier names in TEIF are stored and rendered correctly (U-023-01 fixture includes one).

## Integration tests

| ID       | Step | Behaviour                                                    | Expected                                                                |
| -------- | ---- | ------------------------------------------------------------ | ----------------------------------------------------------------------- |
| I-003-01 | 3    | Migrations apply on an empty DB                              | all tables exist                                                        |
| I-003-02 | 3    | `numeric` comes back as a string                             | `typeof === "string"`                                                   |
| I-004-01 | 4    | `GET /health`                                                | 200 `{db:"ok"}`                                                         |
| I-004-02 | 4    | Validation error format                                      | 400 problem+json with field errors                                      |
| I-004-03 | 4    | Logs redact password and cookie                              | log line has `[Redacted]`                                               |
| I-005-01 | 5    | Sign-up creates tenant + user + owner membership atomically  | 201; 3 rows                                                             |
| I-005-02 | 5    | Duplicate email                                              | 409                                                                     |
| I-005-03 | 5    | Login OK sets an httpOnly cookie                             | 200, `Set-Cookie: HttpOnly; SameSite=Lax`                               |
| I-005-04 | 5    | Wrong password                                               | 401, generic message                                                    |
| I-005-05 | 5    | Logout invalidates the session                               | next `/auth/me` → 401                                                   |
| I-005-06 | 5    | Password stored hashed (argon2id)                            | no plaintext in the DB                                                  |
| I-005-07 | 5    | Login rate limit                                             | 11th attempt in 1 min → 429                                             |
| I-006-01 | 6    | Tenant A can't read tenant B rows through the API            | 404 / empty list                                                        |
| I-006-02 | 6    | Raw SQL as `app_user` without `app.tenant_id`                | 0 rows                                                                  |
| I-006-03 | 6    | Cross-tenant id in a path param                              | 404                                                                     |
| I-006-04 | 6    | Every tenant table has RLS enabled and forced                | catalog query: no table missing a policy                                |
| I-008-01 | 8    | Test-support route off in production                         | 404 when `NODE_ENV=production`                                          |
| I-010-01 | 10   | Sign-up seeds the SCE chart                                  | count = rows in the CSV                                                 |
| I-010-02 | 10   | All system-account roles mapped                              | 9 roles, each pointing to a postable account                            |
| I-010-03 | 10   | Duplicate code in a tenant rejected                          | 409                                                                     |
| I-010-04 | 10   | Same code allowed in another tenant                          | ok                                                                      |
| I-011-01 | 11   | Account tree returned in code order                          | nested structure                                                        |
| I-011-02 | 11   | Create a sub-account under 607                               | 201; parent becomes non-postable only if it has no lines, otherwise 409 |
| I-011-03 | 11   | Search by code or label                                      | matches                                                                 |
| I-011-04 | 11   | Archive a used account                                       | 409                                                                     |
| I-011-05 | 11   | Remap a system account to a non-postable account             | 400                                                                     |
| I-012-01 | 12   | `POST /fiscal-years`                                         | 12 periods                                                              |
| I-012-02 | 12   | Overlapping FY                                               | 409                                                                     |
| I-012-03 | 12   | List periods with status                                     | ok                                                                      |
| I-014-01 | 14   | DB rejects posting an unbalanced entry (direct SQL)          | commit fails                                                            |
| I-014-02 | 14   | DB rejects UPDATE of a posted line                           | error                                                                   |
| I-014-03 | 14   | DB rejects DELETE of a posted entry                          | error                                                                   |
| I-014-04 | 14   | DB rejects a line with both debit and credit                 | CHECK violation                                                         |
| I-014-05 | 14   | Concurrent posts → gap-free numbering                        | numbers 1..N, no duplicates                                             |
| I-014-06 | 14   | DB rejects posting into a locked period                      | error                                                                   |
| I-014-07 | 14   | Big amount round trip                                        | exact                                                                   |
| I-015-01 | 15   | Create a draft                                               | 201, status draft, no number                                            |
| I-015-02 | 15   | Edit a draft                                                 | 200                                                                     |
| I-015-03 | 15   | Post assigns a number and posted_at/by                       | e.g. `AC-2027-0001`                                                     |
| I-015-04 | 15   | Edit or delete posted                                        | 409                                                                     |
| I-015-05 | 15   | Reverse creates a posted mirror entry linked to the original | 201                                                                     |
| I-015-06 | 15   | Reversing twice                                              | 409                                                                     |
| I-015-07 | 15   | Reverse into a locked period                                 | 409 `PERIOD_LOCKED`                                                     |
| I-015-08 | 15   | List filters (journal, period, account, status, text)        | correct subsets                                                         |
| I-017-01 | 17   | Trial balance totals: Σdebit = Σcredit                       | equal                                                                   |
| I-017-02 | 17   | Opening balance excludes in-range movements                  | correct                                                                 |
| I-017-03 | 17   | Drafts excluded from reports                                 | excluded                                                                |
| I-017-04 | 17   | General ledger running balance                               | correct per line                                                        |
| I-018-01 | 18   | `?format=csv`                                                | `text/csv`, correct rows                                                |
| I-018-02 | 18   | Journal listing endpoint                                     | ordered by number                                                       |
| I-019-01 | 19   | `?format=pdf`                                                | `application/pdf`, starts with `%PDF`                                   |
| I-019-02 | 19   | PDF contains company name, MF and period                     | text extracted with pdf-parse                                           |
| I-020-01 | 20   | Rates seeded and queryable                                   | all codes present                                                       |
| I-021-01 | 21   | Duplicate MF in a tenant                                     | 409                                                                     |
| I-021-02 | 21   | Partner search                                               | by name / MF                                                            |
| I-024-01 | 24   | Same (supplier MF, invoice number) twice                     | 409 `DUPLICATE_INVOICE`                                                 |
| I-024-02 | 24   | Same file hash twice                                         | 409 `DUPLICATE_FILE`                                                    |
| I-025-01 | 25   | Upload → preview → confirm                                   | draft entry created with `source_ref` = import id                       |
| I-025-02 | 25   | File > 2 MB                                                  | 413                                                                     |
| I-025-03 | 25   | Wrong extension / content type                               | 415                                                                     |
| I-025-04 | 25   | Unknown supplier created on confirm                          | partner exists                                                          |
| I-026-01 | 26   | Re-importing the same statement doesn't duplicate lines      | count unchanged                                                         |
| I-027-01 | 27   | Accept match                                                 | posted BQ entry; bank line matched; supplier item lettered              |
| I-027-02 | 27   | Assign to an account                                         | posted BQ entry to the chosen account                                   |
| I-027-03 | 27   | Ignore                                                       | status ignored; excluded from the list                                  |
| I-028-01 | 28   | Summary from real posted entries (fixture month)             | equals the expected JSON                                                |
| I-029-01 | 29   | Lock a period with no drafts                                 | locked; snapshot stored                                                 |
| I-029-02 | 29   | Lock with drafts present                                     | 409 listing the drafts                                                  |
| I-029-03 | 29   | Post into a locked period                                    | 409                                                                     |
| I-029-04 | 29   | Unlock by an accountant                                      | 403                                                                     |
| I-029-05 | 29   | Unlock by the owner requires a reason and is audited         | 200; audit event                                                        |
| I-030-01 | 30   | Invite creates a one-time token                              | token stored hashed                                                     |
| I-030-02 | 30   | Accept with a new user                                       | user + membership(accountant)                                           |
| I-030-03 | 30   | Token reuse / expired                                        | 410                                                                     |
| I-030-04 | 30   | Accountant can't manage members                              | 403                                                                     |
| I-030-05 | 30   | User in two tenants switches company                         | session tenant changes; RLS follows                                     |
| I-031-01 | 31   | Post, reverse, import, lock and unlock write audit events    | events present                                                          |
| I-031-02 | 31   | Audit table is append-only                                   | UPDATE/DELETE rejected                                                  |

## Web component tests

| ID       | Step | Behaviour                                                 | Expected                      |
| -------- | ---- | --------------------------------------------------------- | ----------------------------- |
| W-007-01 | 7    | Login form validation messages in French                  | shown                         |
| W-007-02 | 7    | 401 from the API redirects to login                       | redirect                      |
| W-007-03 | 7    | Auth guard hides app routes when logged out               | redirect                      |
| W-011-01 | 11   | Account tree renders and filters                          | filtered nodes                |
| W-011-02 | 11   | Add sub-account dialog validates the code prefix          | error if not under the parent |
| W-016-01 | 16   | Live totals and imbalance indicator                       | shows "Écart 0,001"           |
| W-016-02 | 16   | Post button disabled while unbalanced                     | disabled                      |
| W-016-03 | 16   | MoneyInput accepts `1 234,5`                              | value 1234.500                |
| W-016-04 | 16   | Reverse button only on posted entries                     | visibility                    |
| W-018-01 | 18   | Drill-down balance → ledger → entry                       | navigation                    |
| W-022-01 | 22   | Quick entry preview shows the generated lines before save | preview table                 |
| W-029-01 | 29   | Tax panel shows due vs credit and copy buttons            | rendered                      |

## End-to-end tests (Playwright)

| ID       | Step | Scenario                                                                                                 |
| -------- | ---- | -------------------------------------------------------------------------------------------------------- |
| E-008-01 | 8    | Sign up → lands on the dashboard → logout → login                                                        |
| E-016-01 | 16   | Create a manual OD entry, see the imbalance, fix it, post it, see it in the list                         |
| E-022-01 | 22   | Quick entry "Vente" @19 % + timbre → post → appears in the VT journal                                    |
| E-025-01 | 25   | Upload a TEIF fixture → preview → confirm → post the purchase                                            |
| E-027-01 | 27   | Upload a bank CSV → accept a suggested match → line marked matched                                       |
| E-029-01 | 29   | Open the TVA summary for a month → lock → posting into that month fails with a message                   |
| E-030-01 | 30   | Owner invites an accountant → the accountant accepts in a second browser context → sees the same entries |
| E-032-01 | 32   | Full month-end scenario on the golden dataset; TVA figures equal the expected values                     |

## Manual QA checks

Run locally: `docker compose up -d && pnpm db:migrate && pnpm dev`, using a fresh sign-up as "TitanCore SUARL (test)".

Screenshots for the PRs:

1. Sign-up and dashboard (step 7/8 PR)
2. Chart of accounts tree with a new sub-account (11)
3. Entry form showing an imbalance, then posted (16)
4. Trial balance + PDF export open (18/19)
5. Quick entry preview of the i20 invoice (22)
6. TEIF import preview with a real supplier file (25)
7. Bank reconciliation screen with a suggestion (27)
8. TVA monthly summary, then the locked state (29)
9. Members page with an invited accountant (30)

Additional manual checks:

- Exports open correctly in Excel FR (CSV) and a PDF viewer.
- Numbers display as `1 234,567 DT` everywhere.
- Keyboard-only entry of a 4-line OD entry is possible.
- Before go-live, an accountant reviews one real month (TitanCore) end to end.
