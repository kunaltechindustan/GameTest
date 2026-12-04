/**
 * Everything is driven by the Excel workbook (test-data/GameAutomation.xlsx, or WORKBOOK=path):
 * browsers, games, test cases, steps (incl. the game screen size, picked in the play window's
 * Screen menu) and the Settings sheet (window size, workers, retries, timeouts, trace, video).
 * Run: npm test  (or npm run excel:headed to watch)
 */
import path from 'node:path';
import { defineConfig, type Project } from '@playwright/test';
import { env, recordMode } from './config/env';
import { browserUse } from './src/engine/browserManager';
import { buildRunPlan } from './src/engine/masterEngine';

// one id per run (set here so workers inherit it); each run writes to its own folder,
// so two runs at the same time don't delete each other's files
if (!process.env.RUN_ID) {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  process.env.RUN_ID = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}
const runFolder = process.env.GAMETEST_ROOT?.trim() ? path.resolve(process.env.GAMETEST_ROOT.trim(), 'results', process.env.RUN_ID) : `results/${process.env.RUN_ID}`;
// ParallelBrowsers: run-suite starts one Playwright run per browser in the same run folder - keep their reports apart
const part = process.env.SUITE_PART ? `-${process.env.SUITE_PART}` : '';

const plan = buildRunPlan();

const projects: Project[] = plan.targets.map((t) => ({
  name: t.projectName,
  use: browserUse(t.browser),
  metadata: { browserInstanceId: t.browser.browserInstanceId, browserType: t.browser.browserType },
}));

export default defineConfig({
  testDir: './tests/excel',
  globalSetup: require.resolve('./src/engine/globalSetup'),
  globalTeardown: require.resolve('./src/engine/globalTeardown'),
  workers: env.workers,
  fullyParallel: true,
  retries: env.retries,
  forbidOnly: env.isCI,
  timeout: env.testTimeoutMs,
  expect: { timeout: env.actionTimeoutMs },
  reporter: [['list'], ['html', { open: 'never', outputFolder: `${runFolder}/html-report${part}` }]],
  outputDir: `${runFolder}/playwright-artifacts${part}`,
  use: {
    baseURL: env.studioUrl,
    actionTimeout: env.actionTimeoutMs,
    navigationTimeout: 60_000,
    trace: recordMode(env.trace),
  },
  projects,
});
