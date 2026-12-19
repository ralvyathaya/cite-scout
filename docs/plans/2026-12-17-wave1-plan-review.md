# Wave 1 plan review (2026-12-17)

> Historical review. See #40 and #41 for the landed changes.

Reviewed: `origin/codex/plan-ui-polish-1217:docs/plans/2026-12-17-ui-polish-onboarding-ai-plan.md` (d72069d) against `origin/master` 6540961, read-only (`git show` / `git grep`). Scope: wave 1 (items 1, 2, 8, 9, 10, 11) plus O1, O2, O3 with default answers Q1-Q7. Report only, nothing committed.

Line numbers below are `origin/master` lines.

## Findings

1. **Wrong path for AccountMenu.** The plan names `AccountMenu.tsx` and `account-menu.css` without a folder, and the PR table puts them next to `src/client/components`. They are `src/client/pages/v2/AccountMenu.tsx` and `src/client/pages/v2/account-menu.css` (`AccountMenu.tsx:8` imports `./account-menu.css`). `src/client/components/AccountMenu.tsx` does not exist.
   Fix: use the `pages/v2/` paths in the Shell lane brief.

2. **O2 on the Competitors page is already built.** The Competitors page is `GeoCompetitors` in `src/client/pages/v2/GeoWorkspace.tsx:4560` (route `WorkspaceRoutes.tsx:53`). It already draws logos with `BrandAvatar` for the brand and each competitor (`GeoWorkspace.tsx:4782`, `:4807`). Settings > workspace also does (`Workspace.tsx:1587`, `:1605`).
   Fix: drop the Competitors page from O2. The Onboarding-UI lane must not edit `GeoWorkspace.tsx` or `Workspace.tsx` in wave 1.

3. **O2 in onboarding has no domain to fetch a logo from.** Onboarding competitors are names only: `OnboardingBrand.tsx:77-100` renders name inputs, `onboarding-model.ts:30` types them as `string[]`, and `onboarding-model.ts:238` saves `canonicalDomain: null`. `BrandAvatar` (`src/client/components/brand-icons.tsx:217-236`) only fetches a remote mark when there is a domain **and** a saved entity UUID (`/api/v2/project/marks/<id>?domain=`). Before save there is no UUID, so it can only show the bundled marks map (`brand-icons.tsx:208-215`) or a Globe icon.
   Fix: pick one, scoped to onboarding only. (a) Default: show `BrandAvatar` with no domain (Globe) plus the name, and a logo only when the typed name matches a bundled mark. (b) Bigger: add an optional "Website" input per competitor, save it as `canonicalDomain`, and the logo appears after save. (b) touches `OnboardingBrand.tsx`, `onboarding-model.ts` and the project save path, which is the plan's wave 2 Onboarding-AI territory. Recommend (a) now. Ask the owner before (b).

4. **`BrandAvatar` has no initials fallback.** It takes `name` but ignores it (`brand-icons.tsx:217-223`, destructures only `domain`, `entityId`). The fallback is a Globe icon (end of the component, after `:255`). The plan's item 5 and O2 text "initial in a circle, reusing BrandAvatar style" assumes something that does not exist.
   Fix: if O2 wants initials, add them inside `BrandAvatar` once (shared file, owned by Onboarding-UI in wave 1). This changes the fallback on Competitors, Settings and the Executive report too. Shell lane screenshots will show it. Or keep Globe and skip initials.

5. **O1 "first run finished" is the wrong trigger. "Report ready" is later.** There are two run pipelines, each with its own `finishRuns`: the trial path `src/server/v2/scans.ts:351` (writes a `scan_finished` run event, `:371`) and the paid geo path `src/server/v2/collectors.ts:48` (no event). A finished run only has raw answers. The report needs analyses: `processGeoAnalysis` (`src/server/v2/analysis.ts:274`) runs later in the same cron, at most 5 per tick, and marks `geo_processing_attempts.state='completed'` with `completed_at` (`analysis.ts:462`). The cron order is in `src/server/index.ts:209-233` (`scheduled()`): scans, collectors, analysis at `:228`.
   Fix: add one step after `processGeoAnalysis` in `scheduled()` (`index.ts:228`), in a new file `src/server/v2/first-report-email.ts`. Select projects whose **first** completed `kind='analysis'` attempt is recent and that have no email marker yet. That covers trial and paid users with one query, and does not touch either `finishRuns`.

6. **O1 idempotency: `product_events` alone is not durable.** `eventStatement` (`src/server/v2/events.ts:17-40`) is `INSERT OR IGNORE` on `dedupe_key`, which is a good claim. But the cron deletes `product_events` older than 90 days (`index.ts:229-231`), so a check of "no event exists" could fire again later.
   Fix, no migration: claim first, then send. (1) Only consider projects whose earliest completed analysis is newer than 7 days (shorter than the 90-day purge). (2) Run `INSERT OR IGNORE` of event `first_report_email` with `dedupeKey = 'first-report-email:' + projectId`. (3) Send only when that insert changed a row (`meta.changes === 1`). (4) Send with header `Idempotency-Key: first-report/<projectId>`, the same way `sendFeedbackEmail` does (`src/integrations/resend/email.ts:41`). This is at most once: if Resend fails after the claim, the email is lost, which is fine for a nudge. If the owner wants a durable marker instead, that needs a migration (next is `0017`), and `tests/integration/check-v2.ts` must list it (known repo rule).

7. **O1 gating and recipients.** The magic-link sender uses the `resend` SDK (`email.ts:4-24`). The feedback sender uses `fetch` (`email.ts:26-67`), and its tests stub `globalThis.fetch` with `vi.spyOn` (`tests/integration/feedback.test.ts:40`, `:52`, `:69`, `:91`).
   Fix: build the O1 sender on the `fetch` style so tests can stub it. Skip sending when `RESEND_API_KEY` is empty, when `EXTERNAL_INTEGRATIONS_ENABLED !== 'true'`, or in staging, the same gates `processGeoAnalysis` uses (`analysis.ts:279-283`). Read the address from `users.email` by `projects.user_id`. Tests go in a new file `tests/integration/first-report-email.test.ts`: sends once, a second cron tick sends nothing, no send without a key, no send on staging, a fetch failure does not break the cron. No real Resend call. Link the email to `/app/overview` (or the report page), not to a signed URL.

8. **O1 touches `src/server/index.ts`, which Shell also edits.** Shell edits `/api/me` at `index.ts:142-153`. O1 adds one call in `scheduled()` after `index.ts:228`. The hunks are about 75 lines apart, so git merges them, but the plan's rule is one owner per file per wave.
   Fix: split by function. Shell owns `/api/me`. Onboarding-UI adds only the one `await` line in `scheduled()`. Whichever PR merges second runs `git merge origin/master` before the owner merges it. Or move O1 to its own small PR after both lanes.

9. **O3 is smaller than it looks.** The shortcut exists: `WorkspaceTools.tsx:35-45` opens search on Ctrl/Cmd+K, and the trigger already has `aria-keyshortcuts="Control+k Meta+k"` (`:127`). The trigger is defined in `WorkspaceTools.tsx:123-133`, not in `Workspace.tsx`. O3 only adds a `kbd` inside that button, hidden below `sm` like the label (`:132`).
   Fix: keep O3 in the Shell lane with item 10. It only touches `WorkspaceTools.tsx`.

10. **Visual tests are screenshots, not baselines.** `tests/visual/ui-shell.spec.ts:6-10` and `tests/visual/app-snapshots.spec.ts:9` write PNGs to `test-results/` for review. No PNG baseline is committed (no `.png` under `tests/visual`). So the Shell acceptance line "sidebar header and top bar borders align (visual snapshot)" cannot fail in CI.
   Fix: assert the alignment in e2e with `boundingBox()` (same bottom y for the sidebar brand row and `.workspace-topbar`), and attach screenshots to the PR. `app-snapshots.spec.ts` covers both lanes' screens (onboarding `:205-251`, sources and settings `:147-150`). Neither lane needs to edit it. If one must, Shell owns it.

11. **Text shimmer CSS needs a home that is not `styles.css`.** `AiProgress` (`OnboardingPage.tsx:96-125`) renders under `V2Shell` inside `LazyMotion strict` (`WorkspaceRoutes.tsx:31`, onboarding route `:45`), so a CSS port is right (plan finding 1 checks out). But `styles.css` belongs to Shell. `onboarding.css` is loaded only by `OnboardingPage.tsx:45` and `MarketSettings.tsx:9`.
   Fix: put the shimmer `@keyframes` and classes in `onboarding.css` for wave 1. Use only `onb-` class names so they cannot collide with Shell's `styles.css` edits.

12. **Item 1 claims check out. One test note.** `OnboardingMarkets.tsx:192-197` has "Show more", `.onb-more` is at `onboarding.css:372` and `:451`, and `MarketSettings.tsx:72` reuses the component. `components/ui/popover.tsx` exists. The `first-report.spec.ts:87-88` expects markets `[{ country: 'US', language: 'en', primary: true }]` by default.
   Fix: the combobox must keep the suggested or default first market as primary, with no click. Add `first-report.spec.ts` to the Onboarding-UI lane's run list.

13. **Item 2 claims check out.** `/api/me` returns only `{ id, email }` (`index.ts:147-150`). `users.image` exists (`src/db/schema.ts:18`). CSP `imgSrc` allows `https:` (`index.ts:49`). `Workspace.tsx:189` reads the email and `:432` renders `AccountMenu`. These test mocks of `/api/me` will need `name` and `image` only if they assert the avatar: `tests/e2e/workspace.spec.ts:165`, `geo-trial-ui.spec.ts:35`, `public.spec.ts:516`, `tests/visual/ui-shell.spec.ts:32`, `app-snapshots.spec.ts:78`. The fields are optional, so the old mocks keep working.

14. **Items 9, 10 and 11 claims check out.** One `PanelLeft` icon (`Workspace.tsx:12`, `:363`). The toggle is in `.workspace-topbar-brand` when expanded (`:454`) and in the `aside` when compact (`:496`). The breadcrumb is at `:467` inside `.workspace-topbar-tools` (`:456`). Tabs: `Sources.tsx:398` and `Workspace.tsx:1471` use `.workspace-tabs`, styled at `styles.css:549-610`. The Radix `line` variant is at `ui/tabs.tsx:28` and is used at `GeoWorkspace.tsx:4267`. Leave it alone.

15. **No hand-off is needed inside the round** if the table below holds. O3 depends on item 10, but both are in Shell. O1 and O2 need nothing from Shell. The only shared file is `src/server/index.ts` (finding 8).

## Recommended file ownership (wave 1)

| File | Owner | Note |
|---|---|---|
| `src/client/pages/v2/OnboardingMarkets.tsx` | Onboarding-UI | item 1 |
| `src/client/pages/v2/MarketSettings.tsx` | Onboarding-UI | only if props change |
| `src/client/components/ui/combobox.tsx` (new) | Onboarding-UI | item 1 |
| `src/client/pages/v2/OnboardingPage.tsx` | Onboarding-UI | `AiProgress` and stage text only |
| `src/client/components/ui/text-shimmer.tsx` (new) | Onboarding-UI | item 8, CSS only |
| `src/client/pages/v2/onboarding.css` | Onboarding-UI | combobox and shimmer styles |
| `src/client/pages/v2/OnboardingBrand.tsx` | Onboarding-UI | O2, avatar beside the name only |
| `src/client/components/brand-icons.tsx` | Onboarding-UI | O2, only if initials are added (finding 4) |
| `src/server/v2/first-report-email.ts` (new) | Onboarding-UI | O1 |
| `src/integrations/resend/email.ts` | Onboarding-UI | O1 sender |
| `src/server/index.ts` `scheduled()` | Onboarding-UI | O1, one line |
| `tests/integration/first-report-email.test.ts` (new) | Onboarding-UI | O1 |
| `tests/e2e/onboarding.spec.ts`, `tests/e2e/market-flags.spec.ts`, `tests/e2e/first-report.spec.ts` | Onboarding-UI | first-report only if selectors change |
| `src/server/index.ts` `/api/me` | Shell | item 2 |
| `src/client/pages/v2/Workspace.tsx` | Shell | items 2, 9, 11 |
| `src/client/pages/v2/AccountMenu.tsx`, `account-menu.css` | Shell | item 2 |
| `src/client/pages/v2/WorkspaceTools.tsx` | Shell | item 10, O3 |
| `src/client/styles.css` | Shell | items 9, 11 |
| `src/client/pages/v2/Sources.tsx` | Shell | not edited, CSS-only tabs |
| `tests/integration/api.test.ts`, `tests/e2e/workspace.spec.ts`, `tests/visual/ui-shell.spec.ts`, `tests/visual/app-snapshots.spec.ts` | Shell | |
| `src/client/pages/v2/GeoWorkspace.tsx` | nobody | O2 Competitors page is already done |
| `src/client/components/BrandLogo.tsx`, `src/integrations/brand-mark.ts` | nobody | not needed for O2 default |

Not checked: real Resend behaviour, the bundle size, and whether the owner wants O1 copy reviewed before it ships. No tests were run.
