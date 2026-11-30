# Cadence (Level 10) — Design System (Atlassian / Jira Visual Language)

**Product:** Cadence (Level 10) — Weekly Team Meeting Platform (EOS / Level 10)  
**Version:** 2.0 (Atlassian Design System Visual Standard)  
**Scope:** Strictly Two Pages — Team Page (`/`) and Live Level 10 Meeting Page (`/meetings/[id]`)  
**Source of Truth:** `apps/web/src/app/globals.css` & `apps/web/tailwind.config.ts`

---

## 1. Design Philosophy

Cadence uses the **Atlassian Design System (ADS)** visual language — calm, information-dense, blue-accented, neutral-grey surfaces, compact controls, crisp 3px/4px/8px radii, soft elevation shadows, and a persistent `56px` top bar + collapsible `240px` left sidebar shell.

- **Zero business logic in React:** All statuses, overdue flags, progress %, completion rates, and timers come directly from the API.
- **Zero raw hex literals in components:** Every color, radius, shadow, and layout dimension references a centralized token in `globals.css` and `tailwind.config.ts`.
- **Two-page scope preserved:** `ScorecardSection` and `IssuesSection` are built once and reused identically on `/` and `/meetings/[id]`.

---

## 2. Color Tokens (`apps/web/src/app/globals.css`)

### Brand & Primary
| Token | Hex | Tailwind Class | Usage |
| --- | --- | --- | --- |
| `--color-brand` | `#0C66E4` | `bg-brand`, `text-brand` | Primary buttons, active nav, focus/selected accents |
| `--color-brand-hover` | `#0055CC` | `hover:bg-brand-hover` | Primary hover |
| `--color-brand-pressed` | `#09326C` | `active:bg-brand-pressed` | Primary pressed |
| `--color-brand-subtle` | `#E9F2FF` | `bg-brand-subtle` | Selected nav item, highlighted review week |
| `--color-brand-subtle-hover` | `#CCE0FF` | `bg-brand-subtle-hover` | Hover on selected |

### Neutrals (Text, Surfaces, Borders)
| Token | Value | Tailwind Class | Usage |
| --- | --- | --- | --- |
| `--text` | `#172B4D` | `text-text` | Primary text & headings |
| `--text-subtle` | `#44546F` | `text-text-subtle` | Secondary text, labels, inactive icons |
| `--text-subtlest` | `#626F86` | `text-text-subtlest` | Metadata, issue keys, helper text |
| `--text-disabled` | `#A5ADBA` | `text-text-disabled` | Disabled controls |
| `--text-inverse` | `#FFFFFF` | `text-text-inverse` | Text on brand/accent fills |
| `--surface` | `#FFFFFF` | `bg-surface` | Cards, panels, top header |
| `--surface-sunken` | `#F7F8F9` | `bg-surface-sunken` | Page canvas, left sidebar, table headers |
| `--surface-hovered` | `#F1F2F4` | `hover:bg-surface-hovered` | Row/item hover, skeletons |
| `--surface-pressed` | `#DCDFE4` | `bg-surface-pressed` | Neutral lozenges, progress track |
| `--neutral-alpha` | `#091E420F` | `bg-neutral-alpha` | Secondary button & counter fill |
| `--border` | `#DFE1E6` | `border-border` | Dividers, table borders, hairline rules |
| `--border-input` | `#8590A2` | `border-border-input` | Inputs & selects |
| `--border-focused` | `#388BFF` | `ring-border-focused` | 2px keyboard focus ring (2px offset) |

### Semantic Status Colors
| Meaning | Strong | Subtle Bg | Lozenge Bg | Text/Icon |
| --- | --- | --- | --- | --- |
| **Success** (On track / Done) | `#1F845A` | `#DFFCF0` | `#BAF3DB` | `#216E4E` |
| **Danger** (Off track / Overdue) | `#C9372C` | `#FFEDEB` | `#FFD5D2` | `#AE2E24` |
| **Warning** (Observer / Caution) | `#B38600` | `#FFF7D6` | `#F5CD47` | `#7F5F01` |
| **Info** (Quarter / Facilitator) | `#0C66E4` | `#E9F2FF` | `#CCE0FF` | `#0055CC` |
| **Discovery** (Rocks / Goals) | `#6554C0` | `#F3F0FF` | — | `#5E4DB2` |

---

## 3. Typography, Spacing, Radius & Elevation

- **Font Stack:** `"Atlassian Sans", var(--font-inter), -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`; monospace via `--font-mono-ads` with `.tabular-nums` for scores, dates, percentages, and timers.
- **Scale:** Base body `14px / 20px`; compact meta `12px / 16px`; uppercase section headers & lozenges `11px` bold (`tracking-[0.02em]`).
- **Spacing:** 4px base / 8px rhythm; compact density (`32px` standard controls, `36px` sidebar nav items, `~40–48px` table/list rows).
- **Border Radius:** `3px` (`rounded-xs` — lozenges, scorecard cells, checkboxes) · `4px` (`rounded-sm` — buttons, inputs, selects, team avatars) · `8px` (`rounded-md` — cards, panels). User avatars are circular (`rounded-full`).
- **Elevation:** `--shadow-card` (`0 1px 1px #091E4240, 0 0 1px #091E424F`), `--shadow-raised`, `--shadow-overlay`.
- **Accessibility & Motion:** All interactive elements keep a `2px solid #388BFF` focus outline on `:focus-visible`; transitions are `150ms ease-in-out` and disabled under `prefers-reduced-motion: reduce`; statuses always pair icon + text label (never color alone).

---

## 4. Component Rules & How to Extend

- **`Button` (`components/ui/Button.tsx`):** `32px` default height, `4px` radius, `primary` (`#0C66E4`), `secondary` (`#091E420F`), `subtle`, `danger` (`#C9372C`), `link`.
- **`Badge` (`components/ui/Badge.tsx`):** Defaults to ADS **Lozenge** (`11px` bold uppercase, `3px` radius); supports `appearance="counter"` (round count pill) and `appearance="subtle"` (mixed-case metadata chip).
- **`Avatar` (`components/ui/Avatar.tsx`):** Deterministic ADS-toned initials avatar (`circle` for users with optional live presence dot; `square` `4px` for teams).
- **Inputs & Selects (`.ads-input`, `.ads-select` in `globals.css`):** Consistent `32px` height, `#8590A2` border, `#F1F2F4` hover, `#388BFF` focus ring, custom SVG chevron on selects.
- **App Shell (`AppHeader` + `AppSidebar`):** `56px` sticky white top bar with Cadence mark, Team Switcher, primary `Start Level 10` / `Join Live Meeting` CTA, and User Switcher + Avatar + Role Lozenge. On `/`, a collapsible `240px` → `64px` left sidebar (`bg-surface-sunken`) hosts the 4 Team sections with a `3px` brand active bar and collapses to a drawer on mobile. On `/meetings/[id]`, the layout switches to a distraction-free live agenda/timer control bar.
- **Extending:** Add any new semantic color to `:root` in `globals.css` first, expose it in `tailwind.config.ts`, and consume only Tailwind token utilities inside components.
