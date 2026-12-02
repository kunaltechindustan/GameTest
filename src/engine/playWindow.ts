import type { Page } from '@playwright/test';
import { env } from '../../config/env';
import { PLAY_WINDOW_MODES, SCREEN_NAMES, SCREENS, type PlayWindowMode } from './actionNames';

/**
 * The studio play window's own layout buttons (right side of its bar):
 *   Enter fullscreen / Exit fullscreen    -> Fullscreen / Normal  (bar moves to the bottom in fullscreen)
 *   Show sidebar / Hide sidebar           -> Sidebar / NoSidebar  (Bets / Guidelines panel next to the game)
 * Found by their accessible names, so they work at any window size.
 */
export interface PlayWindowState {
  fullscreen: boolean;
  sidebar: boolean;
}

const visible = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });

/** Current mode, or null when the play window is not open. */
export async function playWindowState(page: Page): Promise<PlayWindowState | null> {
  const [exitFs, enterFs, hideSb, showSb] = await Promise.all(
    ['Exit fullscreen', 'Enter fullscreen', 'Hide sidebar', 'Show sidebar'].map((n) => visible(page, n).count()),
  );
  if (!exitFs && !enterFs) return null;
  return { fullscreen: exitFs > 0, sidebar: hideSb > 0 && !showSb };
}

/** Short text for results, e.g. "Fullscreen + sidebar", "Normal", or "-" when no play window is open. */
export function describePlayWindow(s: PlayWindowState | null): string {
  if (!s) return '-';
  return `${s.fullscreen ? 'Fullscreen' : 'Normal'}${s.sidebar ? ' + sidebar' : ''}`;
}

/** Normalises an Excel value ("fullscreen", "No Sidebar") to a mode name, or null if unknown. */
export function playWindowMode(value: string): PlayWindowMode | null {
  const v = value.replace(/[\s_-]/g, '').toLowerCase();
  return PLAY_WINDOW_MODES.find((m) => m.toLowerCase() === v) ?? null;
}

/** True when the state already matches the mode. */
export function isInMode(s: PlayWindowState, mode: PlayWindowMode): boolean {
  switch (mode) {
    case 'Fullscreen':
      return s.fullscreen;
    case 'Normal':
      return !s.fullscreen;
    case 'Sidebar':
      return s.sidebar;
    case 'NoSidebar':
      return !s.sidebar;
  }
}

/** Puts the play window in a mode; clicks only when needed. Returns a note for the results. */
export async function setPlayWindow(page: Page, value: string): Promise<string> {
  const mode = playWindowMode(value);
  if (!mode) throw new Error(`PlayWindow "${value}" is not supported - use ${PLAY_WINDOW_MODES.join(', ')}`);
  const before = await playWindowState(page);
  if (!before) throw new Error('The play window is not open: add an OpenGame step first');
  if (isInMode(before, mode)) return `already ${describePlayWindow(before)}`;

  const button = { Fullscreen: 'Enter fullscreen', Normal: 'Exit fullscreen', Sidebar: 'Show sidebar', NoSidebar: 'Hide sidebar' }[mode];
  await visible(page, button).first().click({ timeout: env.actionTimeoutMs });

  const deadline = Date.now() + env.actionTimeoutMs;
  let now = before;
  while (Date.now() < deadline) {
    now = (await playWindowState(page)) ?? now;
    if (isInMode(now, mode)) return `${describePlayWindow(before)} -> ${describePlayWindow(now)}`;
    await page.waitForTimeout(200);
  }
  throw new Error(`Clicked "${button}" but the play window is still ${describePlayWindow(now)}`);
}

/** Size of a Screen menu name such as "Laptop (1024×576)" / "Desktop (studio default)"; Desktop when unknown. */
export function screenSize(screen: string): { width: number; height: number } {
  const name = SCREEN_NAMES.find((n) => screen.toLowerCase().startsWith(n.toLowerCase())) ?? 'Desktop';
  return SCREENS[name];
}

/**
 * Would the game, at its Screen size, fit in the window in Fullscreen? (Fullscreen keeps the
 * Screen size and puts a ~52 px bar at the bottom; on a small window the game gets cut off.)
 */
export async function fullscreenFits(page: Page, screen: string): Promise<{ fits: boolean; why: string }> {
  const { width, height } = screenSize(screen);
  const vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight })).catch(() => ({ w: 0, h: 0 }));
  const fits = vp.w >= width + 32 && vp.h - 60 >= height + 16;
  return { fits, why: fits ? `game ${width}x${height} fits the ${vp.w}x${vp.h} window` : `game ${width}x${height} is bigger than the ${vp.w}x${vp.h} window` };
}

/** Browser page size and scaling, e.g. "1920×1080 @100%". */
export async function viewportInfo(page: Page): Promise<string> {
  return page
    .evaluate(() => `${innerWidth}×${innerHeight} @${Math.round(devicePixelRatio * 100)}%`)
    .catch(() => '');
}
