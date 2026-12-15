import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { serializeSignedCookie } from 'better-call';
import { users, projects, prompts, sessions, subscriptions } from '../../src/db/schema';
import type { ObservationProvider } from '../../src/integrations/perplexity/provider';

export const db = drizzle(env.DB);
export const provider: ObservationProvider = {
  runObservation: () =>
    Promise.resolve({
      text: 'Calendly is a strong choice. OrbitCal exists.',
      citations: [{ id: 1, url: 'https://reddit.com/r/tools' }],
      providerRequestId: 'test',
      model: 'test',
      preset: 'fast',
      inputTokens: 2,
      outputTokens: 2,
    }),
};
export async function seed(count = 3, paid = false, at = new Date()) {
  const userId = crypto.randomUUID(),
    projectId = crypto.randomUUID();
  await db.insert(users).values({
    id: userId,
    name: 'Test',
    email: `${userId}@example.test`,
    emailVerified: true,
    createdAt: at,
    updatedAt: at,
  });
  await db.insert(projects).values({
    id: projectId,
    userId,
    name: 'Test',
    brandName: 'OrbitCal',
    canonicalDomain: 'orbitcal.test',
    createdAt: at,
    updatedAt: at,
  });
  const promptIds: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const id = crypto.randomUUID();
    promptIds.push(id);
    await db.insert(prompts).values({
      id,
      projectId,
      text: `Best scheduling tool number ${String(i)}`,
      normalizedText: `best scheduling tool number ${String(i)}`,
      enabled: true,
      createdAt: at,
      updatedAt: at,
    });
  }
  if (paid)
    await db.insert(subscriptions).values({
      id: crypto.randomUUID(),
      userId,
      dodoSubscriptionId: crypto.randomUUID(),
      dodoCustomerId: '1',
      dodoBrandId: 'bus_test',
      dodoProductId: 'pdt_test',
      status: 'active',
      testMode: true,
      createdAt: at,
      updatedAt: at,
    });
  return { userId, projectId, promptIds };
}
export async function cookie(userId: string, createdAt = new Date()): Promise<string> {
  const token = crypto.randomUUID();
  await db.insert(sessions).values({
    id: crypto.randomUUID(),
    userId,
    token,
    createdAt,
    updatedAt: new Date(),
    expiresAt: new Date(Date.now() + 86_400_000),
  });
  return (
    (await serializeSignedCookie('better-auth.session_token', token, env.BETTER_AUTH_SECRET)).split(
      ';',
    )[0] ?? ''
  );
}
// Wrangler generates literal types for configured vars; tests exercise alternate configurations.
export function withBindings(overrides: Record<string, string>): CloudflareBindings {
  const bindings = { ...env };
  for (const [key, value] of Object.entries(overrides)) Reflect.set(bindings, key, value);
  return bindings;
}
