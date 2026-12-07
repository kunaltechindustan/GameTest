import { expect, type Frame, type Locator, type Page } from '@playwright/test';
import { centre, inView, labelValueIn, parseMoney, PixiProbe, type Box, type Scene, type SceneButton, type SceneText } from '../core/PixiProbe';
import { fromEngine, type RgsCall, type RgsSpy } from '../core/RgsSpy';

/**
 * The shared Stake Engine control panel (bottom bar) and its popups, for canvas
 * games that expose window.__PIXI_APP__. Buttons are found by the texture they
 * draw (menu_*, buy_bonus_*, turbo_*, spin_*, auto_*), so layout changes and
 * resolutions don't matter. Coordinates are canvas-relative.
 */

export type ButtonKey = 'menu' | 'buyBonus' | 'betValue' | 'plus' | 'minus' | 'turbo' | 'spin' | 'autoplay';

export interface PanelButton extends SceneButton {
  key: ButtonKey;
  /** Main texture, e.g. "spin_active_normal". */
  texture: string;
  /** Texture without the state suffix, e.g. "spin_active". */
  base: string;
  /** normal | hover | press | disabled | '' */
  state: string;
}

export interface Option extends Box {
  text: string;
  value: number;
  clip?: Box;
}

export interface BonusCard {
  kind: 'buy' | 'activate';
  /** Cost shown on the card. */
  price: number;
  /** price / bet, matched to the RGS game mode with that cost multiplier. */
  mode?: string;
  button?: SceneButton;
}

const STATES = ['normal', 'hover', 'press', 'pressed', 'disabled', 'down', 'over'];

/** The game's message when the balance cannot pay the bet (Stake Engine spells it "Insufficent Balance"). */
export const LOW_BALANCE = /insuf+ic?i?ent\s*(balance|funds)|not enough (balance|funds)|low balance/i;

/** Textures of a game's own "go on" buttons during a bonus (FIRE in the Last Man Standing draw ...). */
const GO_ON = /^(fire|shoot|start|continue|collect|claim|ok)([_-].*)?$/i;

function splitTexture(tex: string): { base: string; state: string } {
  const m = tex.match(/^(.*)_([a-z]+)$/);
  if (m && STATES.includes(m[2])) return { base: m[1], state: m[2] };
  return { base: tex, state: '' };
}

const contains = (b: Box, p: { x: number; y: number }) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

export class ControlPanel {
  readonly probe: PixiProbe;

  /** Key that plays a feature on while it waits for the player: GameRules ContinueKey (e.g. Space). */
  continueKey?: string;

  constructor(
    readonly page: Page,
    readonly frame: Frame,
    readonly canvas: Locator,
    readonly rgs: RgsSpy,
  ) {
    this.probe = new PixiProbe(frame);
  }

  // ---------------------------------------------------------------- reading

  scene(): Promise<Scene> {
    return this.probe.scene();
  }

  /** Control-bar buttons by role. Missing keys = not shown / not clickable right now. */
  async buttons(scene?: Scene): Promise<Partial<Record<ButtonKey, PanelButton>>> {
    const s = scene ?? (await this.scene());
    const bar = s.buttons.filter((b) => b.y > s.height * 0.8 && b.w < s.width * 0.5);
    const out: Partial<Record<ButtonKey, PanelButton>> = {};
    const make = (key: ButtonKey, b: SceneButton | undefined) => {
      if (!b) return;
      const texture = b.tex[0] ?? '';
      const split = splitTexture(texture);
      // +/- are plain Graphics (no texture): their only "disabled" sign is the not-allowed cursor
      if (b.disabled) split.state = 'disabled';
      else if (!split.state && !texture) split.state = 'normal';
      out[key] = { ...b, key, texture, ...split };
    };

    const sprites = bar.filter((b) => b.label !== 'Graphics' && b.tex.length);
    const spin = [...sprites].sort((a, b) => b.w * b.h - a.w * a.h).find((b) => b.tex.some((t) => t.startsWith('spin')));
    make('spin', spin);
    make('turbo', sprites.find((b) => b.tex.some((t) => t.startsWith('turbo'))));
    make('buyBonus', sprites.find((b) => b.tex.some((t) => t.startsWith('buy_bonus'))));

    const small = sprites.filter((b) => b.w < 70 && b.h < 70 && !b.tex.some((t) => /^(turbo|spin|buy_bonus)/.test(t)));
    const leftOf = spin ? small.filter((b) => b.x < spin.x) : small;
    const rightOf = spin ? small.filter((b) => b.x > spin.x) : [];
    make('menu', [...leftOf].sort((a, b) => a.x - b.x)[0]);
    make('autoplay', [...rightOf].sort((a, b) => b.x - a.x)[0]);

    const betText = this.betTextIn(s.texts);
    make('betValue', betText ? bar.find((b) => b.label !== 'Graphics' && contains(b, centre(betText))) : undefined);

    const turbo = out.turbo;
    const midY = spin ? spin.y + spin.h / 2 : s.height * 0.92;
    const hits = bar.filter((b) => b.label === 'Graphics' && b.h < 40 && b.w < 100 && (!turbo || b.x < turbo.x));
    make('plus', hits.find((b) => b.y + b.h / 2 < midY));
    make('minus', hits.find((b) => b.y + b.h / 2 >= midY));
    return out;
  }

  async button(key: ButtonKey): Promise<PanelButton | undefined> {
    return (await this.buttons())[key];
  }

  /** The value text under BET (or ENHANCED PLAY when ante is on). */
  private betTextIn(texts: SceneText[]): SceneText | undefined {
    for (const caption of ['BET', 'ENHANCED PLAY']) {
      const value = labelValueIn(texts, caption);
      const t = value && texts.find((x) => x.text === value && x.y > texts.find((c) => c.text === caption)!.y);
      if (t) return t;
    }
    return undefined;
  }

  async value(caption: string): Promise<string | undefined> {
    return labelValueIn(await this.probe.texts(), caption);
  }

  async balanceText(): Promise<string | undefined> {
    return this.value('BALANCE');
  }

  async balance(): Promise<number> {
    return parseMoney(await this.balanceText());
  }

  async bet(): Promise<number> {
    const texts = await this.probe.texts();
    return parseMoney(labelValueIn(texts, 'BET') ?? labelValueIn(texts, 'ENHANCED PLAY'));
  }

  async win(): Promise<number> {
    return parseMoney(await this.value('WIN'));
  }

  async totalWin(): Promise<number> {
    return parseMoney(await this.value('TOTAL WIN'));
  }

  async hasText(re: RegExp): Promise<boolean> {
    return (await this.probe.texts()).some((t) => re.test(t.text));
  }

  async findText(re: RegExp): Promise<SceneText | undefined> {
    return (await this.probe.texts()).find((t) => re.test(t.text));
  }

  /** 1, 2 or 3 from the turbo icon (turbo_boost / turbo_boost_2 / turbo_boost_3). */
  async turboLevel(): Promise<number> {
    const t = await this.button('turbo');
    if (!t) return NaN;
    if (t.tex.some((x) => /boost_3/.test(x))) return 3;
    if (t.tex.some((x) => /boost_2/.test(x))) return 2;
    return 1;
  }

  /** Remaining autoplay spins drawn on the spin button, or undefined when not in autoplay. */
  async autoplayCounter(): Promise<number | undefined> {
    const s = await this.scene();
    const spin = (await this.buttons(s)).spin;
    if (!spin) return undefined;
    const t = s.texts.find((x) => /^\d+$/.test(x.text) && contains(spin, centre(x)));
    return t ? Number(t.text) : undefined;
  }

  // ---------------------------------------------------------------- acting

  async clickAt(p: { x: number; y: number }): Promise<void> {
    await this.canvas.click({ position: p });
  }

  async click(key: ButtonKey): Promise<void> {
    const b = await this.button(key);
    if (!b) throw new Error(`Control panel button "${key}" is not shown/clickable`);
    await this.clickAt(centre(b));
  }

  /** Moves the mouse off the canvas controls first, then onto the button, so the game sees a real hover. */
  async hover(key: ButtonKey): Promise<void> {
    const b = await this.button(key);
    if (!b) throw new Error(`Control panel button "${key}" is not shown`);
    await this.canvas.hover({ position: { x: 10, y: 10 } });
    await this.canvas.hover({ position: centre(b) });
  }

  async hoverAway(): Promise<void> {
    await this.canvas.hover({ position: { x: 10, y: 10 } });
  }

  /** Focuses the game iframe without pressing any control (clicks the top-left background). */
  async focusGame(): Promise<void> {
    const box = await this.canvas.boundingBox();
    await this.clickAt({ x: 5, y: (box?.height ?? 600) * 0.35 });
  }

  async pressSpace(): Promise<void> {
    await this.page.keyboard.press('Space');
  }

  async setTurbo(level: number): Promise<void> {
    for (let i = 0; i < 3 && (await this.turboLevel()) !== level; i++) {
      await this.click('turbo');
      await this.page.waitForTimeout(300);
    }
    expect(await this.turboLevel(), `turbo should be at level ${level}`).toBe(level);
  }

  // ---------------------------------------------------------------- popups

  async isBetMenuOpen(): Promise<boolean> {
    return this.hasText(/^BET MENU$/);
  }

  async openBetMenu(): Promise<void> {
    await this.click('betValue');
    await expect.poll(() => this.isBetMenuOpen(), { message: 'bet menu should open' }).toBe(true);
  }

  /** Bet values listed in the open bet menu, in display order. */
  async betMenuOptions(): Promise<Option[]> {
    const texts = await this.probe.texts();
    const title = texts.find((t) => t.text === 'BET MENU');
    if (!title) return [];
    // bet values always have 2 decimals; scrolled-away ones can sit above the title but keep their clip
    return texts
      .filter((t) => /^\d[\d,]*\.\d{2}$/.test(t.text) && (t.clip || t.y > title.y))
      .map((t) => ({ ...t, value: parseMoney(t.text) }));
  }

  async selectBet(value: number): Promise<void> {
    // a popup that is still closing (right after the last pick) counts as closed
    if (await this.isBetMenuOpen()) await this.page.waitForTimeout(600);
    if (!(await this.isBetMenuOpen())) await this.openBetMenu();
    const find = async () => (await this.betMenuOptions()).find((o) => Math.abs(o.value - value) < 1e-9);
    // the popup slides in: wait until the option stops moving before clicking it
    let opt = await find();
    for (let i = 0; i < 15 && opt; i++) {
      await this.page.waitForTimeout(150);
      const again = await find();
      if (again && Math.abs(again.x - opt.x) < 1 && Math.abs(again.y - opt.y) < 1) break;
      opt = again;
    }
    if (!opt) throw new Error(`Bet ${value} is not in the bet menu`);
    // small windows show the list in a scroll area: wheel until the option is visible
    for (let i = 0; i < 20 && opt && !inView(opt); i++) {
      const clip = opt.clip!;
      const box = (await this.canvas.boundingBox())!;
      await this.page.mouse.move(box.x + clip.x + clip.w / 2, box.y + clip.y + clip.h / 2);
      await this.page.mouse.wheel(0, opt.y > clip.y ? 120 : -120);
      await this.page.waitForTimeout(150);
      opt = await find();
    }
    if (!opt || !inView(opt)) throw new Error(`Could not scroll bet ${value} into view`);
    await this.clickAt(centre(opt));
    await expect.poll(() => this.bet(), { message: `bet should become ${value}` }).toBe(value);
  }

  async closeBetMenu(): Promise<void> {
    const s = await this.scene();
    const title = s.texts.find((t) => t.text === 'BET MENU');
    if (!title) return;
    const close = s.buttons.find((b) => b.w < 40 && b.h < 40 && Math.abs(b.y - title.y) < 40 && b.x > title.x);
    if (!close) throw new Error('Bet menu close button not found');
    await this.clickAt(centre(close));
    await expect.poll(() => this.isBetMenuOpen(), { message: 'bet menu should close' }).toBe(false);
  }

  async isAutoplayMenuOpen(): Promise<boolean> {
    return this.hasText(/^AUTOPLAY$/);
  }

  async openAutoplayMenu(): Promise<void> {
    await this.click('autoplay');
    await expect.poll(() => this.isAutoplayMenuOpen(), { message: 'autoplay menu should open' }).toBe(true);
  }

  /** Autoplay round options (10x, 25x ... and ∞ as value Infinity), each with its click box. */
  async autoplayOptions(): Promise<Option[]> {
    const s = await this.scene();
    const title = s.texts.find((t) => t.text === 'AUTOPLAY');
    if (!title) return [];
    const labelled = s.texts.filter((t) => t.y > title.y && /^\d+x$/.test(t.text));
    const ref = s.buttons.find((b) => labelled[0] && contains(b, centre(labelled[0])) && b.w < 200);
    if (!ref) return [];
    // option cells all have the same size as the "10x" cell (excludes the bet +/- hit areas)
    const cells = s.buttons.filter((b) => b.label === ref.label && b.y >= ref.y - 2 && Math.abs(b.w - ref.w) < 3 && Math.abs(b.h - ref.h) < 3);
    return cells
      .map((c) => {
        const t = labelled.find((l) => contains(c, centre(l)));
        return { ...c, text: t?.text ?? '∞', value: t ? Number(t.text.replace('x', '')) : Infinity };
      })
      .sort((a, b) => a.y - b.y || a.x - b.x);
  }

  /** Which autoplay option looks selected (the brightest cell). */
  async selectedAutoplayOption(): Promise<Option | undefined> {
    const opts = await this.autoplayOptions();
    if (!opts.length) return undefined;
    const box = (await this.canvas.boundingBox())!;
    const shot = await this.page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } });
    const lum = await this.frame.evaluate(
      async ({ b64, cells }) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const k = bmp.width / innerWidth;
        const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
        ctx.drawImage(bmp, 0, 0);
        return cells.map((c: any) => {
          const d = ctx.getImageData(Math.round(c.x * k) + 2, Math.round(c.y * k) + 2, Math.max(1, Math.round(c.w * k) - 4), Math.max(1, Math.round(c.h * k) - 4)).data;
          let sum = 0;
          for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          return sum / (d.length / 4);
        });
      },
      { b64: shot.toString('base64'), cells: opts.map(({ x, y, w, h }) => ({ x, y, w, h })) },
    );
    return opts[lum.indexOf(Math.max(...lum))];
  }

  async chooseAutoplay(rounds: number): Promise<void> {
    if (!(await this.isAutoplayMenuOpen())) await this.openAutoplayMenu();
    const opt = (await this.autoplayOptions()).find((o) => o.value === rounds);
    if (!opt) throw new Error(`Autoplay option ${rounds} not found`);
    await this.clickAt(centre(opt));
  }

  /** Opens the autoplay menu, picks the count and presses spin to start. */
  async startAutoplay(rounds: number): Promise<void> {
    await this.chooseAutoplay(rounds);
    await this.page.waitForTimeout(300);
    await this.click('spin');
    await expect.poll(() => this.autoplayCounter(), { message: 'autoplay counter should appear', timeout: 10_000 }).not.toBeUndefined();
  }

  async isGameMenuOpen(): Promise<boolean> {
    const texts = (await this.probe.texts()).map((t) => t.text);
    return ['INFO', 'MUSIC', 'AUDIO'].every((x) => texts.includes(x));
  }

  /** Click target for a row of the hamburger menu (INFO / MUSIC / AUDIO): the label text (the row centre is on the slider). */
  async menuRow(name: 'INFO' | 'MUSIC' | 'AUDIO'): Promise<Box> {
    const label = await this.findText(new RegExp(`^${name}$`));
    if (!label) throw new Error(`Menu row ${name} not visible`);
    return label;
  }

  /** 0..1 position of the MUSIC / AUDIO switch knob (0 = off, 1 = on). */
  async menuSwitch(name: 'MUSIC' | 'AUDIO'): Promise<number> {
    const label = await this.findText(new RegExp(`^${name}$`));
    if (!label) throw new Error(`${name} not visible`);
    return this.frame.evaluate((rowY) => {
      const app = (window as any).__PIXI_APP__;
      const canvas: HTMLCanvasElement = app.canvas ?? app.view;
      const k = canvas.getBoundingClientRect().width / app.screen.width;
      let track: any, knob: any;
      const walk = (o: any) => {
        if (!o || o.visible === false) return;
        const b = o.getBounds();
        const r = b.rectangle ?? b;
        const cy = (r.y + r.height / 2) * k;
        if (Math.abs(cy - rowY) < 15) {
          if (o.cursor === 'pointer' && r.width > 60 && r.width < 150 && r.height < 30) track = r;
          if (Math.round(r.width) === Math.round(r.height) && r.width > 10 && r.width < 30 && !o.children?.length) knob = r;
        }
        for (const c of o.children ?? []) walk(c);
      };
      walk(app.stage);
      if (!track || !knob) return NaN;
      return (knob.x - track.x) / (track.width - knob.width);
    }, label.y + label.h / 2);
  }

  /** Volume of the background music track that is playing (Howler), or NaN. */
  async musicVolume(): Promise<number> {
    return this.frame.evaluate(() => {
      const H = (window as any).Howler;
      const howl = (H?._howls ?? []).find((h: any) => /music/i.test(String(h._src)) && h.playing());
      return howl ? howl._sounds[0]._volume : NaN;
    });
  }

  async openGameMenu(): Promise<void> {
    if (await this.isGameMenuOpen()) return;
    await this.click('menu');
    await expect.poll(() => this.isGameMenuOpen(), { message: 'game menu should open' }).toBe(true);
  }

  async closeGameMenu(): Promise<void> {
    if (!(await this.isGameMenuOpen())) return;
    await this.click('menu');
    await expect.poll(() => this.isGameMenuOpen(), { message: 'game menu should close' }).toBe(false);
  }

  get infoCloseButton(): Locator {
    return this.page.locator('iframe[src*=".live.engine.io/"]').contentFrame().locator('button[aria-label="Close"]');
  }

  async isBuyBonusOpen(): Promise<boolean> {
    return this.hasText(/^VOLATILITY:$/);
  }

  async openBuyBonus(): Promise<void> {
    await this.click('buyBonus');
    await expect.poll(() => this.isBuyBonusOpen(), { message: 'buy bonus screen should open' }).toBe(true);
  }

  /** Bonus cards with their price and the RGS mode that price corresponds to. */
  async bonusCards(): Promise<BonusCard[]> {
    const s = await this.scene();
    const bet = parseMoney(labelValueIn(s.texts, 'BET'));
    const titles = s.texts.filter((t) => t.text === 'VOLATILITY:');
    const prices = s.texts.filter((t) => /^\$[\d,]+\.\d{2}$/.test(t.text) && titles.some((v) => t.y > v.y && t.y - v.y < 140));
    // "buy_button..." (Sol Reactor) or just "buy" (Last Man Standing); never "buy_bonus..." (the panel button)
    const buttons = s.buttons.filter((b) => b.tex.some((t) => /^(buy|activate)(_button.*)?$/.test(t)));
    const modes = this.rgs.config?.gameModes ?? [];
    return prices
      .map((p) => {
        const price = parseMoney(p.text);
        const button = buttons.find((b) => b.y > p.y && b.y - p.y < 80 && Math.abs(b.x + b.w / 2 - (p.x + p.w / 2)) < 120);
        const ratio = bet > 0 ? Math.round(price / bet) : NaN;
        const mode = modes.find((m) => m.costMultiplier === ratio)?.mode;
        const kind: 'buy' | 'activate' = button
          ? button.tex.some((t) => t.startsWith('activate'))
            ? 'activate'
            : 'buy'
          : mode && /(^|_)ante($|_)|storm/i.test(mode) // not "most_wanted"
            ? 'activate'
            : 'buy';
        return { kind, price, mode, button };
      })
      .sort((a, b) => a.price - b.price);
  }

  async closeBuyBonus(): Promise<void> {
    const s = await this.scene();
    const close = s.buttons.find((b) => b.y < s.height * 0.15 && b.x > s.width * 0.8 && b.w < 120);
    if (!close) throw new Error('Buy bonus close button not found');
    await this.clickAt(centre(close));
    await expect.poll(() => this.isBuyBonusOpen(), { message: 'buy bonus screen should close' }).toBe(false);
  }

  async confirmDialog(choice: 'confirm' | 'cancel'): Promise<void> {
    const s = await this.scene();
    const b = s.buttons.find((x) => x.tex.some((t) => t.startsWith(choice)));
    if (!b) throw new Error(`"${choice}" button not shown`);
    await this.clickAt(centre(b));
  }

  /**
   * Buys a bonus like QA: Buy Bonus -> the card of that RGS mode (draw, loaded_draw ...; empty = cheapest)
   * -> CONFIRM. Returns the /wallet/play call of the bought round (the whole round is in it).
   */
  async buyBonus(mode = '', timeoutMs = 20_000): Promise<{ play: RgsCall; card: BonusCard }> {
    if (!(await this.isBuyBonusOpen())) await this.openBuyBonus();
    const cards = await this.bonusCards();
    const want = mode.trim().toLowerCase().replace(/[\s-]+/g, '_');
    const card = want ? cards.find((c) => c.mode?.toLowerCase() === want) : cards.find((c) => c.kind === 'buy');
    if (!card) throw new Error(`No bonus card for mode "${mode}" (cards: ${cards.map((c) => `${c.mode ?? '?'} $${c.price}`).join(', ') || 'none'})`);
    if (!card.button) throw new Error(`Bonus card ${card.mode} $${card.price}: its BUY button was not found`);
    const since = Date.now();
    await this.clickAt(centre(card.button));
    // most games ask "Are you sure?" first
    await expect.poll(async () => (await this.hasText(/are you sure/i)) || this.rgs.plays.some((p) => p.at >= since), { timeout: 5_000 }).toBe(true).catch(() => undefined);
    if (await this.hasText(/are you sure/i)) await this.confirmDialog('confirm');
    return { play: await this.rgs.waitForPlay(since, timeoutMs), card };
  }

  /**
   * Plays a round through to the end, like a player: clicks "press anywhere" screens and the game's own
   * "go on" buttons (FIRE in the Last Man Standing draw, START / CONTINUE / COLLECT ...) until the game is idle.
   */
  async playThrough(timeoutMs = 300_000): Promise<void> {
    // the bought round starts after the buy screen closes: give it a moment before waiting for idle
    await expect.poll(async () => !(await this.isIdle()), { timeout: 8_000 }).toBe(true).catch(() => undefined);
    await this.waitIdle(timeoutMs);
  }

  // ---------------------------------------------------------------- waiting

  /** A known popup/menu is open (their full-screen backdrops must not be clicked through). */
  private popupOpen(texts: SceneText[]): boolean {
    const t = texts.map((x) => x.text);
    return (
      t.includes('BET MENU') ||
      t.includes('AUTOPLAY') ||
      t.includes('VOLATILITY:') ||
      (t.includes('INFO') && t.includes('MUSIC')) ||
      t.some((x) => /are you sure/i.test(x))
    );
  }

  /** "Press anywhere" screens (bonus intro, big win, total win): a full-screen click area with no popup open. */
  private overlayIn(s: Scene): SceneButton | undefined {
    if (this.popupOpen(s.texts)) return undefined;
    return s.buttons.find((b) => !b.disabled && b.w >= s.width * 0.98 && b.h >= s.height * 0.98);
  }

  /**
   * Idle = no full-screen overlay and either the spin button is in its normal (or hover) state,
   * or spin is switched off because the balance is too low (cursor "not-allowed" + the game's
   * "Insufficient balance" message), or spin is hidden while the other controls are usable again.
   */
  async isIdle(scene?: Scene): Promise<boolean> {
    const s = scene ?? (await this.scene());
    if (this.overlayIn(s)) return false;
    const b = await this.buttons(s);
    // a switched-off spin during a round is not idle; only with the low-balance message it is the resting state
    if (b.spin?.disabled) return s.texts.some((t) => LOW_BALANCE.test(t.text));
    if (b.spin) return /^spin(_bonus)?$/.test(b.spin.base);
    return !!b.autoplay && !!b.betValue;
  }

  /**
   * Waits until the round has fully finished and the game is idle again. Clicks
   * through "press anywhere to continue" screens (bonus intro, big win, total win).
   */
  async waitIdle(timeoutMs = 120_000, onTick?: (s: Scene) => void | Promise<void>): Promise<void> {
    const start = Date.now();
    let idleSince = 0;
    let lastTap = Date.now();
    while (Date.now() - start < timeoutMs) {
      const s = await this.scene();
      await onTick?.(s);
      if (await this.isIdle(s)) {
        idleSince ||= Date.now();
        if (Date.now() - idleSince > 800) return;
      } else {
        idleSince = 0;
        // a feature started by the spin (e.g. the Last Man Standing draw) waits for its own button
        const go = s.buttons.find((b) => !b.disabled && b.tex.some((t) => GO_ON.test(t)));
        if (go) await this.clickAt(centre(go));
        else if (this.overlayIn(s)) await this.clickAt({ x: s.width / 2, y: s.height / 2 });
        else if (this.continueKey && !(await this.buttons(s)).spin && Date.now() - lastTap > 2500) {
          // a feature waits for the player (no spin button, no button we know): GameRules ContinueKey
          lastTap = Date.now();
          await this.canvas.focus().catch(() => undefined);
          await this.page.keyboard.press(this.continueKey);
        }
      }
      await this.page.waitForTimeout(250);
    }
    throw new Error(`Game did not become idle within ${timeoutMs / 1000}s`);
  }

  /**
   * Presses spin and waits for the whole round to finish.
   * Returns the /wallet/play call and the WIN values seen on the control panel.
   */
  async spin(timeoutMs = 120_000): Promise<{ play: RgsCall; winsSeen: number[]; durationMs: number }> {
    const since = Date.now();
    await this.click('spin');
    // the click can land on the end of the last win's presentation and only skip it: if no round was
    // sent and the game is idle again, press spin once more
    let play = await this.rgs.waitForPlay(since, 20_000).catch(() => undefined);
    if (!play) {
      if (await this.isIdle()) await this.click('spin');
      play = await this.rgs.waitForPlay(since, 30_000);
    }
    const winsSeen: number[] = [];
    await this.waitIdle(timeoutMs, (s) => {
      const w = parseMoney(labelValueIn(s.texts, 'WIN'));
      if (!Number.isNaN(w)) winsSeen.push(w);
    });
    return { play, winsSeen, durationMs: Date.now() - since };
  }

  /** Waits until the displayed balance matches the latest balance the server reported. */
  async expectBalanceMatchesServer(): Promise<void> {
    await expect
      .poll(async () => ({ shown: await this.balance(), server: this.rgs.balance }), { message: 'shown balance = server balance', timeout: 15_000 })
      .toEqual(expect.objectContaining({ shown: this.rgs.balance }));
  }

  /** Brings the game back to idle: closes popups/menus, stops autoplay, finishes any round. */
  async reset(): Promise<void> {
    if (await this.infoCloseButton.isVisible().catch(() => false)) await this.infoCloseButton.click();
    if (await this.isBetMenuOpen()) await this.closeBetMenu();
    if (await this.hasText(/are you sure/i)) await this.confirmDialog('cancel');
    if (await this.isBuyBonusOpen()) await this.closeBuyBonus();
    if (await this.isAutoplayMenuOpen()) await this.click('autoplay');
    if (await this.isGameMenuOpen()) await this.closeGameMenu();
    if ((await this.autoplayCounter()) !== undefined) await this.click('spin');
    await this.waitIdle();
  }

  /** Waits for the main screen after (re)load: dismisses the intro until BALANCE is shown and idle. */
  async waitReady(timeoutMs = 90_000): Promise<void> {
    await expect(this.canvas, 'game canvas should appear').toBeVisible({ timeout: timeoutMs });
    await expect.poll(() => this.probe.available(), { message: 'window.__PIXI_APP__ not found', timeout: timeoutMs }).toBe(true);
    let attempt = 0;
    await expect
      .poll(
        async () => {
          if (await this.balanceText()) return true;
          const box = await this.canvas.boundingBox();
          if (!box) return false;
          // "Press anywhere to continue": tap that text itself when the game draws it; otherwise
          // take turns on the centre and the left / right background. Some intro screens put a
          // picture carousel in the centre (Golden Boot on a wide window), and the bottom strip
          // with the page dots does not react.
          const prompt = (await this.probe.texts().catch(() => [])).find((t) => /press anywhere|tap anywhere|click anywhere|to continue/i.test(t.text));
          const spots = [
            { x: box.width / 2, y: box.height / 2 },
            { x: box.width * 0.12, y: box.height * 0.5 },
            { x: box.width * 0.88, y: box.height * 0.5 },
          ];
          await this.clickAt(prompt ? centre(prompt) : spots[attempt++ % spots.length]);
          return false;
        },
        { message: 'main screen (BALANCE) never appeared', timeout: timeoutMs, intervals: [2_000] },
      )
      .toBe(true);
    await this.waitIdle(180_000);
  }

  /** Money in currency units for an RGS amount. */
  static money(amount: number): number {
    return fromEngine(amount);
  }
}
