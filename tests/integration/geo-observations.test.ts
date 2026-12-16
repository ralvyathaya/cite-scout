import { Hono } from 'hono';
import { expect, it } from 'vitest';
import { v2Routes } from '../../src/server/v2/routes';
import type { GeoObservationPage } from '../../src/shared/geo';
import { cookie } from './fixtures';
import { geoBindings, seedGeoEvidence, seedGeoSubscriber } from './geo-fixtures';

it('finds the latest saved answer outside a report period when days is omitted', async () => {
  const env = geoBindings({ GEO_SCANS_ENABLED: 'false' });
  const owner = await seedGeoSubscriber(1, true);
  const day = 86_400_000;
  const now = Date.now();
  await seedGeoEvidence(env, owner, 'perplexity', new Date(now - 55 * day));
  const { observation: latest } = await seedGeoEvidence(
    env,
    owner,
    'perplexity',
    new Date(now - 45 * day),
  );
  const app = new Hono<{ Bindings: CloudflareBindings }>().route('/api/v2', v2Routes);
  const headers = { Cookie: await cookie(owner.userId) };
  const scope = new URLSearchParams({
    engine: latest.engine,
    promptId: latest.context.promptId,
  }).toString();

  async function readAnswers(query: string) {
    const response = await app.request('/api/v2/geo/observations?' + query, { headers }, env);
    expect(response.status).toBe(200);
    return (await response.json<{ data: GeoObservationPage }>()).data.observations;
  }

  expect(await readAnswers(`${scope}&days=30`)).toEqual([]);
  expect((await readAnswers(scope))[0]).toMatchObject({
    id: latest.id,
    capturedAt: latest.capturedAt,
  });
});
