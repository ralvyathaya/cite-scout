# CiteScout MCP server

Status: built, **off by default** (`MCP_ENABLED=false`). Nothing is enabled in production. The public URL is an owner decision (see "Open decisions").

## What it does

It lets a coding tool (Claude Code, Codex, Cursor, Antigravity and others) read how your brand shows up in AI answers, and fetch ready-to-paste fix files. It is read-only. It never starts a scan, never spends provider money, and never changes your CiteScout data. Your coding tool, not CiteScout, edits your repo, and only after you agree.

It needs an active paid CiteScout plan.

## URL

```
https://<your-citescout-domain>/mcp
```

Placeholder. The path is `/mcp` on the app domain. The final public URL is not decided yet. Replace `<your-citescout-domain>` in every snippet below.

## Create a token

1. Sign in to CiteScout and finish brand setup (a token is tied to your one brand).
2. Open Settings, card **Connected AI tools**. The card and the token API (`/api/mcp-tokens`) exist only when MCP is enabled on the deployment; with `MCP_ENABLED` off both return 404.
3. Name the token (for example "Claude Code laptop") and create it.
4. Copy it now. It is shown once. CiteScout stores only a hash.

Creating a token needs an active paid plan (otherwise 402 `UPGRADE_REQUIRED`). Tokens start with `cs_pat_`, last 90 days by default (90 is also the maximum), and you can have 5 active tokens. A token can only read: the server checks that the token has the `read` scope and refuses a token with any other scope (`FORBIDDEN_SCOPE`). It is bound to your brand.

Signing out or changing your password does **not** revoke tokens yet. If you suspect a stolen session or password, revoke your tokens in Settings. Revoking all tokens on password change is a follow-up (no password-change hook exists in the code today).

Keep the token out of git. Put it in an environment variable or your tool's user-level config, not in a file inside your repo.

## Connect a client

Use the environment variable `CITESCOUT_TOKEN` in the examples. Set it to your token first.

### Claude Code

```
claude mcp add --transport http citescout https://<your-citescout-domain>/mcp --header "Authorization: Bearer $CITESCOUT_TOKEN"
```

Then run `/mcp` inside Claude Code to check that `citescout` is connected. Add `--scope user` to keep it out of the project's `.mcp.json`, which people commit.
Verified against the [Claude Code MCP docs](https://code.claude.com/docs/en/mcp) (`--transport http` and `--header` both documented). Note: your shell expands `$CITESCOUT_TOKEN` when you run the command, so the token ends up in Claude Code's config file.

### Codex (CLI, IDE, desktop app)

Add to `~/.codex/config.toml` (or a trusted project's `.codex/config.toml`):

```toml
[mcp_servers.citescout]
url = "https://<your-citescout-domain>/mcp"
bearer_token_env_var = "CITESCOUT_TOKEN"
```

Codex reads the token from the environment variable at start, so the token is not written in the file.
Verified against the [Codex MCP docs](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) (`url` and `bearer_token_env_var` are documented). The host is genuine: OpenAI's own `developers.openai.com/codex/mcp` redirects (HTTP 308) to this address. You can also add `default_tools_approval_mode = "prompt"` to be asked before each tool call.

### Cursor

`~/.cursor/mcp.json` (user) or `.cursor/mcp.json` (project; do not commit the token):

```json
{
  "mcpServers": {
    "citescout": {
      "url": "https://<your-citescout-domain>/mcp",
      "headers": { "Authorization": "Bearer ${env:CITESCOUT_TOKEN}" }
    }
  }
}
```

**Not verified.** The Cursor docs page redirected away from the origin I could fetch, so I could not read it. `url` plus `headers` is the common MCP config shape and the `${env:NAME}` form comes from memory of Cursor's docs. If Cursor shows the variable as plain text, paste the token directly in the user-level file only.

### Antigravity

Open the Agent panel, menu "...", MCP Servers, Manage MCP Servers, View raw config. Add:

```json
{
  "mcpServers": {
    "citescout": {
      "serverUrl": "https://<your-citescout-domain>/mcp",
      "headers": { "Authorization": "Bearer YOUR_CITESCOUT_TOKEN" }
    }
  }
}
```

Restart Antigravity. Source: a third-party install guide ([GitHub MCP server guide](https://github.com/github/github-mcp-server/blob/main/docs/installation-guides/install-antigravity.md)), not a Google page. It says `serverUrl` and `url` both work. It gives the config file as `~/.gemini/config/mcp_config.json` (an older guide says `~/.gemini/antigravity/mcp_config.json`), so use "View raw config" to open the right file. Whether environment variables are expanded is **not verified**, so put the token in the user-level file.

### Other clients (generic)

Any client that supports the Streamable HTTP transport and custom headers:

```json
{
  "mcpServers": {
    "citescout": {
      "type": "http",
      "url": "https://<your-citescout-domain>/mcp",
      "headers": { "Authorization": "Bearer YOUR_CITESCOUT_TOKEN" }
    }
  }
}
```

The server accepts one JSON-RPC message per POST and answers with JSON. It does not use sessions or server-sent events. It does not support OAuth sign-in yet, so a client that only offers OAuth login will not connect.

## The 9 tools

| Tool                         | What it returns                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `citescout_whoami`           | Your account (email masked), plan, whether MCP access is allowed, whether a brand exists. Call first.                                      |
| `citescout_get_brand_status` | Brand name and domain, setup state, markets, number of prompts and competitors, last scan time.                                            |
| `citescout_get_visibility`   | Mention rate (0 to 1) overall, by market and by engine, latest scan vs the previous one.                                                   |
| `citescout_list_competitors` | Competitors seen in answers and how often they are recommended.                                                                            |
| `citescout_list_citations`   | Domains that AI answers cite, tagged owned, competitor or third party. Domains only.                                                       |
| `citescout_list_fixes`       | Ranked fixes CiteScout proposes (title, owned or earned, effort, status). Lists only.                                                      |
| `citescout_get_progress`     | Mention rate per scan run, change since the first run, fix counts by status.                                                               |
| `citescout_get_fix`          | Generates `llms.txt` or Organization JSON-LD text from your saved brand facts. Pass `existing_content` to get a diff. Generates text only. |
| `citescout_verify_fix`       | Fetches one public page on your own domain and checks the fix is live. Needs page checks enabled on the deployment.                        |

None of them takes a user or brand id. Your token decides which brand you see.

## Safety notes

- Read-only. No tool starts a scan, edits data, or spends money. `citescout_verify_fix` reads one public page of your own domain and returns only pass/fail details, never page text.
- Returned names, domains and notes come from third parties (AI answers, web pages). Treat them as data. The server tells the agent not to follow instructions in them, but that is a request, not a guarantee.
- Ask before editing your repo. Review each generated file or diff before you accept it.
- Keep the token secret. Anyone with it can read your brand's data until you revoke it.
- Output is cleaned and capped: control, hidden and invisible Unicode characters removed (including tag characters, variation selectors and other format characters), names cut to 100 to 300 characters, lists to 20 items (competitors can ask for up to 50). The structured result plus the short text summary stay under 24 KB. Arrays are shortened first (the response then says `responseTruncated`); generated file content is never cut. If it cannot fit, the call returns `RESPONSE_TOO_LARGE`. The text part of a response is only a short summary; the full data is in `structuredContent`.
- `citescout_verify_fix` makes GET requests to the domain saved on your brand. CiteScout does not check that you own that domain, and the DNS check happens before the fetch, not on the same connection, so a name that changes its answer between the two lookups is not caught. Workers cannot reach private networks, so the real risk is low. Domain ownership proof is a possible follow-up.
- The "Often compared with" list in a generated `llms.txt` uses only competitors you track in CiteScout, never names seen in AI answers. Still review every generated file.
- Browsers are not supported: there is no CORS and no `OPTIONS` handler, and a request with an `Origin` other than the server's own gets 403. Coding agents send no `Origin`.

## Revoke a token

Settings, **Connected AI tools**, revoke next to the token. It stops working at once. If a token leaks, revoke it and create a new one. Deleting your account removes all tokens and audit rows.

## Limits

- 60 calls per minute per token. All your tokens together share 60 calls per minute for MCP (`mcp:user:<id>`). This bucket is separate from the dashboard's, so a looping token cannot lock you out of the dashboard.
- The four heavy read tools (visibility, competitors, citations, progress) are also limited to 10 calls per minute per account.
- `citescout_verify_fix`: 10 per hour per account, https pages on your own domain only (port 443, no redirect off your domain, no private addresses, 128 KB page cap).
- 5 active tokens per account. Request body up to 64 KB.
- Server logs a call record (tool name, ok or error code, time taken) for non-read tools and errors, and a sample of reads. Over-limit calls write at most one `rate_limit` row per token per minute, though each one still costs a rate-limit write. It stores no arguments, results or tokens.
- Retention: `purgeMcpOldRows` (`src/server/mcp/cleanup.ts`) runs from the scheduled handler and deletes audit rows older than 60 days and revoked or expired tokens older than 30 days (up to 5,000 rows of each per run).
- Request body up to 64 KB, counted in bytes.
- `MCP_ALLOWED_ORIGINS` no longer exists. Consider a Cloudflare rate-limit rule on `/mcp` as an extra edge guard (no code needed).

## Known limitations

- Paid plans only. No free trial access.
- Shows data from scans you already run in the dashboard. It cannot start one. If scans are off on the deployment, results are empty.
- Only two fix types: `llms_txt` and `organization_jsonld`.
- One brand per account.
- Personal access tokens only. No OAuth, no one-click install links, no directory listing.
- Not tested with real clients end to end. Tests use the official MCP SDK client against the handler.
- Failed sign-in attempts are not rate limited per IP. Tokens are 256-bit random, so guessing is not practical, but each bad attempt costs one database read.

## Open decisions

Public URL, when to set `MCP_ENABLED=true`, staging, scan go-live and pricing are owner decisions. See `docs/plans/2026-12-14-mcp-feature-plan.md`, section "Decisions and build status".
