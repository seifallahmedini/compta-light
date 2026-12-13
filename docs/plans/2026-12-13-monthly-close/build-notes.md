# Build notes: monthly close

## Branch

`feature/monthly-close`, stacked on `feature/owner-ai-assist`.

## Steps completed

| Step                                                  | Commit      | Tests                    |
| ----------------------------------------------------- | ----------- | ------------------------ |
| 1 Certificate schema and checks                       | 2327e66     | domain                   |
| 2 Attribution, checklist, matching                    | 125439e     | domain                   |
| 3 Due dates                                           | e006708     | domain                   |
| 4 Migration 0033                                      | 76fd079     | api                      |
| 5 Upload proofs                                       | b96be6b     | api                      |
| 6 Certificate reading, consent copy                   | 53685ac     | api                      |
| 7 Confirm certificate                                 | 96d443b     | api                      |
| 8 Month API (list, detail, close, remote declaration) | e5d9351     | api I-808 to I-815       |
| 9 Month sentences                                     | f93d540     | web U-830 to 836         |
| 10 Months list and page                               | bb1f82c     | web W-801 to 806         |
| 11 Certificate sheet, close dialog                    | 7885e67     | web W-807 to 811         |
| 12 Share pack, nav, Mon espace                        | 4902678     | api I-817, web W-813/814 |
| 13 End to end, screenshots, notes                     | this commit | e2e E-801 to E-804       |

## Deviations from the plan

- Weekend carry-over of due dates is opt-in (`carryWeekends`), because the existing test U-304 expects no carry. Owner pages enable it. Decision for you: make it the default and update U-304?
- The "Clôturer le mois" button was built in step 11, not step 10, together with its dialog.
- Tests W-601 and E-601 (owner nav list) were updated to include "Mois". The plan requires the entry; no assertion was weakened.
- The "Mois" palette command is shown to all roles, like the other owner pages (W-604 pattern). The nav entry is owner-view only.
- `acceptGaps` never bypasses INBOX, FOREIGN_WITHOUT_DINAR or drafts (these always block).
- Added a test-only route `POST /__test/documents/:id/suggestions` for E-804.
- `.modal` now scrolls on small viewports (found by E-801: a radio was unreachable).
- The figures table class was renamed `month-figures`, because a global `.figures` grid rule was overriding the table layout.
- Foreign-currency inbox documents are listed under the gap ("name : USD").

## Design decisions

See "Months" in `docs/design.md`.

## Known issues or follow-ups

- `month.*`, `certificate.*` and `settings.*` audit actions are in no history filter family.
- Accuracy of certificate reading on real documents is not measured (`ai:eval` not extended).
- Certificates issued to suppliers are out of scope.
- Currency conversion at the BCT rate is a separate change; foreign invoices stay in the inbox.
- Public holidays are not handled in due dates (weekends only).
- The accountant dashboard still uses the old no-carry deadline.
- Consent wording follow-up from `feature/owner-ai-assist`.
- Remote-declaration status defaults to "not declared" (28th) until the owner answers.

## Test results

Domain, API and web: 757 tests pass (116 files). Lint and typecheck clean. E2E: all pass (35 skipped are the on-demand screenshot specs).

See the final run recorded in the hand-over message.
