# Design direction: Compta-light

_Decided at build step 7. Every later UI step reads this first and stays consistent with it._

## Subject, audience, job

- **Subject:** bookkeeping for Tunisian SMEs under the SCE: journals, the grand livre, the balance, the monthly TVA return.
- **Audience:** the company owner (not an accountant, often on a laptop between other tasks) and their external accountant (fast, keyboard-first, reads numbers all day).
- **Primary job of every screen:** let someone read and enter numbers without mistakes. Density and legibility of figures come before decoration.

## Visual idea: night ink and the balanced entry (revised 2026-12-04)

The first pass (a ruled notebook page everywhere, pale sidebar) read as school paper and had no hierarchy. The revision keeps the ledger _conventions_ but puts them on a stronger frame:

- **A night-ink frame:** the sidebar and the sign-in panel use the deep ink blue `--night`, and the work area is light. This gives instant hierarchy (navigation vs. work) and a recognisable silhouette.
- **The balanced entry as the brand moment:** sign-in and sign-up show a real sales entry (411 / 706 / 4366, 1 190,000 DT), typeset like a ledger, closing on a double rule in light olive and the word "Équilibrée". It says what the product does, in the product's own language. It's the one decorative element, and it's hidden from screen readers.
- **The deadline strip as the dashboard's job:** the most important fact for an owner is the next monthly TVA deadline, the 28th. The dashboard opens with the declared month, the due date and the month as a strip of days: past days filled, today ringed in Sidi blue, the 28th in saffron. On phones the strip becomes a Monday-first week grid.
- **Accounting total rules:** a single rule above a subtotal, a double rule under a final total, used only where a figure really is a total.
- **Colour has meaning:** red ink = problem; olive = balanced / done; saffron = deadline; Sidi blue = action. Nothing is coloured for decoration.

Still avoided: gradients, drop shadows, card grids, all-caps labels. The deadline section is the only bordered panel on the dashboard.

## Colour tokens

| Token                       | Hex                   | Use                                      |
| --------------------------- | --------------------- | ---------------------------------------- |
| `--paper`                   | `#F6F7F9`             | Work-area background                     |
| `--surface`                 | `#FFFFFF`             | Panels, inputs, sign-in form side        |
| `--ink` / `--night`         | `#142038`             | Text; sidebar and sign-in panel          |
| `--night-2`                 | `#1C2B4A`             | Hover / current item on night            |
| `--night-text`              | `#B9C4D6`             | Secondary text on night                  |
| `--ink-soft`                | `#56627A`             | Secondary text on light                  |
| `--rule`                    | `#DCE2EA`             | Row rules, borders                       |
| `--sidi`                    | `#1F5FA8`             | Links, primary actions, focus, "today"   |
| `--olive` / `--olive-light` | `#4E6E31` / `#A9C48A` | Balanced, done (light variant on night)  |
| `--saffron`                 | `#9A6508`             | Deadline (TVA due day, urgent countdown) |
| `--red-ink`                 | `#B3261E`             | Imbalance, errors, negative amounts      |

Contrast (checked): ink on paper 15+:1; ink-soft on paper 5.7:1; night-text on night 9.2:1; olive-light on night 8.5:1; white on saffron 5.0:1; white on sidi 6.4:1; olive on white 5.7:1.

## Type

- **Public Sans** (400/500/600) for the UI. Every number uses `font-variant-numeric: tabular-nums`.
- **Source Serif 4** (600) for page titles, the sign-in pitch, the deadline countdown and **amounts in ledgers and totals**. The serif marks "figures that matter".
- Scale (1.2 ratio, 15px base): 12.5 · 15 · 18 · 21.6 · 26. Line height 1.45 body, 1.25 titles.
- Sentence case everywhere. Amounts right-aligned, formatted `1 234 567,891 DT`.

## Layout

```
Sign-in (≥900px)                         App shell
┌───────────────┬──────────────────┐     ┌────────────┬──────────────────────────────┐
│ ▣ Compta-light│                  │     │ ▣ Compta-l.│ Tableau de bord (serif)      │
│               │  Connexion       │     │ Société    │ ┌──────────────────────────┐ │
│ Pitch (serif) │  intro           │     │ MF …       │ │ Déclaration de novembre  │ │
│               │  [email]         │     │────────────│ │ due 28 déc.   Il reste 24│ │
│ Journal VT    │  [password]      │     │ ⌂ Tableau  │ │ 1 2 3 [4] … 27 ▉28▉ 29 … │ │
│ 411  1 190    │  [Se connecter]  │     │            │ └──────────────────────────┘ │
│ 706    1 000  │                  │     │            │ Mise en route                │
│ 4366     190  │                  │     │────────────│ ✓ 1 … 2 … 3 … (ordered list) │
│ ═════ ═════   │                  │     │ user, quit │                              │
└───────────────┴──────────────────┘     └────────────┴──────────────────────────────┘
```

- Sidebar 220px, sticky, on night. Company name + MF at the top of the sidebar (it's the context for everything); user and logout at the bottom.
- Content is left-aligned, max 1200px. Forms max 24rem; prose max 40rem.
- Below 900px, sign-in stacks (form first, ledger after). Below 800px, the sidebar collapses to a top bar with a menu button.
- Navigation shows only features that exist.

## Interaction

- Keyboard first: visible 2px `--sidi` focus ring on everything, logical tab order, Enter submits.
- Motion only in response to an action (an entry turning olive when it balances). No entrance animations. `prefers-reduced-motion` is respected.
- Errors say what happened and how to fix it, in French, without apologising. Empty states say what to do next.

## Voice (French)

- Accounting vocabulary used precisely: _écriture_, _comptabiliser_ (post), _extourner_ (reverse), _exercice_, _période_, _clôturer_ (lock).
- A button names its outcome, and the confirmation reuses the same verb: "Comptabiliser" → "Écriture comptabilisée".
