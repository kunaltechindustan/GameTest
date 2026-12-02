import type { Page, Response } from '@playwright/test';

/** Stake Engine amounts are integers with 6 decimals: 1_000_000 = 1.00 */
export const fromEngine = (amount: number) => amount / 1_000_000;
export const toEngine = (units: number) => Math.round(units * 1_000_000);

export interface RgsRound {
  betID?: number;
  amount: number;
  payout: number;
  payoutMultiplier?: number;
  active: boolean;
  mode: string;
}

export interface RgsConfig {
  minBet: number;
  maxBet: number;
  stepBet: number;
  defaultBetLevel: number;
  betLevels: number[];
  gameModes: { mode: string; costMultiplier: number; maxBet: number }[];
}

export interface RgsCall {
  path: string;
  status: number;
  request?: any;
  body?: any;
  /** when the response arrived (ms) */
  at: number;
  /** when the request was sent (ms): replies can arrive out of order around a reload */
  sent?: number;
}

/** rgs.engine.io, rgsd.engine.io, rgs2.stake-engine.com, rgs.twist-rgs.com ... */
const isRgsHost = (url: string) => {
  try {
    return /(^|\.)rgs[a-z0-9]*\./.test(new URL(url).hostname) || /twist-rgs/.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

/**
 * Records the game's calls to the Stake Engine RGS (authenticate, play, end-round, balance)
 * from every frame of the page. Session ids are never stored.
 */
export class RgsSpy {
  readonly calls: RgsCall[] = [];

  constructor(page: Page) {
    page.on('response', (res) => void this.record(res));
  }

  private async record(res: Response) {
    const url = res.url();
    if (!isRgsHost(url) || !/\/(wallet|bet)\//.test(url)) return;
    const path = new URL(url).pathname;
    // POST wallet/bet calls, plus GET /bet/replay/<game>/<version>/<mode>/<event> (studio Replay: a stored round)
    const replay = path.startsWith('/bet/replay/');
    if (path.startsWith('/bet/event') || (res.request().method() !== 'POST' && !replay)) return;
    let request: any;
    let body: any;
    try {
      request = JSON.parse(res.request().postData() ?? 'null');
      if (request) delete request.sessionID;
    } catch {}
    try {
      body = await res.json();
    } catch {}
    const start = res.request().timing().startTime; // epoch ms, or -1 when unknown
    this.calls.push({ path, status: res.status(), request, body, at: Date.now(), sent: start > 0 ? start : undefined });
  }

  private of(path: string) {
    return this.calls.filter((c) => c.path === path);
  }

  /** Replayed rounds (studio Replay menu): path /bet/replay/<game>/<version>/<mode>/<event>, body { state, payoutMultiplier, costMultiplier }. */
  get replays(): RgsCall[] {
    return this.calls.filter((c) => c.path.startsWith('/bet/replay/'));
  }

  /** Waits for the next replayed round after `since` (ms timestamp). */
  async waitForReplay(since: number, timeoutMs = 30_000): Promise<RgsCall> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const r = this.replays.find((p) => p.at >= since);
      if (r) return r;
      await new Promise((res) => setTimeout(res, 200));
    }
    throw new Error(`The studio did not load the replay within ${timeoutMs / 1000} s`);
  }

  get config(): RgsConfig | undefined {
    return this.of('/wallet/authenticate').at(-1)?.body?.config;
  }

  get plays(): RgsCall[] {
    return this.of('/wallet/play');
  }

  /** Latest balance the server reported (from any call), in currency units. */
  get balance(): number | undefined {
    // the reply to the most recently SENT request: after a reload mid-spin, the old spin's reply can
    // arrive after the new authenticate reply although the server answered it first
    const withBalance = this.calls.filter((c) => typeof c.body?.balance?.amount === 'number');
    const last = [...withBalance].sort((a, b) => (a.sent ?? a.at) - (b.sent ?? b.at)).at(-1);
    return last ? fromEngine(last.body.balance.amount) : undefined;
  }

  /** Cost multiplier for a mode (base = 1, ante = 3, bonus buys = 150/400/...). */
  costMultiplier(mode: string): number {
    return this.config?.gameModes.find((m) => m.mode.toLowerCase() === mode.toLowerCase())?.costMultiplier ?? 1;
  }

  /** Waits for the next /wallet/play after `since` (ms timestamp). */
  async waitForPlay(since: number, timeoutMs = 15_000): Promise<RgsCall> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const play = this.plays.find((p) => p.at >= since);
      if (play) return play;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`No /wallet/play call within ${timeoutMs} ms`);
  }

  playsSince(since: number): RgsCall[] {
    return this.plays.filter((p) => p.at >= since);
  }
}
