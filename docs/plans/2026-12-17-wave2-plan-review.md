# Wave 2 plan review (2026-12-17)

> Historical review. See #42 and #43 for the landed changes.

Reviewed: `origin/codex/plan-ui-polish-1217:docs/plans/2026-12-17-ui-polish-onboarding-ai-plan.md` against `origin/master` 08dc8d0 (PR #41 8987086 and PR #40 merged), read-only (`git show` / `git grep`). Scope: wave 2 items 3, 4, 5, 6, 7 with the owner defaults Q1-Q6. Report only, nothing committed. Line numbers are `origin/master` lines.

Wave 1 changed these files since the plan was written (6540961..08dc8d0): `OnboardingBrand.tsx` (+21), `OnboardingMarkets.tsx`, `OnboardingPage.tsx` (1 line), `onboarding.css`, new `ui/combobox.tsx`, `Workspace.tsx`, `WorkspaceTools.tsx`, `AccountMenu.tsx`, `styles.css`, `src/server/index.ts`, `resend/email.ts`, new `first-report-email.ts`, plus tests. No marketing file changed.

## Findings: Onboarding-AI lane (items 5, 6)

1. **Item 5 premise is stale: the logo placeholder is already there.** #41 added `BrandAvatar` beside each competitor name (`src/client/pages/v2/OnboardingBrand.tsx:99`) with a bundled-marks map (`:8-25`). The plan's "initial in a circle, reusing BrandAvatar style" is done in another form (globe or bundled logo).
   Fix: item 5 adds only the reason hint. Do not touch `BUNDLED_MARKS` or the avatar.

2. **Item 5 cost: the default path adds no AI call. Proven.** The reason already arrives in the response the client gets today:
   - Schema: `siteProfileSchema.competitors[]` is `{ name, reason }`, reason 1-240 chars (`src/shared/onboarding.ts:66-73`).
   - Server: `suggestWebsitePrompts` returns `profile: understood.profile` from the one `generateSiteProfile` call (`src/server/v2/onboarding.ts:372`, `:401`).
   - Prompt: `profileInstruction` already asks for 0-3 competitors with reasons (`src/integrations/onboarding.ts:111`).
   - Client: `toProfile` drops it, `competitors: profile.competitors.map((c) => c.name)` (`src/client/pages/v2/onboarding-model.ts:131`).
   Fix: keep the reason in `toProfile`. No server, prompt or route change. Acceptance check: the e2e mock of `**/api/v2/onboarding/suggestions` is hit once in the AI test (`tests/e2e/onboarding.spec.ts:216` onward), and the unit test for `toProfile` needs no `fetcher`.

3. **Item 5: only take reasons from the first read.** `toPrompts` and `retryMarket` call `/onboarding/suggestions` again for new markets (`OnboardingPage.tsx:324-330`, `:339`). The server re-runs `generateSiteProfile` on each of those calls (`onboarding.ts:372`), so later responses carry a new, possibly different, competitor list. `mergeSets` ignores it today (`OnboardingPage.tsx:226-237`).
   Fix: set reasons only in `readSite` (`OnboardingPage.tsx:260`). `mergeSets` must keep ignoring `result.profile`. (This repeat profile call is an existing cost, not new. Out of scope; one line for the conductor.)

4. **Item 5: changing `competitors: string[]` breaks saved drafts and five call sites.** The draft lives in `sessionStorage` key `citescout:onboarding:v1` and is restored by spreading old JSON (`onboarding-model.ts:263-276`). `geo-trial-ui.spec.ts:128-130` reloads mid-setup. String use: `OnboardingBrand.tsx:97-117`, the summary `join(', ')` (`OnboardingPage.tsx:621`), `profileProblem` (`onboarding-model.ts:212`), `projectBody` (`:238`), `emptyProfile` (`:79`).
   Fix: keep `competitors: string[]`. Add an optional `competitorReasons?: Record<string, string>` keyed by the AI name to `ProfileDraft`. Show the hint only when `reasons[name.trim()]` exists. Editing the name hides the hint with no index bookkeeping. Old drafts without the field keep working. `projectBody` does not send it (the server schema has no reason, `src/server/v2/routes.ts:84`).

5. **Item 5: the 3-competitor cap is enforced server-side already.** `competitors: z.array(competitorInput).min(1).max(3)` (`src/server/v2/routes.ts:84`); the UI hides "Add" at 3 (`OnboardingBrand.tsx:124`). Q5 needs no change. No "suggest again" button, so no new cost.

6. **Item 6 premise is false: no existing test covers "server rejects engines outside the plan".** `git grep ENGINE_NOT_IN_PLAN -- tests` returns nothing. Only `GEO_CLAUDE_DISABLED` is tested (`tests/integration/geo-anthropic.test.ts:262`, `geo-anthropic-production.test.ts:93`, `plan-limits.test.ts:376`).
   Fix: the lane adds one integration test in an existing geo file (e.g. `tests/integration/geo-runs.test.ts`): a Starter-plan user saving an engine not in the plan gets `ENGINE_NOT_IN_PLAN`. Run that one file with `--maxWorkers=1`.

7. **Item 6: where the server rejects engines, and the gap.**
   - Save: `PUT /api/v2/geo/settings` (`src/server/v2/geo-routes.ts:186-194`) calls `saveGeoSettings` (`src/server/v2/geo-store.ts:167`). It throws `ENGINE_NOT_IN_PLAN` only when a plan exists (`:176-181`, condition `plan && ...`). It throws `GEO_CLAUDE_DISABLED` when Claude is off or has no budget (`:182-190`). It does **not** check `/geo/capabilities` availability.
   - Run: `startGeoRun` rejects with no plan or an engine outside it (`geo-store.ts:791-794`), engines not in settings (`:795-796`) and Claude off (`:797-801`). `POST /geo/runs` also checks availability (`geo-routes.ts:229-243`).
   - Gap: a user with **no plan** (trial, or arriving from `/pricing?planId=` before checkout) can save any engine list, including `chatgpt_search`. The run gate still stops it, so no spend leak, but saved settings can be wrong.
   Fix: the client calls `PUT /geo/settings` only when `data.plan` is set and `data.canScan` is true. Do not widen the server in this lane; name the gap for the conductor.

8. **Item 6: how to save the chosen engines, with today's endpoint.** Schema needs all five fields: `engines` (1-4, unique), `dailyEnabled`, `languageCode`, `locationCode`, `device` (`src/shared/geo.ts:91-97`). `GeoSettingsPanel` sends exactly these (`GeoWorkspace.tsx:5474-5484`). Defaults for an unsaved project are `en`, `2840`, `desktop`, `dailyEnabled: false` (`geo-store.ts:144-153`).
   Fix: in `create()` after `POST /project` succeeds (`OnboardingPage.tsx:403-406`), and only on the paid branch (`:436-437`): `GET /geo/settings`, then `PUT` the same values with `engines` replaced. Send `dailyEnabled: false` (true needs paid access, `geo-store.ts:191-192`). A failed `PUT` must not block navigation: `notify('error', ...)` like the trial start does (`:426-434`). Never send it in review mode (`:393-397`) or the baseline/trial branches.

9. **Item 6: saving settings in onboarding changes the first-run flow. Save only when the user changed the default.** Today an unconfigured paid project is sent to `/app/settings#monitoring` (`OnboardingPage.tsx:436-437`). A save flips `configured: true` (`geo-store.ts:163`), which auto-ticks guide milestone 2 (`GeoWorkspace.tsx:5332`) and changes `firstSetupSaved` behaviour. Tests that walk that path: `workspace-guide.spec.ts:59-64` ("1 of 5 complete", then "Save monitoring settings") and `first-report.spec.ts:93` (`chooseOneEngine` in Settings after onboarding).
   Fix: if the chosen list equals `defaultGeoEngines(plan.engines)`, send nothing (behaviour unchanged, those tests untouched). Only a changed list is saved. Keep the redirect to `/app/settings#monitoring`. Ask the conductor before changing the redirect.

10. **Item 6: trial must make zero extra writes.** `geo-trial-ui.spec.ts:134` asserts writes are exactly `['project', 'start']`, and `:148` `['project']`. The trial engine is `chatgpt_search` (`src/shared/geo-trial.ts:3`), label "ChatGPT Search" (`src/shared/geo.ts:48`); it is not in any plan's `engines` (`src/shared/plans.ts:26`).
    Fix: the trial row is display-only (checked, disabled, Q6 text). Use `geoSurfaces[geoTrialEngine].label`. Same for the legacy Perplexity baseline (`plan.engines = ['perplexity']`, `plans.ts:63`): one locked row, no write.

11. **Item 6: the Claude warning cannot reuse the panel's numbers before a project exists.** The panel reads `dailyLimit` from `/geo/allowance` (`GeoWorkspace.tsx:5326-5328`, `:5434`), which needs a project. `projectDaily = min(GEO_PROJECT_DAILY_CALL_CAP, plan.dailyChecks)` (`geo-store.ts:366-369`). The warning text is JSX with links to `/app/questions` (`GeoWorkspace.tsx:5529-5547`) that make no sense mid-setup.
    Fix: do not edit `GeoWorkspace.tsx`. In onboarding compute `selectedCount(draft) × engines` against `data.plan.dailyChecks` with the existing `geoRoundFit` (`src/shared/geo.ts:253-262`). Starter: 5 prompts × 4 engines = 20 > 15, so the warning shows whenever Claude is ticked with a full prompt list. Copy can be short and local. If the conductor insists on a shared helper, put a pure function in `src/shared/geo.ts` and leave the panel JSX alone; `pricing.spec.ts:267` (Claude round confirm) must stay green.

12. **Item 6: `/geo/capabilities` works before a project exists.** It is `geoCapabilities(c.env)`, no user or project lookup (`geo-routes.ts:184`), behind auth and a 120/min read limit (`:128-143`). Claude availability is `GEO_CLAUDE_ENABLED` plus budget (`src/server/v2/geo-readiness.ts:55`, `:66-72`). The e2e mock returns `legacyGeoFixture` for every `/api/v2/geo/*` (`onboarding.spec.ts:125-126`). Fetch it only on step 3 and only for paid users, so the trial and review tests see no new request.

## Findings: Marketing lane (items 3, 4, 7)

13. **Item 4: the plan missed demo links.** Besides hero/closing (`src/client/marketing/Landing.tsx:18-39`), footer (`Navigation.tsx:139`) and 404 (`src/client/App.tsx:565`), there are:
    - `ProductPreview.tsx:417` "Full demo" link on the landing preview.
    - `public/sitemap.xml:4` lists `/demo`.
    - In-app links: `GeoWorkspace.tsx:951`, `:968` "Explore demo" on the Overview start card (asserted by `workspace-guide.spec.ts:66`).
    Fix: Marketing removes the `ProductPreview.tsx:417` link too. Keep `/demo` in the sitemap (the page still loads; Q1 is about links). Leave the in-app links: `GeoWorkspace.tsx` is not a marketing file, and removing them breaks `workspace-guide.spec.ts:66`. Name them for the conductor as a follow-up.

14. **Item 4: skip `demoVideoUrl` and the CSP change now.** Q1 says video later. A `demoVideoUrl: null` constant, a `Dialog` branch and a CSP `frameSrc` edit are code for later.
    Fix: do not edit `src/shared/brand.ts` or `src/server/index.ts` in wave 2. The `Actions` block becomes one primary link: "Start free trial" when `geoTrialAvailable`, else "Get started" (`Landing.tsx:25-39`).

15. **Item 4: tests that assert the demo link, all must change.** `public.spec.ts:21-23` (first "Explore the demo" link on `/`), `:97-102` (2 preview links, click to `/demo`), `geo-trial-ui.spec.ts:112`. `/demo` page tests stay (`public.spec.ts:12`, `:27-31`, `:145`, `:161`, `:363`, `:457`); they `goto('/demo')` directly.
    Fix: replace with "no link to `/demo` in `main` or `contentinfo`" and keep one `/demo` loads check.

16. **Item 3: footer claims check out.** `Footer` is at `Navigation.tsx:117-163`, CSS only, attribution comment at `:122-123`. It renders on landing and on `App.tsx:308`, `:445`, `:477`, `:570`. Bottom row has "Privacy Policy" + "Terms" (`:153-154`).
    Fix: add the plain-text status (Q3, no link, no pill link) and rename to "Privacy" there only. `auth-presentation.spec.ts:243` asserts "Privacy Policy" on the Login page (`src/client/pages/Login.tsx:204`), not the footer, so it stays. No socials row (Q4), no newsletter. Footer test: `public.spec.ts:263-270`.

17. **Item 3/7: uiarc blocks depend on pieces the repo lacks, and on motion.** `site-footer.json` and `plan-comparison.json` both list `motion` as a dependency and import `motion/react`, `../../lib/motion-tokens`, `../../segmented-control/segmented-control` and CSS modules; plan-comparison also needs `../../switch/switch` (fetched 2026-12-17). The repo has `ui/switch.tsx`, `ui/table.tsx`, `ui/button.tsx`, no segmented control, and no `motion` in marketing (only app files, e.g. `WorkspaceRoutes.tsx:2`).
    Fix: port layout and CSS only into `marketing.css`. Use `ui/switch.tsx` for "Show differences only" and the existing `role="group"` + `aria-pressed` toggle for the segmented control. PR check: `git grep "motion" -- src/client/marketing src/client/components/PricingPlans.tsx src/client/components/PlanComparisonTable.tsx` is empty.

18. **Item 7: `PricingPlans` is shared with in-app billing, and tests pin the toggle labels.** It is used by `/pricing` (`App.tsx:434`) and by checkout (`GeoWorkspace.tsx:5286`). The toggle text is "Monthly"/"Annual" (`PricingPlans.tsx:45`). Tests: `public.spec.ts:192-197`, `pricing.spec.ts:161`, `:411`.
    Fix: keep the labels "Monthly"/"Annual" (Q2 keeps prices; the word "Yearly" is not required) and the `aria-pressed` buttons. A CSS-only restyle changes both screens at once; screenshot both. If the conductor wants "Yearly", the Marketing lane updates those three test lines in the same commit.

19. **Item 7: the comparison table values exist; one row does not.** `publicPlans` has price, annual price, `promptLimit`, `dailyChecks`, `engines` (`plans.ts:27-55`); `marketLimits` is `{ starter: 1, growth: 2, pro: 5 }` (`:66`). The 3-competitor cap is only a zod `.max(3)` (`routes.ts:84`), not an exported constant. MCP availability is a public-config flag (`src/client/lib/public-config.ts:5`).
    Fix: competitors row reads a constant; add none in `src/shared` this wave, write `3` with a `shortcut:` comment pointing to `routes.ts:84`, or skip the row. Engines are the same on all plans (`plans.ts:26`), so "differences only" leaves prompts, checks, markets and price. Render `PlanComparisonTable` only in `Pricing()` (`App.tsx:412-448`), never in `GeoWorkspace.tsx`.

## Findings: both lanes

20. **Files both lanes could edit.**
    - `tests/e2e/geo-trial-ui.spec.ts`: Marketing changes `:112` (demo link); Onboarding-AI's trial-locked row is on step 3 of the same walk (`:90-103`). Fix: Marketing owns it and changes only `:112`. Onboarding-AI puts its trial assertion in `onboarding.spec.ts` and only runs `geo-trial-ui.spec.ts`.
    - `tests/e2e/pricing.spec.ts`: Marketing may edit toggle lines; `:267` covers the in-app Claude round panel. Fix: Marketing owns it. Onboarding-AI does not edit `GeoWorkspace.tsx` (finding 11), so it only runs it.
    - `src/shared/geo.ts`: Onboarding-AI may add a pure helper; Marketing only imports `defaultGeoEngines` (`PricingPlans.tsx:5`). Fix: Onboarding-AI owns it.
    - `GeoWorkspace.tsx`: nobody in wave 2 (findings 11, 13).
    - `src/server/index.ts`, `src/shared/brand.ts`: nobody (finding 14).
    No product file is edited by both lanes if the table below holds.

21. **Hand-offs.** None needed inside the wave. Marketing's pricing CTA links to `/app/onboarding?planId=&interval=` (`PricingPlans.tsx:136`); that is the no-plan case for item 6 (finding 7), so Onboarding-AI must handle `selectedPlan` with `data.plan === null` as "no save, show defaults read-only". Keep the URL format unchanged in Marketing.

22. **Leftover from wave 1 (not wave 2 scope).** The plan's item 8 stage texts ("Reading your homepage", "Finding competitors") were not applied; `OnboardingPage.tsx:89-91` still has the old text. Only the shimmer shipped. Note for the conductor; do not fold into item 5 without a decision.

## E2E specs each lane must run

| Lane | Edit | Run unchanged |
|---|---|---|
| Onboarding-AI | `onboarding.spec.ts`, `tests/unit/onboarding-model.test.ts`, one geo integration file (finding 6) | `first-report.spec.ts`, `geo-trial-ui.spec.ts`, `claude-engine.spec.ts`, `workspace-guide.spec.ts`, `market-flags.spec.ts`, `pricing.spec.ts` (`:267`) |
| Marketing | `public.spec.ts`, `geo-trial-ui.spec.ts` (`:112` only), `pricing.spec.ts` (only if labels change) | `auth-presentation.spec.ts`, `workspace-guide.spec.ts`, `monitoring.spec.ts` |

Both: `tests/visual/app-snapshots.spec.ts` only produces PNGs (wave 1 review finding 10); attach screenshots, do not edit it.

## Recommended file ownership (wave 2)

| File | Owner | Note |
|---|---|---|
| `src/client/pages/v2/onboarding-model.ts` | Onboarding-AI | `competitorReasons`, `toProfile` |
| `src/client/pages/v2/OnboardingBrand.tsx` | Onboarding-AI | reason hint only |
| `src/client/pages/v2/OnboardingPrompts.tsx` | Onboarding-AI | engine fieldset |
| `src/client/pages/v2/OnboardingPage.tsx` | Onboarding-AI | `readSite`, `create()` paid branch |
| `src/client/pages/v2/onboarding.css` | Onboarding-AI | |
| `src/shared/geo.ts` | Onboarding-AI | optional pure helper |
| `tests/e2e/onboarding.spec.ts`, `tests/unit/onboarding-model.test.ts` | Onboarding-AI | |
| `tests/integration/geo-runs.test.ts` (or another geo file) | Onboarding-AI | `ENGINE_NOT_IN_PLAN` test |
| `src/client/marketing/Navigation.tsx`, `marketing.css` | Marketing | footer |
| `src/client/marketing/Landing.tsx`, `ProductPreview.tsx` | Marketing | CTA, demo links |
| `src/client/App.tsx` | Marketing | `Pricing`, `MarketingNotFound` only |
| `src/client/components/PricingPlans.tsx` | Marketing | CSS restyle, labels kept |
| `src/client/components/PlanComparisonTable.tsx` (new) | Marketing | `/pricing` only |
| `tests/e2e/public.spec.ts`, `tests/e2e/pricing.spec.ts`, `tests/e2e/geo-trial-ui.spec.ts` | Marketing | geo-trial-ui `:112` only |
| `src/client/pages/v2/GeoWorkspace.tsx` | nobody | in-app demo links and Claude panel stay |
| `src/server/index.ts`, `src/shared/brand.ts`, `public/sitemap.xml` | nobody | no video yet |
| `src/server/v2/geo-store.ts`, `src/server/v2/onboarding.ts`, `src/integrations/onboarding.ts` | nobody | no server change needed |

Not checked: no tests or builds were run; uiarc block CSS was not read line by line, only its imports; bundle size not measured.
