import { defineConfig, devices } from '@playwright/test';

// Screenshot capture for design review (`npm run snap:app`). Not part of `test:e2e` or CI:
// it asserts nothing about behaviour and only writes PNGs to SNAP_OUT.
export default defineConfig({
  testDir: './tests/visual',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'line',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:4173',
    reducedMotion: 'reduce',
    trace: 'off',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1',
    url: 'http://localhost:4173/api/health',
    reuseExistingServer: true,
  },
});
