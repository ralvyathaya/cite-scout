# MCP and Dodo merge notes

Date: 2026-12-14. Result of a trial merge in a scratch worktree: `origin/codex/dodo-billing` (PR #25) into `origin/codex/mcp-v1`. Nothing was pushed. Neither branch was changed.

## Result

Only 2 files conflict. Both are mechanical. 6 other files that you expected to conflict merged on their own.

| File | Result | What to do |
|---|---|---|
| `migrations/meta/_journal.json` | **Conflict** | Keep both entries, Dodo first. `idx 14` = `0014_dodo_billing`, then `idx 15` = `0015_mcp_tokens`. The `when` values already sort in that order. |
| `tests/integration/check-v2.ts` | **Conflict** | In the migration name list keep both: `'0014_dodo_billing',` then `'0015_mcp_tokens',`. |
| `migrations/meta/0015_snapshot.json` | Merges silently but is **wrong** | Two edits, see "Snapshot fix" below. |
| `src/db/schema.ts` | Auto-merged | Dodo adds `billingProvider` on `subscriptions`, MCP adds two tables at the end. No overlap. |
| `src/server/config.ts` | Auto-merged | Different keys (`DODO_*` and `MCP_*`). |
| `wrangler.staging.jsonc` | Auto-merged | Dodo edits it. MCP did not touch it. |
| `wrangler.jsonc` | No conflict | Only MCP changes it (`MCP_ENABLED`, `run_worker_first`). |
| `src/client/pages/BillingSettings.tsx` | Auto-merged | Dodo and MCP edit different places (MCP adds the `AiTools` card). |
| `src/server/account-deletion.ts` | Auto-merged | Dodo rewrites the billing part. MCP adds two `DELETE` statements. They sit in separate places. |
| `src/server/index.ts` | Auto-merged | Both add routes. |

## Snapshot fix (needed, not a text conflict)

`0015_snapshot.json` was generated from the tree without Dodo. After the merge it has two problems:

1. `prevId` is `674383ac-a7de-4d01-9758-840519f6c3bd` (the 0013 snapshot). It must be the 0014 snapshot id: `7446de5c-83a3-4244-a007-e7ba27d487d1`.
2. Its `subscriptions` table has no `billing_provider` column. Without it, `drizzle-kit generate` makes a bogus `0016` that repeats `ALTER TABLE subscriptions ADD billing_provider` and fails on a database that already ran 0014. Add this block to `tables.subscriptions.columns` in `0015_snapshot.json`:

```json
"billing_provider": {
  "name": "billing_provider",
  "type": "text",
  "primaryKey": false,
  "notNull": true,
  "autoincrement": false,
  "default": "'lemonsqueezy'"
},
```

## Steps

1. Create a scratch branch from `codex/mcp-v1` (or from `master` after both PRs land; then only steps 3 to 6 apply).
2. `git merge origin/codex/dodo-billing`.
3. Resolve `_journal.json` and `check-v2.ts` as in the table.
4. Apply the two snapshot edits above.
5. Run `npx drizzle-kit generate`. Expected answer: "No schema changes, nothing to migrate". If it creates a `0016` file, delete it and the `0016_snapshot.json`, and re-check step 4.
6. Run `npx tsc -p tsconfig.worker.json --noEmit`, `npm run check:v2`, and the MCP integration tests.
7. Commit. No migration file is renamed: Dodo keeps 0014, MCP keeps 0015.

If PR #25 merges first and MCP is re-chained later, the same steps apply with MCP as the side that merges second. If MCP merges first, Dodo's `_journal.json` entry is the one that moves, and the idx must still be 14 before 15, so Dodo would need `idx 14` inserted before the MCP entry.

## Existing staging database

Staging recorded the Dodo column under `0012_dodo_billing.sql` before the final migration numbering. Check the target database's migration ledger and `subscriptions.billing_provider` before applying migrations. If the earlier SQL matches the canonical migration and the column matches its type, default, and nullability, record `0014_dodo_billing.sql` as already applied in staging while retaining the old ledger row. Take a D1 restore bookmark first. Apply the remaining migrations with the staging config, then check that `0013_project_markets.sql`, `0014_dodo_billing.sql`, and `0015_mcp_tokens.sql` are all recorded.

New databases and databases without the earlier Dodo migration use the normal migration command.

## What was checked in the trial merge

- After steps 3 to 5: `drizzle-kit generate` reported no schema changes.
- `npx tsc -p tsconfig.worker.json --noEmit`: only errors were the missing `@modelcontextprotocol/sdk` package (a stale `node_modules` in the shared folder), not merge errors.
- `npm run check:v2`: passed.
- `tests/integration/mcp-read.test.ts` and `mcp-mount.test.ts`: 10 of 10 passed with Dodo code present.

## Not checked

- `mcp-handler.test.ts` and the new security tests were not run on the merged tree (the SDK package was missing there).
- Dodo entitlement was not tested through MCP with a Dodo-provider subscription row. MCP reads entitlement only through `paidAccess` and `userPlan` in `src/server/mcp/entitlement.ts`. Dodo changes `scan-policy.ts` and `payments.ts`. After the merge, add one test that seeds a `billing_provider='dodo'` subscription and expects `allowed: true`.
