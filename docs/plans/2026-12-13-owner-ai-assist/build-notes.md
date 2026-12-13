# Build notes: an easier owner flow, with AI where it helps

## Branch

`feature/owner-ai-assist`, stacked on `feature/owner-space` (merge that one first).

## Steps completed

| Step | Title                                           | Commit  | Tests                   |
| ---- | ----------------------------------------------- | ------- | ----------------------- |
| 1    | Owner categories and the document proposal      | 1979d39 | U-701–710               |
| 2    | Richer reading of PDF text                      | de762ee | U-711–715               |
| 3    | Supplier memory and AI consent columns          | 0488081 | I-701, I-702            |
| 4    | Proposals and supplier memory                   | 04ab8f8 | I-703–709               |
| 5    | AI reader, Claude client and checks             | 1ce557d | U-720–727, I-710, I-711 |
| 6    | Automatic reading setting                       | 66ffa5a | I-712–715               |
| 7    | Reading a document with AI                      | 92d6404 | I-716–724               |
| 8    | One-tap confirm card                            | 2371b75 | W-701–708               |
| 9    | Inbox rows, reading state and searchable attach | bb3c996 | W-709–713               |
| 10   | Consent screen for automatic reading            | cb922d1 | W-714–717               |
| 11   | The tax estimate in sentences                   | 0af01e1 | W-718–723               |
| 12   | Owner home                                      | c01ed6f | W-724–728               |
| 13   | Evaluation script                               | cc730ad | U-728, U-729            |
| 14   | End-to-end, screenshots and docs                | 745b0bb | E-701–704, W-729        |

## Deviations from the plan

- **U-620 (step 2):** an existing assertion went from `toEqual` to `toMatchObject`, because the
  suggestions now carry `confidence` and `source` (the intended new shape).
- **W-614 (step 9):** updated for the new searchable attach list, which replaced the select.
- **Accountant-screen tests (step 12):** owners now land on "Mon espace" at `/` (plan decision:
  the owner home replaces the dashboard in the owner view). Six existing suites test the
  dashboard and the books with the owner fixture: `app.test`, `OpeningBalancesPage.test`,
  `CommandPalette.test`, `Dashboard.test`, `TodoCard.test`, `FiscalYears.test`. They now start in
  the accountant view through a shared `useAccountantView()` helper (localStorage
  `compta-view`), the same approach the e2e suite already uses. No assertion was changed.
- **E-601 and E-602 (step 14):** E-601 now opens the form with "Modifier", since a read PDF shows
  the card first, and checks the supplier and number read from the PDF instead of typing them.
  E-602 uses an exact match for "Acompte n° 3", which now also appears in "Que faire
  maintenant".
- **Read endpoint:** returns `{ document, reading }` rather than the document alone, so the UI
  can say when a reading failed.
- **Test helper:** `renderApp` accepts an async handler (needed for W-729).

## Added after the build, at the user's request

- **Azure AI Foundry as a second provider** (`AI_PROVIDER=azure-openai`): `src/ai/azureOpenAi.ts`
  calls the OpenAI Responses API (`api-key` header, image or PDF as a data URL, strict JSON
  schema from `AiReadingSchema`, `store: false`, no tools) with the same instructions and
  checks. `AI_MODEL` is the deployment name; the fallback defaults to it. The settings API
  returns `provider`, and the consent dialog names Microsoft Azure (30-day abuse monitoring)
  instead of Anthropic. The evaluation script works with both. Tests I-730–735, W-730.

- **Own invoices, foreign currency, English amounts** (found testing a real invoice): amounts
  like "4,670.000" are read; a document showing the company's own matricule as the issuer is
  a sale to the client named under "Facturé à / Client / Bill to" (text layer and AI, which now
  also returns `clientName`, `clientMf` and `currency`); e-mail addresses, phones and "Bill to"
  are never taken as a name, and the AI's name wins over the text-layer guess; English labels
  (Balance due, Subtotal, Total tax), month-name dates and a 0 % rate are read. A total in
  another currency is flagged (`FOREIGN_CURRENCY`): no dinar total is proposed, and the form
  asks for the dinar amount. Tests U-740–745, I-736, W-731. Reading fixtures gained the three
  new schema fields.
- Follow-up: converting foreign amounts automatically (BCT rate) is not done.

## Bug found by the e2e and fixed

A reading that finished while the unread document was already open left the empty form on
screen instead of the card (`ReceiptPanel` kept its first state). The panel is now keyed on the
reading and on readiness. Regression test W-729.

## Design decisions

`docs/design.md`, section "Owner flow, second pass": Mon espace, the slip card, categories in
words, the automatic reading line and consent dialog, Impôts in plain words.

## Known issues or follow-ups

- **Check the consent wording before turning this on.** The dialog (approved plan copy) says the
  file "n’est pas conservé après la lecture". That is only true under a zero-data-retention
  agreement with Anthropic; under the standard API terms inputs are kept for a limited time.
  Either sign ZDR or change the line to say the file is deleted after a limited retention.
  `docs/ai-reading.md` uses the careful wording.
- Real-receipt accuracy is not measured yet: run `pnpm ai:eval` on 30+ receipts kept outside
  the repo (see `docs/ai-reading.md`) before choosing the default model.
- The overdue instalment on Mon espace is plain text, not a link to Impôts.
- The assistant (questions about your numbers) stays out of scope, as decided at the brainstorm
  gate.
- E-032-01 (month-end golden dataset) timed out once in the full parallel e2e run on this
  2-core machine and passed alone in 15 s: load, not a regression.

## Test results

- Unit and integration (Vitest): 638 passed.
- Web: 169 passed.
- End-to-end (Playwright): 24 passed (owner and owner-ai suites 7/7; month-end passed on rerun),
  33 screenshot tests skipped unless `SCREENSHOTS=1`.
- Lint and typecheck: clean.
- Screenshots: `e2e/screenshots/owner-{home,home-mobile,card,ai-consent,taxes,taxes-mobile}-{light,dark}.png`.
