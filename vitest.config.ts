import { resolve } from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  return {
    test: {
      projects: [
        {
          // Same '@' alias as vite.config.ts so unit tests can render client components.
          resolve: { alias: { '@': resolve(import.meta.dirname, './src') } },
          test: { name: 'unit', include: ['tests/unit/**/*.test.ts'], environment: 'node' },
        },
        {
          plugins: [
            cloudflareTest({
              remoteBindings: false,
              wrangler: { configPath: './wrangler.jsonc' },
              // Empty DSNs keep Sentry off in tests even when a local .dev.vars sets them.
              miniflare: {
                bindings: { TEST_MIGRATIONS: migrations, SENTRY_DSN: '', SENTRY_FRONTEND_DSN: '' },
              },
            }),
          ],
          test: {
            name: 'integration',
            include: ['tests/integration/**/*.test.ts', 'tests/mcp/**/*.test.ts'],
            setupFiles: ['./tests/integration/setup.ts'],
            testTimeout: 20_000,
          },
        },
      ],
    },
  };
});
