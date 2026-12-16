# First report: live test procedure (not run)

Status: **written, not run.** Running it needs the owner's explicit approval, because it makes paid
provider calls. Nothing in this file has been executed. The simulated version of the same flow is
`tests/e2e/first-report.spec.ts` and `tests/e2e/first-report-states.spec.ts` (mocked API and the
synthetic fixture adapter, no provider calls).

Goal: prove on staging, once, that one marketing team can go from a new account to its first
report for one brand with real answers, and that the bill matches the ledger.

## Scope and limits

| Item              | Value                                                                       |
| ----------------- | --------------------------------------------------------------------------- |
| Environment       | Staging only (`wrangler.staging.jsonc`), behind Cloudflare Access           |
| Account           | One internal account, granted by `GEO_INTERNAL_TEST_USER_ID`, expiry ≤ 24 h |
| Market            | One: United States, English (`US-en`), desktop                              |
| Prompts           | Three neutral prompts, written by hand ("Set up without AI")                |
| Engine            | One: **Perplexity**. Claude, OpenAI, Google and Bing stay unselected        |
| Runs              | One manual **Monitor Prompts** run. Daily monitoring off                    |
| Provider calls    | At most 3 Perplexity calls and 3 classifications. 0 SerpApi                 |
| New spend ceiling | **US$1.00** added on top of the cumulative ledger, hard stop                |
| Not in scope      | Checkout, trial, Dodo payments, Claude, page checks, email, production      |

The US$25 figure is `ONBOARDING_SUGGESTIONS_TOTAL_BUDGET_USD`: the lifetime ceiling for AI
onboarding suggestions (website read and prompt drafts). It is **not** a scan budget and does not
cover this test. This procedure uses "Set up without AI", so it spends nothing from that budget.

## 1. Before: snapshot and approval

1. Get the owner's written approval for this exact scope and the US$1.00 ceiling.
2. Take a read-only snapshot of the cumulative staging ledger. Record the output in the run log.

   ```powershell
   npx wrangler d1 execute DB --config wrangler.staging.jsonc --remote --command "SELECT provider, status, count(*) AS n FROM provider_call_reservations GROUP BY provider, status"
   npx wrangler d1 execute DB --config wrangler.staging.jsonc --remote --command "SELECT collector, state, count(*) AS n, sum(max(CAST(reserved_cost_usd AS REAL), COALESCE(CAST(reported_cost_usd AS REAL),0), COALESCE(CAST(estimated_cost_usd AS REAL),0))) AS usd FROM geo_provider_requests GROUP BY collector, state"
   ```

3. Stop if any row has an unknown cost, an unresolved state or a pending job. Reconcile it first
   (see "Inspect and reconcile unknown costs" in `docs/four-engine-staging.md`). Never delete rows
   or release reservations to make room.
4. Write down the provider balances before the test: Perplexity API usage page, and the classifier
   provider's usage page. Take a screenshot of each with the date.

## 2. Configure the bounded test

`GEO_INTERNAL_TEST_LIMITS` and `GEO_INTERNAL_TEST_SPEND_CAP_USD` are **cumulative**. Set them to the
snapshot totals plus this test, never to fresh values. Example, if the snapshot shows 24
observations, 6 OpenAI, 6 Perplexity, 17 SerpApi, 20 classifications and US$4.54 reserved:

| Variable                                    | Value for this test                                                                                 |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `GEO_INTERNAL_TEST_LIMITS`                  | `{"observations":27,"openai":6,"perplexity":9,"serpapi":17,"classifier":23}` (snapshot + 3/0/3/0/3) |
| `GEO_INTERNAL_TEST_SPEND_CAP_USD`           | snapshot USD + `1.00` (example: `5.54`; upper bound 9.54)                                           |
| `GEO_INTERNAL_TEST_PERPLEXITY_MAX_COST_USD` | `0.10` per call, after checking the current Perplexity tariff                                       |
| `GEO_INTERNAL_TEST_PROCESSING_MAX_COST_USD` | `0.002` per classification, after checking the classifier tariff                                    |
| `GEO_INTERNAL_TEST_OPENAI_MAX_COST_USD`     | `0`                                                                                                 |
| `GEO_PROJECT_DAILY_CALL_CAP`                | `3`                                                                                                 |
| `GEO_PROJECT_MONTHLY_CALL_CAP`              | `3`                                                                                                 |
| `GEO_GLOBAL_DAILY_CALL_CAP`                 | `3`                                                                                                 |
| `GEO_SERPAPI_MONTHLY_REQUEST_CAP`           | `0`                                                                                                 |
| `GEO_PROCESSING_PROJECT_DAILY_CAP`          | `3`                                                                                                 |
| `GEO_PROCESSING_GLOBAL_DAILY_CAP`           | `3`                                                                                                 |
| `MAX_PROVIDER_CALLS_PER_CRON_INVOCATION`    | `6` (split with legacy work, so at most 3 GEO items per tick)                                       |
| `GEO_SCANS_ENABLED`                         | `true`                                                                                              |
| `GEO_ANALYSIS_ENABLED`                      | `true`                                                                                              |
| `GEO_CLAUDE_ENABLED`                        | `false`                                                                                             |
| `GEO_PAGE_CHECKS_ENABLED`                   | `false`                                                                                             |
| `GEO_TRIAL_ENABLED`                         | `false`                                                                                             |

Check the ceiling before deploying: `3 × 0.10 + 3 × 0.002 = US$0.306`, which is under US$1.00.
Recalculate if the snapshot or tariffs differ. Pass the values as `--var` overrides on one staging
deploy; keep the committed staging configuration disabled. Set the account grant and expiry through
the interactive prompts in `docs/four-engine-staging.md` section 4.

## 3. Run the flow once

1. Sign in with the internal account. Open `/app/onboarding`, enter the website, choose
   **Set up without AI**, confirm brand and one competitor.
2. Choose one market: United States, English. Add three neutral prompts by hand. Finish.
3. In **Settings → Monitoring**, keep only **Perplexity** selected, daily monitoring off. Save. The
   page must show `3 active prompts × 1 engines = 3 checks`.
4. On **Overview**, read the line under "Get started with monitoring". It must name Perplexity and
   say `This check uses 3 prompts × 1 engine = 3 checks`. Click **Monitor Prompts** once.
5. If the click shows an error, click **Monitor Prompts** once more only. The page keeps the same
   request id, so the server replays the saved run. Do not reload and click again.
6. Wait until the run shows `3 of 3 observations saved · completed` (or a settled partial/failed
   run). Do not start another run.

## 4. Check the result

Record each item in the run log as pass/fail with a screenshot.

- **Answers**: three rows, one per prompt, engine Perplexity, capture time in the last 7 days. Open
  each answer and its sources; links open the cited pages.
- **Reports** (`/app/report`): period "Last 7 days", "3 saved answers", the brand mention line
  ("mentioned in X of Y eligible daily samples") or the "no eligible samples" line when analysis is
  incomplete. Zero mentions and no data must read differently.
- **CSV**: **Export CSV** downloads `citescout-visibility-report.csv`. Brand-mention rows equal Y,
  rows with `Present = Yes` equal X, every row says Perplexity and period 7.
- **PDF**: **Print / Save PDF** opens the browser print dialog. Save as PDF. The PDF hides the
  buttons and shows the summary and "Method and limitations".
- **Reopen**: sign out, sign in again, open Answers and Reports. Same counts, same dates.
- **Quota**: Overview → Monitoring details shows `3 / … today`. Not 6.

## 5. Stop conditions

Stop at once, disable collection (`GEO_SCANS_ENABLED=false`, `GEO_ANALYSIS_ENABLED=false`) and
redeploy staging when any of these happens:

- A second run appears, or more than 3 new reservations or 3 new classifications exist.
- Any request has an unknown cost, a `submission_uncertain` item, or an unresolved ledger state.
- The ledger or a provider page shows more than US$1.00 new spend, or more than the per-call ceiling.
- A provider error repeats. Do not retry automatically; inspect `/api/v2/geo/runs/:id/attempts`.
- Any page shows data from another account, or counts that disagree between Answers, Reports and CSV.
- The grant expiry passes.

## 6. After: billing check and shutdown

1. Run the two snapshot queries again. The difference must be at most 3 Perplexity reservations,
   3 classifications, 0 SerpApi and ≤ US$1.00.
2. Compare with the provider usage pages from step 1.4. Record reported cost per request. Reconcile
   any unknown cost with `POST /api/operator/geo/cost` before closing the test.
3. Check the Dodo dashboard: no new checkout, subscription or charge was created.
4. Disable collection and analysis, redeploy staging, delete `GEO_INTERNAL_TEST_USER_ID` and
   `GEO_INTERNAL_TEST_EXPIRES_AT`. Keep the evidence and ledger rows.
5. Write the result in `docs/validation/` with the date: what passed, what failed, the real cost,
   and the screenshots. Label it as a live result, separate from the simulated e2e evidence.
