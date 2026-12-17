# CiteScout polish, retention and safety plan (groups 2-4)

Date: 2026-12-17. Base: `origin/master` 5845537 (includes PRs #40-#43). Plan only: no product code changed.

## Ringkasan (Bahasa Indonesia)

- 13 item (a-m) dibagi jadi 3 gelombang. Maksimal 2 worker jalan barengan.
- Gelombang A: Marketing & SEO (a, b, h, k) + perbaikan server (j, l, m).
- Gelombang B: email retensi (e, f) + UX aplikasi (c, d, g).
- Gelombang C: error monitoring (i), sendirian karena dia ubah `src/server/index.ts`.
- Banyak yang ternyata sudah ada: OG image, robots, sitemap, dan FAQ di /pricing sudah jalan. Jadi (a) dan (b) lebih kecil.
- Temuan penting: `canonical` selalu menunjuk ke `/` di semua halaman. Ini bikin /pricing bisa hilang dari Google.
- Temuan penting: halaman Billing yang aktif ada di `GeoWorkspace.tsx` (`GeoBilling`), bukan `BillingSettings.tsx` (file itu tidak dipakai).
- Funnel (j) tidak bisa hanya dari `product_events`: belum ada event "signup" atau "paid", dan event dihapus setelah 90 hari. Default: hitung dari tabel `users`, `geo_processing_attempts`, `subscriptions`.
- Komponen uiarc cancel-flow itu Arc Pro (berbayar). Default: kita buat sendiri, hanya meniru tampilan publiknya, tanpa salin kode Pro.
- Yang perlu keputusan owner ada di bagian "Owner questions" (teks email, DSN Sentry, cara cancel).

## Owner rules for every lane

- Small scoped commits; stage files by name. One branch and one PR to `master` per lane. The owner merges.
- No real AI, payment or email calls in tests. Resend and Dodo are mocked with `fetch` stubs, as in `tests/integration/first-report-email.test.ts` and `tests/integration/dodo-billing.test.ts`.
- Check free RAM first (`Get-CimInstance Win32_OperatingSystem` FreePhysicalMemory). Under 4 GB: no `vite build`, e2e, screenshots or full `tsc -b`; run single changed test files with `--maxWorkers=1` (only above 3 GB) and let CI run the rest.
- Fresh worktree: copy `.dev.vars.example` to `.dev.vars`, set dummy `BETTER_AUTH_SECRET` (32+ chars) and `TURNSTILE_SECRET_KEY`; delete it before removing the worktree.
- Push with an explicit remote and branch (`git push origin <branch>`).

## Current state and proposed change, per item

### (a) OG image and SEO basics

State:
- `index.html` already has title, description, `og:*`, `twitter:*`, and `og:image` = `/og-image.png` (1731x909, 272 KB). `public/robots.txt` disallows `/app/` and `/api/` and names the sitemap. `public/sitemap.xml` lists `/`, `/demo`, `/pricing`, `/login`, `/privacy`, `/terms`.
- Bug: `<link rel="canonical" href="https://cite-scout.com/">` and `og:url` are static, so every route (for example `/pricing`) declares `/` as canonical. Search engines may fold `/pricing` into `/`.
- `src/client/use-page-title.ts` only sets `document.title`. Routes set titles in `src/client/App.tsx` (`:139`, `:414`, `:487`, `:517`, `:551`), `Landing.tsx:121`, `Login.tsx:21`. No per-route description.
- `/demo` is still in the sitemap but no longer linked from marketing (wave 2). `/login` is in the sitemap; it has little search value.

Change:
- Extend `usePageTitle` into `usePageMeta({ title, description?, path })` in the same file (keep `usePageTitle` as a thin call so app pages need no edit). It sets `document.title`, the `description` meta, `link[rel=canonical]` and `og:url` to `https://cite-scout.com` + `path`. Marketing routes pass a description.
- `shortcut:` the head is set by client JS. Google renders JS, but social crawlers read only the static `index.html`, so all shares use the root card. Upgrade to per-route HTML (HTMLRewriter in the Worker or prerender) only if per-page share cards matter.
- `/app/*` and `/login` get `<meta name="robots" content="noindex">` through the same hook (app pages already blocked in robots.txt; this covers `/login`).
- Sitemap: add `/changelog` and `/status` (from h and k); drop `/login`; keep `/demo` (it still loads; wave 2 review finding 13).
- OG image: keep it. Optional re-export at 1200x630 from `public/brand/social-card.svg` only if the owner wants a new design (Owner question 6).
- Test: extend `tests/e2e/public.spec.ts` (it already loops public paths at `:57`) to assert canonical equals the route URL on `/` and `/pricing`.

### (b) FAQ on /pricing, uiarc faq-section style

State: `/pricing` already has an FAQ (`function Faq` at `src/client/App.tsx:355`, items `pricingFaq` above it, rendered at `:447`). It is an accordion with `aria-expanded` and Tailwind classes. `tests/e2e/public.spec.ts:258` opens "Can I cancel anytime?".

uiarc reference ([faq-section](https://uiarc.dev/components/blocks/faq-section/markdown), free, built on Motion): variants accordion / columns / search, plus icon that turns, optional "contact" row, ArrowUp/Down/Home/End between questions.

Change (restyle, not rebuild):
- Move `Faq` and `pricingFaq` from `App.tsx` into `src/client/marketing/PricingFaq.tsx` with a CSS port in `src/client/marketing/marketing.css` (accordion variant only; plus icon rotates with a CSS transition, disabled under `prefers-reduced-motion`). No `motion.*` in marketing.
- Add the keyboard moves (ArrowUp/Down/Home/End) and a contact row ("Still have questions? Email support@cite-scout.com", the address already used in the footer).
- Keep every question and answer text as it is. Keep the trial swap logic.
- Attribution comment like the footer (`Navigation.tsx:122-123`).
- Test: keep `public.spec.ts:258`; add one keyboard step (ArrowDown moves focus).

### (c) Friendly empty states in the app

State: `StateBlock` (`src/client/components/app/state-block.tsx`, variants empty/loading/paused/error/success, with `primaryAction`) and `PeriodEmpty.tsx` are used on most pages. Places that still show a bare `<p>` or a dead end:

| Screen | File:line today | Gap |
|---|---|---|
| Competitors, project has 0 competitors | `GeoWorkspace.tsx:5007` "No competitors configured." | no link to add one |
| Competitors, no analyzed comparisons | `GeoWorkspace.tsx:4733-4746` (`Empty` text) | only a text link |
| Engine performance | `GeoWorkspace.tsx:1956`, `:2011` | bare text |
| Monitoring outcomes | `GeoWorkspace.tsx:789` | bare text |
| Answer detail, no analysis | `GeoWorkspace.tsx:3145` | bare text |
| Overview, no saved answer | `Overview.tsx:335` | bare text |
| Prompt detail, no saved answers | `PromptEvidence.tsx:162` | bare text |
| AI tools, no tokens | `settings/AiTools.tsx:145` | bare text, no "create" action |

Sources (`Sources.tsx:555-580`), Diagnoses (`GeoWorkspace.tsx:3505`), Observations (`:2603`) and the report (`ExecutiveReport.tsx:244`) already use `StateBlock`/`PeriodEmpty`.

Change: swap each row above to `StateBlock variant="empty"` with one short title, one sentence, and one action link where a next step exists (add competitor -> `/app/settings`, run a check -> `/app/overview`, create token -> the existing create button). Reuse `Empty` (`GeoWorkspace.tsx:209`) where it already wraps `StateBlock`. `Workspace.tsx:1627` ("No competitors added", in Settings) is left alone because the Settings file belongs to lane B1 in the same wave.
- `BillingSettings.tsx` and `settings/AiTools.tsx` are in the ui-guard skip list; `BillingSettings.tsx` is unrouted (`tests/unit/ui-guard.test.ts:23-25`), so it gets no work.
- Test: `tests/unit/ui-guard.test.ts` must stay green; one e2e assertion in `tests/e2e/competitors.spec.ts` for the 0-competitor state.

### (d) Remove in-app "Explore demo" links

State: `GeoWorkspace.tsx:949-954` (the only CTA when `salesClosed`) and `:965-972` (secondary link otherwise). `tests/e2e/workspace-guide.spec.ts:66` asserts the link. The status text at `GeoWorkspace.tsx:938` says "Explore a sample report while you wait."

Change: delete both links. When `salesClosed`, show no button; change the status line to "Your project is saved. New subscriptions are paused. Contact support@cite-scout.com to get early access." This avoids promising an email nobody sends (Owner question 4). Drop the now-unused `ArrowRight` import if nothing else uses it. Update `workspace-guide.spec.ts:66` to assert zero links to `/demo` in `main`. `/demo` itself stays.

### (e) Weekly digest email

State: one Resend pattern exists. `src/server/v2/first-report-email.ts` finds candidates in SQL, claims a `product_events` row by `dedupe_key` (`INSERT OR IGNORE` via `eventStatement`, `src/server/v2/events.ts`), then sends with `sendFirstReportEmail` (`src/integrations/resend/email.ts:34`, `Idempotency-Key` header). It is called in `scheduled()` (`src/server/index.ts:240`) with `.catch(() => undefined)`, and it is off unless `RESEND_API_KEY` is set, `EXTERNAL_INTEGRATIONS_ENABLED=true` and not staging. `product_events` rows are purged after 90 days (`index.ts:241-243`). There is no email preference storage and no unsubscribe anywhere.

Data for the digest already exists without AI calls: `readVisibility` (`src/server/mcp/read/visibility.ts:64`, latest vs previous run, `delta`, by market and engine) and `readCompetitors` (`src/server/mcp/read/competitors.ts:22`, `shareOfAnswers` per competitor).

Change:
- Migration `0018_email_preferences.sql` (A1 takes `0017`, see "Migration rule"): table `email_preferences(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, weekly_digest INTEGER NOT NULL DEFAULT 1, competitor_alerts INTEGER NOT NULL DEFAULT 1, unsubscribe_token TEXT NOT NULL UNIQUE, updated_at INTEGER NOT NULL)`. A missing row means both are on (default on). Add to `src/db/schema.ts`, the migration snapshot/journal (drizzle-kit, or by hand if it prompts), and the `tests/integration/check-v2.ts` list (`:22-40`).
- New `src/server/v2/digest-email.ts` with `processWeeklyDigests(env, at)`: runs on Monday UTC ticks only; candidates are projects with at least one completed analysis in the last 7 days and the owner not opted out; claim `weekly-digest:<projectId>:<ISO year-week>` in `product_events`; send at most 20 per tick (same as `PER_TICK`). Content: overall mention rate this week vs last (`readVisibility`), up/down per engine, top competitor share (`readCompetitors`), one link to `/app/overview`. Plain HTML + text, escaped like `sendFirstReportEmail`.
- `sendWeeklyDigestEmail` in `email.ts`, `Idempotency-Key: weekly-digest/<projectId>/<week>`, plus `List-Unsubscribe: <https://cite-scout.com/api/email/unsubscribe?token=...>, <mailto:support@cite-scout.com?subject=unsubscribe>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (Gmail/Yahoo bulk-sender rules).
- Unsubscribe route `src/server/routes/email-preferences.ts`: `POST /api/email/unsubscribe?token=` (one-click, no login, turns off both kinds for that user, idempotent); `GET` shows a tiny confirm page with a button that posts (so link scanners do not unsubscribe people). Signed-in `GET/PUT /api/email/preferences` for Settings. Token is random (`crypto.randomUUID()` x2), created on first send; no secret needed.
- Settings: a "Email updates" section in `V2Settings` (`src/client/pages/v2/Workspace.tsx:1449`) with two `Switch` toggles (component exists: `src/client/components/ui/switch.tsx`).
- `scheduled()`: add `await processWeeklyDigests(env, new Date()).catch(() => undefined);` after `processFirstReportEmails`.
- `account-deletion.ts`: the FK cascade covers the new table; confirm in the test.
- Tests: new `tests/integration/digest-email.test.ts` modeled on `first-report-email.test.ts`: sends once per week, skips opted-out users, skips projects with no new analysis, sends nothing when `RESEND_API_KEY` is empty or staging, unsubscribe token flips the flag, GET does not.

### (f) Competitor overtake alert

State: nothing exists. Same data source as (e).

Change (same lane and files as e):
- `processCompetitorAlerts(env, at)` in the same `digest-email.ts`. Trigger: a project's newest completed analysis is less than 24 h old, and some tracked competitor's `shareOfAnswers` over the last 7 days is above the brand's mention rate, while over the 7 days ending at the previous run it was not. Claim `competitor-alert:<projectId>:<UTC date>`, so at most one per project per day even with several competitors. Skip when `competitor_alerts = 0`.
- `sendCompetitorAlertEmail` in `email.ts`, same headers as (e), link to `/app/competitors`.
- Copy must not promise rankings (matches FAQ wording "CiteScout does not promise visibility gains").
- Tests in `digest-email.test.ts`: fires on a crossing, not when the competitor was already ahead, max one per day, respects opt-out.

### (g) Cancel flow with a reason survey

State: cancellation happens in the Dodo customer portal. The live billing page is `GeoBilling` in `src/client/pages/v2/GeoWorkspace.tsx:5015`; `openBilling('portal')` (`:5030-5060`) posts `/api/billing/portal` (`src/server/routes/billing.ts:159`) and redirects. `src/client/pages/BillingSettings.tsx` is not routed. The uiarc [cancel-flow](https://uiarc.dev/components/blocks/cancel-flow/markdown) block is Arc Pro: its source needs a paid token, so we cannot copy it.

Change (default: survey, then portal; no discount offers):
- New `src/client/pages/v2/CancelFlow.tsx` + `cancel-flow.css`: a dialog (`ui/alert-dialog.tsx`) opened by a new "Cancel subscription" button next to "Manage billing" when a subscription is active. Step 1: reason cards as `role="radiogroup"` (Too expensive, Not using it enough, Missing a feature, Results not useful, Switching tool, Other) plus optional note (`ui/textarea.tsx`, 500 chars). Step 2: what you keep (history stays readable, monitoring until period end, copy from the FAQ answer) and a "Continue to cancel" button that opens the Dodo portal. Our own CSS and layout, inspired by the public preview only. CSS step transitions under `prefers-reduced-motion: no-preference` only.
- Server: `POST /api/billing/cancel-reason` in `billing.ts` (signed-in, zod: reason enum + note max 500, rate-limited with `rate-limit.ts`) writes `eventStatement` name `cancel_reason`, dedupe `cancel-reason:<userId>:<UTC date>`. Skipping the survey still opens the portal (no dark pattern).
- `shortcut:` reasons live in `product_events` and are purged after 90 days; move to a table if the owner wants long history.
- Option B (not default): cancel in-app through Dodo's subscription update API (`cancel_at_next_billing_date`). It adds a payment-state write path; Owner question 3.
- Tests: integration test for the route (validation, auth, dedupe); e2e in `tests/e2e/workspace.spec.ts` or a new `cancel-flow.spec.ts` with the portal call stubbed (fixture mode already blocks the portal, `GeoWorkspace.tsx:5028`).

### (h) Public /changelog page

State: none.

Change: `src/shared/changelog.ts` exports a typed array `{ date, title, items[] }` (static, reviewed in PRs). `src/client/marketing/Changelog.tsx` renders it with `Header`/`Footer`; route `/changelog` in `App.tsx:603-608`; footer link under "Product" in `Navigation.tsx`; sitemap entry. First entries drafted by the worker from merged PR titles #27-#43 in plain customer words (Owner question 5).
- Test: `public.spec.ts` adds `/changelog` to the public-path loop.

### (i) Error monitoring behind an env DSN

State: no monitoring. `src/client/ErrorBoundary.tsx:22` logs with `console.error`. Server logs JSON lines (`index.ts:104-117`, `:205-207`) to Workers observability (`wrangler.production.jsonc:37`). CSP `connectSrc` is fixed in `index.ts:49-54`. Umami analytics is already loaded in `index.html`.

Change:
- Server: add `@sentry/cloudflare`; wrap the default export with `Sentry.withSentry((env) => ({ dsn: env.SENTRY_DSN, enabled: Boolean(env.SENTRY_DSN), sendDefaultPii: false, tracesSampleRate: 0 }), { fetch, scheduled })`. When `SENTRY_DSN` is unset the SDK is inert. `app.onError` keeps its response; add `Sentry.captureException` there and in the `.catch` of cron steps.
- Client: add `@sentry/react` (or `@sentry/browser`), loaded with a dynamic `import()` only when `/api/public-config` returns a `sentryDsn` (DSNs are public by design). The main bundle gains only the import call. `ErrorBoundary.componentDidCatch` forwards to it when loaded.
- Scrub: `beforeSend` drops request bodies, cookies, `Authorization`, query strings on `/api/email/unsubscribe` and magic-link URLs.
- Config: `SENTRY_DSN` optional in `src/server/config.ts`, `bindings.d.ts` (or `npm run cf:typegen`), `.dev.vars.example` (empty). CSP `connectSrc` adds the ingest origin only when the DSN is set (derive the host from the DSN).
- Bundle check: compare `vite build` output (main chunk size and Worker size from `wrangler deploy --dry-run --outdir`) before/after, only when free RAM is 4 GB or more; otherwise let CI build and read sizes from its log. Budget: main client chunk +1 KB gz at most; Sentry chunk loaded lazily (~25-35 KB gz expected); Worker stays well under the 3 MB gz limit.
- Tests: unit test that no DSN means no client import; integration test that `public-config` omits `sentryDsn` when unset.

### (j) Funnel signup -> first report -> paid

State: `product_events` has only client evidence events (`src/server/v2/routes.ts:920-945`), `scan_requested`/`scan_finished` (`src/server/v2/scans.ts:102`) and `first_report_email`. No signup or paid event, and rows older than 90 days are deleted. So the brief's "from product_events" cannot give a full funnel. Operator routes exist with a constant-time `OPERATOR_SECRET` bearer check (`src/server/routes/operator.ts:16-40`).

Change (default: domain tables, no new events, no third-party analytics):
- `GET /api/operator/funnel?days=30` in `operator.ts`: cohort = `users.created_at` in window; step 2 = users with a project whose first `geo_processing_attempts` row (`kind='analysis'`, `state='completed'`) exists; step 3 = users with any `subscriptions` row (paid at least once). Returns counts, step rates and median hours between steps. Excludes the internal test user (`GEO_INTERNAL_TEST_*`). Read-only SQL.
- `scripts/funnel.ts`: calls the route with the secret from the environment (never printed) and prints a small table. No admin UI (there is no admin role; adding one is out of scope).
- Test: `tests/integration/funnel.test.ts`: 401 without secret, correct counts on seeded fixtures.

### (k) Public /status page

State: `GET /api/health` (`index.ts:119`) returns a constant `ok`; it checks nothing. Footer shows static "All systems online" (`Navigation.tsx:155-158`, comment: "no public status page to link to yet"); `public.spec.ts:301` asserts the text. `tests/integration/health.test.ts` covers `/api/health`.

Change:
- Migration `0017_system_heartbeats.sql` (the email lane takes `0018`). Table `system_heartbeats(name TEXT PRIMARY KEY, at INTEGER NOT NULL)`. `scheduled()` first line upserts `name='cron'`.
- `GET /api/status` in `index.ts`: checks D1 (`SELECT at FROM system_heartbeats`), reports `api: ok`, `database: ok|down`, `monitoring: ok` when the cron heartbeat is under 15 minutes old (cron is every 5 min, `wrangler.production.jsonc:30`), else `delayed`. No provider calls (cost). `Cache-Control: public, max-age=60`. Keep `/api/health` unchanged.
- `src/client/marketing/Status.tsx` at `/status`: three rows with a dot and a word, "Last checked" time. Footer "All systems online" becomes a link to `/status` (text unchanged, so `public.spec.ts:301` still passes; add an href assertion).
- Tests: extend `health.test.ts` for `/api/status` (fresh heartbeat -> ok, stale -> delayed).

### (l) Server rejects engine saves for users with no plan

State: `saveGeoSettings` (`src/server/v2/geo-store.ts:166-181`) throws `ENGINE_NOT_IN_PLAN` only when `plan &&` an engine is outside it. A user with no plan can save any engine list; runs are still blocked (`startGeoRun`, wave 2 review finding 7), so no spend leak.

Change: when `!ownerTest && !plan`, reject with `ENGINE_NOT_IN_PLAN` if `input.engines` differs from the currently saved engines (`readGeoSettings`). This keeps no-plan users able to save language, location and device with the default engines: `tests/e2e/workspace-guide.spec.ts:63` does exactly that while sales are closed. Trial makes no settings write (`geo-trial-ui.spec.ts:134`), so it is unaffected.
- Test: add next to the existing plan-engine test (`tests/integration/plan-limits.test.ts:380`, added by PR #42): no-plan user changing engines -> 4xx `ENGINE_NOT_IN_PLAN`; no-plan user saving location only -> 200.

### (m) Skip the repeat generateSiteProfile call when adding markets

State: `suggestWebsitePrompts` (`src/server/v2/onboarding.ts:335-420`) always runs `readWebsitePages` + `generateSiteProfile` (`:371-372`), then one prompt call per market. The client calls it again for new markets in `toPrompts`/`retryMarket` (`OnboardingPage.tsx` `suggest` at `:234`), and ignores the new profile (`mergeSets`, `:258`). So each added market pays one wasted profile call. `regeneratePrompt` (`onboarding.ts:428-480`) already reuses the stored profile server-side ("the profile comes from it, not from the client").

Change: before reading the site, look up this user's latest completed v2 suggestion for the same domain (same `review` flag, not expired; reuse the lookup `regeneratePrompt` uses). If found, reuse its `profile` and `source`, skip both calls, and reserve `CALL_RESERVE * markets.length` instead of `1 + markets.length`. The response keeps the same shape. The profile still never comes from the client.
- Test: `tests/integration/onboarding.test.ts`: second call for a new market with the same domain calls the fake provider's `generateSiteProfile` zero times and reserves less; a different domain still reads the site.

## Lanes and waves

At most 2 workers at once. No file has two owners in the same wave. Merge order inside a wave does not matter; wave B starts after wave A's PRs merge (so its migration number and `index.ts` base are settled).

| Wave | Lane | Items | Branch |
|---|---|---|---|
| A | A1 Marketing & status | a, b, h, k | `codex/marketing-seo-status-1217` |
| A | A2 Server safety | j, l, m | `codex/server-safety-1217` |
| B | B1 Retention email | e, f | `codex/retention-email-1217` |
| B | B2 App UX | c, d, g | `codex/app-ux-1217` |
| C | C1 Error monitoring | i | `codex/error-monitoring-1217` |

Why C is alone: (i) edits `index.ts`, config, wrangler and `package.json`; it can pair with nothing in A or B without sharing `index.ts`. It can run beside the next unrelated item if one exists.

### File owners

| File or area | Wave A | Wave B | Wave C |
|---|---|---|---|
| `src/server/index.ts` (routes, CSP, `scheduled()`) | A1 (`/api/status`, heartbeat line) | B1 (digest/alert calls in `scheduled()`, mount email route) | C1 |
| `src/integrations/resend/email.ts` | - | B1 | - |
| `src/server/v2/events.ts` | nobody edits | nobody edits | - |
| `migrations/*`, `migrations/meta/*`, `src/db/schema.ts`, `tests/integration/check-v2.ts` | A1 (`0017_system_heartbeats`) | B1 (`0018_email_preferences`) | - |
| `src/client/App.tsx` | A1 | - | - |
| `src/client/marketing/*` (`Navigation.tsx`, `marketing.css`, new pages) | A1 | - | - |
| `index.html`, `public/sitemap.xml`, `public/robots.txt`, `src/client/use-page-title.ts` | A1 | - | C1 (`index.html` only if needed) |
| `src/client/styles.css` | - | B2 | - |
| `src/client/pages/v2/GeoWorkspace.tsx` | - | B2 | - |
| Settings: `src/client/pages/v2/Workspace.tsx` (`V2Settings`) | - | B1 | - |
| `Overview.tsx`, `PromptEvidence.tsx`, `settings/AiTools.tsx`, new `CancelFlow.tsx` | - | B2 | - |
| `src/server/routes/billing.ts` | - | B2 | - |
| `src/server/routes/operator.ts`, `scripts/funnel.ts` | A2 | - | - |
| `src/server/v2/geo-store.ts` | A2 | - | - |
| `src/server/v2/onboarding.ts` | A2 | - | - |
| `src/server/config.ts`, `bindings.d.ts`, `.dev.vars.example`, `wrangler*.jsonc`, `package.json`, lockfile | - | - | C1 |
| `src/client/ErrorBoundary.tsx`, `src/client/main.tsx`, `src/client/lib/public-config.ts` | - | - | C1 |
| `tests/e2e/public.spec.ts` | A1 | - | - |
| `tests/e2e/workspace-guide.spec.ts`, `competitors.spec.ts`, `workspace.spec.ts` | - | B2 | - |
| `tests/integration/health.test.ts` | A1 | - | - |
| `tests/integration/onboarding.test.ts`, `plan-limits.test.ts` | A2 | - | - |

Migration rule: next number is `0017` (last on master is `0016_remove_lemonsqueezy`). A1 takes `0017`, B1 takes `0018`. Each migration lane adds its name to the hardcoded list in `tests/integration/check-v2.ts:22-40` and keeps old-row comparisons ignoring new default-filled columns. If drizzle-kit asks an interactive question, write the SQL, snapshot (new id, `prevId` = previous) and journal entry by hand, then run `drizzle-kit generate` to confirm "no schema changes". Run `npm run check:migrations` (`scripts/migration-rehearsal.ts`) if RAM allows.

If wave B must start before A1 merges, B1 renumbers to `0017` only after checking `origin/master`; never two `0017` files.

### Acceptance per lane

- A1: canonical and `og:url` match the route on `/` and `/pricing`; `/login` and `/app/*` carry `noindex`; sitemap has `/changelog` and `/status`, no `/login`. FAQ restyled in `marketing.css`, same texts, keyboard moves, no `motion` import under `src/client/marketing/`. `/changelog` renders from `src/shared/changelog.ts`. `/api/status` returns api/database/monitoring with a 60 s cache; `/status` page renders it; footer "All systems online" links to `/status`. `0017` migration in `check-v2.ts`. `public.spec.ts`, `health.test.ts` updated; CI "Checks" green.
- A2: operator funnel route returns counts and rates behind `OPERATOR_SECRET`, 401 without it; `scripts/funnel.ts` prints them without echoing the secret. No-plan engine change rejected, no-plan location save accepted. Repeat onboarding call for the same domain makes zero `generateSiteProfile` calls. New tests pass; CI green.
- B1: `0018` migration; digest sent at most once per project per ISO week; alert at most once per project per UTC day and only on a crossing; both skip opted-out users and send nothing without `RESEND_API_KEY` or on staging; one-click unsubscribe works on POST, not on GET; Settings has two toggles that persist. Emails carry `List-Unsubscribe` headers. No real Resend call in tests. CI green.
- B2: every row of the (c) table uses `StateBlock`; ui-guard test green; no `/demo` link inside `/app`; `workspace-guide.spec.ts` updated; cancel dialog records a reason (or skip) then opens the portal; reason route validated, authed and deduped. CI green.
- C1: with `SENTRY_DSN` unset, no Sentry network call, no client Sentry chunk requested, CSP unchanged; with a dummy DSN in a unit test the init path runs. Bundle sizes before/after written in the PR body. CI green.

## Risks

- Email deliverability and spam: two new recurring emails from the same sender as sign-in links. A spam complaint can hurt magic-link delivery. Mitigation: `List-Unsubscribe` one-click headers, plain text part, low volume (only projects with new data), weekly not daily, alerts capped per day. Check that the Resend domain has SPF, DKIM and DMARC set (Owner question 2). Consider a separate sending subdomain later.
- Default-on email: fine for service updates about the user's own data, but the first digest should state why they get it and how to stop.
- Cost: no new AI calls. (m) lowers AI cost. Digest and alert reuse stored analysis. `/api/status` does one small D1 read per minute at most per edge (cached). Resend free tier is 3,000 emails per month / 100 per day; with 20 sends per tick the daily cap can be hit on Mondays once there are 100+ projects (Owner question 2).
- Bundle size: Sentry client is lazy and off by default; risk is only when the DSN is set. Measure in the C1 PR.
- Privacy: Sentry must not get emails, tokens, prompts or answer text; `beforeSend` scrubs. Umami is already a third-party script; (j) adds no other.
- `product_events` 90-day purge: dedupe keys for digest (week) and alert (day) only need days, so the purge is safe. Cancel reasons are lost after 90 days (noted as a shortcut).
- (l) could break a current no-plan flow that saves engines. The rule keeps saves that do not change engines, which covers the known e2e path.
- Canonical change: a wrong canonical can deindex pages. Test asserts exact URLs.

## Owner questions

1. Sentry: do you want Sentry (free Developer plan) and will you create the project and add `SENTRY_DSN` as a Worker secret later? Default: code ships off until the DSN exists.
2. Email: is the Resend sending domain verified with SPF/DKIM/DMARC, and is the free tier (100/day) enough, or will you upgrade? Default: keep 20 sends per tick and Monday-only digests.
3. Cancel: survey then Dodo portal (default), or cancel inside CiteScout through the Dodo API?
4. Copy for the "sales paused" Overview card after the demo link goes (item d). Default: "Your project is saved. New subscriptions are paused. Contact support@cite-scout.com to get early access."
5. Copy: digest and alert email wording, sender name, and the first changelog entries. Default: workers draft, you review in the PR.
6. OG image: keep the current one (default), or design a new 1200x630 card?

Not checked: real Resend, Dodo and Sentry behavior; bundle sizes (no build run); exact line numbers may shift once wave A merges.
