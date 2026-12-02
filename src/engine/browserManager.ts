import type { PlaywrightTestOptions, PlaywrightWorkerOptions } from '@playwright/test';
import type { BrowserRow, BrowserType } from '../excel/schema';

type BrowserUse = Partial<PlaywrightWorkerOptions & PlaywrightTestOptions>;

/** BrowserType from Excel -> Playwright engine + channel. */
const ENGINES: Record<BrowserType, { browserName: 'chromium' | 'firefox' | 'webkit'; channel?: string }> = {
  chromium: { browserName: 'chromium' }, // Playwright's bundled Chromium
  chrome: { browserName: 'chromium', channel: 'chrome' }, // installed Google Chrome
  msedge: { browserName: 'chromium', channel: 'msedge' }, // installed Microsoft Edge
  firefox: { browserName: 'firefox' }, // Playwright's Firefox
  webkit: { browserName: 'webkit' }, // Safari's engine (not real Safari)
};

/** Headless for this run: HEADLESS=true / false overrides the sheet (e.g. CI). */
export function isHeadless(row: BrowserRow): boolean {
  return process.env.HEADLESS ? process.env.HEADLESS === 'true' : row.headless;
}

/** Maximize = 1 and a visible window (a headless browser has no screen to fill). */
export function isMaximized(row: BrowserRow): boolean {
  return row.maximize && !isHeadless(row);
}

/**
 * Turns a BrowserConfig row into Playwright launch settings. Headless comes from the
 * sheet; `--headed` on the command line still overrides it.
 */
export function browserUse(row: BrowserRow): BrowserUse {
  const engine = ENGINES[row.browserType];
  return {
    browserName: engine.browserName,
    channel: engine.channel,
    headless: isHeadless(row),
    // keep WebGL on the GPU (canvas games); Firefox needs a pref instead of a flag
    launchOptions:
      engine.browserName === 'chromium'
        ? { args: ['--ignore-gpu-blocklist', ...(isMaximized(row) ? ['--start-maximized'] : [])] }
        : engine.browserName === 'firefox'
          ? { firefoxUserPrefs: { 'webgl.force-enabled': true } }
          : {},
  };
}
