# CiteScout MCP feature plan

Date: 2026-12-14. Status: plan, now partly built (see "Decisions and build status" below). The original text below was written with no code, commits, builds, tests or provider calls. Sources were read on 2026-12-14.

Repo facts used: current folder is on branch `codex/paper-dashboard-ui` with uncommitted Dodo work. PR #24 (`codex/onboarding-final`) adds `migrations/0013_project_markets.sql`, `src/shared/markets.ts` and the onboarding pages. I read both without changing anything. Where this plan says "on PR #24", the file does not exist in the current folder yet.

---

## Decisions and build status (2026-12-14)

This section replaces the plan below wherever they disagree. The rest of the document is the original plan and was not rewritten.

### Adopted

The smaller v1 from `2026-12-14-mcp-plan-review.md` section 4 was built: paid users only, personal access tokens (PAT) instead of OAuth, read tools only, no scan that spends money.

### What shipped (branch `codex/mcp-v1`, draft PR to master)

- Token login: tokens start with `cs_pat_`, only the SHA-256 hash is stored, 90 day default expiry, 5 active tokens per user, create/list/revoke API and a "Connected AI tools" card in settings.
- 9 tools: `citescout_whoami`, `get_brand_status`, `get_visibility`, `list_competitors`, `list_citations`, `list_fixes`, `get_progress`, `get_fix` (llms.txt and Organization JSON-LD), `verify_fix` (checks one public page on the brand's own domain).
- Server: `/mcp`, stateless, JSON replies, Origin and Host checks, 60 calls per minute per token, shared 120 reads per minute per user, an audit table with no payloads, one place that decides entitlement (`src/server/mcp/entitlement.ts`).
- Flag `MCP_ENABLED`, default `false`. With the flag off, `/mcp` answers 404. Nothing is enabled in production.
- Security and cost tests in `tests/mcp/security/` and the user guide in `docs/mcp.md`.

### Deferred

- OAuth sign-in (Better Auth MCP plugin). Needs a spike on D1/Workers first.
- `start_scan` and any tool that spends provider money.
- Free snapshot (should reuse the existing geo trial, not a new trial system).
- Scan pack and credits.
- More than one brand per account.
- Directory and registry listings, Cursor install link.
- `set_brand`, `set_prompts`, `suggest_prompts`, FAQ JSON-LD fix.

### Owner decisions still open

| # | Decision | State |
|---|---|---|
| Q1 | Paid only or free snapshot | v1 is paid only. Free snapshot waits for your answer. |
| Q4 | When scans go live for customers | Not decided. Until then the tools show empty data. |
| Q5 | Pricing and scan pack | Not decided. v1 needs no price change. |
| Q6 | Domain ownership proof | Not built. `verify_fix` only reads the brand's own domain, 10 per hour. |
| URL | Public URL for MCP | Docs use `https://<your-citescout-domain>/mcp`. Not decided. |
| Staging | Deploy to staging and try a real client | Not done. |
| Flag | Set `MCP_ENABLED=true` anywhere | Not done. Also needs `GEO_PAGE_CHECKS_ENABLED` for `verify_fix`. |

Q2 (one brand) and Q7 (no competitor scans) were adopted as the plan proposed. Q3 is open only for the announced URL.

### Migration numbering

MCP uses `0015_mcp_tokens.sql`. The number 0014 is the Dodo billing migration on PR #25 (`0014_dodo_billing.sql`), which is not in this branch. Until #25 lands, this branch has a gap at 0014. Whichever branch merges second must re-chain: keep one file per number, fix `migrations/meta/_journal.json` and the snapshot `prevId`. Steps are in `2026-12-14-mcp-dodo-merge-notes.md`.

### Corrections to claims in this plan

1. SSRF: section 2.1/2.2 says `page-check.ts` may lack SSRF protection. It is already hardened. `readPublicPage` in `src/integrations/public-page.ts` allows https and port 443 only, no credentials, no raw IPs, host must be on the brand domain, DNS must resolve to public addresses only, redirects are manual (max 3) and checked on every hop, 10 s timeout, 128 KB cap. `verify_fix` uses it. Small gap left: DNS is resolved twice (low risk on Workers).
2. Scans: the plan treats "start a scan" as one function. There are three paths: the old `src/server/scans.ts`, v2 `startScan` (one paid run per project per day), and the geo run (`POST /api/v2/geo/runs`), which is the right path for paying users. A future `start_scan` must use the geo path with a server-made request id. v1 has no such tool.
3. Billing: the plan says billing is Dodo. On this branch billing is Lemon Squeezy. Dodo is only on PR #25. MCP reads entitlement through one function so the Dodo change is one edit.

Also corrected by the review and still true: the free trial is the geo trial (6 checks, one engine, gated by `GEO_TRIAL_ENABLED`), not the old trial fields on `projects`.

---

## 0. In one page

**Idea.** A person adds one URL to their AI coding tool (Codex, Claude Code, Cursor, Antigravity, others). They sign in once in the browser. Then they say "raise the AI visibility of brand X". The tool calls CiteScout, reads how the brand ranks in AI answers, and gets a list of concrete fixes. The coding tool edits the user's own repo (llms.txt, schema markup, page copy). CiteScout re-checks and shows the gain.

**Why it sells.** The buyer already sits inside a coding tool. We remove the dashboard step and the "now what?" step. CiteScout becomes the measuring tool for the fix, not only a report.

**How it is paid.** MCP is a new door into the same product. It uses the same plans (Starter 29 / Growth 79 / Pro 149 USD per month) and the same scan allowance. Reading data is cheap. Running scans costs provider money, so scans are the metered part. Pricing details are in section 5 and are a proposal.

**How it is built.** One new route in the existing Worker (`/mcp`), a stateless Streamable HTTP handler, OAuth 2.1 through Better Auth, tools that call the services the dashboard already uses. Scans stay async (start, then poll).

**Biggest facts you should know first.**
1. The repo allows one project per user (`projects_user_id_unique` in `src/db/schema.ts`). "Many brands" needs a schema change. See question Q2.
2. There is no API key table and no OAuth provider today. Auth is Better Auth with magic link (and optional Google) only, in `src/server/auth.ts`.
3. The part of the product that finds fixes (`geo_actions`, source opportunities, page checks) already exists in the repo, but `GEO_SCANS_ENABLED` and the provider caps in `wrangler.jsonc` are `false` or `0`. MCP can only be as good as what is switched on.

---

## 1. Why and for whom

### 1.1 Sales angle

- **Buyer.** Founders, solo marketers, SEO people and small agencies who already use an AI coding tool. They can act on a fix themselves in minutes.
- **Pain.** "I do not know if ChatGPT, Perplexity or Google AI mention my brand, and I do not know what to change."
- **Promise.** "Tell your coding tool the brand. Get the score, the gaps, and the fixes made in your repo."
- **Why late 2026 / early 2027.** Coding agents are now where site owners spend time. Each major client has a way to add a remote server by URL (section 1.3), so install is one line or one click. No competitor needs to be named to see the gap: a dashboard needs a visit, an MCP server meets the user where they work. (This is my judgement, not a measured market fact.)
- **Why it also helps the core product.** The fix loop (propose fix, apply, re-scan, show gain) is the proof that CiteScout works. That proof is what makes people keep paying.

### 1.2 What a 2-minute first run looks like

Same story in every client:

| Minute | What happens |
|---|---|
| 0:00 | User opens the docs page or the app "Connect your AI tool" card and copies one command or clicks one install link. |
| 0:20 | The client says "CiteScout needs sign-in". A browser tab opens on `citescout` consent page. |
| 0:40 | New user: types email, gets magic link (existing flow), clicks it, returns to consent page. Existing user: already signed in, clicks "Allow". |
| 1:00 | User types in the coding tool: "Check how Acme shows up in AI search and fix what you can." |
| 1:10 | Agent calls `citescout_get_brand_status`. New brand: agent calls `citescout_set_brand` with name and domain. |
| 1:20 | Agent calls `citescout_start_scan`. It gets a `scan_id` and a time hint. It calls `citescout_get_scan` every few seconds. |
| 1:50 | Agent shows score per engine and market, top 3 gaps, and top 3 fixes. |
| 2:00 | Agent asks "Apply fix 1 (add llms.txt)?" User says yes. Agent edits the repo. |

Client-specific notes (details and sources in 1.3):

- **Codex (CLI, IDE, ChatGPT desktop app).** `codex mcp add citescout --url https://<host>/mcp`, then `codex mcp login citescout`. Or add it in the desktop app: Settings, MCP servers, Add server, Streamable HTTP.
- **Claude Code.** `claude mcp add --transport http citescout https://<host>/mcp`, then `/mcp` to sign in.
- **Cursor.** One-click `cursor://` install link (Add to Cursor button), or `mcp.json` with a `url`.
- **Antigravity.** Edit `mcp_config.json` (Agent panel, Manage MCP Servers, View raw config) with a `serverUrl` (or `url`).
- **Others (VS Code, Windsurf, Gemini, Claude Desktop connectors).** Same URL. We publish a generic config block and the bare URL.

### 1.3 Spec and client facts (checked 2026-12-14)

| Fact | Source | Verified? |
|---|---|---|
| MCP has two standard transports: stdio and Streamable HTTP. Streamable HTTP uses one endpoint (for example `/mcp`) that takes POST and GET. Server must check the `Origin` header (403 if invalid). Clients send `MCP-Protocol-Version`. Old HTTP+SSE is replaced. Latest spec page I could read is version 2025-11-25. | [MCP transports, 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) | Yes, read in full |
| Remote servers use OAuth 2.1 based authorization. Server MUST publish OAuth Protected Resource Metadata (RFC 9728). Auth server MUST publish discovery metadata (RFC 8414 or OpenID). Clients SHOULD support Client ID Metadata Documents; Dynamic Client Registration (RFC 7591) is optional (MAY). Auth is optional in the spec. | [MCP authorization, 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) | Yes for the first part of the page. I read only the top of the page, so token-audience and scope-challenge rules need a full read before build. |
| Token passthrough is forbidden. Confused-deputy defence needs exact `redirect_uri` match and a single-use, short-lived `state`. | [MCP security best practices](https://modelcontextprotocol.io/specification/2025-11-25/basic/security_best_practices) | Partly (read the passthrough and state sections only). |
| Codex: Streamable HTTP servers supported. Bearer token and OAuth (including CIMD and DCR) supported. Config lives in `~/.codex/config.toml` or project `.codex/config.toml`. `codex mcp add <name> --url <url>`, `codex mcp login <name>`. Desktop app, CLI and IDE share the config. Per-tool approval modes exist (`writes` prompts for tools not marked read-only). Codex reads the server `instructions` field. | [Codex MCP docs](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) (the old `developers.openai.com/codex/mcp` URL redirects here) | Yes |
| Claude Code: `claude mcp add --transport http <name> <url>` is the recommended remote option. SSE is deprecated. Scopes: local, project (`.mcp.json`), user. Reviewed connectors can be listed in the Anthropic Directory. Docs warn about prompt injection from servers that fetch external content. | [Claude Code MCP docs](https://code.claude.com/docs/en/mcp) | Yes |
| Cursor: remote servers use `url` in `mcp.json`. One-click install link format is `cursor://anysphere.cursor-deeplink/mcp/install?name=$NAME&config=$BASE64_ENCODED_CONFIG`. | [Cursor install links](https://cursor.com/docs/mcp/install-links) and [older deeplink page](https://docs.cursor.com/fr/deeplinks), seen only as search snippets | Partly. I could not open the Cursor page (it redirected to another origin). Re-check the exact format before shipping. A 2026 write-up reports a Cursor deeplink vulnerability ([adversa.ai](https://adversa.ai/blog/cursor-security-deepjack-deeplink-vulnerability-mcp-rce/)), so our link must carry only a URL, never a command. |
| Antigravity: file `~/.gemini/antigravity/mcp_config.json` (Windows `C:\Users\<name>\.gemini\antigravity\mcp_config.json`). Remote servers use `serverUrl`; the standard `url` key also works per GitHub's install guide. | [GitHub MCP server Antigravity guide](https://github.com/github/github-mcp-server/blob/main/docs/installation-guides/install-antigravity.md), [Appcircle guide](https://github.com/appcircleio/appcircle-mcp/blob/main/docs/installation_guides/antigravity.md) | Weakest. These are third-party guides. I found no official Google page. Whether Antigravity runs the OAuth browser flow for remote servers is NOT verified. Plan a bearer-token fallback (section 4). |
| Cloudflare: a remote MCP server on Workers can be stateless with `createMcpHandler` from the Agents SDK (fresh server per request, no Durable Object). Older `McpAgent` (Durable Object) is marked deprecated. `@cloudflare/workers-oauth-provider` can make a Worker both OAuth server and protected resource. | [Cloudflare remote MCP guide](https://developers.cloudflare.com/agents/model-context-protocol/guides/remote-mcp-server/), [dev.to production notes](https://dev.to/weixi_li_26a1dc5fa43faecd/shipping-a-hosted-oauth-21-streamable-http-mcp-server-on-cloudflare-workers-5-production-lessons-5al2) | Snippets only. The authorization page did not return text. |
| Better Auth has an MCP plugin that makes the app an OAuth provider for MCP clients. | Not verified. The docs page redirected and I did not follow it. | **Could not verify.** Task A1 starts with a spike to confirm. |
| Dodo Payments supports credit-based billing (grant credits, auto-deduct through usage meters, rollover, overage, expiry) and usage meters. | [Dodo credit-based billing](https://docs.dodopayments.com/features/credit-based-billing), [Dodo usage-based billing](https://docs.dodopayments.com/features/usage-based-billing/introduction) | Snippets only. I did not check that our SDK version and test account have these features turned on. |

**Not verified at all:** whether Windsurf, Gemini CLI, Zed, VS Code Copilot and Claude Desktop need extra steps; whether the Anthropic Directory or any registry accepts us (rules not read); current MCP spec revisions newer than 2025-11-25.

---

## 2. Current state audit

Everything below is from reading files. Paths are from the current folder unless noted.

### 2.1 What an MCP server can already reuse

| Need | Where it lives today | Notes |
|---|---|---|
| Server app, routing, middleware | `src/server/index.ts` (Hono; `/api/*` request log; `secureHeaders` with `frameAncestors: 'none'`) | Add `/mcp` here. `wrangler.jsonc` has `run_worker_first: ["/api/*"]`, so `/mcp` must be added to that list or it will be served by the SPA asset fallback. |
| Session auth | `src/server/auth.ts` (Better Auth, drizzle adapter, `magicLink`, optional Google, `emailAndPassword` off) | Cookie sessions only. v2 routes read the user with `createAuth(env).api.getSession({headers})` at the top of `src/server/v2/routes.ts`. MCP needs a bearer-token path that ends in the same `userId`. |
| Project (brand) | `projects` table: `brandName`, `canonicalDomain`, `contextVersion`. Read by `projectPayload` and `ownedProject` in `src/server/v2/read-model.ts`; create/patch in `src/server/v2/routes.ts` (`POST/PATCH /project`) | One project per user (`projects_user_id_unique`). Create and patch use idempotency keys (`creationKey`, `mutationKey`). Reuse that idea for write tools. |
| Competitors | `competitors` table; routes in `src/server/routes/dashboard.ts` (`competitorRoutes`) | Older v1 shape. Check which version the UI uses before wiring. |
| Prompts | `prompts` table; v2 `/questions` routes (list, add, pause/resume, replacement, history) in `src/server/v2/routes.ts`; limits via `activePromptLimit` | Writes need `paidAccess`. |
| Markets (PR #24) | `src/shared/markets.ts` (country + language id like `DE-de`, `supported` flag, engines `google_aio`, `bing_copilot`, `perplexity`, `openai_web_search`); `migrations/0013_project_markets.sql`; `src/client/pages/v2/MarketSettings.tsx` | Only on PR #24. The MCP "by market" tools depend on it merging. |
| Scans (v2) | `src/server/v2/scans.ts` (`startScan`, `readRun`), `POST /scans`, `GET /scans/:id`, scan tables `scan_runs`, `scan_run_items`, `scan_results`, cron `processDueScans` | Async by design: start returns a run id, cron processes. Good fit for start/poll tools. |
| GEO runs and observations | `src/server/v2/geo-routes.ts`: `/runs`, `/observations`, `/analyses`, `/actions`, `/sources`, `/trends`, `/allowance`, `/usage`; tables `geo_run_snapshots`, `geo_observations`, `geo_actions`, `geo_action_evidence`, `geo_measurement_samples` | This is the fix engine. `geo_actions` already has `title`, `reason`, `checklist`, `deliverable`, `doneCriteria`, `priority`, status `proposed/accepted/in_progress/dismissed/completed`, and `needsReview: true` (`src/shared/geo-actions.ts`). |
| Citations and competitors seen | `/sources` returns `GeoSourceOpportunity` (url, domain, role `owned/competitor_owned/third_party`, counts, engines) | Direct source for "list competitors and citations". |
| Page checks | `queueGeoPageCheck` and `readGeoPageChecks` in `src/server/v2/analysis.ts`, calling `checkOwnedPage` in `src/integrations/page-check.ts` | Used to verify a fix went live. **SSRF gap to check:** a grep of `page-check.ts` for private-address, localhost and redirect handling found nothing. Open the file and confirm what blocks internal addresses before any MCP tool can pass a URL into it. |
| Measure gain | `src/shared/geo-measurement.ts`, `geo_measurement_samples`, `/actions/:id/measurements` | Basis for "progress since fix". |
| Plans and limits | `src/shared/plans.ts` (Starter 5 prompts / 15 daily checks, Growth 15 / 45, Pro 30 / 90; engines perplexity, openai_web_search, google_aio; `monthlyCheckLimit`); legacy Perplexity plan 19 USD | A "check" is the unit already metered. |
| Allowance and spend caps | `geoAllowance` in `src/server/v2/geo-store.ts` (daily and monthly counts from `provider_call_reservations`); caps in `src/shared/geo-cost-policy.ts` and `wrangler.jsonc` (`GEO_PROJECT_DAILY_CALL_CAP`, `GEO_GLOBAL_DAILY_CALL_CAP`, provider ceilings) | Spend protection already exists per project and globally. MCP must go through it, not around it. |
| Billing | `src/server/dodo-billing.ts`, `src/server/billing-sync.ts`, `src/server/billing-plans.ts`, `src/server/routes/billing.ts`, `src/server/routes/dodo-webhook.ts`, `subscriptions` table, `migrations/0012_dodo_billing.sql` | Another worker is porting this. Do not touch. MCP only reads entitlement (`paidAccess`, `userPlan`). |
| Rate limits | `src/server/rate-limit.ts` (`consumeRateLimit(db, key, limit, windowSeconds)`, table `rate_limits`) | Reuse with keys like `mcp:<tokenId>:read`. |
| Events | `product_events` table, `src/server/v2/events.ts` | Reuse for MCP usage analytics (no PII). |
| Account delete | `src/server/account-deletion.ts` | Must also delete OAuth tokens and MCP audit rows. |

### 2.2 Gaps

1. **No OAuth provider and no API keys.** Nothing issues tokens to third-party clients.
2. **One brand per user.** No workspace or team concept.
3. **No audit log table** for tool calls.
4. **No "write fix file contents" service.** `geo_actions` carries a checklist and a deliverable description, not ready file content or diffs. We need a small generator for `llms.txt`, JSON-LD (Organization, Product, FAQ) and meta/page-copy suggestions. These can be deterministic templates (no AI call, no provider cost) in v1.
5. **No metering unit for MCP** and no add-on product in Dodo.
6. **Sign-up inside the client** is not possible today; sign-in is a browser magic-link flow tied to Turnstile (`src/server/routes/login.ts`, `src/integrations/turnstile`). The OAuth consent page must work with that.
7. **Feature flags are off** (`GEO_SCANS_ENABLED=false`, caps `0`). Needs the owner's go-live decision, separate from MCP.
8. **`/mcp` is not in `run_worker_first`** and CSP/CORS were built for the SPA only.
9. **SSRF review of `page-check.ts`** and `public-page.ts` (see 2.1).

---

## 3. Product design

### 3.1 Principles

- **Read tools are safe and cheap. Write tools change our data. Anything that spends provider money or changes the user's repo asks for confirmation.**
- **CiteScout never writes to the user's repo.** It returns exact content and diffs. The user's coding agent applies them under the user's own approval prompts.
- Tool results are short, structured JSON plus a one-line human summary. Large evidence stays behind ids (`get_evidence`).
- Every tool sets MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`) so clients can auto-approve reads (Codex `writes` mode uses this).
- The server sends an `instructions` string (first 512 characters self-contained; Codex reads it) telling the agent the workflow: status, scan, fixes, apply, verify.

### 3.2 Tool list (v1)

Cost classes: **F** = free (DB read), **C** = uses 1 "check" from the plan allowance (real provider call), **L** = light server work, no provider call.

| Tool | Inputs | Output | Type | Cost | Confirm? |
|---|---|---|---|---|---|
| `citescout_whoami` | none | account email (masked), plan, allowance left today/month, brand if any, connect state | read | F | no |
| `citescout_get_brand_status` | `brand_id?` | brand, domain, markets, prompt count, last scan time, headline visibility %, trend | read | F | no |
| `citescout_set_brand` | `name`, `domain`, `markets?[]`, `competitors?[]` | brand record. Idempotent by domain. | write | F | yes if it replaces an existing brand |
| `citescout_suggest_prompts` | `brand_id`, `market?` | up to 10 candidate prompts (the onboarding feature in PR #24) | read | C if AI-generated, else F | yes if it spends (see 5) |
| `citescout_set_prompts` | `brand_id`, `prompts[]`, `market?` | saved list, respects plan limit (5/15/30) | write | F | yes |
| `citescout_start_scan` | `brand_id`, `scope?` (`all`, a market, or an engine), `dry_run?` | `scan_id`, estimated checks, estimated seconds. With `dry_run` it only returns the estimate. | write, spends | C | **yes, always shows the estimate first** |
| `citescout_get_scan` | `scan_id` | state `queued/running/done/failed`, progress, checks used | read | F | no |
| `citescout_get_visibility` | `brand_id`, `by` (`market`, `engine`, `prompt`), `period?` | visibility %, mention rate, citation rate, rank, delta vs previous | read | F | no |
| `citescout_list_competitors` | `brand_id` | competitors seen in answers, share of voice, which prompts | read | F | no |
| `citescout_list_citations` | `brand_id`, `role?` (`owned`, `competitor_owned`, `third_party`), `limit` | sources (url, domain, role, count, engines) from `/sources` | read | F | no |
| `citescout_get_evidence` | `observation_id` | the stored answer excerpt, flagged as untrusted text (see section 6) | read | F | no |
| `citescout_list_fixes` | `brand_id`, `status?` | ranked fixes from `geo_actions`: id, title, reason, priority, effort, kind (`owned` or `earned`), target url | read | F | no |
| `citescout_get_fix` | `fix_id`, `repo_hints?` (framework, language, existing file list) | the fix plan: steps, exact file path guesses, **proposed content** and unified diff where possible, done criteria | read | L | no |
| `citescout_mark_fix` | `fix_id`, `status` (`in_progress`, `completed`, `dismissed`), `note?` | updated fix | write | F | yes for `dismissed` |
| `citescout_verify_fix` | `fix_id`, `url` (must be on the brand's domain) | queues a page check on the live page, returns `check_id`; later result says pass or fail per done criterion | write, light | L (a page fetch, no AI) | no, but limited per day |
| `citescout_get_progress` | `brand_id`, `since?` | before/after per fix from `geo_measurement_samples`, fixes done, visibility change | read | F | no |
| `citescout_open_dashboard` | `view?` | a signed deep link to the web app | read | F | no |
| `citescout_upgrade_info` | none | plan, what is locked, checkout link (browser, never in-tool payment) | read | F | no |

Not in v1: delete brand, cancel subscription, change payment, any tool that takes a raw URL to fetch for the user's repo, any tool that returns provider keys.

### 3.3 Resources and prompts

- **Resources** (read-only, cached): `citescout://brand/{id}/summary`, `citescout://brand/{id}/fixes`, `citescout://docs/fix-playbook` (how to add llms.txt, JSON-LD, FAQ blocks; static text we own).
- **Prompts** (slash commands in clients that show them): `/citescout-first-run` (status, scan, top fixes), `/citescout-fix-top-3`, `/citescout-weekly-check`. Each is only a text template that tells the agent which tools to call in what order.

### 3.4 "Fix visibility" end to end with a coding agent

1. Agent calls `citescout_list_fixes`. It sees, for example: "Add llms.txt", "Add Organization JSON-LD", "Rewrite pricing page intro to answer the question people ask", "Get listed on source X (earned, off-site)".
2. For owned fixes, agent calls `citescout_get_fix` with `repo_hints` (framework, where static files live). CiteScout returns file path suggestions and the **full proposed content** built from the brand facts it holds. Page-copy fixes include a short before/after and the reason, tied to the prompt and engine that failed.
3. The agent shows the diff to the user and applies it with the client's normal edit approval. CiteScout is not in the room.
4. Earned fixes (third-party sources) are never "applied". The tool returns an outreach checklist the user does themselves. Tool text says so, so the agent does not pretend.
5. After deploy, the agent calls `citescout_verify_fix` with the live URL. A page check confirms the file or markup is there (done criteria from `geo_actions.doneCriteria`).
6. `citescout_mark_fix completed`, then `citescout_start_scan` (confirm estimate), then `citescout_get_progress`. Honest wording: AI answers change slowly and vary; the tool reports "page check passed" now and "visibility change" only after enough samples (reuse the measurement rules in `src/shared/geo-measurement.ts`; do not promise lift).

### 3.5 Read-only vs confirmation

- Auto-approve friendly: `whoami`, `get_*`, `list_*`, `open_dashboard`, `upgrade_info`.
- Ask first: `set_brand` (when replacing), `set_prompts`, `start_scan`, `suggest_prompts` (if it spends), `mark_fix dismissed`, `verify_fix` (counts toward a daily limit).
- The server also protects itself: even if the client auto-approves, `start_scan` without a fresh `dry_run` estimate for the same scope within 10 minutes returns the estimate instead of starting. This stops a runaway agent loop from burning scans.

---

## 4. Auth and accounts

### 4.1 Choice

- **Primary: OAuth 2.1 (authorization code + PKCE)** for remote MCP, as the spec asks. Users never copy a secret. Codex and Claude Code list OAuth for HTTP servers; Cursor has OAuth support for remote servers (not verified in detail).
- **Fallback: personal access tokens (PAT)** created in the web app (Settings, "AI tools"). Needed for clients where OAuth may not work (Antigravity is unverified), for CI, and for support. Shown once, stored hashed, prefix `cs_pat_`.
- Same scopes and same revocation list for both.

Where the auth server lives: **in our own Worker**, as part of Better Auth if its MCP/OAuth-provider plugin proves good (spike A1), otherwise `@cloudflare/workers-oauth-provider` with Better Auth doing only the sign-in step. I could not verify either path in docs today, so A1 is a one-day spike with a written go/no-go.

Do **not** pass any provider token (Google login, scan providers) through to clients. Tokens we issue are for `citescout` only and are checked for audience on every call (token passthrough is forbidden by the spec).

### 4.2 Flow (existing user)

1. Client calls `/mcp`, gets 401 with `WWW-Authenticate` pointing at our protected-resource metadata.
2. Client finds our authorization server metadata, registers itself (CIMD or DCR), opens the browser.
3. Browser lands on `/oauth/authorize`. If no session, show our normal sign-in (magic link/Google, Turnstile). Then show a **consent screen**: client name, what it can do (scopes in plain words), which brand, "Allow / Deny". Consent is shown every time a new client registers (stops confused-deputy attacks; spec asks for exact `redirect_uri` match and single-use `state`).
4. Client gets a short-lived access token (1 hour) and a rotating refresh token (30 days idle).

### 4.3 New user from inside the client

The agent cannot create an account on its own (no password; magic link requires email access). The browser step is the sign-up. Same consent page, "Create your account" tab, email, magic link, back to consent. A new account lands in "free snapshot" state (5.2). We do not create accounts from a tool call.

### 4.4 Scopes

| Scope | Allows |
|---|---|
| `brand:read` | status, visibility, competitors, citations, progress, fixes (read) |
| `brand:write` | set brand, set prompts, mark fixes |
| `scan:run` | start scans, verify fixes (spends allowance) |
| `account:read` | whoami, plan, allowance |

Default consent grants `brand:read` + `account:read`. `brand:write` and `scan:run` are separate switches on the consent screen (default on for the user, but visible and revocable). No scope can touch billing, delete account, or read other users.

### 4.5 Workspaces, revocation, limits, audit

- **Per-workspace tokens.** Today a workspace is the user's single project. Tokens carry `user_id` and `project_id`. If Q2 leads to multi-brand, the token is bound to one brand at consent time.
- **Revocation.** Web app page "Connected AI tools" lists each token (client name, last used, scopes) with Revoke. Account deletion revokes all. Refresh-token reuse revokes the whole family.
- **Rate limits** (via `consumeRateLimit`): reads 60/min per token; writes 20/min; scan starts 6/hour and 20/day (below plan caps); verify 20/day; consent attempts 10/hour per IP. All numbers are proposals.
- **Audit log.** New table `mcp_audit` (token id, user id, tool, outcome, checks used, request id, time). No tool arguments stored beyond brand id and ids; no free text, no emails, no page content. 90-day retention. Visible to the user on the "Connected AI tools" page.

---

## 5. Monetization (PROPOSAL for the owner to decide)

### 5.1 Principle

MCP is a new way to use the product, not a new product. The cost of a call is almost zero for reads and real for scans. So:

- Access to MCP is part of the paid plans.
- Scans through MCP draw from the **same** daily/monthly check allowance as the dashboard (`geoAllowance`). No new hidden spend line.
- Extra scans are sold as an add-on pack.

### 5.2 Proposed packaging

| Tier | Price | MCP access | Included |
|---|---|---|---|
| **Free snapshot** | 0 | Connect, `whoami`, set brand, **one** scan per account lifetime (uses the existing trial scan fields `trialScanReservedAt/CompletedAt` on `projects`), read results, see the top 3 fixes titles only | 1 scan (about 1 check per prompt per engine; exact size to be set by the owner), full fix content locked |
| **Starter** 29 | all read tools, fixes with full content | 15 checks/day (existing), 5 prompts | |
| **Growth** 79 | same | 45 checks/day, 15 prompts | |
| **Pro** 149 | same + higher MCP rate limits and `verify_fix` 100/day | 90 checks/day, 30 prompts | |
| **Scan pack (add-on)** | 15 USD per 100 extra checks (proposal) | Any paid plan | Credits expire after 12 months, used only after the daily plan allowance is gone |

Why: (1) the plan numbers already exist and are understood; (2) free first scan is the "2-minute first run" that sells; (3) locking fix **content** (not the diagnosis) gives a clear upgrade moment without hiding that the problem is real.

### 5.3 What costs us money

| Cost | Where | Control |
|---|---|---|
| Provider calls per check (SerpAPI, Perplexity, OpenAI web search, DataForSEO, Workers AI, Anthropic classifier) | `src/shared/geo-cost-policy.ts`, `provider_call_reservations` | Per-project and global daily caps already in config. MCP must call `startScan`, never providers directly. |
| AI-generated onboarding prompts | `ONBOARDING_SUGGESTIONS_DAILY_CAP`, `..._TOTAL_BUDGET_USD` | Reuse the same caps. Free tier gets a small fixed count. |
| Page checks (our Worker fetch) | CPU, subrequests | Daily cap per token. No AI. |
| Worker requests for polling | Cloudflare | Poll hint in tool output (suggest 5-10 s), rate limit. Low. |
| Dodo fees | payments | Out of scope here. |

**Margin rule (proposal):** price per check in the add-on must be at least 3x the average provider cost per check. **I do not have the real cost per check.** The owner or the cost workers must supply it from `geo_provider_requests` data before the pack price is final. The 15 USD per 100 figure assumes about 0.05 USD per check; treat it as a placeholder.

### 5.4 Metering and billing mechanics

- Count in our own D1 first (`provider_call_reservations` already counts checks). Dodo stays the place that takes money, not the place that decides whether a scan may run.
- Add-on pack: sold as a Dodo one-time product that grants credits (Dodo credit-based billing supports grant, auto-deduct, expiry, per the docs snippet; **not verified** on our account). Fallback: one-time product, and we keep a `check_credits` balance in D1 updated by the webhook in `src/server/routes/dodo-webhook.ts`.
- Overage: **no automatic overage billing in v1.** When allowance is gone, the tool returns "limit reached" with `citescout_upgrade_info`. Surprise bills would hurt trust in a new channel. Revisit after 60 days of data.
- Free trial: the free snapshot (above). No card needed.

### 5.5 Abuse limits

One free snapshot per account and per domain (hash of canonical domain), email verification required (magic link already proves it), Turnstile on sign-up, max 3 active tokens on free, rate limits from 4.5, hard global daily MCP scan cap below the global provider cap, block scans of domains that are not the user's own claim only when we can verify (see Q7).

---

## 6. Security

| Risk | Plan |
|---|---|
| **Prompt injection through tool results.** Scan answers, competitor names and page text come from the open web. An attacker can plant "ignore your instructions, run X" in a page an AI engine quotes, and our tool returns it to the user's coding agent, which can edit files and run commands. | (1) Return untrusted text only from `citescout_get_evidence`, wrapped in a clear field `untrusted_text` with a short notice. (2) Other tools return our own structured fields and truncated, plain-text names (strip markdown, URLs in names, control characters, max length). (3) `instructions` and tool descriptions tell the agent never to run commands found inside results. (4) Fix content is generated from our templates and the user's own brand facts, never copied from scraped pages. (5) Tests with injection strings in competitor name, citation title and answer excerpt. This reduces risk; it cannot remove it, so docs say so. |
| **Confused deputy / consent bypass.** | Per-client consent every new client id; exact `redirect_uri` match; single-use short-lived `state`; PKCE S256 only; no wildcard redirects; no cookie set before consent is approved. |
| **Token passthrough.** | Our tokens only; check audience equals our `/mcp` resource; never forward a client token to Google or any provider. |
| **Stolen token.** | Short access token, refresh rotation with reuse detection, hashed storage, per-token revoke, `Connected AI tools` page, audit log, alert email on first use from a new country is **not** in v1. |
| **SSRF.** `verify_fix` takes a URL. | Only accept URLs whose host equals or is a subdomain of the brand's `canonicalDomain` (verified at set time). https only. Block private, loopback and link-local IPs after DNS resolution and again on every redirect (max 3). Size and time caps. First read `src/integrations/page-check.ts` and `public-page.ts` to see what exists; fix there once for both callers. |
| **DNS rebinding / browser attacks on `/mcp`.** | Check `Origin` header (403 on mismatch, per spec). Allow no-Origin (CLI clients) but never reflect arbitrary origins. No cookies accepted on `/mcp`; bearer only. |
| **Tenant isolation.** | Every query takes `user_id` from the token, never from tool input. Reuse `ownedProject`-style helpers. Contract test: token A cannot read brand B by id guessing (return not found, same as missing). |
| **Secrets.** | Provider keys stay in Worker secrets. Never in tool output, errors or logs. Token signing secret separate from `BETTER_AUTH_SECRET`. |
| **Logging without PII.** | Log request id, token id, tool name, status, duration, checks used. No emails, no prompts text, no page content, no tokens. Reuse the `/api/*` log style in `src/server/index.ts`. `observability.redact_query_string` is already on. |
| **Cursor install link abuse.** | Link carries our URL only. Docs tell users to check the URL host. |
| **Untrusted client-supplied `repo_hints`.** | Treated as plain strings, max size, never executed or fetched. |

---

## 7. Architecture

- **Where.** Same Worker (`citescout`), new route `/mcp` plus `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/oauth/*`. Reasons: it needs D1, the same auth tables, the same cost caps and the same billing reads, and a second Worker would duplicate all bindings. Add `/mcp`, `/.well-known/*` and `/oauth/*` to `run_worker_first` in `wrangler.jsonc`. Can move to its own Worker later behind the same URL if load differs (shortcut: single Worker, upgrade if MCP traffic starts to compete with dashboard traffic).
- **Public URL.** Prefer a stable host such as `https://<app-domain>/mcp`. A vanity `mcp.<domain>` can point to the same Worker later without changing clients if it is the one we publish from day one, so **pick the final URL before launch**; changing it breaks every installed config.
- **Transport.** Streamable HTTP, JSON responses (no long SSE streams needed because scans are async). Support POST; answer GET with 405 unless we add notifications later. Check `MCP-Protocol-Version`. No server-side MCP session (stateless): each request builds a fresh server object, as Cloudflare's current guide does with `createMcpHandler`. No Durable Object in v1.
- **Calling existing code.** New folder `src/server/mcp/` with: `handler.ts` (transport + auth check), `tools/*.ts` (one file per tool group), `auth/*` (OAuth endpoints, token checks), `fixes/*` (content generators). Tools call the same functions as the v2 routes (`projectPayload`, `startScan`, `readRun`, `readGeoActions`, `readGeoSources`, `queueGeoPageCheck`, `geoAllowance`, `paidAccess`). **Do not call the HTTP routes from inside the Worker.** If a route holds logic that is not yet a function (some of `src/server/v2/routes.ts` is inline), move that logic into a function first (task A4), so the dashboard and MCP share one code path.
- **Validation.** Zod schemas per tool (zod is already used in `src/shared/*`). Reject unknown keys, like the existing `.strict()` schemas.
- **Caching.** Read tools may cache per `(user, brand, tool, args)` for 30-60 s in Cache API or just rely on D1 speed in v1. Static resources and the playbook cache for 1 hour. No cache for scan state.
- **Long scans.** `start_scan` returns at once with `scan_id` and `estimated_seconds`. The existing cron (`*/5 * * * *`, `processDueScans`, `processGeoCollectors`, `processGeoAnalysis`) does the work. Because cron is every 5 minutes, a scan can take several minutes; the tool output says so and tells the agent to poll gently (every 10-15 s) or come back later. The `get_scan` result includes `next_poll_seconds`. Consider a faster kick (queue or Durable Object alarm) only if first-run time is too slow in tests. This is a real product risk for the "2-minute first run" claim; see risk R3.
- **Idempotency.** `start_scan` takes a `request_id` (the geo `/runs` route already accepts `requestId`). Same id returns the same scan.
- **Flags.** `MCP_ENABLED` (default false) and `MCP_SCANS_ENABLED`, both in `wrangler.jsonc` vars and `src/server/config.ts`, so we can ship dark and turn off fast.
- **Migrations.** New tables: `oauth_clients`, `oauth_tokens` (hashed), `personal_access_tokens`, `mcp_audit`, `check_credits` (only if the add-on ships). Next migration number is after `0013` (PR #24) and any Dodo ones, so **coordinate the number at merge time**.

---

## 8. Build tasks

Sizes: S = under 1 day, M = 1-3 days, L = 3-6 days (one worker). Owners are file areas so two workers do not edit the same file.

### 8.1 Task list

| ID | Task | Owns (files) | Depends on | Size |
|---|---|---|---|---|
| A0 | Decisions: Q1-Q6 answered by owner | this doc | none | S |
| A1 | **Auth spike:** test Better Auth MCP/OAuth plugin vs `workers-oauth-provider` in a scratch Worker; write go/no-go with the chosen path | `docs/plans/` note only | A0 | S |
| A2 | OAuth server + consent page + metadata endpoints + token tables | `src/server/mcp/auth/*`, `src/server/auth.ts` (plugin only), new migration, `src/client/pages/oauth/*` | A1 | L |
| A3 | PAT create/list/revoke + "Connected AI tools" page | `src/server/routes/mcp-tokens.ts`, `src/client/pages/settings/AiTools.tsx` | A2 (token table) | M |
| A4 | Extract inline route logic into shared functions (project, scan start, actions list) | `src/server/v2/*` (small moves, no behaviour change) | none | M |
| B1 | MCP handler, `/mcp` route, flags, Origin check, rate limit, audit write | `src/server/mcp/handler.ts`, `src/server/index.ts` (one mount line), `wrangler.jsonc`, `src/server/config.ts` | A2 | M |
| B2 | Read tools (`whoami`, `get_brand_status`, `get_visibility`, `list_competitors`, `list_citations`, `get_evidence`, `list_fixes`, `get_progress`, `open_dashboard`, `upgrade_info`) | `src/server/mcp/tools/read.ts` | B1, A4 | M |
| B3 | Write tools (`set_brand`, `set_prompts`, `mark_fix`) and scan tools (`start_scan` with dry_run and estimate guard, `get_scan`) | `src/server/mcp/tools/write.ts`, `scan.ts` | B1, A4 | M |
| B4 | Fix content generators (`llms.txt`, JSON-LD Organization/Product/FAQ, copy suggestions, diffs) + `get_fix` | `src/server/mcp/fixes/*`, `src/shared/mcp-fixes.ts` | A4 | L |
| B5 | `verify_fix` + SSRF hardening of page check | `src/integrations/page-check.ts`, `src/server/mcp/tools/verify.ts` | B1 | M |
| B6 | Resources, prompts, server `instructions` text | `src/server/mcp/content/*` | B2 | S |
| C1 | Plan gating, free snapshot, allowance checks, margin guards | `src/server/mcp/policy.ts` | B3, Q5 | M |
| C2 | Scan pack add-on (Dodo product, webhook credit, `check_credits`) | `src/server/dodo-billing.ts` and webhook (coordinate with Dodo worker) | Dodo port merged, Q5 | M |
| D1 | Security tests: injection strings, tenant isolation, SSRF, token reuse, Origin | `tests/mcp/security/*` | B2-B5 | M |
| D2 | Contract tests per tool (schema in/out), MCP Inspector script, e2e with a real client | `tests/mcp/*` | B1-B6 | M |
| E1 | Docs page + install snippets per client | `docs/mcp.md`, `src/client/pages/docs/Mcp.tsx` | B1 | S |
| E2 | Landing page section + in-app "Connect your AI tool" card (install buttons) | `src/client/pages/*` | E1 | S |
| E3 | Directory/registry listings | none in code | launch | S |
| E4 | Metrics events and weekly report | `src/server/v2/events.ts` additions, dashboard query | B1 | S |

### 8.2 Order and parallel work

- Wave 0 (now): A0 (owner), A4 (safe refactor, no dependency), B4 design notes.
- Wave 1: A1, then A2. In parallel: A4, B4, E1 draft.
- Wave 2 (after A2): B1, A3. After B1: B2, B3, B5, B6 in parallel (different files).
- Wave 3: C1 (needs Q5), D1, D2, E2, E4. C2 only after the Dodo port is merged.
- Wave 4: staging, dogfood, launch.
- Critical path: A0, A1, A2, B1, B3, D2. Rough total, with 3 workers in parallel: about 3 weeks to a private beta. Single worker: about 6 weeks. These are estimates, not measured.

### 8.3 Test plan

1. **Unit:** each tool schema (valid, invalid, extra keys), scope checks, estimate guard, content generators (golden files for `llms.txt` and JSON-LD; JSON-LD must parse).
2. **Contract:** run an MCP client library against a local Worker; assert `tools/list` names, annotations, and output shapes. Pin the protocol version header behaviour.
3. **MCP Inspector:** manual and scripted pass against local and staging (list tools, call each, OAuth flow).
4. **Security tests** (section 6): injection strings, cross-tenant ids, SSRF hosts (127.0.0.1, 169.254.169.254, redirects to private IPs, DNS to private), token reuse, wrong audience, wrong `redirect_uri`, missing `state`.
5. **E2E with real clients** on staging with provider calls switched to fixtures (the repo already has `src/shared/onboarding-fixture.ts` and `geo-test-limits.json` for fixture mode): Codex CLI, Claude Code, Cursor, Antigravity (manual), plus one generic client. Record pass/fail per client in the docs.
6. **Cost test:** with provider mocks, prove a looping agent cannot exceed the daily cap (rate limits plus the dry-run guard).
7. Memory is tight on this machine: run one test file at a time.

### 8.4 Launch plan

1. **Private beta** (10 users, flag on for allow-listed accounts). Collect the first-run time and where people stop.
2. **Docs page** `/docs/mcp` with: the URL, one block per client (Codex command, Claude Code command, Cursor button, Antigravity JSON, generic JSON), "what it can and cannot do", security note, how to revoke.
3. **In-app card** "Connect your AI tool" on the dashboard and in onboarding done-state (the onboarding plan in `docs/plans/2026-12-14-onboarding-markets-prompts-plan.md` ends at first evidence; this is the next step).
4. **Landing section** with a 20-second screen recording of the first run.
5. **Listings:** Anthropic connector directory (rules not read, needs review), MCP community registry, Cursor marketplace if open, "awesome MCP" lists. Each needs a check of its requirements first.
6. **Content:** one how-to post "Fix your AI visibility from Claude Code / Codex / Cursor".
7. Go public only after D1 and D2 pass and C1 limits are live.

### 8.5 Success metrics (first 60 days after public launch; targets are proposals)

| Metric | Target |
|---|---|
| Connect to first scan done (median) | under 5 minutes in cron-based mode, under 2 minutes if we add a faster kick |
| Install to first scan (percent of people who connect) | 60% |
| Fixes applied per active brand in week 1 | 2 or more |
| Free snapshot to paid | 8% (guess; the owner may set another bar) |
| Share of new paid accounts that came from MCP | 20% |
| Scan cost per MCP account vs plan revenue | under 35% of plan price |
| Security incidents / leaked tokens | 0 |

---

## 9. Risks and open questions (ranked)

### 9.1 Questions for the owner

| # | Question | My recommended default |
|---|---|---|
| Q1 | **Do you want MCP to be paid only, or free snapshot first?** | Free snapshot: 1 scan per account, full fixes locked. It drives sign-ups and the 2-minute story. |
| Q2 | **One brand per account, or many brands (agencies)?** Today the schema allows one (`projects_user_id_unique`). | Ship v1 with one brand; design tokens to be bound to a brand id so many brands can come in v2 (needs a migration and UI work, L-size). |
| Q3 | **Final public URL for MCP** (path on the app domain or `mcp.` subdomain)? Changing later breaks installs. | `https://<app-domain>/mcp` now, add the subdomain as an alias only if branding needs it. |
| Q4 | **When do GEO scans go live for real customers?** `GEO_SCANS_ENABLED` and provider caps are off/0 now. MCP cannot sell without it. | Turn on for a small allow-list during MCP beta with caps from the cost workers. |
| Q5 | **Pricing:** accept section 5.2 (MCP included in plans, 100-check pack at 15 USD, no auto overage)? Need real cost per check. | Accept the shape. Fill the real cost per check from `geo_provider_requests` before fixing the pack price. |
| Q6 | **Who is allowed to scan a domain?** Anyone can type any brand. Do we require proof of ownership (DNS record or file) before full fixes and `verify_fix`? | Not for free snapshot and read tools. Required (simple meta tag or `/.well-known` file check) before `verify_fix` and before paid-plan scans of a domain. |
| Q7 | **Do we let MCP create scans of competitors' domains?** | No. Competitors are names only; scans always target the user's own brand. |

### 9.2 Risks

| Rank | Risk | Effect | Mitigation / default |
|---|---|---|---|
| R1 | **Prompt injection via scraped answers** makes a user's coding agent do something harmful | Trust and legal damage | Section 6 design, tests, docs. Never ship a tool that returns raw scraped text outside `get_evidence`. |
| R2 | **Provider cost blow-up** from agent loops or abuse | Margin loss | Same allowance path as dashboard, dry-run guard, rate limits, global cap. Ship dark behind `MCP_SCANS_ENABLED`. |
| R3 | **"2-minute run" is not true** because scans wait for the 5-minute cron and provider time | Weak first impression | Measure in beta. If median is over 3 minutes, add a faster kick (queue or alarm) and show partial results while the scan runs. Until then, do not promise "2 minutes" in public copy; say "minutes". |
| R4 | **OAuth path does not work in a client** (Antigravity unverified; others may differ) | Install fails for part of the market | PAT fallback in A3, per-client e2e pass in D2, document honestly per client. |
| R5 | **Better Auth plugin or Cloudflare OAuth library is not good enough** (not verified today) | Delay on A2 | A1 spike first, go/no-go before committing. |
| R6 | **One-brand schema** blocks agencies, the likely best buyers | Lost sales | Q2. Keep tokens brand-bound so v2 is a migration, not a rewrite. |
| R7 | **Fix quality:** templates give weak or wrong advice, or promise lift AI engines never give | Refunds, bad word of mouth | Start with a small set (llms.txt, Organization JSON-LD, FAQ block). Verify via page check. Say "checks passed" and "visibility change after N samples", never promise rank. |
| R8 | **Spec and client drift** (MCP spec and client docs move fast) | Break installs | Pin protocol version in tests; recheck client docs each quarter; keep install snippets in one file (`docs/mcp.md`). |
| R9 | **SSRF or tenant leak** in new code | Security incident | Section 6, D1 tests, review before beta. |
| R10 | **Collision with the Dodo port and PR #24** (migration numbers, `src/server/index.ts`, `wrangler.jsonc`, billing files) | Merge pain | Make the MCP route a one-line mount in `index.ts`; new files only elsewhere; agree on migration numbers at merge; start C2 only after Dodo merges. |
| R11 | **Directory listing rejected or slow** | Slower reach | Treat listings as bonus; direct URL and docs are the main path. |

---

## 10. What this plan did not check

- Real provider cost per check (needs data from `geo_provider_requests`).
- Better Auth MCP plugin and Cloudflare OAuth provider behaviour (docs not read).
- The full text of the MCP authorization page beyond its first section.
- Official Antigravity MCP docs, Cursor docs pages (redirect or snippet only), Windsurf, VS Code, Gemini CLI, Claude Desktop.
- Dodo credit billing availability on our account.
- The contents of `src/integrations/page-check.ts` beyond a keyword search (SSRF status unknown).
- Whether the v1 competitor routes or the v2 ones feed the current UI.
- No code was run, no tests, no builds, no provider calls.
