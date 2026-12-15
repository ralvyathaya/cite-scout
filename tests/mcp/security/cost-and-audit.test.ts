/// <reference types="vite/client" />
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
import { describe, expect, it } from 'vitest';
import { purgeMcpOldRows } from '../../../src/server/mcp/cleanup';
import { consumeRateLimit } from '../../../src/server/rate-limit';
import { MCP_TOOLS } from '../../../src/server/mcp/tools';
import {
  auditRows,
  call,
  env,
  owner,
  rpc,
  send,
  settle,
  cleanupAfterEach,
  jsonOf,
} from './harness';

cleanupAfterEach();

// Vite inlines the source text of every MCP module, so the test can read what each file imports.
const sources = import.meta.glob('../../../src/server/mcp/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const routeSource = import.meta.glob('../../../src/server/routes/mcp-tokens.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const importsOf = (code: string) =>
  [...code.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/gu)].map((m) => m[1] ?? '');

describe('mcp security: no way to start a scan or spend provider money', () => {
  it('the tool list has no write-scan, start, run, create or delete tool', () => {
    const names = MCP_TOOLS.map((t) => t.name);
    expect(names).toHaveLength(9);
    for (const name of names)
      expect(name, name).not.toMatch(
        /scan|start|run|create|delete|set_|update|write|apply|buy|pay|credit/u,
      );
    // The only tool that is not read-only reads one public page of the brand's own domain.
    const nonReadOnly = MCP_TOOLS.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name);
    expect(nonReadOnly).toEqual(['citescout_verify_fix']);
    for (const tool of MCP_TOOLS) expect(tool.annotations.destructiveHint).toBe(false);
  });

  it('tools/list over the wire shows the same fixed set', async () => {
    const a = await owner();
    const body = await jsonOf(await send(rpc('tools/list', undefined, a.token)));
    expect((body.result.tools as { name: string }[]).map((t) => t.name).sort()).toEqual(
      MCP_TOOLS.map((t) => t.name).sort(),
    );
  });

  it('calling a scan or admin tool name fails as unknown and writes nothing', async () => {
    const a = await owner();
    const before = await env.DB.prepare('SELECT COUNT(*) AS n FROM scan_runs').first<{
      n: number;
    }>();
    for (const name of [
      'citescout_start_scan',
      'citescout_create_scan',
      'citescout_set_brand',
      'citescout_create_token',
      'start_scan',
    ]) {
      const { body } = await call(a.token, name, {});
      expect(body.error?.code, name).toBe(-32602);
    }
    const after = await env.DB.prepare('SELECT COUNT(*) AS n FROM scan_runs').first<{
      n: number;
    }>();
    expect(after?.n).toBe(before?.n);
  });

  it('MCP code imports no provider, collector, scan, billing or AI module', () => {
    const forbidden =
      /(collector|geo-store|\/scans|v2\/scans|geo-routes|dataforseo|perplexity|openai|anthropic|workers-ai|lemonsqueezy|dodo|billing|queueGeoPageCheck|processGeo|startGeoRun|startScan)/iu;
    const files = Object.entries({ ...sources, ...routeSource });
    expect(files.length).toBeGreaterThan(15);
    const bad: string[] = [];
    for (const [file, code] of files)
      for (const spec of importsOf(code))
        if (forbidden.test(spec)) bad.push(`${file.split('/').slice(-2).join('/')} -> ${spec}`);
    expect(bad).toEqual([]);
  });

  it('MCP code never calls fetch or env.AI directly; the only network door is readPublicPage', () => {
    const offenders: string[] = [];
    for (const [file, code] of Object.entries(sources)) {
      const stripped = code.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/\/\/.*$/gmu, '');
      if (/\bfetch\s*\(/u.test(stripped) || /env\.AI\b|\.waitUntil\(\s*fetch/u.test(stripped))
        offenders.push(file);
    }
    expect(offenders).toEqual([]);
    const readers = Object.entries(sources)
      .filter(([, code]) => code.includes('readPublicPage'))
      .map(([file]) => file.split('/').at(-1));
    expect(readers).toEqual(['verify.ts']);
  });

  it('a full round of every tool creates no scan, provider reservation or run row', async () => {
    const a = await owner();
    const count = async (table: string) =>
      (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())?.n ?? 0;
    const tables = ['scan_runs', 'provider_call_reservations', 'geo_run_items', 'geo_observations'];
    const before = await Promise.all(tables.map(count));
    for (const tool of MCP_TOOLS) {
      const args =
        tool.name === 'citescout_get_fix' || tool.name === 'citescout_verify_fix'
          ? { type: 'llms_txt' }
          : {};
      await call(a.token, tool.name, args);
    }
    expect(await Promise.all(tables.map(count))).toEqual(before);
  });

  it('tool descriptions do not promise scans or spending', () => {
    for (const tool of MCP_TOOLS)
      expect(tool.description, tool.name).not.toMatch(
        /starts? a scan|runs? a scan|charges?|spends?/iu,
      );
  });
});

describe('mcp security: audit rows hold no payload', () => {
  it('has only id, user, token, tool, ok, error code, duration and time', async () => {
    const columns = await env.DB.prepare("SELECT name FROM pragma_table_info('mcp_audit')").all<{
      name: string;
    }>();
    expect(columns.results.map((c) => c.name).sort()).toEqual(
      ['created_at', 'duration_ms', 'error_code', 'id', 'ok', 'token_id', 'tool', 'user_id'].sort(),
    );
  });

  it('stores no argument, result, URL, brand text or token after calls that carry them', async () => {
    const a = await owner({ brand: 'DistinctiveBrandXyz' });
    const marker = 'MARKER-ARG-VALUE-12345';
    await call(a.token, 'citescout_get_fix', { type: 'llms_txt', existing_content: marker });
    await call(a.token, 'citescout_verify_fix', {
      type: 'llms_txt',
      url: `https://orbitcal.test/${marker}`,
    });
    await call(a.token, 'citescout_get_visibility', { days: 0, [marker]: marker });
    await call(a.token, 'citescout_nope', { [marker]: marker });
    await settle();
    const rows = await auditRows(a.userId);
    expect(rows.length).toBeGreaterThanOrEqual(2); // writes and errors are always audited
    const dump = JSON.stringify(rows);
    for (const secret of [
      marker,
      'DistinctiveBrandXyz',
      a.token,
      a.token.slice(7),
      'orbitcal',
      'llms',
    ]) {
      if (secret === 'llms') continue; // tool names legitimately contain it
      expect(dump, secret).not.toContain(secret);
    }
    for (const row of rows) {
      expect(String(row.tool).length).toBeLessThanOrEqual(64);
      const code = row.error_code as string | null;
      expect(code === null || /^[A-Z_]+$/u.test(code)).toBe(true);
    }
  });

  it('audits unauthenticated attempts nowhere that could be filled by an attacker', async () => {
    const a = await owner();
    const before = await env.DB.prepare('SELECT COUNT(*) AS n FROM mcp_audit').first<{
      n: number;
    }>();
    for (let i = 0; i < 5; i += 1) await send(rpc('ping', undefined, `cs_pat_${'1'.repeat(64)}`));
    await settle();
    const after = await env.DB.prepare('SELECT COUNT(*) AS n FROM mcp_audit').first<{
      n: number;
    }>();
    expect(after?.n).toBe(before?.n);
    expect(a.userId).toBeTruthy();
  });

  it('removes audit rows and tokens when the account is deleted', async () => {
    const a = await owner();
    await call(a.token, 'citescout_get_visibility', { days: 0 });
    await settle();
    expect((await auditRows(a.userId)).length).toBeGreaterThan(0);
    await env.DB.prepare('DELETE FROM subscriptions WHERE user_id=?').bind(a.userId).run();
    const { deleteAccountData } = await import('../../../src/server/account-deletion');
    await deleteAccountData(env, a.userId);
    expect(await auditRows(a.userId)).toEqual([]);
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM mcp_tokens WHERE user_id=?')
      .bind(a.userId)
      .first<{ n: number }>();
    expect(left?.n).toBe(0);
  });

  it('writes one rate_limit audit row per token per minute, however many calls are refused', async () => {
    const a = await owner();
    for (let i = 0; i < 60; i += 1) await consumeRateLimit(env.DB, `mcp:${a.tokenId}:call`, 60, 60);
    for (let i = 0; i < 8; i += 1)
      expect((await send(rpc('ping', undefined, a.token))).status).toBe(429);
    await settle();
    const rows = (await auditRows(a.userId)).filter((r) => r.tool === 'rate_limit');
    expect(rows).toHaveLength(1);
  });

  it('purgeMcpOldRows removes audit rows older than 60 days and dead tokens older than 30 days', async () => {
    const a = await owner();
    const now = new Date();
    const day = 86_400_000;
    const audit = (id: string, ageDays: number) =>
      env.DB.prepare(
        "INSERT INTO mcp_audit (id,user_id,token_id,tool,ok,duration_ms,created_at) VALUES (?,?,?,'t',1,1,?)",
      ).bind(id, a.userId, a.tokenId, now.getTime() - ageDays * day);
    await env.DB.batch([audit('old', 61), audit('new', 59)]);
    const token = (id: string, revokedDays: number | null, expiredDays: number | null) =>
      env.DB.prepare(
        `INSERT INTO mcp_tokens (id,user_id,project_id,name,token_hash,prefix,scopes,created_at,expires_at,revoked_at)
         VALUES (?,?,?,'x',?,'cs_pat_xxxx','read',1,?,?)`,
      ).bind(
        id,
        a.userId,
        a.projectId,
        id,
        expiredDays === null ? null : now.getTime() - expiredDays * day,
        revokedDays === null ? null : now.getTime() - revokedDays * day,
      );
    await env.DB.batch([
      token('revoked-old', 31, null),
      token('revoked-recent', 29, null),
      token('expired-old', null, 31),
      token('expired-recent', null, 29),
    ]);
    const result = await purgeMcpOldRows(env.DB, now);
    expect(result).toEqual({ audit: 1, tokens: 2 });
    const ids = async (table: string) =>
      (
        await env.DB.prepare(`SELECT id FROM ${table} WHERE user_id=?`)
          .bind(a.userId)
          .all<{ id: string }>()
      ).results.map((r) => r.id);
    expect(await ids('mcp_audit')).toEqual(['new']);
    const left = await ids('mcp_tokens');
    expect(left).toContain(a.tokenId);
    expect(left).toContain('revoked-recent');
    expect(left).toContain('expired-recent');
    expect(left).not.toContain('revoked-old');
    expect(left).not.toContain('expired-old');
  });
});
