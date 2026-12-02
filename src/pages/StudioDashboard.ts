import { expect, type Frame, type Locator, type Page } from '@playwright/test';
import { env } from '../../config/env';
import { toEngine } from '../core/RgsSpy';

/**
 * Stake Engine studio dashboard (studio.engine.io), used the same way QA does by hand:
 * Games list -> pick a game -> Play Game -> the game opens in an iframe in the play window.
 */
export class StudioDashboard {
  constructor(readonly page: Page) {}

  /** The game iframe; the newest one when the studio has just swapped it (Replay, fullscreen). */
  get gameIframe(): Locator {
    return this.page.locator('iframe[src*=".live.engine.io/"]').last();
  }

  get searchGames(): Locator {
    return this.page.getByRole('searchbox', { name: /search games/i });
  }

  async openGamesList(): Promise<void> {
    await this.page.goto(`${env.studioUrl}/teams/${env.team}/games`);
    await expect(this.searchGames, 'games list should load (login expired? run npm run auth)').toBeVisible({ timeout: 30_000 });
  }

  /** Searches the list and opens the game's page, e.g. openGame('Sol Reactor - Beta'). */
  async openGame(name: string): Promise<void> {
    await this.searchGames.fill(name);
    await this.page.getByRole('link', { name, exact: true }).first().click();
    await expect(this.page.getByRole('button', { name: 'Play Game' })).toBeVisible({ timeout: 30_000 });
  }

  /** Clicks Play Game and returns the game's iframe once it is loading. */
  async playGame(): Promise<Frame> {
    await this.page.getByRole('button', { name: 'Play Game' }).click();
    return this.waitForGameFrame();
  }

  /**
   * Opens the game's play window directly with a chosen demo balance (same link the
   * Play Game button produces). Used for low-balance scenarios.
   */
  async launchWithBalance(slug: string, balance: number): Promise<Frame> {
    const params = new URLSearchParams({
      launch: 'true',
      team: env.team,
      game: slug,
      currency: env.currency,
      language: env.language,
      deviceType: 'desktop',
      balance: String(toEngine(balance)),
      social: 'false',
      checklist: 'false',
      replay: 'false',
    });
    await this.page.goto(`${env.studioUrl}/teams/${env.team}/games/${slug}?${params}`);
    return this.waitForGameFrame();
  }

  /** The game iframe's current frame (after it was opened, or re-created by the studio). */
  async waitForGameFrame(): Promise<Frame> {
    await expect(this.gameIframe, 'game iframe should open').toBeVisible({ timeout: 30_000 });
    const frame = await (await this.gameIframe.elementHandle())!.contentFrame();
    if (!frame) throw new Error('Game iframe has no frame');
    return frame;
  }
}
