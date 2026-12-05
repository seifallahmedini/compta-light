# Build notes: dashboard "À traiter", figures and deadlines

## Branch

`feature/dashboard-todo`, stacked on `feature/invoice-preview` (neither is merged yet).

## Steps completed

| Step | Title                                  | Commit  | Tests         |
| ---- | -------------------------------------- | ------- | ------------- |
| 1    | Deadline rules in the domain           | ab1e094 | U-301 … U-307 |
| 2    | To-do items from counts                | 5b34c9a | U-311 … U-316 |
| 3    | `GET /dashboard` to-do and declaration | 1478226 | I-321 … I-326 |
| 4    | `GET /dashboard` figures               | 319c921 | I-331 … I-335 |
| 5    | "À traiter" card                       | 3760c7a | W-341 … W-345 |
| 6    | Figures row                            | 6cac868 | W-351 … W-354 |
| 7    | "Prochaines échéances" card            | 29084da | W-361 … W-363 |
| 8    | Setup checklist folds once done        | 73f61b8 | W-371 … W-372 |
| 9    | End-to-end tests and screenshots       | bc46d07 | E-381, E-382  |

## Deviations from the plan

- **"Ready to declare" also needs no VAT warnings** (step 2): a month with untagged TVA lines shows the warning item, not "prêt à déclarer".
- **Server date:** `today` is the date in Tunis (`Africa/Tunis`), computed by the API. `?today=` is honoured only when `NODE_ENV=test`.
- **CNSS deadline:** the 15th after each quarter (unverified, hidden while `hasEmployees` is false, as planned).
- **Test spec I-335** numbers were corrected to the scenario actually built (TVA 380 − 190 + RS 35,700 + timbre 1 = 226,700); the behaviour tested is the one specified.
- **Removed** the old TVA card and its `MonthTrack` from `Dashboard.tsx` (moved, generalised to any due day, into `Deadlines.tsx`); unused strings `tvaTitle` and `tvaToday` deleted. The web `lib/deadline.ts` now wraps the domain rules; the declaration page keeps using it.
- **e2e fixture** `e2e/fixtures/busy.ts` builds a company relative to the real date (month to declare, a draft, a pending El Fatoora file, an unmatched statement), so the tests don't depend on a fixed calendar date.

## Design decisions

See `docs/design.md`, section "Dashboard": one figures strip split by hairlines with the coral mark on what is due on the 28th; "À traiter" rows with a red / blue / green tone bar; "Prochaines échéances" keeps the countdown and adds the next four; the checklist folds to one line once done.

## Known issues or follow-ups

- **Response time** of `GET /dashboard` was not measured on the demo company (plan D8): check during QA; add indexes only if it exceeds 150 ms.
- **Deadline rules to confirm** with an accountant (plan open questions 1–5): 20th for e-filers, weekend/holiday shifts, CNSS date, audited IS date, acomptes provisionnels.
- **Company profile** (e-filer, audited, employees) needs a settings page before the hidden rules can be switched on.
- **The figures read book balances**: a bank statement imported but not booked doesn't change "Banque" (by design; the hint says "Solde comptable").
- The "Rien à traiter" state shows while the setup checklist is still open above it; the checklist folds only once an accountant has joined.

## Test results

- Unit and integration (Vitest, domain + api + web): **418 passed**.
- End-to-end (Playwright): **15 passed**, 29 skipped (screenshot-only specs).
- Lint and typecheck: clean.
