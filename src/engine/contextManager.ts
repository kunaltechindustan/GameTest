import type { Browser, BrowserContext, BrowserContextOptions, TestInfo } from '@playwright/test';
import { env } from '../../config/env';
import { isMaximized } from './browserManager';
import type { RunTarget } from './masterEngine';
import { screenInfo } from './screenInfo';
import { sessionManager } from './sessionManager';

/**
 * Window size for a BrowserConfig row:
 *  - Maximize = 1, Chrome / Edge / Chromium: a real maximized window (machine's own size and Windows scaling,
 *    same as opening the browser by hand)
 *  - Maximize = 1, Firefox / WebKit (no real "maximize"): sized to fill the screen, with its scaling
 *  - Maximize = 0, or headless: Settings > WindowSize
 */
function windowFor(target: RunTarget): Pick<BrowserContextOptions, 'viewport' | 'deviceScaleFactor'> {
  if (!isMaximized(target.browser)) return { viewport: env.windowSize };
  if (['chrome', 'msedge', 'chromium'].includes(target.browser.browserType)) return { viewport: null };
  const screen = screenInfo();
  if (!screen) return { viewport: env.windowSize };
  // leave room for the browser's own tab and address bar
  return { viewport: { width: screen.width, height: Math.max(400, screen.height - 90) }, deviceScaleFactor: screen.scale };
}

/**
 * Creates one independent browser context per test (own cookies, cache and storage):
 * window size from BrowserConfig > Maximize (or Settings > WindowSize), the saved login session,
 * and video when Settings > Video is OnFail / Always. The game's own screen size is chosen by
 * steps (HtmlSelect | Screen | Laptop), exactly like QA does in the play window.
 */
export async function createContext(browser: Browser, target: RunTarget, testInfo: TestInfo): Promise<BrowserContext> {
  const win = windowFor(target);
  const videoSize = win.viewport ?? (screenInfo() ? { width: screenInfo()!.width, height: screenInfo()!.height } : env.windowSize);
  return browser.newContext({
    ...win,
    storageState: sessionManager.storageState(),
    ...(env.video !== 'Off' ? { recordVideo: { dir: testInfo.outputPath('video'), size: videoSize } } : {}),
  });
}

/** After the test: keep the video when Settings > Video = Always, or OnFail and the test failed. */
export async function finishContext(context: BrowserContext, testInfo: TestInfo, failed: boolean): Promise<void> {
  const videos = context.pages().map((p) => p.video()).filter((v) => !!v);
  await context.close();
  const keep = env.video === 'Always' || (env.video === 'OnFail' && failed);
  for (const v of videos) {
    const file = await v!.path().catch(() => undefined);
    if (!file) continue;
    if (keep) await testInfo.attach('video', { path: file, contentType: 'video/webm' });
    else await v!.delete().catch(() => undefined);
  }
}
