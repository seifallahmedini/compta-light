# Design direction: Compta-light

_Decided at build step 7. Every later UI step reads this first and stays consistent with it._

## Subject, audience, job

- **Subject:** bookkeeping for Tunisian SMEs under the SCE: journals, the grand livre, the balance, the monthly TVA return.
- **Audience:** the company owner (not an accountant, often on a laptop between other tasks) and their external accountant (fast, keyboard-first, reads numbers all day).
- **Primary job of every screen:** let someone read and enter numbers without mistakes. Density and legibility of figures come before decoration.

## Visual idea: the ledger book (_le registre_)

The interface borrows from the paper ledger an accountant actually knows. It doesn't imitate paper texture; it uses the ledger's _conventions_:

- **Ruled rows:** tables are separated by faint horizontal rules, not zebra stripes or cards.
- **Accounting total rules (the one memorable device):** a single rule above a subtotal, and a **double rule under a final total**. This is used only where a figure really is a total, so the rule itself tells the reader "this is the result".
- **Ink, not black:** text is set in a deep ink blue, like a fountain-pen ledger entry.
- **Red ink means a problem:** red is reserved for imbalances, errors and negative balances, never for decoration or "debit".
- **Olive means balanced / done:** the confirmation colour comes from Tunisian olive groves rather than the usual SaaS green.

Everything else stays quiet: no gradients, no drop shadows on content, no card grids.

## Colour tokens

| Token        | Hex       | Use                                                     |
| ------------ | --------- | ------------------------------------------------------- |
| `--paper`    | `#FBFCFD` | Page background (cool white, not cream)                 |
| `--ink`      | `#14213D` | Text, total rules                                       |
| `--ink-soft` | `#55627A` | Secondary text, labels                                  |
| `--rule`     | `#DCE4EA` | Row rules, borders                                      |
| `--sidi`     | `#1F5FA8` | Links, primary actions, focus ring (Sidi Bou Saïd blue) |
| `--olive`    | `#4E6E31` | Balanced, posted, locked-and-done                       |
| `--red-ink`  | `#B3261E` | Imbalance, errors, negative amounts                     |
| `--wash`     | `#EEF3F8` | Sidebar, selected row, input focus background           |

Contrast (checked): ink on paper 15.6:1; ink-soft 6.0:1; sidi 6.3:1; red-ink 6.4:1; olive 5.7:1; white on sidi 6.4:1. All pass AA on both `--paper` and `--wash`.

## Type

- **Public Sans** (400/500/600) for the whole UI. It's neutral and legible at small sizes, and its tabular figures line up in columns. Every number uses `font-variant-numeric: tabular-nums`.
- **Source Serif 4** (600) only for page titles and for **final totals** (next to the double rule). The serif marks "the result" in the same way the double rule does.
- Scale (1.2 ratio, 15px base for dense data): 12.5 · 15 · 18 · 21.6 · 26. Line height 1.45 for body, 1.25 for titles.
- Sentence case everywhere. No all-caps labels, no eyebrow text above headings.
- Amounts are always right-aligned and formatted `1 234 567,891 DT` (via `Money.format()`).

## Layout

```
┌──────────────┬──────────────────────────────────────────────────────┐
│ Compta-light │  Société ▾ (TitanCore SUARL)        Période: mars 2027│
│              ├──────────────────────────────────────────────────────┤
│ Tableau de   │  Page title (serif)                                   │
│   bord       │  one plain sentence of context                        │
│ Écritures    │                                                       │
│ Plan compt.  │  ─────────────────────────────────────────────────    │
│ Imports      │  ruled rows ...                         1 190,000 DT │
│ Rapports     │  ─────────────────────────────────────────────────    │
│ TVA          │  Total                                  1 190,000 DT │
│ Paramètres   │                                         ════════════ │
│              │                                                       │
│ user · quit  │                                                       │
└──────────────┴──────────────────────────────────────────────────────┘
```

- Fixed left sidebar (220px) on a `--wash` background. Content is left-aligned with a max width of 1200px for tables and 34rem for forms and prose.
- Navigation shows only features that exist; nothing points to unbuilt screens.
- Below 800px wide, the sidebar becomes a top bar with a menu button.

## Interaction

- Keyboard first: visible 2px `--sidi` focus ring on everything, logical tab order, Enter submits.
- Motion only in response to an action (an entry turning olive when it balances). No entrance animations. `prefers-reduced-motion` is respected.
- Errors say what happened and how to fix it, in French, without apologising. Empty states say what to do next.

## Voice (French)

- Accounting vocabulary used precisely: _écriture_, _comptabiliser_ (post), _extourner_ (reverse), _exercice_, _période_, _clôturer_ (lock).
- A button names its outcome, and the confirmation reuses the same verb: "Comptabiliser" → "Écriture comptabilisée".
