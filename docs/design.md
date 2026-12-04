# Design direction: Compta-light

_Third pass (2026-12-04). The user picked **dark, premium** after rejecting a ruled-paper look and a light navy-frame look. Every later UI step reads this first and stays consistent with it._

## Subject, audience, job

- **Subject:** bookkeeping for Tunisian SMEs under the SCE: journals, the grand livre, the balance, the monthly TVA return.
- **Audience:** the company owner (not an accountant) and their external accountant (fast, keyboard-first, reads numbers all day).
- **Job of every screen:** read and enter numbers without mistakes, in an interface that feels like a modern fintech product.

## Direction: dark, premium, one teal light

- **Deep navy-black base** (`--bg`), never flat `#000`/`#111`. Two very soft radial glows (teal top-right, blue bottom-left) give depth behind everything.
- **Frosted-glass surfaces:** panels, KPI tiles, the sidebar and the sign-in card use translucent fills, a hairline light stroke and `backdrop-filter: blur`. There are no grey drop shadows on panels; only the sign-in card floats with a deep shadow.
- **One accent, teal, and glow only where it means something:** the primary button, the next TVA due day, the balanced total of an entry, the current nav item and progress. If everything glows, nothing does.
- **Colour has meaning:** teal = action / key date; green = done, balanced; amber = deadline within 5 days; red = error, imbalance, negative amount.
- **Accounting conventions kept:** amounts are right-aligned with tabular figures, and a final total sits on a **double rule** (in teal).
- **Brand moment:** sign-in and sign-up show a real, balanced sales entry (411 / 706 / 4366, 1 190,000 DT) in a glass card, closing on "Équilibrée" and a glowing double rule.

## Themes: light and dark

- Three choices in a switch (sidebar, and top-right on sign-in): **Auto** (follows the OS, the default), **Clair**, **Sombre**. The choice is saved in the browser (`localStorage['compta-theme']`) and applied before first paint by an inline script in `index.html`, so there's no flash.
- All colours are CSS custom properties on `:root` (dark) and `:root[data-theme='light']`. Components never use raw colours; tints use `color-mix()` on the tokens, so a new palette is a change to the two token blocks only.
- Light mode keeps the same structure (glass panels, one accent) with a darker teal (`#0F766E`) so text and white-on-accent pass AA, and drops text glows, which look smudged on white.
- **Pending:** the user asked to use clearcompany.com's colours. Only its theme colour (`#37352A`, warm charcoal) could be read from this workspace (its stylesheet is blocked). The accent and neutrals will be swapped in once the palette is confirmed.

## Tokens (dark values; light values in `global.css`)

| Token                          | Value                                          | Use                                |
| ------------------------------ | ---------------------------------------------- | ---------------------------------- |
| `--bg`                         | `#070C18`                                      | Page background                    |
| `--glass` / `--glass-strong`   | `rgba(148,170,210,.06 / .10)`                  | Panel fills, hover                 |
| `--stroke` / `--stroke-strong` | `rgba(160,185,225,.12 / .22)`                  | Hairline borders, inputs           |
| `--text`                       | `#E8EEF8`                                      | Primary text                       |
| `--text-soft` / `--text-faint` | `#94A3BB` / `#8291A9`                          | Secondary / tertiary text          |
| `--teal`                       | `#2DD4BF` (text on it: `#022C27`)              | Accent                             |
| `--success`                    | `#4ADE80`                                      | Done, balanced                     |
| `--amber`                      | `#FBBF24`                                      | Urgent deadline                    |
| `--danger`                     | `#F87171`                                      | Errors, imbalance                  |
| Radii                          | 8 (controls) · 12 (small blocks) · 18 (panels) | Larger containers get larger radii |

Contrast (checked against `--bg` and glass): text 14.9+:1, soft 6.8+:1, faint 5.4+:1, teal 9.3+:1, danger 6.3+:1, amber 10.4+:1; dark text on teal 8.1:1. All pass AA.

## Type

- **Manrope** (variable, 600–800) for display: page titles, the sign-in pitch, KPI values, panel titles, ledger amounts. Slight negative tracking on large sizes.
- **Public Sans** (400/500/600) for UI text, labels and tables.
- Every number uses `tabular-nums`. Scale (1.2 ratio, 15px base): 12.5 · 15 · 18 · 21.6 · 26 · 31 (KPI).
- Sentence case. No all-caps labels or eyebrows.

## Layout

```
Sign-in                                          App
┌──────────────────────────────────────────┐    ┌──────────┬──────────────────────────────────┐
│ ▣ Compta-light                           │    │ ▣ Compta │ Tableau de bord                  │
│ Pitch (Manrope, large)   ┌────────────┐  │    │┌────────┐│ Bonjour Seif                     │
│                          │ Connexion  │  │    ││Société ││ ┌────────┐┌────────┐┌────────┐   │
│ ┌ glass ledger ───────┐  │ [email]    │  │    ││MF …    ││ │TVA 24 j││ 1/5 ▬▬ ││À ouvrir│   │
│ │411  1 190           │  │ [password] │  │    │└────────┘│ └────────┘└────────┘└────────┘   │
│ │706        1 000     │  │ [Se conn.] │  │    │ ⌂ Tableau│ ┌ Déclaration ─────┐┌ Mise en ─┐ │
│ │4366         190     │  └────────────┘  │    │          │ │ l m m j v s d    ││ ✓ 1 …    │ │
│ │═════ ═════ (glow)   │                  │    │          │ │ … [28 glow] …    ││ 2 …      │ │
│ └─────────────────────┘                  │    │ user  ⏻  │ └──────────────────┘└──────────┘ │
└──────────────────────────────────────────┘    └──────────┴──────────────────────────────────┘
```

- Sidebar 240px, sticky glass. Company block at the top, user + logout at the bottom. Navigation lists only features that exist.
- Dashboard: KPI row (3 tiles, **real data only**; the TVA tile is the accent tile) → deadline calendar (3fr) + setup list (2fr).
- Content max 1240px, left-aligned. Forms max 28rem.
- Below 1000px the two dashboard panels stack; below 900px sign-in stacks with the form first; below 800px the sidebar becomes a sticky top bar with a menu button and KPI tiles stack.

## Interaction

- Keyboard first: 2px teal focus ring; inputs get a soft teal halo on focus (red when invalid).
- Motion only in response to an action (button press, hover, focus). No entrance animations; `prefers-reduced-motion` turns transitions off.
- Errors say what happened and how to fix it, in French, without apologising. Empty states say what to do next.

## Voice (French)

- Accounting vocabulary used precisely: _écriture_, _comptabiliser_ (post), _extourner_ (reverse), _exercice_, _période_, _clôturer_ (lock).
- A button names its outcome, and the confirmation reuses the verb: "Comptabiliser" → "Écriture comptabilisée".

## Rules for later screens

- Tables: glass panel; rows separated by `--stroke` hairlines; header text `--text-faint`; amounts in Manrope 600, right-aligned; totals row on a teal double rule.
- Never invent figures for KPIs: show a real value or a clear "to do" state.
