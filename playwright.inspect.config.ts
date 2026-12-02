/**
 * Inspector / recorder: npm run inspect (always visible Chrome, no time limit).
 * Opens maximized at the machine's real size and scaling (like BrowserConfig Maximize = 1);
 * change the game size with the play window's Screen menu.
 */
import fs from 'node:fs';
import { defineConfig } from '@playwright/test';
import { env } from './config/env';

export default defineConfig({
  testDir: './tests/inspect',
  timeout: 0,
  workers: 1,
  reporter: 'list',
  outputDir: 'results/inspector/artifacts',
  use: {
    baseURL: env.studioUrl,
    browserName: 'chromium',
    channel: 'chrome',
    headless: false,
    viewport: null,
    launchOptions: { args: ['--start-maximized', '--ignore-gpu-blocklist'] },
    storageState: fs.existsSync(env.authFile) ? env.authFile : undefined,
    actionTimeout: env.actionTimeoutMs,
    navigationTimeout: 60_000,
  },
});
