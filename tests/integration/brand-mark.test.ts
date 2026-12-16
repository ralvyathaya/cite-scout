import { createExecutionContext } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import worker from '../../src/server/index';
import { serializeSignedCookie } from 'better-call';
import { sessions } from '../../src/db/schema';
import { db, seed, withBindings } from './fixtures';

describe('workspace brand mark route', () => {
  it('checks ownership, competitor activity and optional historical domain before hitting the cache', async () => {
    const env = withBindings({
      EXTERNAL_INTEGRATIONS_ENABLED: 'true',
      BETTER_AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID(),
    });
    const authenticate = async (userId: string) => {
      const token = crypto.randomUUID(),
        now = new Date();
      await db.insert(sessions).values({
        id: crypto.randomUUID(),
        token,
        userId,
        createdAt: now,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + 3_600_000),
      });
      const signed = await serializeSignedCookie(
        'better-auth.session_token',
        token,
        env.BETTER_AUTH_SECRET,
      );
      return signed.split(';', 1)[0] ?? '';
    };
    const owner = await seed(3),
      other = await seed(3);
    const domain = 'mark-cache-' + owner.projectId + '.example.com';
    const competitorId = crypto.randomUUID(),
      archivedId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare('UPDATE projects SET canonical_domain=? WHERE id=?').bind(
        domain,
        owner.projectId,
      ),
      env.DB.prepare(
        "INSERT INTO competitors (id,project_id,name,normalized_name,canonical_domain,created_at,updated_at) VALUES (?,?,'Rival','rival',?,1,1)",
      ).bind(competitorId, owner.projectId, domain),
      env.DB.prepare(
        "INSERT INTO competitors (id,project_id,name,normalized_name,canonical_domain,created_at,updated_at,archived_at) VALUES (?,?,'Archived','archived',?,1,1,1)",
      ).bind(archivedId, owner.projectId, domain),
    ]);
    const key = new URL('/__brand-mark-cache/v1/' + encodeURIComponent(domain), env.APP_URL);
    const cache = await caches.open('citescout-brand-marks-v1');
    await cache.put(
      key.href,
      new Response('fixture', {
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=604800',
        },
      }),
    );
    const get = async (id: string, userId?: string, expectedDomain?: string) => {
      const url = new URL('/api/v2/project/marks/' + id, env.APP_URL);
      if (expectedDomain !== undefined) url.searchParams.set('domain', expectedDomain);
      return worker.fetch(
        new Request(url, { headers: userId ? { Cookie: await authenticate(userId) } : {} }),
        env,
        createExecutionContext(),
      );
    };
    expect((await get(owner.projectId)).status).toBe(401);
    expect((await get(owner.projectId, other.userId, domain)).status).toBe(404);
    expect((await get(owner.projectId, owner.userId, 'previous.example.com')).status).toBe(404);
    expect((await get(archivedId, owner.userId, domain)).status).toBe(404);
    expect((await get(competitorId, owner.userId, domain)).status).toBe(200);
    const delivered = await get(owner.projectId, owner.userId, domain);
    expect(delivered.status).toBe(200);
    expect(delivered.headers.get('cache-control')).toBe('private, no-store');
    expect(delivered.headers.get('content-security-policy')).toContain('sandbox');
    expect(delivered.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(new TextDecoder().decode(await delivered.arrayBuffer())).toBe('fixture');
  });
});
