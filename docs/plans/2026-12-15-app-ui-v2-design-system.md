# CiteScout app UI v2 — design system spec (approved by owner 2026-12-15)

Repo: https://github.com/ralvyathaya/cite-scout (local clone: C:\Users\RALVY\Desktop\WEBSAASCANIVIBECODEIT — DO NOT touch that folder's working tree; it is on an old branch with the owner's uncommitted edits. Use `git -C <clone> worktree add` under $KIROCREW_SCRATCH.)
Integration branch: `codex/app-ui-v2` (created from origin/master ea35ef7). Each phase works on its own branch cut from the latest `origin/codex/app-ui-v2`, then merges `--no-ff` back into `codex/app-ui-v2` and pushes (`git push origin codex/app-ui-v2`, always name remote+branch). If the push is rejected, fetch, merge again, re-run the targeted checks, push. Never push or merge to master. Never deploy.

## Goal

The main app (signed-in area: AppShell, workspace pages, settings, billing) looks like a premium B2B analytics tool (Linear / Stripe / Vercel / Peec / Otterly calibre), not AI-template. Landing page (`src/client/marketing/*`) and onboarding (`src/client/pages/v2/Onboarding*`, `onboarding.css`, `login.css`) are already good: do not restyle them, and verify they do not visibly change.

## Hard rules

- No change to business logic, data fetching, routes, props contracts, copy meaning, or tests' behaviour assertions. Styling and markup structure only. If a test asserts on a class name or DOM shape you change, update the test minimally and say so.
- No invented data, no placeholder numbers.
- No gradients, glassmorphism, backdrop-blur, decorative colored icon tiles, big shadows.
- Do not split or refactor `GeoWorkspace.tsx` (211 KB); edit classNames in place.
- No real AI / data-provider / payment calls.
- Host memory is tight: no full integration suite, no parallel heavy runs; vitest with `--maxWorkers=1`, targeted files only. Full CI runs on the PR.

## Tokens (src/client/styles.css :root) — keep shadcn variable names so existing components keep working, remap values, add the new ones.

Neutrals (one family, Tailwind gray):

| token                                 | value   | use                                               |
| ------------------------------------- | ------- | ------------------------------------------------- |
| --foreground / text-primary           | #111827 | headings, values, table content, KPI              |
| --text-secondary                      | #374151 | body copy, nav idle                               |
| --muted-foreground                    | #6B7280 | metadata ONLY (timestamps, helper, labels)        |
| --text-disabled                       | #9CA3AF | disabled controls only, never content             |
| --background, --card, --popover       | #FFFFFF | main content surface                              |
| --surface-subtle, --sidebar, --shell  | #F8F9FB | sidebar, header strip, table header, subtle wells |
| --surface-hover, --secondary, --muted | #F3F4F6 | hover rows, secondary buttons                     |
| --border, --sidebar-border            | #E5E7EB | all dividers                                      |
| --border-strong, --input              | #D1D5DB | input borders, focused separators                 |

Brand (aligned to landing `--site-blue` and onboarding `--onb-blue`):

| token                                            | value                    |
| ------------------------------------------------ | ------------------------ |
| --primary, --ring, --chart-1                     | #1662F9 (5.1:1 on white) |
| --primary-hover                                  | #1559E4                  |
| --surface-selected, --sidebar-accent, --accent   | #EFF5FF                  |
| --accent-foreground, --sidebar-accent-foreground | #1559E4                  |

Status (each fg / bg / border):

|                        | fg      | bg      | border  |
| ---------------------- | ------- | ------- | ------- |
| success                | #15803D | #F0FDF4 | #BBF7D0 |
| warning                | #B45309 | #FFFBEB | #FDE68A |
| danger (--destructive) | #B91C1C | #FEF2F2 | #FECACA |
| info                   | #1559E4 | #EFF5FF | #BFD3FE |

Data viz: the user's brand series = --primary. Competitor series = neutral grays (#374151, #6B7280, #9CA3AF, #D1D5DB). One fixed color per AI engine (find the engine list in src/shared/geo.ts / geo-trial.ts), exposed as `--engine-<id>` tokens + a single TS map in `src/client/lib/` (or existing equivalent). Muted, distinguishable, not neon.

Remove the workspace frame look: `--workspace-frame-*`, the 16px/12px radius frame and the `box-shadow: 0 0 0 14px var(--shell)` ring. Layout = sidebar #F8F9FB with 1px right border + white content area, full bleed.

## Type scale (Switzer only in the app; Newsreader stays marketing-only)

Define as Tailwind v4 theme text tokens (`--text-<name>`, `--text-<name>--line-height`, `--text-<name>--letter-spacing`, `--text-<name>--font-weight`) so classes read `text-page-title` etc.

| class                                                                                                                                                                                                            | size/line | weight | tracking | color                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------ | -------- | ------------------------------ |
| text-page-title                                                                                                                                                                                                  | 24/32     | 600    | -0.02em  | primary                        |
| text-section-title                                                                                                                                                                                               | 16/24     | 600    | -0.01em  | primary                        |
| text-body                                                                                                                                                                                                        | 14/20     | 400    | 0        | secondary                      |
| text-table                                                                                                                                                                                                       | 13/20     | 400    | 0        | primary                        |
| text-nav                                                                                                                                                                                                         | 14/20     | 500    | 0        | secondary; active = foreground |
| text-meta                                                                                                                                                                                                        | 12/16     | 500    | 0        | muted                          |
| text-kpi                                                                                                                                                                                                         | 32/36     | 600    | -0.02em  | primary, `tabular-nums`        |
| Weights allowed: 400, 500, 600 only. No 700, no 550. No uppercase+wide-tracking 10px labels: group labels become text-meta sentence case. Minimum text size 12px. All numbers in tables/KPIs use `tabular-nums`. |

## Shape, space, elevation, icons

- --radius 8px: radius-sm 4px (badges/chips), radius-md 6px (buttons, inputs, selects, nav items), radius-lg 8px (cards, popovers, dialogs, tables). No rounded-xl/2xl/3xl in the app. rounded-full only for avatars, status dots, switches.
- 4px grid. Page padding 24px (16px under 768px). Section gap 32px. Card padding 16-20px.
- Shadows: none on cards. `shadow-sm` only for popover/menu/select content; dialogs a single soft shadow. Elevation means it floats.
- Icons: lucide, 16px in nav/buttons/tables, 20px max in empty states, stroke 1.75, color inherits text. No colored icon background tiles.
- One border level: no card inside card inside border. Prefer dividers and whitespace.

## States

- hover: surface-hover; focus-visible: 2px ring --ring with 2px offset (never remove outline without replacement); sidebar nav is neutral (hover --nav-hover #F1F2F5, active --nav-active #E9EBEF + foreground text + 500 weight; no muted text on those fills); in-page selected rows/lists keep surface-selected + accent-foreground; disabled: text-disabled, no hover, cursor-not-allowed.
- Primary button bg #1662F9 -> hover #1559E4. Secondary: white bg, border-strong, primary text. Ghost: transparent -> surface-hover.

## Shared components (P3) in src/client/components/app/ (or existing location if one fits)

- PageHeader: breadcrumb slot, title (text-page-title), one-line description (text-body), actions right; wraps on mobile.
- KpiStrip / Kpi: label (text-meta), value (text-kpi), optional delta/status (status tokens), optional footnote. Values come from existing props only. Empty value renders an em dash + reason, never a fake number.
- Section: title (text-section-title), optional description and actions, content. No border by default.
- DataTable styling helpers on top of ui/table: header row surface-subtle text-meta, rows 40px text-table, hover surface-hover, numeric columns right-aligned tabular.
- StateBlock: variants empty | loading | paused | error | success; 20px icon, title, one sentence, primary/secondary action slots supplied by caller.

## Guard

A unit test (tests/unit/ui-guard.test.ts or similar) scans app files (src/client/pages/**, src/client/components/** excluding marketing, onboarding, login files) for banned patterns: raw Tailwind palette color classes (`(text|bg|border|ring|fill|stroke)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d`), arbitrary px text sizes `text-\[\d+px\]`, `font-bold|font-extrabold|font-black`, `rounded-(xl|2xl|3xl)`, `shadow-(md|lg|xl|2xl)` outside ui/dialog|popover|select|tooltip, hex colors in .tsx, `bg-gradient|backdrop-blur`. P1 ships it with a checked-in allowlist of current violations (file -> count) that may only shrink; P4 must bring it to empty.

## Phases

- P0 baseline screenshots (origin/master) — reusable script.
- P1 tokens + type scale + ui/* primitives + status-badge + guard + commit this spec to docs/plans/2026-12-15-app-ui-v2-design-system.md.
- P2 AppShell (sidebar, header, remove frame) + PageHeader + nav states.
- P3 KpiStrip, Section, DataTable helpers, StateBlock.
- P4 migrate pages (two workers in parallel, disjoint files): A = Overview, Prompts, Sources, Workspace*, ExecutiveReport; B = GeoWorkspace, GeoFollowUpDialog, BillingSettings, settings/AiTools, MarketSettings, TrialStatus.
- P5 QA: axe contrast, keyboard focus, 375/768/1440, compare with P0, open draft PR codex/app-ui-v2 -> master for CI.

## P1 implementation notes (class names as shipped)

- Colors: `text-foreground`, `text-text-secondary`, `text-muted-foreground`, `text-text-disabled`; surfaces `bg-background`, `bg-surface-subtle`, `bg-surface-hover`, `bg-surface-selected`; borders `border-border`, `border-border-strong`; brand `bg-primary hover:bg-primary-hover`, `text-accent-foreground`.
- Status: `text-success bg-success-bg border-success-border`, same for `warning`, `danger` (`--danger` = `--destructive`) and `info`. Badge variants `success | warning | destructive | info | secondary | outline` use them.
- Engines: `--engine-<id>` with `_` written as `-` (`--engine-chatgpt-search`), classes `bg-engine-chatgpt-search`, TS map `engineColors` in `src/client/lib/engine-colors.ts` (values are `var(--engine-…)`, hex lives only in styles.css).
- Type scale: `text-page-title`, `text-section-title`, `text-body`, `text-table`, `text-nav`, `text-meta`, `text-kpi` (size, line height, tracking and weight; add the color class).
- Landing, login and onboarding keep v1 token values through `body:has(.auth-page, .landing, .site-header, .site-footer)` in styles.css, and v1 disabled/ghost-hover button and input states through a scoped block in `src/client/pages/login.css`.
- Guard: `tests/unit/ui-guard.test.ts` with `tests/unit/ui-guard-allowlist.json`. Lower a file's count when you fix it; the test fails if a count grows or is higher than the real count.

## P3 shared components (usage)

Import from `@/client/components/app`. Presentation only: pass values you already have, no fetching inside.

- `KpiStrip` (a `<dl>`) holds `Kpi` items in one row split by 1px dividers, two per row under 768px. Do not wrap each Kpi in a Card.
  `Kpi` props: `label`, `value?`, `missingReason?`, `delta?`, `deltaTone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info'`, `footnote?`, `className?`. The value is `text-kpi text-foreground tabular-nums` (never brand blue). `null`, `undefined`, `false` or `''` renders an em dash plus `missingReason` and hides the delta; `0` is a real value.

  ```tsx
  <KpiStrip>
    <Kpi label="Visibility" value={visibility} delta="+4 pts" deltaTone="success" />
    <Kpi label="Citations" value={citations ?? null} missingReason="No scans yet" />
  </KpiStrip>
  ```

- `Section` props: `title?`, `description?`, `actions?`, `bordered?` (default false), `headingLevel?: 2 | 3`, plus `<section>` attributes. The title is `text-section-title` and labels the section. Use `bordered` only when the content has no border of its own.
- `StateBlock` props: `variant: 'empty' | 'loading' | 'paused' | 'error' | 'success'`, `title?`, `description?` (one sentence), `primaryAction?`, `secondaryAction?` (pass your own Buttons), `rows?` (loading skeleton rows, default 3), `className?`. Error is `role="alert"`, the rest `role="status"`. Loading renders Skeleton rows with `aria-busy` and no actions; its `title` becomes the screen-reader label.

  ```tsx
  <StateBlock
    variant="error"
    title="Could not load this project"
    description="Check your connection and try again."
    primaryAction={<Button onClick={retry}>Try again</Button>}
  />
  ```

- Tables: use `ui/table` as is (the header is already `bg-surface-subtle text-meta`, cells are 40px, the table is `text-table tabular-nums`) plus `dataTableClasses`: `row` (hover `bg-surface-subtle`, not `surface-hover`, so muted text keeps contrast), `numeric` (`text-right tabular-nums`, on both TableHead and TableCell), `date` (`whitespace-nowrap tabular-nums`) and `shell`. `DataTableShell` is the bordered frame; skip it inside a bordered Section.

  ```tsx
  <DataTableShell>
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Prompt</TableHead>
          <TableHead className={dataTableClasses.numeric}>Mentions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id} className={dataTableClasses.row}>
            …
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </DataTableShell>
  ```

- `cn()` in `src/client/lib/utils.ts` now treats the type scale as a font size, so `cn('text-meta text-muted-foreground')` keeps both. Before P3, tailwind-merge dropped the type-scale class whenever a text color came after it in the same `cn()` call (for example `text-meta` in `TableHead` and `TableCaption`).
