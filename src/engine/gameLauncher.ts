import type { Page } from '@playwright/test';
import { ControlPanel } from '../components/ControlPanel';
import { RgsSpy } from '../core/RgsSpy';
import { StudioDashboard } from '../pages/StudioDashboard';

/** An open game: the page, the studio dashboard, the game's control panel and its server calls. */
export interface StudioGame {
  page: Page;
  dashboard: StudioDashboard;
  panel: ControlPanel;
  rgs: RgsSpy;
}

/** A game as listed in the Games sheet. */
export interface GameRef {
  name: string;
  slug: string;
}

/** Opens a game like QA does: studio Games list -> search -> game page -> Play Game. */
/** Options for opening a game: continueKey = GameRules ContinueKey (plays an unfinished feature on). */
export interface OpenOptions {
  continueKey?: string;
}

export async function openFromGamesList(page: Page, game: GameRef, opts: OpenOptions = {}): Promise<StudioGame> {
  const rgs = new RgsSpy(page);
  const dashboard = new StudioDashboard(page);
  await dashboard.openGamesList();
  await dashboard.openGame(game.name);
  const frame = await dashboard.playGame();
  const panel = new ControlPanel(page, frame, dashboard.gameIframe.contentFrame().locator('canvas'), rgs);
  panel.continueKey = opts.continueKey;
  await panel.waitReady();
  return { page, dashboard, panel, rgs };
}

/** Opens the game's play window directly with a chosen demo balance (Games sheet LaunchMode = DirectLink). */
export async function openWithBalance(page: Page, game: GameRef, balance: number, opts: OpenOptions = {}): Promise<StudioGame> {
  const rgs = new RgsSpy(page);
  const dashboard = new StudioDashboard(page);
  const frame = await dashboard.launchWithBalance(game.slug, balance);
  const panel = new ControlPanel(page, frame, dashboard.gameIframe.contentFrame().locator('canvas'), rgs);
  panel.continueKey = opts.continueKey;
  await panel.waitReady();
  return { page, dashboard, panel, rgs };
}
