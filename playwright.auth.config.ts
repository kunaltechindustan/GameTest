
import { defineConfig } from '@playwright/test';
import { env } from './config/env';

export default defineConfig({
  testDir: './tests/auth',
  testMatch: '**/*.setup.ts',
  timeout: 10 * 60_000, // time for you to sign in
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: env.studioUrl,
    browserName: 'chromium',
    channel: 'chrome',
    headless: false,
    viewport: null,
    launchOptions: {
      // Google often refuses sign-in in browsers flagged as automated; these reduce that.
      args: ['--start-maximized', '--disable-blink-features=AutomationControlled'],
      ignoreDefaultArgs: ['--enable-automation'],
    },
  },
});
