
import { defineConfig } from '@playwright/test';
import { env } from './config/env';

export default defineConfig({
  testDir: './tests/auth',
  testMatch: '**/*.setup.{ts,js}',
  timeout: 10 * 60_000, // time for you to sign in
  workers: 1,
  reporter: 'list',
  outputDir: process.env.GAMETEST_ROOT?.trim() ? `${process.env.GAMETEST_ROOT.trim()}/test-results` : 'test-results',
  use: {
    baseURL: env.studioUrl,
    browserName: 'chromium',
    channel: process.env.AUTH_CHANNEL?.trim() || 'chrome', // the tester package uses msedge when Chrome is not installed
    headless: false,
    viewport: null,
    launchOptions: {
      // Google often refuses sign-in in browsers flagged as automated; these reduce that.
      args: ['--start-maximized', '--disable-blink-features=AutomationControlled'],
      ignoreDefaultArgs: ['--enable-automation'],
    },
  },
});
