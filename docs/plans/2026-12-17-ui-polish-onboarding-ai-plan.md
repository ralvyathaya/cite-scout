# UI polish, onboarding AI and landing plan (2026-12-17)

> Historical planning draft from December 17. Use #40 through #43 for the landed changes.

Status: plan only. No product code is changed by this document.
Audited: `origin/master` at `6540961` (read with `git show` / `git grep`, no worktree).

## Ringkasan (Bahasa Indonesia)

- Semua PR pre-launch (#34 sampai #39) sudah di-merge ke master. Rencana ini dibangun di atas master, tidak mengulang kerja PR itu.
- Pilih negara: ganti daftar panjang + "Show more" dengan combobox kecil (klik, cari, pilih). Halaman Settings > Markets ikut berubah karena pakai komponen yang sama.
- Avatar: pakai foto Google dari better-auth (`user.image`), kalau tidak ada pakai inisial.
- Footer landing: footer sekarang sudah adaptasi uiarc (PR #37). Kita tambah status "All systems online", baris Privacy + Terms tetap, sosial dan newsletter disembunyikan.
- "Explore demo": rekomendasi saya, tombol utama "Start free trial". Demo disembunyikan dari hero sekarang, lalu diganti video pendek (modal) begitu videonya ada.
- Onboarding AI: AI **sudah** menebak 0-3 kompetitor dari website, dan bisa diedit. Kita rapikan (logo, alasan, tombol "suggest again"). Tidak ada panggilan AI baru, jadi biaya tidak naik.
- Pilih engine di onboarding (ChatGPT, Perplexity, Google AI Overviews, Claude opsional), ikut aturan paket dan opt-in Claude dari PR #34.
- Pricing: tabel perbandingan paket dengan toggle bulanan/tahunan. Harga tidak berubah. Harga tahunan sudah ada ($290 / $790 / $1490).
- Text shimmer di status loading AI onboarding.
- Sidebar: dua ikon beda untuk buka/tutup, tombol buka pindah ke top bar saat sidebar tertutup, garis pembatas rata.
- Search: saat dibuka hanya tips + item terakhir; halaman muncul saat mengetik, tiap halaman punya ikon.
- Tabs Sources dan Settings jadi garis bawah biru.
- 3 saran opsional di akhir. Pertanyaan untuk owner ada di bagian "Owner questions".

## Rules this plan follows

- Small scoped commits. Stage only named files, never `git add -A`.
- Every phase is one branch and one PR to `master`. The owner merges. Agents do not merge.
- No real AI, data-provider or payment calls in tests. Onboarding tests use the existing synthetic path (`synthetic: true`) and fixture mode (`geo-fixture.ts`).
- At most 2 workers at once.
- No `npm run build`, `snap:app` or full e2e while free RAM is under 4 GB. Integration tests one file at a time with `--maxWorkers=1`. CI runs the full suite.
- Prices and allowances do not change (owner decision, 2026-12-16).
- Keep existing behaviour unless an item asks to change it. Do not restyle UI that already looks good.

## State of the open PRs

`gh pr list --state all` on 2026-12-17 10:58 +07 shows #34, #35, #36, #37, #38 and #39 all **MERGED**. What they already touch:

| PR | Merged work | Items it touches |
|---|---|---|
| #34 quota / Claude opt-in | `optionalGeoEngines`, `defaultGeoEngines` in `src/shared/geo.ts`; Claude round warning and ack in `GeoSettingsPanel` (`src/client/pages/v2/GeoWorkspace.tsx` ~5320-5730); server gate `GEO_CLAUDE_DISABLED` / `ENGINE_NOT_IN_PLAN` in `src/server/v2/geo-store.ts`; pricing copy "Claude optional" | 6, 7 |
| #36 logos / flags | `CountryFlag`, `MarketName` in `src/client/components/CountryFlag.tsx`; `BrandLogo` frameless logos | 1, 5 |
| #37 uiarc shell components | `AccountMenu.tsx` (initials only), notification bell, `WorkspaceGuide` checklist, `Badge`, landing `Footer` in `src/client/marketing/Navigation.tsx` (CSS only, no motion); motion only in the app chunk via `LazyMotion strict` | 2, 3, 8, 9 |
| #38 first-report e2e | `tests/e2e/first-report*.spec.ts`, onboarding to first report flow | 5, 6 (tests to keep green) |
| #35 Dodo tests | billing tests, `BillingSettings.tsx` | 7 (in-app checkout uses `PricingPlans`) |

## Cross-cutting findings

1. **`LazyMotion strict`.** `src/client/pages/v2/WorkspaceRoutes.tsx` wraps the app in `<LazyMotion features={loadMotionFeatures} strict>`. In strict mode a `motion.span` throws; only `m.*` components work. The uiarc registry files for text-shimmer, site-footer and plan-comparison all import `motion` from `motion/react`. They must be ported (to `m.*` or plain CSS), not pasted.
2. **Marketing has no motion today.** `Landing` is lazy, but `Footer` lives in `Navigation.tsx`, which `App.tsx` imports eagerly, so it is in the main chunk. Adding `motion` there would add it to every public page. Plan: footer and pricing stay CSS only.
3. **CSP.** `src/server/index.ts` sets `frameSrc: ['https://challenges.cloudflare.com']`. A YouTube or Loom embed needs `https://www.youtube-nocookie.com` or `https://www.loom.com` added. `imgSrc` already allows `https:`, so Google avatars load.
4. **No `cmdk` dependency.** `package.json` has `radix-ui` (Popover exists at `src/client/components/ui/popover.tsx`) but no `cmdk`. Default: build the combobox on Radix Popover plus a small ARIA listbox, no new dependency. Fallback if keyboard handling grows past ~80 lines: add `cmdk` (one small, widely used package) in its own commit.
5. **Uiarc licence.** The registry code is MIT, (c) 2026 Elia Kuratli. Keep the attribution comment style already used in `AccountMenu.tsx` and `Navigation.tsx`.

## Items: current state and proposed change

### 1. Country picker as a combobox

- **Now:** `src/client/pages/v2/OnboardingMarkets.tsx` renders a search `Input`, a hint, and a full-width `ul.onb-list` of ~300 checkbox rows, 40 at a time, with "Show more (N left)". Styles in `src/client/pages/v2/onboarding.css` (`.onb-list`, `.onb-row`, `.onb-more`). The same component is used by `src/client/pages/v2/MarketSettings.tsx` (Settings > Markets), so both screens change.
- **Change:** keep the limit banner and the chosen chips (`.onb-chips`, first = primary market). Replace search + list + show more with one `CountryCombobox`:
  - Trigger: small outline button, flag + "Add a market" (or the last picked name), chevron.
  - Popover: search input at the top, scrollable list max ~320px, flag + country + language, "Coming soon" rows disabled, "Matches your site" tag kept. No "show more": the list scrolls, and search filters the same `ROWS` haystack.
  - Multi-select: picking a row toggles it and keeps the popover open; chips show the result. `MAX_MARKETS` and `marketProblem` rules unchanged.
  - Keyboard: Up/Down, Enter toggles, Esc closes, focus returns to trigger. `role="combobox"` + `aria-expanded` + `role="listbox"` / `aria-selected`.
- **New file:** `src/client/components/ui/combobox.tsx` (generic: items, render row, filter). Reusable later.
- **Tests:** update `tests/e2e/onboarding.spec.ts` and `tests/e2e/market-flags.spec.ts` selectors (open trigger, type "Germany", pick). Unit: filter helper if extracted. Screenshot of onboarding step 3 and Settings > Markets, desktop and 390px.

### 2. Google avatar with initials fallback

- **Now:** `/api/me` in `src/server/index.ts` returns `{ id, email }` only. `src/db/schema.ts` user table has `image`. `AccountMenu.tsx` `Initials` shows `email.slice(0,2)`. `Workspace.tsx` reads `account.data?.user?.email`.
- **Change:** `/api/me` also returns `name` and `image` (only when `image` is an `https:` URL). `AccountMenu` gets `name?` and `image?`; new `Avatar` inside `AccountMenu.tsx`: `<img referrerPolicy="no-referrer" loading="lazy">`, on `onError` fall back to initials. Initials come from `name` (first letters of first two words), else email. Email sign-in users keep initials.
- **Tests:** integration test for `/api/me` shape (`tests/integration/api.test.ts`, one file, `--maxWorkers=1`). e2e: avatar `img` when fixture user has an image, initials when not, initials after a forced 404. No real Google call: seed a user row with an `image` value.

### 3. Landing footer (uiarc site-footer)

- **Now:** `Footer` in `src/client/marketing/Navigation.tsx` already follows the uiarc site-footer `logo` variant (PR #37): intro + CTA, Product and Account columns, copyright, Privacy Policy + Terms, large fading mark, CSS in `marketing.css`, no motion.
- **Change (reconcile, not replace):** keep PR #37's structure. Add from the uiarc block only what is missing:
  - `status` pill "All systems online" with a green dot in the bottom row (see Owner question Q3 about where it links).
  - `socials`: prop exists in the port but renders nothing while the list is empty.
  - `newsletter`: `null` (no backend). Do not render the form.
  - Bottom row: `Privacy` and `Terms` (rename "Privacy Policy" to "Privacy" to match the block).
  - Remove the footer "Demo" link if item 4 hides the demo (decided in Q1).
- No `motion` import. The uiarc fade-in is replaced by nothing (static footer).
- **Tests:** `tests/e2e/public.spec.ts` asserts the status text, the two legal links and no newsletter form. Screenshot landing bottom, desktop and 390px.

### 4. "Explore demo" (founder recommendation)

- **Now:** hero and closing `Actions` in `src/client/marketing/Landing.tsx` show "Start free trial" first when `geoTrialAvailable`, else "Explore the demo" first. `/demo` is `Demo()` in `src/client/App.tsx` (~lines 137-300): long static text cards about fictional CedarFlow. It reads like generated text. Also linked from the 404 page (`MarketingNotFound`) and the footer.
- **Options:**

| Option | What the visitor sees | Effort | Risk |
|---|---|---|---|
| A. Hide demo now | One CTA "Start free trial" (or "Get started"). Demo links removed from hero, closing, footer, 404. `/demo` route stays but is not linked | XS | Visitors who want to look before signing up have only the landing product preview |
| B. Polished demo dashboard | `/demo` opens the real app shell read-only with fixture data (reuse `geo-fixture.ts`) | L: needs a public, read-only fixture route; today fixture mode is local/staging only ("This local fixture is unavailable in this environment") | Fixture leaks into prod paths; must block every write and provider call |
| C. Product video in a modal | Secondary "Watch 90s demo" opens a `Dialog` with a YouTube-nocookie or Loom iframe | S once a video exists; CSP `frameSrc` change | Needs a real recording; iframe adds third-party cookies (use nocookie host) |
| D. Restyle `/demo` text page | Same content, better layout | M | Still a text page; the owner's complaint stays |

- **Recommendation (founder view):** A now, C when the video exists. A real 60-90 s screen recording of onboarding to first report sells better than any static mock, and it costs one afternoon. B is the most work for the least gain before launch. Primary CTA is always "Start free trial" (or "Get started" when the trial is off), first in both `Actions` blocks.
- **Change for phase 4:** reorder `Actions`; remove demo links (Landing, Footer, 404); keep the `/demo` route unlinked so old links do not 404. Behind one constant `demoVideoUrl: string | null` in `src/shared/brand.ts`: when set, show "Watch the demo" that opens a `Dialog` with the embed and adds the host to CSP `frameSrc`. Default `null`.
- **Tests:** `tests/e2e/public.spec.ts`: primary CTA text and order; no `/demo` link while `demoVideoUrl` is null. A unit or e2e case with a stub URL renders the modal and the iframe `title`.

### 5. Onboarding AI competitor scan

- **Now (already mostly built):** step 1 of onboarding calls `generateSiteProfile` (`src/integrations/onboarding.ts`), which already returns `competitors: 0..3` with a `reason` each. `toProfile` keeps names only; `OnboardingBrand.tsx` shows them as editable inputs ("Guessed from your homepage and not verified"), 1 to 3, add/remove. Caps: `ONBOARDING_SUGGESTIONS_USER_DAILY_CAP`, `ONBOARDING_SUGGESTIONS_DAILY_CAP`, `ONBOARDING_REGENERATE_USER_DAILY_CAP`, `ONBOARDING_SUGGESTIONS_TOTAL_BUDGET_USD` in `src/server/v2/onboarding.ts`. Paid plans allow 3 tracked competitors (pricing FAQ).
- **Gap vs Otterly:** competitors look like plain text boxes, the AI reason is dropped, and there is no way to ask again.
- **Change:**
  - Keep the AI `reason` in `ProfileDraft` (`onboarding-model.ts`) and show it as a one-line hint under each AI-suggested competitor. User-typed rows have no hint.
  - Show each competitor as a row with a logo placeholder (initial in a circle, reusing `BrandAvatar` style) and the name input. No URL guess: the prompt forbids invented URLs, keep that.
  - "Suggest competitors again" link: **not in phase 5 by default** (Q5). It would need a new server route that reuses `openAiKey(...ONBOARDING_REGENERATE_USER_DAILY_CAP)` and the budget reservation. Cost per call at the current rates in `callStructured` is under $0.001, but it still counts against the shared budget.
  - Step 4 summary already lists competitors; no change.
- **Cost:** zero new AI calls for the default change. The scan already happens inside the existing site-profile call.
- **Tests:** unit `tests/unit/onboarding-model.test.ts` (reason kept, cleared when edited). e2e `tests/e2e/onboarding.spec.ts` with the synthetic suggestion: reason visible, edit and remove work. No real OpenAI call (synthetic path, `fetcher` stub in unit tests).

### 6. Onboarding engine checkboxes

- **Now:** onboarding does not ask for engines. `geo-store.ts` creates settings with `defaultGeoEngines(plan.engines)` (Perplexity, OpenAI web search, Google AIO; Claude excluded). Users change engines later in Settings > Monitoring (`GeoSettingsPanel`), which already has the Claude round warning and acknowledgement. The server rejects `ENGINE_NOT_IN_PLAN` and `GEO_CLAUDE_DISABLED`. `/geo/capabilities` says which engines are available. The free trial is fixed to ChatGPT Search via DataForSEO.
- **Change:** a compact "AI engines" fieldset at the bottom of the Prompts step (step 3), so the step count stays 5:
  - Checkbox per engine from `plan.engines`, with `EngineIcon`. Default = `defaultGeoEngines(plan.engines)`.
  - Claude row: shown only when `/geo/capabilities` says it is available. Unchecked by default, label "Optional". When checked and the round exceeds `dailyChecks`, show the same warning text as `GeoSettingsPanel` (extract that text into a shared helper, do not copy it).
  - Unavailable engines: disabled with "Not available yet".
  - Trial / unpaid: show "ChatGPT Search" checked and locked, with one line "Your trial uses ChatGPT Search. Pick more engines after you choose a plan."
  - Save: after `POST /project` succeeds, call the existing settings save used by `GeoSettingsPanel` with the chosen engines. No new server route. Server checks stay the source of truth.
- **Tests:** e2e `tests/e2e/onboarding.spec.ts` (paid fixture: default 3 checked, Claude unchecked; tick Claude shows warning). `tests/e2e/claude-engine.spec.ts` stays green. Unit test for the round helper.

### 7. Pricing with the uiarc plan-comparison block

- **Now:** `src/client/components/PricingPlans.tsx`: Monthly/Annual toggle, three cards, "Recommended" on Growth, footnotes. Used by the public `/pricing` page (`Pricing()` in `App.tsx`) **and** by in-app checkout (`GeoWorkspace.tsx` ~5286 with `billing`, `onCheckout`, `pendingSelection`). Annual prices already exist in `src/shared/plans.ts`: $290 / $790 / $1490, "saves 16.7%, two months free".
- **Change:**
  - Keep `PricingPlans` props and checkout behaviour exactly. Restyle the interval toggle as a segmented control (Monthly / Yearly, CSS only).
  - Add `PlanComparisonTable` under the cards on the public `/pricing` page only: rows = active prompts, checks per day, markets (`marketLimits`), engines (3 default + Claude optional), brand workspaces, tracked competitors (3), Answers / Sources / Diagnoses / Playbook (included in all), MCP AI tools (if `mcpAvailable`). Values read from `publicPlans` and `marketLimits`, never typed by hand. "Show differences only" switch as in the block.
  - No animated numbers (that needs `motion` in the public chunk).
  - Mobile: plan picker (segmented) plus one column, as the block's `sm` size.
- **Tests:** `tests/e2e/pricing.spec.ts`: prices for both intervals match `publicPlans`; table values match `marketLimits`; differences-only hides shared rows. In-app checkout tests (`tests/e2e/monitoring.spec.ts`, billing tests from #35) stay green.

### 8. Text shimmer on AI loading states

- **Now:** `AiProgress` in `OnboardingPage.tsx` shows a 3-stage list ("Opening your homepage", "Understanding your business", "Writing prompts for ...") with elapsed seconds.
- **Change:** the stage marked `now` renders inside `TextShimmer`. Stage texts become: "Reading your homepage", "Finding competitors", "Writing prompts for ...". The regenerate spinner on a prompt row gets the same shimmer on "Writing a new prompt". Nowhere else.
- **Port:** `src/client/components/ui/text-shimmer.tsx` as CSS: `background-clip: text` gradient + `@keyframes`, paused under `prefers-reduced-motion`. No motion import (avoids the `LazyMotion strict` break in finding 1). Keep `role="status"` on the parent.
- **Tests:** e2e checks the stage text; visual snapshot with `reducedMotion: 'reduce'` so screenshots are stable.

### 9. App shell vs Otterly

- **Now:** `Workspace.tsx` ~340-500: `brandHome` + `sidebarToggle` in `.workspace-topbar-brand`; when compact the toggle moves into the `aside`. One icon `PanelLeft` for both states. Styles `.workspace-topbar*`, `.workspace-sidebar*` in `src/client/styles.css`.
- **Change:**
  - Icons: expanded shows `PanelLeftClose`, compact shows `PanelLeftOpen` (both in `lucide-react`, already a dependency).
  - Compact: the toggle renders in `.workspace-topbar-tools` left of `WorkspaceBreadcrumb`, not in the sidebar. The sidebar keeps only the logo mark.
  - Divider lines: the horizontal border under the sidebar brand row and under the top bar sit on the same y (same height token, e.g. 56px). The vertical sidebar border runs full height. No border box around our brand (unlike Otterly).
  - Keep the `citescout:sidebar` localStorage preference and focus handling in `toggleSidebar`.
- **Tests:** `tests/visual/ui-shell.spec.ts` snapshots expanded and compact at 1440px; e2e: toggle labels and that the compact toggle is inside the top bar.

### 10. Search palette

- **Now:** `WorkspaceSearch` in `src/client/pages/v2/WorkspaceTools.tsx`. Blurred modal (keep). With an empty query it lists every page. Results have no icons.
- **Change:**
  - Empty query: 3 search tips ("Type a prompt, source or competitor", "Ctrl K to open anywhere", "Enter opens the first result") and up to 5 recent items (last opened results, stored per project in `localStorage`, key `citescout:search-recent:<projectId>`, never sent to the server).
  - Typed query: pages appear only when they match; then Prompts, Actions, Sources, Competitors as today.
  - Icons: pages reuse the `Icon` already defined on `workspaceLinks` and `accountLinks` (pass it through `destinations`; add icons for Answers and Trends). Groups get one icon each (prompt = `MessageSquareText`, action = `ListChecks`, source = `Link2`, competitor = `Users`). Owner examples (Favorites = heart, Settings = gear) map to whatever page names exist; there is no Favorites page today.
- **Tests:** e2e (new cases in `tests/e2e/workspace.spec.ts`): empty state shows tips, not pages; typing "sett" shows Settings with its icon; recent item appears after one navigation.

### 11. Underline tabs

- **Now:** Sources (`Sources.tsx` ~398) and Settings (`Workspace.tsx` ~1471) both use `nav.workspace-tabs` with links styled as pills in `styles.css` (~549-610). The Radix `TabsList` `line` variant in `ui/tabs.tsx` is used elsewhere (`GeoWorkspace.tsx` ~4267) and is out of scope.
- **Change:** CSS only in `styles.css`: `.workspace-tabs a` gets no background; the active link gets `color: var(--primary)` and a 2px bottom bar in the blue accent sitting on the list's bottom border; hover darkens text only. Markup unchanged, so both pages update at once. Keep 44px touch height on mobile.
- **Tests:** visual snapshots of `/app/sources` and `/app/settings`; existing e2e on `aria-current` stays green.

### 12. Optional suggestions (owner picks, none is in scope by default)

- **O1. "First report ready" email.** Resend is already wired (`src/integrations/resend/email.ts`). Send one email when the first run finishes, so users who close the tab come back. Small, no AI cost. Needs copy review.
- **O2. Competitor logos in onboarding and the Competitors page.** `BrandLogo` / `brand-mark.ts` already fetch logos for a domain. Once a user adds a domain to a competitor, show its logo. Makes the onboarding feel finished.
- **O3. Keyboard chip on the search trigger.** Show `Ctrl K` / `⌘ K` as a small `kbd` in the search button (desktop only). Tiny, helps discovery of item 10.

## Phases and file ownership

Two lanes run at once at most. A file has one owner per wave. Shared files are named with their owner.

| Wave | Lane | Items | Files owned (only this lane edits them in this wave) |
|---|---|---|---|
| 1 | Onboarding-UI | 1, 8 | `OnboardingMarkets.tsx`, `onboarding.css`, `OnboardingPage.tsx` (only `AiProgress`), new `ui/combobox.tsx`, new `ui/text-shimmer.tsx`, `MarketSettings.tsx` (only if props change), `tests/e2e/onboarding.spec.ts`, `tests/e2e/market-flags.spec.ts` |
| 1 | Shell | 2, 9, 10, 11 | `Workspace.tsx`, `styles.css`, `WorkspaceTools.tsx`, `AccountMenu.tsx`, `account-menu.css`, `src/server/index.ts` (`/api/me` only), `tests/visual/ui-shell.spec.ts`, `tests/e2e/workspace.spec.ts`, `tests/integration/api.test.ts` |
| 2 | Onboarding-AI | 5, 6 | `OnboardingPage.tsx`, `OnboardingBrand.tsx`, `OnboardingPrompts.tsx`, `onboarding-model.ts`, `onboarding.css`, `GeoWorkspace.tsx` (only to extract the Claude round text into a shared helper), new helper in `src/shared/geo.ts` or `src/domain/plan-economics.ts`, `tests/unit/onboarding-model.test.ts`, `tests/e2e/onboarding.spec.ts` |
| 2 | Marketing | 3, 4, 7 | `Navigation.tsx`, `marketing.css`, `Landing.tsx`, `App.tsx` (`Pricing`, `MarketingNotFound` only), `PricingPlans.tsx`, new `PlanComparisonTable.tsx`, `src/shared/brand.ts`, `src/server/index.ts` (CSP `frameSrc`, only when a video URL is set), `tests/e2e/public.spec.ts`, `tests/e2e/pricing.spec.ts` |
| 3 | Optional | O1-O3 as chosen | decided after Q8 |

Why this split:

- `OnboardingPage.tsx`, `onboarding.css` and `tests/e2e/onboarding.spec.ts` are touched by items 1, 5, 6 and 8. They sit in Onboarding-UI in wave 1 and Onboarding-AI in wave 2, never both at once. Wave 2 branches from master after wave 1 merges.
- `src/server/index.ts` is edited by Shell in wave 1 (`/api/me`) and by Marketing in wave 2 (CSP). Never in the same wave.
- `styles.css` belongs to Shell only. Marketing uses `marketing.css`; onboarding uses `onboarding.css`.
- `GeoWorkspace.tsx` (5000+ lines) is touched only by Onboarding-AI in wave 2, for one extraction.
- If the owner merges wave 1 late, wave 2 Marketing can still start (it shares no file with wave 1). Onboarding-AI waits.

Each lane: one branch `codex/<lane>-1217`, a PR to `master`, small commits (one per item), CI green, owner merges.

## Acceptance per phase

**Wave 1 Onboarding-UI (items 1, 8)**
- Markets step and Settings > Markets show a trigger + popover combobox; no "Show more" text anywhere (`git grep "Show more"` in `src/client` returns nothing for markets).
- Keyboard: open, type, arrow, Enter, Esc work; axe has no new violations on step 3.
- Shimmer on the active AI stage; static under reduced motion.
- `npm run typecheck`, `npm run lint`, unit tests for changed files, `tests/e2e/onboarding.spec.ts` and `market-flags.spec.ts` green in CI. Screenshots at 1440px and 390px attached to the PR.

**Wave 1 Shell (items 2, 9, 10, 11)**
- `/api/me` returns `name` and `image`; integration test covers it.
- Avatar image for a Google user, initials for email users and on image error.
- Two different toggle icons; compact toggle sits left of the breadcrumb; sidebar header and top bar borders align (visual snapshot).
- Search empty state shows tips + recents only; pages show on typing, each with an icon.
- Sources and Settings tabs are underline tabs with the blue accent.
- CI green; `snap:app` snapshots updated in the PR (run only with ≥4 GB free RAM, else let CI produce them).

**Wave 2 Onboarding-AI (items 5, 6)**
- Competitor rows show the AI reason; edit, add and remove still work; 3 maximum.
- Engine fieldset follows plan entitlements and `/geo/capabilities`; Claude unchecked by default with the shared warning; trial shows ChatGPT Search locked.
- Chosen engines are saved after project creation; the server rejects engines outside the plan (existing test).
- No new AI request in the default path (assert the synthetic call count in the e2e or the mocked `fetcher` count in unit tests). `first-report.spec.ts` and `claude-engine.spec.ts` green.

**Wave 2 Marketing (items 3, 4, 7)**
- Footer: status pill, Privacy + Terms, no newsletter, no empty socials row.
- Landing primary CTA is "Start free trial" (or "Get started"), first; no demo link while `demoVideoUrl` is `null`; `/demo` still loads.
- Pricing: segmented Monthly/Yearly; comparison table values come from `publicPlans` / `marketLimits`; prices unchanged (e2e asserts $29 / $79 / $149 and $290 / $790 / $1490).
- In-app checkout unchanged (existing billing e2e green).
- Public bundle: no `motion` import in `src/client/marketing/**` or `PricingPlans.tsx` (`git grep "motion/react"` check in the PR).

## Risks

| Risk | Where | Mitigation |
|---|---|---|
| uiarc components crash under `LazyMotion strict` | text-shimmer, footer, plan-comparison | CSS ports, or `m.*` inside the app only. Never paste `motion.*` |
| Bundle growth on public pages | `Navigation.tsx` is in the main chunk | No motion in marketing. Compare `vite build` chunk sizes before/after in the PR (when RAM allows) |
| Competitor scan cost | `src/server/v2/onboarding.ts` caps | Default adds no AI call. A "suggest again" button (Q5) must reuse the regenerate cap and budget reservation |
| Engine picker lets users save a round larger than the daily checks | step 3 | Same Claude warning as Settings; server stays the gate |
| Google avatar fails to load or leaks referrer | `AccountMenu.tsx` | `referrerPolicy="no-referrer"`, `onError` fallback to initials |
| Video embed and CSP | `src/server/index.ts` | Off until a URL exists; use nocookie host; add CSP test |
| "All systems online" is a claim | footer | Q3: static text with no link, or hide until a status page exists |
| e2e selector churn in onboarding | items 1, 5, 6, 8 | Same lane owns `onboarding.spec.ts` per wave |
| Low RAM on the laptop | all | Rules above; CI is the full check |

## Owner questions

1. **Q1 Demo:** OK to hide "Explore the demo" now (option A) and add a video modal later (option C)? Who records the 60-90 s video, and YouTube or Loom?
2. **Q2 Yearly price:** keep the existing yearly prices ($290 / $790 / $1490, two months free)? The plan assumes yes and changes nothing.
3. **Q3 Status pill:** there is no status page. Show "All systems online" as plain text, link it to a future status page, or hide it until one exists? Default: plain text, no link.
4. **Q4 Socials:** confirm no social links at launch (row hidden). Which accounts, if any, to add later?
5. **Q5 Competitors:** keep the 3-competitor cap? Add a "Suggest competitors again" button (one more small AI call per press, counted against the regenerate cap)? Default: no button.
6. **Q6 Engines in the trial:** show the locked "ChatGPT Search" row for trial users, or hide the engine fieldset during the trial? Default: show locked.
7. **Q7 Tab colour:** use the landing accent blue (`--primary`) for the underline, as asked. Otterly uses pink; we keep our blue. Confirm.
8. **Q8 Optional items:** which of O1 (first-report email), O2 (competitor logos), O3 (Ctrl K chip) to build, if any?

## Not checked

- Bundle sizes were not measured (no build run during this audit).
- The Otterly screenshots were compared by eye only.
- `cmdk` size was not measured; the default avoids it.
