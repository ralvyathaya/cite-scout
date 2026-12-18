# Review: polish, retention and safety plan (2026-12-17)

> Historical review of the December 17 draft. Use #44 through #47 for the implemented behavior.

Reviewed: `docs/plans/2026-12-17-polish-retention-safety-plan.md` at `origin/codex/plan-polish-1217` (a84371b).
Checked against: `origin/master` 5845537, read-only with `git show` / `git grep`. No tests, builds or bundle checks were run.
Local file, not committed.

## Verdict

Wave A can start after the fixes below. The A1/A2 split is clean: A2 needs no edit to `src/server/index.ts`. The biggest changes I recommend are: drop migration 0017 (a no-migration heartbeat exists), make `/api/status` honest about monitoring being off in production, cache `/api/status` with the Cache API (the `Cache-Control` header alone does not spare D1), and loosen rule (l) to "no new engines" instead of "no change".

## Findings

### Wave A, lane A1 (a, b, h, k)

1. **Premises for (a) check out.** `index.html:16` has a static `<link rel="canonical" href="https://cite-scout.com/">`, and `index.html:24` has a static `og:url`. `public/sitemap.xml` lists `/`, `/demo`, `/pricing`, `/login`, `/privacy`, `/terms`. `src/client/use-page-title.ts` only sets `document.title`. Routes are at `src/client/App.tsx:604-608`, and `usePageTitle` calls are at `App.tsx:139, 414, 487, 517, 551`. No fix needed.

2. **(a) The 404 page also needs `noindex`.** `MarketingNotFound` (`App.tsx:551`, route `*` at `App.tsx:625`) would otherwise point its canonical at a URL that does not exist. Fix: `usePageMeta` on the 404 sets `robots=noindex` and removes the canonical link (or skips setting it). Add `/nope` to the canonical assertion in `public.spec.ts`.

3. **(a) Thin `usePageTitle` and the path.** The plan keeps `usePageTitle(title)` with no path, so the path has to come from `useLocation()` inside the hook. Fix: build `usePageMeta` on `useLocation().pathname` so no app page needs an edit, and make the cleanup restore the static `index.html` values. The plan's cleanup only resets the title. Without the restore, a stale canonical can stay on the page after navigation.

4. **(b) Minor path drift.** The footer attribution comment is at `src/client/marketing/Navigation.tsx:121`, not `:122-123`. `Faq` is at `App.tsx:355`, `pricingFaq` at `:314` and the render at `:447`. These are correct. `src/client/marketing/` has no `PricingFaq.tsx`, so it is a new file and has no conflict.

5. **(k) Migration 0017 is not needed.** The table `rate_limits(key TEXT PRIMARY KEY, window_started_at, count, expires_at)` (`src/db/schema.ts:405-414`) is upserted by `consumeRateLimit` (`src/server/rate-limit.ts:5-33`). No code ever deletes from it: `git grep rate_limits -- src` finds only the schema. A heartbeat can be one upsert there:
   `INSERT INTO rate_limits(key,window_started_at,count,expires_at) VALUES('system:cron-heartbeat',?,1,?) ON CONFLICT(key) DO UPDATE SET window_started_at=excluded.window_started_at`, and `/api/status` reads that row by primary key.
   This drops a migration, its snapshot and journal entry, the `check-v2.ts` edit and the 0017/0018 ordering between A1 and B1. B1 then takes `0017`.
   Fix: use the `rate_limits` row with a `shortcut:` comment ("heartbeat reuses rate_limits; move to its own table if more system rows appear"). Keep the `system_heartbeats` table only if the owner wants a clean schema over fewer moving parts. `product_events` is not an option, because `user_id` is `NOT NULL` with a foreign key to `users` (`schema.ts:389-391`).

6. **(k) The heartbeat as the first line of `scheduled()` hides crashes.** `scheduled()` (`src/server/index.ts:218-244`) has no try/catch around `processDueScans`, `processGeoCollectors` or `processGeoAnalysis`. A heartbeat written first still reads "ok" when every tick crashes right after it. If D1 is down, the heartbeat write throws and the tick stops before any work.
   Fix: write the heartbeat after `processGeoAnalysis` (or at the end), with `.catch(() => undefined)` like the lines at `index.ts:238` and `:243`.

7. **(k) "monitoring: ok" would be false in production today.** `wrangler.production.jsonc` sets `"GEO_SCANS_ENABLED": "false"` and `"GEO_ANALYSIS_ENABLED": "false"`. The cron runs, but no monitoring checks run. A fresh heartbeat proves only that the scheduler runs.
   Fix: name the row "Scheduled jobs" (ok/delayed). Add a separate "Monitoring checks" row that says "paused" when `GEO_SCANS_ENABLED !== 'true'`. Read the flag only, and show no flag names in the response. The footer text "All systems online" (`Navigation.tsx:157`) should also not claim more than `/api/status` reports. Either keep the text and link it to `/status`, or make the footer read the status. Linking it is fine as long as the status page shows the paused row.

8. **(k) `Cache-Control: public, max-age=60` does not cut D1 reads.** A Worker runs on every request to its route. The response header only lets browsers and other downstream caches keep it. The plan's "one small D1 read per minute at most per edge (cached)" is wrong.
   Fix: in the handler, use `caches.default.match` / `put` with a fixed synthetic key (for example `https://cite-scout.com/__status-cache`) and a 60 s `Cache-Control`. This is safe because the body is the same for everyone, takes no cookies and has no user data. Never vary the key on request headers. A PK read on `rate_limits` is cheap, so this protects against abuse more than it saves cost.

9. **(k) `/api/status` safety.** The route is unauthenticated, which is correct for a public page. Rules for the worker:
   - Return only fixed words (`ok` / `down` / `delayed` / `paused`) and one ISO time.
   - Never return error messages, binding names or row counts.
   - On a D1 error, catch it and return `database: down` with HTTP 200 (or 503), not the default `onError`.
   - Extend the existing leak test (`tests/e2e/public.spec.ts:572-579`, "health endpoint stays clean and public") to also cover `/api/status`.

   PII risk: none, if the query is `SELECT window_started_at FROM rate_limits WHERE key='system:cron-heartbeat'`.

10. **(h) Changelog.** There is no premise to check: no changelog exists. Drafting entries from PR titles #27-#43 is fine. Entries must not name unreleased features: production has `GEO_SCANS_ENABLED=false` and billing closed (finding 18), so "you can now buy plans" would be false. Owner question 5 already covers this.

### Wave A, lane A2 (j, l, m)

11. **A2 needs no edit to `src/server/index.ts`.** `operatorRoutes` is already mounted at `app.route('/api/operator', operatorRoutes)` (`index.ts:188`). Its `use('*')` guard (`src/server/routes/operator.ts:16-40`) covers any new route in that file. `geo-store.ts` and `onboarding.ts` are not imported in a way that needs a change in `index.ts`. Confirmed: no file is shared between A1 and A2.

12. **(j) Auth is sound.** The guard hashes both values with SHA-256 and compares them in constant time. It returns 401 when `OPERATOR_SECRET` is unset. `config.ts:92-94` requires 32 or more characters in production. Keep the route `GET`, read-only, and inside `operator.ts` so it inherits the guard.

13. **(j) No PII in the response, and the cohort is filtered.** Return counts, rates and medians only. Never return `users.email`, `users.name`, ids or a per-user list. Then the script cannot leak PII even if its output is shared. Filters:
    - `subscriptions` holds sandbox rows too (`test_mode`, `schema.ts:189`; staging uses test mode, `wrangler.staging.jsonc:72`), and there is one row per user (`subscriptions_user_unique`, `schema.ts:197`). Step 3 must use `test_mode = 0`. The row's status is only the current one, so "paid at least once" means "has a non-test subscription row". Say that in the response field name, for example `subscribed`.
    - Exclude `GEO_INTERNAL_TEST_USER_ID` (`config.ts:29`) only when it is set.
    - Step 2: use the same "first completed analysis" rule as `src/server/v2/first-report-email.ts:28-36`, `geo_processing_attempts` with `kind='analysis' AND state='completed'`, joined through `projects.user_id`. Note that `project_id` becomes NULL when a project is deleted (`schema.ts:611`), so deleted projects drop out of step 2.
    - Clamp `days` with zod (1-365).

14. **(l) The premise is true.** `saveGeoSettings` (`src/server/v2/geo-store.ts:167-213`) throws `ENGINE_NOT_IN_PLAN` only when `plan &&` an engine is outside the plan (`:175-180`).

15. **(l) Trial and `/pricing?planId=` flows are safe.**
    - Trial: `OnboardingPage.tsx:457-468` calls `/geo/trial/start` and writes no settings.
    - `planId` flow: `PricingPlans.tsx:147` links to `/app/onboarding?planId=…`. `OnboardingPage.tsx:160-183` shows `pickedPlan` engines as `mode: 'locked'`, and the settings `PUT` happens only in the `!selectedPlan && data.canScan` branch (`OnboardingPage.tsx:469-491`). A user with no plan never writes engines from onboarding. Both flows are unaffected.

16. **(l) Weak evidence and a too-strict rule.** `tests/e2e/workspace-guide.spec.ts:4-45` stubs every `/api/v2/**` call through `GeoFixtureWorkspace`, so it proves nothing about the server rule. Only the planned integration test does. The rule "reject if engines differ from saved" also blocks a no-plan user from *removing* an engine. That can happen today: `userPlan` (`src/server/v2/read-model.ts:53-59`) returns null when the subscription's brand or test mode does not match the current config (`billing-plans.ts:56-65`), so such a user can hold more engines than the defaults.
    Fix: when `!ownerTest && !plan`, reject only if `input.engines` holds an engine that is in neither the saved engines nor `defaultGeoEngines(publicPlans[0].engines)`. Compare as sets, because the server stores sorted JSON (`geo-store.ts:207`) and the defaults come from `readGeoSettings` (`:145-147`). Test with three cases: add an engine (4xx), save location only (200), remove an engine (200).

17. **(m) The cache key is safe across users, with two corrections.**
    - The `regeneratePrompt` lookup (`src/server/v2/onboarding.ts:443-455`) is scoped `WHERE user_id=? AND state='succeeded'`. Rows of deleted users have `user_id` set to NULL (`schema.ts:419`, `onDelete: 'set null'`), so they never match. The `LIKE` patterns end in `:` after the escaped domain, so `a.com` cannot match `a.com.evil`. Keep `user_id` in the key. Never share a profile across users by domain.
    - Correction 1: the regenerate query matches both normal **and** `review:` rows (`:452-453`). The plan says "same review flag", so (m) must bind only the pattern that matches `input.review`. Do not copy the query as it is.
    - Correction 2: there is no "not expired" field. `onboarding_suggestions` has `created_at` and `completed_at` but no expiry (`schema.ts:416-433`). Fix: add an age cap, for example `completed_at > now - 24h`, so a site edited later is read again.
    - Keep `markDispatch` (`onboarding.ts:371`) before the market calls when the site read is skipped, so `failRun` still records `started`. Set `inputTokens` and `outputTokens` to start at 0 instead of `understood.*`, and take `model` from the reused row.
    - Reservation: `reserveRun` gets `CALL_RESERVE * markets.length` (`:357-365` today reserves `1 + markets.length`). There is also a `sourceKey` cache check at `:351-352` that runs before the lookup and stays as it is.

### Owner question 4 (Overview card copy)

18. **Sales are paused on master's production config, so "New subscriptions are paused" is true.**
    - `BILLING_PLANS_ENABLED` defaults to `'false'` (`src/server/config.ts:55`), and `wrangler.production.jsonc` does not set it. Only `wrangler.staging.jsonc:71` sets it to `"true"`.
    - `DODO_PAYMENTS_PRODUCTS` defaults to `''` (`config.ts:61`) and is also not set in production.
    - `/api/billing/status` (`src/server/routes/billing.ts:36-39`) then returns `plansEnabled: false` and every `checkoutOptions[].available: false`. That makes `salesClosed` true (`GeoWorkspace.tsx:805-809`).
    - The pricing FAQ already says "New plan sales remain closed until release checks are complete." (`App.tsx:317`).

    Not checked: a variable set only in the Cloudflare dashboard. I did not read the live config.

    Problem: the proposed text adds "to get early access". Nothing in the app offers early access to a no-plan user. `pilot_enrollments` exists but is enabled by hand. Suggested default text, which promises nothing:
    > "Your project is saved. New subscriptions are paused for now. Questions? Email support@cite-scout.com."

    Better: show the server's own message. `billing.ts:62-64` already returns `availabilityMessage` ("Billing is not available yet. Contact support@cite-scout.com for help."), so the card and the server cannot disagree. The B2 worker can render `billing.data.availabilityMessage ?? <the default above>`.

### Waves B and C (sanity check)

19. **The wave B file split holds.** B1 owns `Workspace.tsx` (`V2Settings` at `:1449`; "No competitors added" at `:1627` stays with B1, as the plan says). B2 owns `GeoWorkspace.tsx`. Spot-checked lines are correct: `:209` `Empty`, `:789`, `:1956`, `:2011`, `:3145`, `:5007`, `GeoBilling` at `:5015`, the demo links at `:949-972`, and `workspace-guide.spec.ts:66`.
    - Small error: the plan says "fixture mode already blocks the portal (`GeoWorkspace.tsx:5028`)", but line 5028 is the `checkoutAvailable` calculation. The B2 worker should find the real guard.
    - The new routes in `billing.ts` need no edit to `index.ts` (already mounted at `index.ts:183`). Only B1 touches `index.ts` in wave B (unsubscribe mount and cron lines), so it has one owner.

20. **B1 migration number.** If finding 5 is taken, B1 uses `0017_email_preferences`. If wave B starts before A1 merges, the plan's own rule (check `origin/master` first) still applies.

21. **B1 (e) unsubscribe GET page.** Rendering HTML from a Worker route means `secureHeaders` CSP applies (`index.ts:42-60`). An inline `<form>` POST to `'self'` is allowed. Inline script is not. The page must work without JS.

22. **Wave C stays alone.** It wraps the default export (`index.ts:246-249`) and edits CSP `connectSrc` (`index.ts:51-56`). No other lane may touch those lines. This matches the plan.

## Recommended file ownership, wave A

| File | A1 | A2 |
|---|---|---|
| `src/server/index.ts` (`/api/status`, heartbeat in `scheduled()`) | owner | none |
| `src/server/routes/status.ts` (new, optional: keeps the route out of `index.ts` except one mount line) | owner | - |
| `index.html`, `public/sitemap.xml`, `public/robots.txt` | owner | - |
| `src/client/use-page-title.ts` | owner | - |
| `src/client/App.tsx` (FAQ move, `/changelog` and `/status` routes, 404 meta) | owner | - |
| `src/client/marketing/*` (`Navigation.tsx`, `marketing.css`, new `PricingFaq.tsx`, `Changelog.tsx`, `Status.tsx`) | owner | - |
| `src/shared/changelog.ts` (new) | owner | - |
| `tests/e2e/public.spec.ts` | owner | - |
| `tests/integration/health.test.ts` (or new `status.test.ts`) | owner | - |
| `migrations/*`, `src/db/schema.ts`, `tests/integration/check-v2.ts` | none if finding 5 is taken; else owner | none |
| `src/server/routes/operator.ts` | - | owner |
| `scripts/funnel.ts` (new) | - | owner |
| `src/server/v2/geo-store.ts` | - | owner |
| `src/server/v2/onboarding.ts` | - | owner |
| `tests/integration/funnel.test.ts` (new), `plan-limits.test.ts`, `onboarding.test.ts` | - | owner |
| `src/server/rate-limit.ts`, `src/server/config.ts`, `wrangler*.jsonc`, `package.json` | nobody | nobody |

There are no hand-offs inside wave A. The only link between waves is B1's migration number (finding 20).

Not checked: live production vars in the Cloudflare dashboard, real bundle sizes, CI on master 5845537, and whether Workers Cache API behavior matches on `workers.dev` and the custom domain.
