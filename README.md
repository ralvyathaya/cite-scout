# CiteScout

**Know when AI recommends your competitors instead of you.**

CiteScout turns stored AI visibility observations into evidence, diagnoses, Owned/Earned tasks, completion pins and comparable follow-up for founders and marketing teams. The existing subscription is $19/month; it does not establish an affordable four-engine production allowance.

> GEO collectors use the real Perplexity Agent API and optional DataForSEO Google AI Overview, ChatGPT Search and Bing Copilot Answers captures. Missing collectors are explicitly unavailable. API observations are nondeterministic and do not promise consumer-chat parity or deterministic rankings. Production GEO capture, classification and page checks remain disabled pending live release gates.

See [GEO operations](docs/geo-operations.md), [provider audit](docs/geo-provider-audit.md) and [evaluation status](research/geo-evaluation-report.md) for the current configuration and activation blockers.

## Architecture

One TypeScript repository and one Cloudflare Worker deployment:

- React 19, Vite, React Router, Tailwind CSS
- Hono API routes and Worker handlers
- Workers Static Assets for the SPA
- D1 through the `DB` Worker binding
- Drizzle schema and generated SQL migrations
- Better Auth magic links, Resend, and Turnstile
- Perplexity Agent API behind `ObservationProvider`
- Optional native DataForSEO task collectors; Clef Flash through Workers AI, explicit Clef alternative and optional Jev classifier
- Hosted checkout, signed webhooks, and customer portals for Dodo Payments
- Five-minute Cron Trigger for bounded scheduling, saved-task polling and processing
- Vitest, Cloudflare Vitest plugin, and Playwright

D1 was chosen instead of Supabase or Convex because it keeps authentication, product data, quotas, and scheduled coordination in the same Cloudflare deployment with no external database connection pool or additional platform.

See [docs/architecture.md](docs/architecture.md).

## Local development

Requirements: Node 22.12+ and npm.

```powershell
npm install
if (-not (Test-Path -LiteralPath '.dev.vars')) { Copy-Item .dev.vars.example .dev.vars }
npm run cf:typegen
npm run db:migrate:local
npm run dev
```

Local configuration has `EXTERNAL_INTEGRATIONS_ENABLED=false`, GEO flags disabled and GEO budgets zero. Open `http://localhost:5173/app/overview?fixture=1` for the interactive synthetic workspace. Its persistent banner, separate browser-memory store and intercepted workspace API keep provider, classifier and billing requests out of this flow; fixture requests on non-localhost hosts fail closed. Refresh resets its data; Exit fixture clears its session marker. Production fails closed when test authentication is enabled. Local Wrangler intentionally has no `AI` binding; production Wrangler declares `AI`, so enabling production classification can incur inference cost.

**Never commit `.dev.vars`. Never put secrets in `wrangler.jsonc`. Never expose the Perplexity or Dodo API key to browser code.**

The production build deletes any local secret file (`.dev.vars`, `.env*`) from the output and fails the
build if one survives, so local credentials cannot reach a deployable artifact.

## Cloudflare and D1 deployment

Authenticate and create the production database:

```bash
npx wrangler login
npx wrangler d1 create promptwatch
```

Review the D1 IDs in both Wrangler files for the intended account. For the production database, review/apply migrations explicitly with the production config, then deploy:

```bash
npm run cf:typegen
npx wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc
npm run deploy
```

`npm run deploy` targets production via `wrangler.production.jsonc`
(`wrangler deploy --config wrangler.production.jsonc`), which attaches the
`cite-scout.com` custom domain, enables external integrations, and schedules the five-minute
Cron Trigger. `wrangler.jsonc` stays local-dev friendly and is the only file the
Cloudflare Vite plugin reads — it ignores `env` blocks, which is why production
lives in a separate file. `npm run dev` is unaffected.

Production secrets can only be set after the first deploy creates the Worker:

```bash
wrangler secret put PERPLEXITY_API_KEY --config wrangler.production.jsonc
wrangler secret put BETTER_AUTH_SECRET --config wrangler.production.jsonc
wrangler secret put RESEND_API_KEY --config wrangler.production.jsonc
wrangler secret put TURNSTILE_SECRET_KEY --config wrangler.production.jsonc
wrangler secret put OPERATOR_SECRET --config wrangler.production.jsonc
```

(Dodo secrets, `DODO_PAYMENTS_API_KEY` and `DODO_PAYMENTS_WEBHOOK_KEY`, follow the same pattern.)

### Sentry monitoring

Set the Worker secrets `SENTRY_DSN` (the `citescout-server` DSN) and
`SENTRY_FRONTEND_DSN` (the `citescout-frontend` DSN). Locally use `.dev.vars`.
Each SDK turns on only when its DSN is set; with neither, Sentry is fully off.
The Worker sends only the public frontend DSN to the browser through
`/api/public-config`, and the browser loads the Sentry chunk only then. The CSP
`connect-src` adds the frontend DSN's ingest host only when it is set.

Events use `DEPLOYMENT_ENV` as the environment and the Worker version as the
release. Tracing samples 10%. Default PII, Session Replay and breadcrumbs are off.
Source map upload is not configured yet.

## Preview and dogfood testing

`npm run deploy:preview` uploads a version without touching production traffic and
moves the stable `staging` alias to it (find the URL under dashboard → Workers &
Pages → citescout → Deployments). Full ritual, golden rules, and the launch gate
live in [docs/dogfood.md](docs/dogfood.md). Two hard limits: full login only works
on hostnames configured for the environment's Turnstile and OAuth clients, and
preview URLs expose no logs — debug locally.

Remote migrations are an explicit operator step. Review SQL and backup/restore strategy first. The Cron Trigger runs at `*/5 * * * *` UTC. `MAX_PROVIDER_CALLS_PER_CRON_INVOCATION` bounds the collector work limit; it is not an end-to-end D1 query or dollar-cost cap. GEO production activation requires the separate gates in the operations document.

## Secrets and configuration

Set every production secret interactively (after the first deploy creates the Worker):

```bash
npx wrangler secret put PERPLEXITY_API_KEY --config wrangler.production.jsonc
npx wrangler secret put DODO_PAYMENTS_API_KEY --config wrangler.production.jsonc
npx wrangler secret put DODO_PAYMENTS_WEBHOOK_KEY --config wrangler.production.jsonc
npx wrangler secret put BETTER_AUTH_SECRET --config wrangler.production.jsonc
npx wrangler secret put RESEND_API_KEY --config wrangler.production.jsonc
npx wrangler secret put TURNSTILE_SECRET_KEY --config wrangler.production.jsonc
npx wrangler secret put OPERATOR_SECRET --config wrangler.production.jsonc
```

Set production values for `APP_URL`, Dodo brand, business and product IDs, `RESEND_FROM_EMAIL`, `TURNSTILE_SITE_KEY`, and reviewed caps in production Wrangler. Optional GEO collectors need server-side `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD`; only the optional Jev selection needs `TYPESAFE_API_KEY`. Clef Flash/Clef use the `AI` binding. See the operations document for all GEO flags, defaults and budgets.

## Perplexity Agent API

CiteScout uses `POST https://api.perplexity.ai/v1/agent` with bearer authentication and the current `fast` preset. The preset is the least-depth supported citation-oriented configuration selected for the MVP. The actual model returned by Perplexity, preset, usage, response ID, citations, and answer are stored. Re-check [models](https://docs.perplexity.ai/docs/agent-api/models) and [pricing](https://docs.perplexity.ai/docs/getting-started/pricing) before production launch because dynamic presets can change.

The stable instruction is neutral; tracked brands and competitors are never injected. Retries are bounded to timeout, 408, 429, and transient 5xx errors.

## Claude (Anthropic Messages API)

Claude (`claude_web_search`) uses `POST https://api.anthropic.com/v1/messages` with `claude-sonnet-5-5` and the web search tool. It is in every public plan as an **opt-in** engine: new projects default to the other three engines, so one round fits the daily checks. The flag is on in `wrangler.production.jsonc` and off in staging and local. In production it is available only when all three of these hold; otherwise Settings shows it as unavailable with the server's reason and it cannot be selected:

1. `ANTHROPIC_API_KEY` is a Worker secret: `npx wrangler secret put ANTHROPIC_API_KEY --config wrangler.production.jsonc`.
2. `GEO_CLAUDE_ENABLED` is `"true"` in `wrangler.production.jsonc` `vars`.
3. `GEO_PRODUCTION_COST_POLICY` has a `requestCeilingsUsd.anthropic_messages` entry, the USD reserved per Claude request (for example `0.25`). Each request counts against the policy's global and per-project monthly USD and request caps, like every other collector.

The recorded cost is an estimate (`anthropic-sonnet-5-5-web-search-2026-10-20`, never an invoice): US$2 per million input tokens, US$10 per million output tokens, US$0.01 per web search. Output is capped at 4096 tokens. Staging keeps the owner-test path: `GEO_INTERNAL_TEST_USER_ID`, `GEO_INTERNAL_TEST_ANTHROPIC_REQUEST_CAP` and `GEO_INTERNAL_TEST_ANTHROPIC_MAX_COST_USD`. Claude never runs in local development.

## Better Auth, Resend, and Turnstile

Better Auth uses the Drizzle adapter and D1 core tables. Magic links are hashed, single-use, and expire. Production cookies are Secure, HttpOnly, and SameSite Lax. Configure a verified Resend domain and use its address in `RESEND_FROM_EMAIL`.

Create a Turnstile widget for local and production hostnames. Login requests must be verified server-side through Siteverify; a client success state is never trusted. Production expected hostnames must not include localhost.

### Google sign-in locally and in production

The Google button is visible immediately. Clicking it starts the server-side OAuth flow;
missing credentials or a failed request show an error without removing email sign-in.
The initial public-config request is still needed for email verification, but does not gate Google.

Store `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the ignored `.dev.vars` for local
development, and in Worker secrets for each deployed environment. Use `npm run dev` for
real local OAuth: `npm run preview` serves the secret-free build and does not load these
credentials. To use the same port as the UI review, run
`npm run dev -- --host 127.0.0.1 --port 4173 --strictPort` instead of preview.

In the Google Cloud Console, register the exact authorized redirect URIs for that OAuth client:

- `http://localhost:5173/api/auth/callback/google` (development)
- `http://localhost:4173/api/auth/callback/google` (local review)
- `https://staging.cite-scout.com/api/auth/callback/google` (staging client)
- `https://cite-scout.com/api/auth/callback/google` (production client)

If using `127.0.0.1` instead of `localhost`, register that exact URI too. Local development
accepts only those two loopback hosts on ports 5173 and 4173. Staging/production always
use their configured `APP_URL` and do not trust localhost. If the Google consent screen is
in Testing mode, add your Google account as a test user. A successful local login uses
local D1 data; it does not grant access to your staging project. Automated OAuth tests use
synthetic credentials and intercepted authorization pages, without calling Google.

### Website-first project setup

New accounts can set up a project without contacting the founder: enter a website first,
then review/edit suggested brand, one to three competitor candidates and three buyer questions.
Manual setup remains available when suggestions are disabled or the homepage cannot be read.
Questions do not need to have been checked in Perplexity beforehand. Unenrolled accounts
save setup without starting a check, enrolling in a trial, or enabling a daily schedule.
Monitoring still requires its existing access, provider configuration and quota. The existing
enrolled trial flow retains its explicit review and baseline action.

Automatic drafts use the existing server-side `OPENAI_API_KEY` and a separate
`ONBOARDING_SUGGESTIONS_DAILY_CAP` and `ONBOARDING_SUGGESTIONS_TOTAL_BUDGET_USD`,
which default to **0** in all environments. Apply
`0011_onboarding_suggestions.sql` to the intended D1 before enabling a positive cap.
The cap counts reserved attempts globally per UTC day, with an additional three-attempt
account limit. The total budget retains US$0.01 per reserved attempt across accounts and
UTC days, including failed attempts and deleted accounts; it does not reset daily.
Saved drafts remain available to their owner for the same website/parser version even
when new generation is disabled or its key is absent. Their original timestamp stays visible.
This is separate from GEO monitoring budgets and never enables a scan.
The active staging owner can open **Settings → Review onboarding** (or
`/app/onboarding?review=1`) with their existing account. It starts an empty review
form and uses a separate suggestions cache within the same allowance. **Finish review**
does not save/replace a project or start checks; **Start again** resets the form.
Both the UI and suggestions endpoint restrict review mode to the active staging owner.
See [suggestion methodology, limits and AI change review](docs/validation/2026-10-17-onboarding-suggestions.md).

## Dodo Payments setup

1. In Dodo test mode, create recurring USD products for the [plans you intend to sell](src/shared/plans.ts). Match the listed price and billing interval. Use zero trial days and no product-level discounts or purchasing power parity.
2. Set `DODO_PAYMENTS_TEST_MODE=true`, `DODO_PAYMENTS_BRAND_ID`, and `DODO_PAYMENTS_BUSINESS_ID`. Add `DODO_PAYMENTS_PRODUCTS` as a JSON string, such as `{"test":{"starter":{"month":"pdt_TEST_STARTER_MONTH","year":"pdt_TEST_STARTER_YEAR"}}}`. Only mapped options are available for new checkout.
3. Store `DODO_PAYMENTS_API_KEY` and `DODO_PAYMENTS_WEBHOOK_KEY` as Worker secrets. Register `POST https://YOUR_APP/api/webhooks/dodo` in that Dodo environment. Enable `subscription.active`, `subscription.updated`, `subscription.renewed`, `subscription.on_hold`, `subscription.paused`, `subscription.unpaused`, `subscription.plan_changed`, `subscription.cancelled`, `subscription.failed`, `subscription.expired`, `payment.succeeded`, and `refund.succeeded`. Enable `subscription.past_due` if it is available for the account.
4. Apply the D1 migration before deploying the Worker. Staging requires test mode. On the existing staging Access application, open **Destinations → Manage public paths** and add the exact pattern `/api/webhooks/dodo`. An exact-path Bypass application paired with an owner-only rule for `/api/webhooks/dodo/*` also works.
5. Enable `BILLING_PLANS_ENABLED` for test checkout. Verify payment, webhook delivery, monitoring access, and the customer portal before switching production to the live Dodo credentials and `live` product map. Keep the provider keys and product IDs separate across environments.

Checkout redirects only show confirmation in progress. Verified subscription state controls monitoring access.

See the [Dodo checkout API](https://docs.dodopayments.com/api-reference/checkout-sessions/create) and [Dodo webhook events](https://docs.dodopayments.com/developer-resources/webhooks/intents/webhook-events-guide).

Portal URLs are fetched on demand and never persisted because they expire.

## Billing reconciliation

Use the operator-protected reconciliation endpoint with `Authorization: Bearer $OPERATOR_SECRET` and either an internal user ID or provider subscription ID. It retrieves current state from the subscription's provider and validates the configured IDs, mode, and ownership.

## Cost controls

- Legacy global provider calls: 150/day in both checked-in Wrangler configs
- Per user: 350/month
- Cron: 20 calls/invocation
- Legacy unpaid trial: maximum 3 prompt calls; V2 preserves a frozen three-question baseline and eligible follow-up with bounded attempts
- Paid project: maximum 10 prompt observations/UTC day
- One project, 10 enabled prompts, 3 competitors

These are legacy limits, not a four-engine GEO entitlement. GEO collector daily/global/monthly and processing daily caps are all zero by default. Usage reports distinguish reported collector cost, estimated classifier cost and attempts with unknown cost; no real live workload cost has been measured. Local maximum-scope acceptance now preserves forty items/reservations within fifty prepared statements. Full authenticated/cron maximum scope is not validated on live D1 Free; local no-cost tests do not establish a free production deployment.

Reservations and trial/manual gates are claimed in conditional D1 batches before provider calls. Failed/ambiguous attempts remain consumed; GEO ambiguous submission is never automatically reposted. Deleting prompts or accounts does not delete usage reservations. Apply the ordered migration chain through `0009`, preserving the `0001` nullable ownership/accounting migration and V2 frozen trial context; see GEO operations for retention and remote migration instructions. Usage deleted before the retention migration cannot be reconstructed, and migration never resets trial eligibility.

## Mention heuristics

Legacy detection is deterministic and uses Unicode-safe normalization, token boundaries, canonical domains and optional aliases. GEO analysis uses Clef Flash by default with native typed questions and probabilities. Probabilities are model outputs, not measured accuracy. Classification failure preserves the original capture; all diagnoses require review. Metrics use explicit eligible samples and coverage, with frozen context/cohorts; completion pins describe correlation, not causal uplift or financial ROI.

## Tests

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test:unit
npm run test:integration
npm run build
npm run test:e2e
```

Coverage includes deterministic normalization and mention matching, metric formulas and insufficient-data
behaviour, subscription entitlement transitions, provider prompt neutrality and bounded retries, webhook
signature verification over exact raw bytes, D1 constraint and cascade behaviour, one-observation-per-day
uniqueness, multi-tenant authorization guards, and public/mobile/accessibility browser flows.

### Continuous integration

[CI](.github/workflows/ci.yml) runs on pull requests to `master`, pushes to `master`, and manual dispatch. Its `Checks` job uses locked dependencies and Node 22 to run typecheck, lint, unit and local Worker integration tests, `check:v2`, migration metadata checks, build, and desktop/mobile Chromium tests. Browser failure evidence is retained for seven days.

CI leaves API credentials empty, generates disposable auth, Turnstile and webhook signing secrets, and uses fixture/mock providers; no production credentials or deployment steps are configured. A successful run validates application behavior, not live collector fidelity, classifier accuracy or provider cost. Review the `Checks` result before merging. Required-check enforcement depends on the repository's GitHub branch-protection entitlement; the current private account returns an upgrade-required response.

## Account deletion

Deletion requires sign-in within 15 minutes and explicit confirmation of permanent removal and forfeited remaining access. Provider-confirmed cancelled or expired subscriptions can be deleted immediately. Renewable, paused, or payment-problem subscriptions must first be cancelled in the portal. Product data and sessions are removed atomically with the local subscription; anonymous usage accounting and minimal retired billing identifiers remain.

## Collector contract

An additional GEO collector must preserve neutral prompting, identify engine/surface/collector, validate actual target answers and distinguish retrieved links from answer/element/verified inline references. Generic Serper SERP or Tavily search/extract cannot be relabeled target AI answers. These discovery options were audited and remain unwired in this bounded MVP; production never silently falls back to fixtures.

## Known limitations

- One project per account.
- Real GEO surface availability depends on configured collectors and completed live gates; DataForSEO is optional for local/MVP use.
- Directional observations, not exact rankings.
- No team accounts; original GEO parsed provider JSON is available through tenant-protected raw downloads.
- Real classifier quality, p50/p95 latency and workload cost remain unmeasured; no sub-50 ms claim.

## Real validation quotes

_Intentionally empty until genuine customer validation is collected._

## License

MIT — see [LICENSE](LICENSE).
