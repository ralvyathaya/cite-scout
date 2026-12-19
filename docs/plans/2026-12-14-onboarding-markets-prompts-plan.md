---

> Historical planning draft from December 14. See #24 and #42 for the implementation and follow-up.
title: CiteScout onboarding, markets and AI-written prompts
date: 2026-12-14
status: proposed (plan only, no code changed)
---

# Onboarding: markets, languages and AI-written prompts

Goal: a new user types a website, picks where they want to win (country + language), and gets a ready set of tracked prompts. No manual prompt typing. Same look as sign-up and dashboard.

## 1. Current state audit

What exists (checked by reading files; nothing was built or run):

| Area | File | State |
| --- | --- | --- |
| Sign-up / sign-in | `src/client/pages/Login.tsx`, `login.css` | Done. Split screen: blue art panel left, form right. Google + magic link + Turnstile. `?mode=signup`. |
| Onboarding UI (live) | `src/client/pages/v2/Workspace.tsx` (`V2Onboarding`, ~line 631), routed in `v2/WorkspaceRoutes.tsx` at `/app/onboarding` | 4 steps: website, brand + competitors, 3 questions, review. A modal over a fake dashboard backdrop (`setup-backdrop`, `setup-dialog`). Looks different from Login. |
| Onboarding UI (old) | `src/client/pages/Onboarding.tsx`, also `pages/Workspace.tsx`, `pages/Overview.tsx` | Old v1 version: manual prompt textarea. `App.tsx` routes `/app/*` to `v2/WorkspaceRoutes`, so these look unused. Confirm, then delete in the cleanup item. |
| AI website read | `src/integrations/onboarding.ts`, `src/server/v2/onboarding.ts`, `src/shared/onboarding.ts`, route `POST /api/v2/onboarding/suggestions` in `src/server/v2/routes.ts` | Exists. Reads the homepage only (SSRF-safe via `public-page.ts`), calls OpenAI Responses API (`onboardingModel`), returns brand, evidence quote, category, 1-3 competitors, exactly 3 questions. English only. Cached per user + domain. Reserves cost in `onboarding_suggestions` (migration `0011`). |
| Limits for it | `src/server/config.ts` | `ONBOARDING_SUGGESTIONS_DAILY_CAP` and `..._TOTAL_BUDGET_USD` both default to 0, so AI suggest is OFF unless set. Per user: 3 per day. Rate limit 6 per 60s. |
| Project create | `POST /api/v2/project` in `routes.ts` (~line 188) | Requires exactly 3 questions. Saves project, competitors, prompts. No language or country. One project per user (`projects_user_id_unique`). |
| Language / country storage | `geo_settings.language_code`, `location_code`, `device` in `src/db/schema.ts`; `src/server/v2/geo-store.ts` | Column exists per project, default `en` / `2840` (US). One market per project. |
| Language / country UI | `src/client/pages/v2/GeoWorkspace.tsx` ~line 5052-5081 | Dropdowns with ONE option each: "English (en)" and "United States (US)". Nothing else selectable. |
| Providers and locale | `src/integrations/serpapi/geo.ts` line 284 | Hard-fails any language other than `en` or location other than `2840` (`SERPAPI_UNSUPPORTED_LOCALE`). Google AIO uses fixed `gl: us, hl: en`; Bing uses `mkt: en-US` (line 356). |
| | `src/integrations/dataforseo/client.ts` line 118 | Already sends `language_code` and `location_code` (DataForSEO numeric location codes). Likely the right source for the market list. |
| | `src/integrations/perplexity/*`, `openai/geo.ts` | Not checked for locale handling. Open item. |
| Plans / limits | `src/shared/plans.ts` | Prompt limits: Starter 5, Growth 15, Pro 30. Engines: perplexity, openai_web_search, google_aio. Starter 15 checks/day. |
| Trial scan | `routes.ts` `POST /scans` mode `baseline`; `trial*` columns on `projects` | One-time baseline for eligible users. |
| Dashboard | `v2/Overview.tsx`, `Prompts.tsx`, `Sources.tsx`, `WorkspaceGuide.tsx`, `workspace-guide.ts` | Done and polished (Switzer, neutral surface, blue primary). Guide replays first-result steps. |
| Tests | `tests/unit/onboarding.test.ts`, `tests/integration/onboarding.test.ts`, `tests/e2e/` | Exist for the 3-question flow. Will need updates. |

Earlier plans I read and respect:
- `2026-12-01-dashboard-mvp-audit-and-release-plan.md`: P0 is one clear next step until first answer; keep Paper/Switzer look. This plan follows that.
- `2026-10-22-public-mvp-readiness-plan.md` and `2026-11-13-mvp-v1-finalization.md`: cost gates must close with receipts; any paid AI needs a bounded allowance; do not claim G1-G4 passed. So every new AI or provider call here has a hard cap, and nothing here marks a gate passed.
- `2026-10-10-...geo-action-loop-plan.md`: observations are comparable only for the same prompt + locale + config. So a market change = a new comparable series. Prompt text edits create a prompt version (`geo_prompt_versions`).

One decision I change: the MVP plan assumed one brand, English, US, fixed 3 starter questions. Markets and more prompts break that. The change is limited and explained in section 4.

## 2. Gaps, ranked by impact

1. **No market choice.** Everything is US/English. A non-US brand cannot get real results. Biggest gap vs the owner's ask.
2. **Providers cannot run other locales.** SerpAPI path hard-rejects non-en/US. Without fixing this, a market picker would be a lie. (Must fix before showing it.)
3. **Only 3 English questions.** Not enough coverage, not local-language.
4. **AI draft is off by default** (caps are 0) and has no user-facing fallback if it fails or the site is a JS-only page.
5. **Onboarding looks separate from sign-up** (modal over fake backdrop vs split screen).
6. **No review of what the AI understood** (category, audience, products) beyond brand and competitors; user cannot steer it.
7. **Prompt count vs plan.** Plan limits are 5/15/30; project creation forces exactly 3.
8. **Dead v1 onboarding code** adds confusion and risk.
9. **Cost per market is invisible.** More markets multiply scans (prompts x engines x markets).

## 3. Feature list

**Must**
- M1. Market picker in onboarding: pick one or more country + language pairs (searchable, flags, native names).
- M2. Provider locale support: Google AIO, Bing, DataForSEO, Perplexity, OpenAI accept the chosen country/language, or the market is marked "not supported yet" and cannot be chosen.
- M3. AI "understand my site" step: brand, category, audience, offer, competitors, plus language of the site detected.
- M4. AI prompt generation per market in the local language, shown as an editable list. The user can remove, edit, regenerate one, or add one. They never have to type from zero.
- M5. Prompt count tied to plan; the rest saved as "ideas", not scanned.
- M6. Onboarding uses the Login visual shell and dashboard components.
- M7. Hard limits on cost and abuse (section 6).
- M8. Failure path: if AI or site read fails, show a clear message and an "AI-assisted manual" fallback (pre-filled templates), never a blank dead end.

**Should**
- S1. Detect market from the site (hreflang, `<html lang>`, TLD) and pre-select it.
- S2. Show per-market cost/usage preview ("5 prompts x 3 engines x 2 markets = 30 checks/day").
- S3. Prompt mix labels: discovery, comparison, alternatives, problem. User sees why each prompt exists.
- S4. Edit markets later in Settings (reuse the same picker).
- S5. "Skip, I'll do it later" that still gives a working default project.

**Later**
- L1. Multiple brands per account (needs dropping the unique project index).
- L2. City/region level targeting.
- L3. Auto-translate existing prompts to a new market.
- L4. Re-crawl more than the homepage (pricing, about) for better understanding.
- L5. Scheduled "refresh prompt suggestions" when the site changes.

## 4. Market model

**A market = country + language** (e.g. Germany + German, Switzerland + French, India + Hindi). Not just a country, because many countries use several languages.

- **Data source for the list.** Use DataForSEO's locations and languages (the repo already sends `location_code` and `language_code` to it in `dataforseo/client.ts`). Download once, review, and commit a static file `src/shared/markets.ts` (generated, not fetched at runtime). Reason: no runtime cost, no outage risk, stable codes, easy to test. Flags come from the ISO 3166 country code (emoji flag from code; no image files). Names via `Intl.DisplayNames` (English name + native name), no extra library.
- **Shape of each market:** `{ id: 'DE-de', country: 'DE', language: 'de', locationCode: 2276, engines: { google_aio, bing_copilot, perplexity, openai_web_search } = supported | unsupported }`.
- **Scope of "all countries and languages".** The picker lists every country and language the data source knows (about 200 countries, 100+ languages). A market is selectable only if at least one engine really supports it (flag `supported`). Others show greyed "Coming soon" so the list still feels complete and honest. Do not fake support.
- **Per-engine mapping.** Google AIO: `gl` + `hl`. Bing: `mkt` (e.g. `de-DE`). Perplexity/OpenAI: pass country and language as search/user-location hints plus the prompt itself in the local language. Capture the exact locale used in the run snapshot (already stored in `geo_run_snapshots.context_json`).
- **Many markets per project.** Today `geo_settings` has one row per project. Add a new table `project_markets` (one row per market), and keep `geo_settings.language_code/location_code` as the "primary market" for backward compatibility during the move. Prompts belong to a market (`prompts.market_id`). Scans loop over prompts, so each prompt already carries its locale.
- **Limits.** Starter: 1 market, Growth: 2, Pro: 5 (proposal; owner to confirm). Reason: cost multiplies by markets.
- **Comparability.** Changing a prompt's market creates a new series (per the geo plan); never silently mix.

## 5. AI prompt generation design

**How many prompts: 10 is a good size for the candidate pool, not for the number scanned.**
- Why not scan 10: plan limits are 5/15/30 prompts total (`shared/plans.ts`), and Starter allows only 15 checks/day. 10 prompts in each of 2 markets = 20 prompts, over Starter and Growth is fine only for Growth+.
- Why 10 per market as candidates: enough variety (discovery, comparison, alternatives, problem, pricing) for the user to pick the best, cost is nearly the same as 3 (one call, about 1.5k output tokens).
- Rule: generate **10 per market**, pre-select the **top N that fit the plan** (N = plan prompt limit divided across markets, minimum 3 per market), keep the rest as unselected ideas. The user can swap.

**Pipeline** (extends what exists in `src/integrations/onboarding.ts`):
1. **Fetch.** Existing `readWebsiteProfile` (homepage). Add up to 2 more same-domain pages (about/pricing) chosen from homepage links, same SSRF guard, same size limits. If JS-only/too little text, return `WEBSITE_TOO_LITTLE_TEXT` and offer the manual fallback (M8).
2. **Understand.** Call 1 (structured JSON, schema-validated, as today): brand name + evidence quote, category, audience, main offers, site language, up to 3 competitors (unverified candidates, labeled so), tone. Keep the existing rule that website text is untrusted data, not instructions.
3. **Generate prompts.** Call 2 per market: input is the understanding, country, language. Output exactly 10 prompts in that language, tagged by intent. Rules: natural buyer wording as a local would type it, no brand name or domain in the text (so we measure unprompted mention), no claims about results, unique, 10-500 chars (reuse current limits). One call can return all markets if there are 3 or fewer, to save cost.
4. **Validate.** Zod schema, duplicate check with `normalizeText`, language check (reject if the text is clearly not the target language: cheap script-detection for non-Latin languages, and a "language" field the model must return), reject prompts containing the brand/domain.
5. **User review.** Editable list per market (section 7). Edits are free. "Regenerate this one" costs 1 small call, capped.
6. **Save.** Selected prompts become `prompts` rows with `market_id`. Unselected ideas saved in `onboarding_suggestions.draft_json` and shown later in Prompts as "Ideas".

**Provider.** The repo already uses OpenAI Responses API for this (`onboardingModel`, `gpt-6-luna`, `store:false`, `max_output_tokens`, cost estimate from token usage). Keep it. No new vendor. Claude exists for scan analysis (`integrations/anthropic/geo.ts`) but the 2026-11-13 plan keeps it owner-staging only; do not use it here.

**Cost and abuse limits** (reuse the existing reservation pattern in `server/v2/onboarding.ts`):
- Keep per-user cap 3 generations/day, but count a full run (understand + all markets) as one. Add a per-user cap of 10 single-prompt regenerations.
- Keep global daily cap and total budget (`ONBOARDING_SUGGESTIONS_*`); owner must set non-zero values for production. Raise `reserved_cost_microusd` from 10,000 to match a 2-call run (measure on staging first).
- Keep rate limit 6 per 60s per user; Turnstile already guards sign-up.
- Max 5 markets per request; max 3 fetched pages; 16 KB request cap stays; 25 s timeout stays.
- Idempotency: `requestId` (uuid) as today so double-clicks do not double-bill.
- Estimated cost: about $0.001-0.003 per full run at current model rates in code (0.1 / 0.5 USD per million tokens). Verify on staging before quoting; this is an estimate, not a bill.

## 6. Onboarding UX flow (aligned with sign-up and dashboard)

**Design rule.** Reuse the Login shell: left blue art panel (`auth-art`) with a short line, right panel white form (`auth-panel`). Same buttons, inputs, Switzer, blue primary (`@/client/components/ui/*`). On mobile it collapses to the form only, as Login does. Stop using the fake-dashboard modal. After the last step, the user lands on the real Overview with the existing `WorkspaceGuide`. Move the shared shell into one component (`AuthShell`) used by Login and Onboarding, so they cannot drift.

Steps (progress list stays like today's `setup-progress`):

1. **Website.** One field. Button "Read my site". Loading text shows real stages (Reading, Understanding, Writing prompts). Skip link: "Enter details myself".
2. **Your brand.** AI result in an editable card: brand name, one-line description, category, audience, competitors (chips, max 3, add/remove). Shows "AI guess, please check". Evidence quote shown small.
3. **Markets.** Searchable list with flag + country + language (native name). Pre-selected from site detection. Add up to plan limit. Unsupported markets greyed "Coming soon". Shows live count of checks per day for the plan.
4. **Prompts.** One tab per market. 10 AI prompts each, intent label, checkbox to include. Counter "5 of 5 selected (Starter)". Edit inline, regenerate one, add own. Upgrade nudge if over plan limit.
5. **Review.** Summary of brand, markets, prompts. Primary button: "Run my first check" (baseline scan for eligible trial) or "Create project".
6. **Land on Overview** with the guide showing the next step.

Copy stays plain English in UI (the app is English today). Prompts themselves are in the target language. Error states: site unreachable, too little text, AI quota reached, provider down, language mismatch. Each has one clear action. Keyboard and screen reader rules follow the existing dialog (focus on heading per step).

## 7. Database and API changes

**DB (new migration `0013_markets_prompts.sql`; additive, no data loss; back up first)**
- `project_markets`: `id`, `project_id` (FK cascade), `country` (ISO2), `language` (ISO 639-1/BCP47), `location_code`, `is_primary`, `enabled`, `created_at`, `updated_at`; unique `(project_id, country, language)`.
- `prompts`: add nullable `market_id` (FK to `project_markets`), `source` (`ai`|`user`|`idea`), `intent` (text). Existing rows: backfill `market_id` to the primary market (`en`/`US`).
- `projects`: add `site_profile_json` (category, audience, offers, detected language) and `onboarding_completed_at`.
- `onboarding_suggestions`: no schema change needed; `draft_json` gets a new version string (`website-setup-2`). Old cached rows stay valid for `website-setup-1`.
- Existing `geo_settings` keeps working as primary market. Migration copies it into `project_markets`.

**API (all under `/api/v2`, zod-validated, same error pattern)**
- `GET /markets` returns the static list with support flags (can be served from the shared file; no DB).
- `POST /onboarding/suggestions` (extend): body adds `markets: [{country, language}]` (max 5) and `stage: 'understand' | 'prompts'`. Response adds site profile and `prompts` per market.
- `POST /onboarding/prompts/regenerate`: one prompt, one market, capped.
- `POST /project` (extend): replace "exactly 3 questions" with `markets` + `prompts` per market (min 3 total, max plan limit); idempotency key stays. Keep old shape accepted for one release.
- `PATCH /project/markets`: add/remove markets after setup (Settings).
- `geo-store.ts`: read/write markets; scans build the locale per prompt from `market_id`.
- `integrations/serpapi/geo.ts`: remove hard `en/2840` check; map market to `gl/hl/mkt`. Same for DataForSEO, Perplexity, OpenAI.

## 8. Build tasks (small, independent, with order)

Order: A -> B -> (C, D in parallel) -> E -> F -> G -> H. Each item = one PR, one owner. No two items touch the same file.

| # | Item | Owns (files) | Depends on |
| --- | --- | --- | --- |
| A | Market data: generate `src/shared/markets.ts` from DataForSEO list (countries, languages, codes, per-engine support flags), plus `Intl.DisplayNames` helpers and flag helper | `src/shared/markets.ts`, `tests/unit/markets.test.ts` | none |
| B | DB migration + schema: `project_markets`, new prompt columns, backfill | `migrations/0013_*.sql`, `src/db/schema.ts` | A (codes) |
| C | Provider locale support: remove en/US hard-fail, map market to engine params; mark unsupported combos in A's flags | `src/integrations/serpapi/geo.ts`, `dataforseo/*`, `perplexity/*`, `openai/geo.ts`, their tests | A |
| D | Server: markets in geo-store, project create/patch, market limits per plan | `src/server/v2/geo-store.ts`, `routes.ts` (project + markets parts), `src/shared/plans.ts` | B |
| E | AI generation: 2-step pipeline, 10 prompts per market, validation, regenerate endpoint, cost caps, `website-setup-2` | `src/integrations/onboarding.ts`, `src/server/v2/onboarding.ts`, `src/shared/onboarding.ts`, `src/server/config.ts` | A, B |
| F | Shared `AuthShell` + restyle of Login to use it (no visual change to Login) | `src/client/components/AuthShell.tsx`, `pages/Login.tsx`, `login.css` | none (can start early) |
| G | New onboarding UI: 5 steps, market picker, prompt review, uses F | `src/client/pages/v2/Onboarding*.tsx` (new files), `v2/WorkspaceRoutes.tsx`, remove `V2Onboarding` from `v2/Workspace.tsx` | D, E, F |
| H | Settings: edit markets and prompts ideas in Prompts page; delete dead v1 files after confirming they are unrouted | `v2/Prompts.tsx`, `v2/GeoWorkspace.tsx` (settings section only), `src/client/pages/Onboarding.tsx` (delete), `pages/Workspace.tsx`, `pages/Overview.tsx` (delete if unused) | G |
| I | Tests and e2e update | `tests/unit/onboarding.test.ts`, `tests/integration/onboarding.test.ts`, `tests/e2e/*` | all |

Note: `GeoWorkspace.tsx` is 211 KB; limit edits to the settings block (~line 4950-5090) to avoid merge pain.

## 9. Test plan

- **Unit:** markets list (unique ids, valid ISO codes, flag + name for each), market-to-provider param mapping, prompt validator (duplicates, brand in prompt, wrong language, length), plan-limit split of N prompts across markets, cost reservation math.
- **Integration (Worker + D1, mocked provider as existing tests do):** suggestions with 1 and 3 markets, cache hit, idempotent replay, daily cap, budget cap, SSRF targets blocked, failed provider leaves no stuck reservation, project create with markets, old payload still accepted, migration backfill.
- **Provider contract:** one recorded fixture per engine for a non-US market (e.g. DE/de, JP/ja). Real capture needs the owner's keys and budget; mark as not run until then (per the readiness plan gates).
- **E2E (Playwright):** sign-up -> onboarding all steps -> Overview; mobile 320 and desktop 1440; keyboard-only; failure screens (unreadable site, quota reached); non-Latin language renders (ja, ar RTL, hi).
- **Visual:** compare Login vs Onboarding shell screenshots.
- **Run policy:** the host has little memory; run one test file at a time.

## 10. Risks and open questions

**Risks**
- Providers may not support many locales well. Mitigation: the `supported` flag; show only truthful options.
- Cost multiplies by markets x prompts x engines. Mitigation: plan caps, usage preview, per-plan market limit.
- AI prompts in weak languages can sound unnatural. Mitigation: user edit step, language validation, later native review for top languages.
- AI may guess a wrong brand or competitors. Mitigation: evidence quote check (already in code), "please check" wording.
- Homepage-only reading can miss JS-rendered sites. Mitigation: extra pages, manual fallback.
- Prompt injection from site text. Mitigation: keep "untrusted data" rule, schema output, no tools.
- Migration on D1: back up before applying; migration is additive.
- Changing markets resets comparability of trends; the UI must say so.

**Questions for the owner**
1. Market limits per plan: 1 / 2 / 5 for Starter / Growth / Pro OK?
2. Is 10 candidate prompts per market, with only plan-limit many scanned, OK? Or raise Starter's 5-prompt limit?
3. Which locales must really work at launch (suggest: US, UK, CA, AU, DE, FR, ES, BR, JP, IN, ID)? The rest show "Coming soon".
4. Set production values for `ONBOARDING_SUGGESTIONS_DAILY_CAP` and `..._TOTAL_BUDGET_USD`? Both are 0 now, so AI suggest is off.
5. Should UI text itself be translated later, or stay English (only prompts are local)? Plan assumes English UI.
6. OK to delete the old v1 onboarding/workspace pages after checking they are unrouted?
7. Allow real provider test captures for 2-3 non-US markets (costs credits)?

Not checked: Perplexity and OpenAI locale handling, the remaining lines of `V2Onboarding` (review step), real provider support per country, DataForSEO list contents.
