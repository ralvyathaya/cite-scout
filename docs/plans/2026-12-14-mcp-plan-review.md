# Review of the MCP feature plan

Reviewer: independent worker. Date: 2026-12-14. REPORT ONLY. No code, commits, builds or tests.

Reviewed: `docs/plans/2026-12-14-mcp-feature-plan.md`.
Code read: `origin/codex/onboarding-final` (via `git show`), plus the working folder for the Dodo files. Line numbers below are from the `origin/codex/onboarding-final` copy unless noted.

## 0. Short verdict

The plan is good on product shape and security thinking. It is **not ready for an overnight AI build**. Four reasons:

1. It has three wrong or stale claims about the code (SSRF, free trial, billing).
2. "Scan" is not one function. There are three scan paths and the plan picks none.
3. Task A2 (OAuth) and A4 (refactor) are too big and touch the riskiest files.
4. Several tasks need real keys, owner choices, or flags that are off.

A smaller v1 (section 4) can ship safely using personal access tokens first.

---

## 1. Wrong premises and claims the code contradicts

| # | Plan says | Code says | Where |
|---|---|---|---|
| 1 | Section 2.1/2.2/6: "SSRF status of `page-check.ts` unknown; a grep found nothing." Task B5 is "SSRF hardening". | **SSRF protection already exists.** `checkOwnedPage` calls `readPublicPage` in `src/integrations/public-page.ts`. It enforces: https only, no user/pass, port 443 only, host must belong to the given domain (`belongsToDomain`), no raw IPs, no `.local/.localhost/.internal/.test`, DNS lookup then every address must be public (`isPublicAddress`, blocklist of private, loopback, link-local, CGNAT, multicast), `redirect: 'manual'`, max 3 hops with every hop re-checked, 10 s timeout, 128 KB body cap. | `public-page.ts` lines 6-30 (blocklist), 52-143 (fetch loop); `page-check.ts` line 14 |
| 1b | (same) | Small real gaps left: (a) DNS is resolved by us, then `fetch` resolves again (a rebinding gap; on Workers the platform itself refuses private ranges, so low risk); (b) `isPublicAddress` accepts IPv6 only if it starts with `2xxx:` or `3xxx:`, which is strict, fine; (c) `GEO_PAGE_CHECKS_ENABLED` is `"false"` in `wrangler.jsonc` (line 56), so `verify_fix` is dead until that flag is on. | `public-page.ts` 26-30; `wrangler.jsonc` 56 |
| 2 | Section 5.2: free snapshot "uses the existing trial scan fields `trialScanReservedAt/CompletedAt` on `projects`". | Those fields belong to the **old v1 scan path** (`src/server/scans.ts` lines 66, 95, 136; `dashboard.ts` 256, 275). The newer paths use other trials: (a) v2 `startScan` with `mode: 'baseline'` and the `pilot_enrollments` table (`v2/scans.ts` 133-158, 175-177); (b) the **geo trial**: 6 checks, 7 days, engine `chatgpt_search`, gated by `GEO_TRIAL_ENABLED` plus about 15 other conditions (`shared/geo-trial.ts` lines 3-5; `v2/geo-trial-policy.ts` 7-30). The plan never mentions the geo trial or `pilot_enrollments`. | listed |
| 3 | Section 3.2 `citescout_start_scan`: one tool, "uses 1 check", call `startScan`. | There are **three** start paths and they do different things: (1) legacy `src/server/scans.ts`; (2) `v2/scans.ts` `startScan(env,userId,'baseline'|'today')`, with intent key `trial:<user>:baseline` or `paid:<project>:<date>` (line 135), so a paid user can start **one run per day** by this path; (3) geo `startGeoRun` through `POST /api/v2/geo/runs` (`geo-routes.ts` 214-245), which also checks provider capability and then runs `processGeoCollectors` in `waitUntil`. The route `POST /scans` in mode `today` returns `GEO_RUN_REQUIRED` 409 when a project has `geo_settings` (`routes.ts` 786-803). So for real paid users the MCP tool must use path 3, not `startScan`. The plan names `startScan` as the function to call. | `routes.ts` 781-811; `geo-routes.ts` 214-245 |
| 4 | Section 2.1: billing is Dodo (`dodo-billing.ts`, `subscriptions` table), "MCP only reads entitlement (`paidAccess`, `userPlan`)". | On `origin/codex/onboarding-final` entitlement is **Lemon Squeezy**: `scan-policy.ts` builds SQL on `lemon_squeezy_store_id / product_id / variant_id` (lines 7-36) and `subscriptions.lemonSqueezySubscriptionId` is in the schema (line 173). Dodo exists only as **uncommitted/untracked files** in the working folder (`migrations/0012_dodo_billing.sql`, `src/server/dodo-billing.ts`, `src/integrations/dodo/`). `paidAccess`/`userPlan` are in `v2/read-model.ts` 43-61 and will change when the Dodo port lands. Any MCP code reading entitlement will break or need a rewrite after that merge. | `scan-policy.ts`; `schema.ts` 166-195 |
| 5 | Section 2.1: "`src/server/v2/routes.ts` reads user with `getSession`... MCP needs bearer path." Section 7: "tools call the same functions as the v2 routes (`projectPayload`, `startScan`, `readRun`, `readGeoActions`, `readGeoSources`, `queueGeoPageCheck`, `geoAllowance`, `paidAccess`)". | Mostly true, but two names need checking: `readGeoActions` and `readGeoSources` were not found by name in the files I listed (actions live in `v2/actions.ts`, sources in `geo-routes.ts`/`analysis.ts`); the worker must grep before use. And the logic that matters is **inline in route handlers**, not functions: project create is `routes.ts` 211-372 (160 lines), patch 372-461, prompt create 500-561 with paid and limit checks inline, the `/scans` guard 786-803, and the geo-run capability check `geo-routes.ts` 221-237. Plan task A4 says "M" for extracting these. It is bigger (see section 3). | listed |
| 6 | Section 4.1 / A1: "Better Auth MCP/OAuth plugin could not be verified." | It exists. Docs (https://better-auth.com/docs/plugins/mcp, read 2026-12-14) say: install `@better-auth/mcp`, `@better-auth/cimd`, `@modelcontextprotocol/server` (MCP TypeScript SDK **v2**), add the `jwt` plugin (required; disable its `/token` route and header), pass `loginPage`, `consentPage`, `resource`. It is built on a separate OAuth 2.1 Provider plugin. It targets MCP profile `2026-07-28` and says DCR is not enabled implicitly (use CIMD). Not shown: whether it runs on D1/Workers. So: **addable, new packages, unproven on this stack.** | web docs; `auth.ts` lines 10-60 |
| 6b | Same section: version assumed. | The repo's `package.json` pins `better-auth 1.7.23`, but the installed `node_modules/better-auth` in the working folder is **1.7.5** and has no mcp/oidc plugin. A worker who checks `node_modules` will conclude "not available". The install is stale; run an install in the worktree first. | `package.json`; `node_modules/better-auth/package.json` |
| 7 | Section 1.3 and 7: transport library is `createMcpHandler` from the Cloudflare Agents SDK; spec version 2025-11-25. | The Better Auth plugin docs target the **official MCP SDK v2** and spec profile **2026-07-28**. Two different SDKs and two spec versions. The plan must pick one. Using the Agents SDK for transport plus Better Auth for tokens is possible but means the worker writes the token check glue itself. | web docs vs plan 1.3, 7 |
| 8 | Section 7: "Add `/mcp`... to `run_worker_first`." | True and needed: `run_worker_first` is `["/api/*"]` only (`wrangler.jsonc` line 9). Also note Better Auth itself is mounted under `/api/auth/*`, so its OAuth endpoints would live under `/api/auth/oauth2/*`; the plan's `/oauth/*` and `/.well-known/oauth-*` paths do **not** match unless custom-routed. `/.well-known/*` must be served by the Worker, and the SPA fallback will swallow it otherwise. | `wrangler.jsonc` 9 |
| 9 | Section 5.2 table: Starter/Growth/Pro numbers. | Correct (`shared/plans.ts` 26-54: 5/15/30 prompts, 15/45/90 daily checks). But the plan says the free tier gets "about 1 check per prompt per engine"; the real geo trial is **6 checks, one engine** (`geo-trial.ts`). Also `marketLimits` (starter 1, growth 2, pro 5, `plans.ts` 65) limit markets per plan; the plan's `set_brand markets[]` and `by market` tools must enforce this. Plan never mentions it. | `plans.ts` 65 |
| 10 | Section 0 fact 1: one project per user. | Confirmed: `uniqueIndex('projects_user_id_unique').on(table.userId)` at `schema.ts` line 98. Also `subscriptions_user_unique` (line 195) means one subscription per user. Multi-brand also hits `geo_settings`, `pilot_enrollments` and the geo trial, which are keyed by user. It is bigger than "a migration". | `schema.ts` 98, 195 |
| 11 | Section 2.1: "`geoAllowance`... spend protection per project and globally." | Real, and it is a read function (`geo-store.ts` line 336). But in the checked-in config **every cap is `0` and every geo flag is `false`** (`wrangler.jsonc` 38-59: `GEO_SCANS_ENABLED`, `GEO_PAGE_CHECKS_ENABLED`, `GEO_GLOBAL_DAILY_CALL_CAP "0"` ...). With caps 0 an MCP scan cannot run at all. The plan notes this (Q4), but then tasks D2/e2e assume "fixture mode". Fixture mode exists for onboarding (`onboarding-fixture.ts`); the plan has not checked it covers geo runs. | `wrangler.jsonc` |
| 12 | Section 8.1 table: new migration. "Next migration number is after 0013 (PR #24)." | In the working folder `0012_dodo_billing.sql` is untracked and not on any branch. PR #24's `0013` was based on a tree without Dodo's `0012`. Two different lineages already. MCP tables should take a number only at merge time, and the plan's "coordinate at merge" is not workable for parallel AI workers. | `ls migrations` |

---

## 2. Flaws, missing pieces, security and cost holes

### 2.1 Cost and abuse

1. **Free snapshot is an open money tap.** A free account can use the geo trial (6 checks via DataForSEO plus Workers AI). Any email can sign up, so MCP makes it easy for scripts to farm trials. The plan's per-domain hash defence is only a "proposal". The geo trial already has `GEO_TRIAL_KEY`, an HMAC identity key and `account_key`/`domain_key` unique columns (`schema.ts` 677-680, `geo-trial.ts` `identityKey`). **Reuse that. Do not build a second free-trial system.** The plan should say so.
2. **Dry-run guard is bypassable by design flaw.** "start_scan without a fresh dry_run estimate for the same scope within 10 minutes returns the estimate" needs a place to store estimates (a new table or KV). Not in the task list. Simplest safe rule: `start_scan` always needs a `confirm_token` returned by the dry run, signed by the server, valid 10 min, single-use.
3. **Daily intent key helps but not enough.** Path 2 allows one run per project per day (`paid:<project>:<date>`), which is a good natural cap. The geo path uses `requestId` (uuid) per run and `geoAllowance` counts. The MCP tool must pass a **server-made** `requestId` derived from `(token, scope, date)`, not an agent-chosen one, or an agent can create unlimited runs until the allowance stops it.
4. **`suggest_prompts` is listed as "C if AI-generated"** but onboarding suggestions have their own caps (`ONBOARDING_SUGGESTIONS_DAILY_CAP`, `..._TOTAL_BUDGET_USD`) and a `onboardingGuard` and rate limit `setup:<user>` (6/60 s, `routes.ts` 161). The plan says "reuse caps" but not which function; this logic is inline in `routes.ts` 181-205. Needs extraction.
5. **Scan pack / `check_credits` (C2) changes who decides whether a scan may run.** Today allowance is counted from `provider_call_reservations` and plan limits in SQL (`scan-policy.ts planLimitSql`). Adding credits means editing the money path in several SQL fragments. High risk, needs the owner. Not for overnight.
6. **Rate limit numbers conflict with existing ones.** `geoRoutes` already limits 120 reads / 30 writes per minute per user (`geo-routes.ts` 128-135). MCP should share the user's bucket, or an agent can double the allowed rate by using both doors.
7. **Poll cost.** `get_scan` polls hit D1 every few seconds per agent. 60 reads/min per token is fine, but the audit write in B1 is a D1 write per call. Write audit rows only for non-read tools, or sample reads.
8. **Cron is every 5 minutes** (`wrangler.jsonc` 22), but both start routes call `waitUntil(processGeoCollectors(env,1))` / `processDueScans(env,1)` right after starting (`routes.ts` 805, `geo-routes.ts` 239). So the first collector pass runs at once; the plan's R3 claim "waits for cron" is partly wrong. The MCP tool must also call `waitUntil` the same way, or scans will feel slow. The plan does not say this.

### 2.2 Auth and security

1. **No existing bearer path.** `v2Routes.use('*')` and `geoRoutes.use('*')` need a cookie session (`routes.ts` 130-136). MCP tools will call functions directly, so no change there; but any function that reads `c.get('userId')` through Hono context cannot be reused. Another reason for A4.
2. **Cookie CSRF is not the issue; token audience is.** If Better Auth JWT plugin signs both session JWTs and access tokens with the same key, a resource server checking only issuer and audience could accept a session JWT. The Better Auth docs warn about this. The plan's "audience check on every call" must also check **token type and `resource`**. Add a test.
3. **Consent screen needs a new client page and sign-in handoff.** `AuthShell.tsx` and login use Turnstile (`routes/login.ts`). The plan assumes the consent page can reuse login; it needs a return-to parameter that survives the magic-link email round trip (magic link opens in maybe another browser). Unproven.
4. **Prompt injection list is good, but `get_fix` `repo_hints` and fix content from "brand facts"**: brand name, competitor names and domain come from the user (or from AI onboarding that read a website). Competitor names read from AI answers are third-party text. Generated `llms.txt` and JSON-LD must escape and length-limit these. The plan has tests for it (D1); it should be a hard rule in B4, not only a test.
5. **`verify_fix` ownership.** `readPublicPage` requires the URL to belong to the given domain, so an agent can only check pages on the brand's own `canonicalDomain`. But the brand domain is whatever the user typed. A user can set the brand domain to someone else's site and use CiteScout as a page fetcher (10 s, 128 KB, HTML only, returns an excerpt up to 8000 characters). It is low harm (public pages), but it is a free scraper. Cap by rate and by `GEO_PAGE_CHECKS_ENABLED`. Q6's "ownership proof" default would fix it.
6. **`mcp_audit` and tokens must be in `account-deletion.ts`** (plan says so) and in the account export if one exists. `account-deletion.ts` is also a file the Dodo port has modified (shows ` M` in the working folder). Collision.
7. **Origin check.** Fine as planned. Add: reject `Host` mismatch too, and answer CORS preflight with no credentials.

### 2.3 Product and content

1. **B4 (fix generators) is the product, and it is the least specified.** `geo_actions` rows have `deliverable`/`checklist` text, not file content (plan says so). A "template" generator for `llms.txt` and JSON-LD is OK, but the plan gives no list of which `geo_actions` kinds map to which template. Without that an AI worker will invent it. The owner should approve the first 3 fix types (llms.txt, Organization JSON-LD, FAQ JSON-LD) before the build.
2. **`citescout_get_visibility by prompt/market/engine`, `get_progress`, `list_competitors`** each need a read function that may not exist as such (`v2/measurement.ts`, `read-model.ts`). The plan counts these as "M" in one task (B2: 10 tools). Realistically each is a small mapping but needs reading the data shape first. Expect B2 to be 2 sessions.
3. **Plan promises a lot of tools for v1 (17).** More tools means more tokens in every agent context and more test surface. A tight v1 of about 9 tools is better (section 4).
4. **"Check" unit mismatch.** Plan counts "1 check" per scan; in code a run is one check per prompt per engine (`dailyChecks` is provider calls, with `geoAllowance` counting reservations). `estimated_checks` in the dry run must come from the same function `startGeoRun` uses, not new math.
5. **Free tier gives "top 3 fix titles".** Check that `geo_actions` exist after a trial run at all; they depend on `GEO_ANALYSIS_ENABLED` (`false` in config).

---

## 3. Task order, ownership and what cannot be built overnight

### 3.1 Same-file collisions

| File | Tasks that edit it | Also edited by others |
|---|---|---|
| `src/server/index.ts` | B1 (mount `/mcp`), A2 (mount well-known/oauth) | Dodo port (modified in working folder), PR #24 |
| `wrangler.jsonc` | B1 (flags, `run_worker_first`), A2 | Dodo port, any cost work |
| `src/server/config.ts` | B1 (`MCP_ENABLED`), others | Dodo port (` M` in working folder) |
| `src/server/auth.ts` | A2 (plugins) | Dodo port likely not, but `schema.ts` is |
| `src/db/schema.ts` | A2, A3 (token tables), B1 (`mcp_audit`), C2 (`check_credits`) | Dodo port (` M`), PR #24 |
| `migrations/` + `meta/_journal.json` | A2, A3, B1, C2 each want a new migration | Dodo `0012`, PR #24 `0013` |
| `src/server/v2/routes.ts` and `geo-routes.ts` | A4 (extraction) | PR #24 and any onboarding work |
| `src/server/account-deletion.ts` | A2/A3 | Dodo port |

Fix: **one worker owns all schema and migration work for MCP in one migration file** (tokens, clients, audit) and does it first. All other workers only add new files under `src/server/mcp/`. One extra "wiring" task at the end owns `index.ts`, `wrangler.jsonc`, `config.ts`.

### 3.2 Hidden dependencies

- A4 (extract functions) must finish **before** B2/B3/B5 can call anything. The plan lists B2/B3 as after "B1, A4" but its wave plan starts B1 before A4 is done, and A4 touches the biggest and busiest files (`routes.ts`, `geo-routes.ts`) that PR #24 also changed. A4 should wait for PR #24 to merge, or it will conflict.
- C1 (plan gating) depends on the **Dodo port merge** because entitlement SQL changes from Lemon Squeezy to Dodo. The plan only blocks C2 on Dodo; C1 and every tool that calls `paidAccess` are blocked too.
- B3 `set_brand`/`set_prompts` depend on **PR #24** (markets, `project_markets`, `resolveMarkets`, `marketLimit`). Without it `markets[]` has no backend.
- Anything needing a scan result needs `GEO_SCANS_ENABLED`, caps, provider keys: all owner/ops.

### 3.3 Too big for one 60-90 minute session

| Task | Why | Split into |
|---|---|---|
| A2 OAuth server + consent page + metadata + tokens ("L", 3-6 days) | New packages, JWT plugin, Better Auth schema, drizzle schema, migration, client consent page, well-known routes, path routing | A2a: server config + schema + migration. A2b: consent page + route wiring. A2c: tests. Still needs the spike result first. Not safe unattended. |
| A4 refactor of inline routes ("M") | `routes.ts` project create alone is 160 lines with idempotency, markets, onboarding. Behaviour-preserving refactor needs the full test suite. | One function per session: (i) project read/status, (ii) scan start + estimate, (iii) prompt set. Do only what v1 tools need. |
| B2 ten read tools | Ten data shapes | Two sessions, 5 tools each |
| B4 fix generators ("L") | Templates, golden files, diffs, injection hardening | B4a: llms.txt + Organization JSON-LD. B4b: FAQ + copy suggestions. B4c: `get_fix` tool and diffs |
| D1 + D2 tests | Each depends on all tools | Write tests inside each tool task; D2 only the end-to-end script |

### 3.4 Not buildable overnight without the owner or real credentials

| Item | Needs |
|---|---|
| A0 / Q1-Q7 answers | Owner |
| Real e2e through Codex, Claude Code, Cursor, Antigravity | A person at a keyboard (browser sign-in, real clients). AI workers can only build a local script with a generic client. |
| Turning on `GEO_SCANS_ENABLED` and provider caps | Owner, real provider keys, spend approval |
| Real cost per check for pack pricing | Production data (`geo_provider_requests`) |
| C2 scan pack in Dodo | Dodo dashboard product + webhook secret, and the Dodo port merged |
| Anthropic directory / registry listings (E3) | Owner accounts |
| Public URL (Q3), MCP flag in production, DNS | Owner |
| Staging deploy and Cloudflare changes | Owner/ops (and `wrangler` login) |
| A1 spike result "go/no-go" | Can be done by a worker, but a human should read the result before A2 starts. |

---

## 4. Concrete MVP cut (safe, working, demoable, paid)

Goal: a user adds the URL to a coding tool with a **personal access token (PAT)**, reads their brand's AI visibility and top fixes, applies two fix types, verifies, and sees status. Paid only (no free-tier work, no scan pack, no OAuth in v1).

**What v1 does not include:** OAuth, consent page, DCR/CIMD, scan pack, `set_brand`, multi-brand, free snapshot, `suggest_prompts`, `start_scan` that spends money (see option below), Cursor deep link, directory listings.

Why PAT first: a PAT needs one table, one settings page and a hash check. No new packages, no Better Auth plugin risk, works in every client that supports a `Authorization: Bearer` header (Claude Code, Codex via bearer env var, Cursor `headers`, Antigravity). OAuth then becomes a drop-in second way to get a user id.

**Scans in v1:** do **not** start paid provider scans from MCP. Read the results of scans the user already runs from the dashboard and the daily cron (`createDailyGeoRuns`). `start_scan` (v1.1) comes after owner decisions on caps. This removes the biggest cost risk and path-confusion.

### Tools (9)

`citescout_whoami`, `citescout_get_brand_status`, `citescout_get_visibility`, `citescout_list_competitors`, `citescout_list_citations`, `citescout_list_fixes`, `citescout_get_fix` (llms.txt and Organization JSON-LD only), `citescout_verify_fix`, `citescout_get_progress`. All read-only except `verify_fix` (a rate-limited page check). No tool takes a user id. No tool returns raw scraped text (leave `get_evidence` out of v1).

### Waves (max 2 workers in parallel, each task 60-90 min)

**Prerequisite (owner/ops, not a worker):** PR #24 merged; Dodo port merged (or decide v1 reads entitlement through a single function `mcpEntitlement(env,userId)` that wraps `paidAccess`/`userPlan` so the Dodo change is one edit); run `npm install` so `node_modules` matches `package.json`.

**Wave 1 (2 workers, disjoint files)**

| Worker | Task | Owns (only these) | Done when |
|---|---|---|---|
| W1 | **Token store + PAT** (migration, schema, hashed token, create/list/revoke API, "Connected AI tools" settings card) | `migrations/00NN_mcp_tokens.sql` + `meta` journal (one migration for tokens + audit), `src/db/schema.ts` (append only), `src/server/mcp/tokens.ts`, `src/server/routes/mcp-tokens.ts`, `src/client/pages/settings/AiTools.tsx`, tests | Token created, shown once, stored as SHA-256, revoked token rejected, account deletion removes tokens (edit `account-deletion.ts` here, and only here) |
| W2 | **Read adapters**: pure functions `(env,userId)` returning status, visibility, competitors, citations, fixes, progress, extracted from route code **without changing routes** (copy the query, add a test, leave a TODO to point the route at it later) | `src/server/mcp/read/*.ts`, tests | Each function has a test using the existing integration test harness; none imports Hono context |

Rule for W2: copy, do not refactor. This avoids A4 and avoids conflicts with PR #24 files.

**Wave 2 (2 workers)**

| Worker | Task | Owns | Depends on |
|---|---|---|---|
| W3 | **MCP handler + tool registration** (Streamable HTTP, JSON responses, Origin check, bearer check via W1, rate limit via `consumeRateLimit` sharing the `geo:<user>:read` bucket, audit writes for non-read tools, zod schemas, annotations, `instructions` text, 9 tools wired to W2) | `src/server/mcp/handler.ts`, `src/server/mcp/tools/*.ts`, `src/server/mcp/instructions.ts`, tests with an MCP client lib | W1, W2 |
| W4 | **Fix generators**: `llms.txt` and Organization JSON-LD from brand facts, escaping and length limits, golden files, a test that the JSON-LD parses and that hostile brand/competitor strings cannot break out | `src/server/mcp/fixes/*`, `src/shared/mcp-fixes.ts`, tests | none (pure functions); can start in wave 1 if a third slot exists |

**Wave 3 (1-2 workers)**

| Worker | Task | Owns |
|---|---|---|
| W5 | **Wiring and flags** (the only task that edits shared files): mount `/mcp` in `index.ts`, add `/mcp` to `run_worker_first`, add `MCP_ENABLED` (default `false`) to `config.ts` and `wrangler.jsonc`, return 404 when off | `src/server/index.ts`, `wrangler.jsonc`, `src/server/config.ts` |
| W6 | **Security and cost tests + docs**: cross-user id guessing, revoked/expired/wrong token, injection strings, rate-limit, flag off, `docs/mcp.md` with Claude Code / Codex / Cursor / Antigravity bearer snippets | `tests/mcp/*`, `docs/mcp.md` |

Then a **human step**: set `MCP_ENABLED`, deploy to staging, try with a real client, and turn on `GEO_PAGE_CHECKS_ENABLED` if `verify_fix` should work.

**Later (v1.1+, in this order):** `start_scan` through the geo path with a signed confirm token and server-made `requestId`; OAuth via `@better-auth/mcp` after a spike a human reads; free snapshot reusing the geo trial; `set_brand`/`set_prompts`; scan pack; multi-brand.

---

## 5. Owner questions Q1-Q7: is the default safe to adopt without the owner?

| Q | Plan default | Safe to adopt alone? | Why |
|---|---|---|---|
| Q1 Paid only or free snapshot | Free snapshot, 1 scan, fixes locked | **No** for the build. Safe to **defer**. | Free scans spend real provider money and invite farming. The real free path is the geo trial, which has its own 15-condition gate and key. In the MVP cut, ship paid-only; add the snapshot later by reusing the geo trial. |
| Q2 One brand or many | One brand now, tokens bound to a brand id | **Yes.** | Matches the schema (`projects_user_id_unique`). Just store `project_id` on the token. Multi-brand is a later migration. |
| Q3 Public URL | Path `/mcp` on the app domain | **Yes for building, no for announcing.** | A path is easy to change in code and tests, but the owner must confirm before any docs or listings publish it. Keep the base URL in one constant/config. |
| Q4 When scans go live | Small allow-list during beta | **No.** | Turns on real provider spend. The plan can only assume it is off. The MVP cut works without it for reads (but shows empty data until the owner turns scans on). |
| Q5 Pricing and 100-check pack at 15 USD | Accept shape, fill real cost | **No.** | The 15 USD figure is a placeholder (plan says 0.05 USD per check is a guess). MVP needs no price change: MCP rides on existing plans. Do not build the pack overnight. |
| Q6 Domain ownership proof | Required only before `verify_fix` and paid scans | **Mostly yes, with a change.** | Not requiring proof for reads is fine. For `verify_fix`, it is safer to ship it **rate-limited and restricted to the brand's domain** (already enforced by `readPublicPage`) than to build a proof system overnight. Proof of ownership is a separate feature. |
| Q7 Scan competitor domains | No, names only | **Yes.** | Safe and simple; matches current code where competitors are names and scans target the user's own project. |

Safe to adopt now without the owner: **Q2, Q7**, and Q3 for code only. Needs the owner: **Q1, Q4, Q5**. Q6: adopt the narrower default above.

---

## 6. Not checked in this review

- I did not run the app, tests or a build, and I did not read `src/server/v2/analysis.ts`, `actions.ts`, `measurement.ts` or `read-model.ts` in full. I did not confirm the exact names `readGeoActions` / `readGeoSources`.
- I did not confirm that `@better-auth/mcp` works on D1/Workers, or that its schema works with the drizzle adapter here.
- I read only the first part of the Better Auth MCP docs page (the page was truncated at 4 KB).
- I did not read the Dodo port code beyond its file list, so claim 4 rests on the file list and on `scan-policy.ts`.
- The working folder is on `codex/paper-dashboard-ui`, which differs from `origin/codex/onboarding-final`. Line numbers could drift once either branch moves.
