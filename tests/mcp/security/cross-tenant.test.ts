/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
import { describe, expect, it } from 'vitest';
import { seedGeoEvidence } from '../../integration/geo-fixtures';
import { syncGeoActions } from '../../../src/server/v2/actions';
import { readCompetitors } from '../../../src/server/mcp/read';
import { MCP_TOOLS } from '../../../src/server/mcp/tools';
import { listMcpTokens, revokeMcpToken, verifyMcpToken } from '../../../src/server/mcp/tokens';
import { call, env, hour, owner, cleanupAfterEach } from './harness';

cleanupAfterEach();

const FORBIDDEN_KEYS = /^(user_?id|project_?id|account_?id|owner|tenant|brand_?id|token_?id)$/i;

describe('mcp security: cross-tenant', () => {
  it('no tool accepts a user, project or account id argument', () => {
    for (const tool of MCP_TOOLS) {
      const keys = Object.keys(tool.inputSchema.shape);
      expect(
        keys.filter((k) => FORBIDDEN_KEYS.test(k)),
        tool.name,
      ).toEqual([]);
    }
  });

  it('every tool rejects an extra user or project id argument', async () => {
    const a = await owner();
    const b = await owner();
    for (const tool of MCP_TOOLS) {
      const base =
        tool.name === 'citescout_get_fix' || tool.name === 'citescout_verify_fix'
          ? { type: 'llms_txt' }
          : {};
      for (const extra of [{ userId: b.userId }, { project_id: b.projectId }]) {
        const { text, body } = await call(a.token, tool.name, { ...base, ...extra });
        expect(body.result.isError, tool.name).toBe(true);
        expect(text).toContain('INVALID_ARGUMENTS');
      }
    }
  });

  it('user B token returns only user B data and never user A names', async () => {
    const a = await owner({ brand: 'AlphaSecretBrand' });
    const b = await owner({ brand: 'BetaBrand' });
    const t = new Date(Date.now() - 3 * hour);
    await seedGeoEvidence(env, a, 'perplexity', t, 'AlphaSecretBrand is good.', {
      presence: 'present',
      stance: 'recommended',
    });
    await env.DB.prepare('UPDATE competitors SET name=? WHERE project_id=?')
      .bind('AlphaOnlyRival', a.projectId)
      .run();
    await syncGeoActions(env, a.userId, t);

    for (const tool of MCP_TOOLS) {
      const args = tool.name === 'citescout_get_fix' ? { type: 'llms_txt' } : {};
      if (tool.name === 'citescout_verify_fix') continue; // fetches the network; covered in verify-fix.test.ts
      const { text } = await call(b.token, tool.name, args);
      expect(text, tool.name).not.toContain('AlphaSecretBrand');
      expect(text, tool.name).not.toContain('AlphaOnlyRival');
      expect(text, tool.name).not.toContain(a.userId);
      expect(text, tool.name).not.toContain(a.projectId);
    }
    const mine = await call(b.token, 'citescout_get_fix', { type: 'organization_jsonld' });
    expect(mine.data.content).toContain('BetaBrand');
    const own = await call(a.token, 'citescout_get_fix', { type: 'llms_txt' });
    expect(own.data.content).toContain('AlphaSecretBrand');
  });

  it('read adapters ignore a project id that belongs to someone else', async () => {
    const a = await owner();
    const b = await owner();
    await seedGeoEvidence(env, a, 'perplexity', new Date(Date.now() - 3 * hour));
    const stolen = await readCompetitors(env, b.userId, a.projectId);
    expect(stolen.hasProject).toBe(false);
    expect(stolen.competitors).toEqual([]);
  });

  it('a token cannot be revoked, listed or verified by another user', async () => {
    const a = await owner();
    const b = await owner();
    expect(await revokeMcpToken(env.DB, b.userId, a.tokenId)).toBe(false);
    expect((await listMcpTokens(env.DB, b.userId)).map((t) => t.id)).not.toContain(a.tokenId);
    expect((await verifyMcpToken(env.DB, a.token))?.userId).toBe(a.userId);
    expect((await call(a.token, 'citescout_whoami')).data.projectId).toBe(a.projectId);
  });
});
