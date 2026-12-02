import fs from 'node:fs';
import path from 'node:path';
import type { BrowserContext, Frame, Page } from '@playwright/test';
import type { ButtonKey, ControlPanel, PanelButton } from '../components/ControlPanel';
import { inView, parseMoney, type Box, type Scene } from '../core/PixiProbe';

/** MainSheet columns, in order, so a printed row can be pasted straight into Excel. */
const COLUMNS = ['TestCaseID', 'StepID', 'Action', 'Target', 'X', 'Y', 'Key', 'Text', 'DeltaX', 'DeltaY', 'DurationMs', 'Assert', 'Value', 'Screenshot', 'ScreenshotName', 'Description', 'Enabled', 'OnFail'] as const;
type Row = Partial<Record<(typeof COLUMNS)[number], string | number>>;

interface GameEvent {
  type: 'down' | 'move' | 'key';
  x: number;
  y: number;
  key?: string;
  w: number;
  h: number;
}

/** A click on a normal HTML element of the studio page (top frame). */
interface HtmlEvent {
  type: 'html';
  role: string;
  name: string;
  tag: string;
  /** The element opens a menu / dropdown (aria-haspopup, or a menubar item). */
  opensMenu: boolean;
  /** The element is an option inside an open menu / listbox. */
  isOption: boolean;
}

interface Snapshot {
  scene: Scene;
  popup: string;
  bet: number;
  balance: number;
  turbo: number;
  counter?: number;
  textures: Partial<Record<ButtonKey, string>>;
}

const KEYS: ButtonKey[] = ['spin', 'menu', 'buyBonus', 'betValue', 'plus', 'minus', 'turbo', 'autoplay'];
const inside = (b: Box, p: { x: number; y: number }) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
const pct = (v: number, size: number) => `${Math.round((v / size) * 1000) / 10}%`;
const money = (n: number) => (Number.isNaN(n) ? '' : n.toFixed(2));
const KEY_NAMES: Record<string, string> = { ' ': 'Space', Esc: 'Escape' };

/**
 * Records what a tester does in the game and prints ready-to-paste MainSheet rows:
 * clicks -> MouseClick/Spin/SelectBet/StartAutoplay with the right Target, key presses ->
 * KeyPress, resting on a button -> Hover. Each row gets a suggested Assert + Value
 * worked out from what changed on screen (popup opened, BET changed, turbo level ...).
 */
export class Inspector {
  readonly rows: Row[] = [];
  private panel?: ControlPanel;
  private queue = Promise.resolve();
  private hover = { key: '' as string, since: 0, printed: false };
  private step = 0;
  /** Latest state seen BEFORE the user's next action (refreshed in the background). */
  private last?: Snapshot;
  private busy = false;
  private timer?: NodeJS.Timeout;

  constructor(
    readonly page: Page,
    readonly testCaseId: string,
  ) {}

  /** Must run before the game opens: listens to pointer/keyboard events in every frame. */
  async install(context: BrowserContext): Promise<void> {
    await context.exposeBinding('__qaInspect', ({ frame }: { frame: Frame }, ev: GameEvent | HtmlEvent) => {
      if (!this.panel) return;
      if (ev.type === 'html') {
        if (frame === this.page.mainFrame()) this.queue = this.queue.then(() => this.onHtml(ev)).catch((e) => console.log(`  (inspector: ${e.message})`));
        return;
      }
      if (frame !== this.panel.frame) return;
      if (ev.type === 'move') return void this.onMove(ev);
      this.queue = this.queue.then(() => this.onEvent(ev)).catch((e) => console.log(`  (inspector: ${e.message})`));
    });
    await context.addInitScript(() => {
      // studio page (top frame): describe the clicked HTML element
      if (window.top === window) {
        window.addEventListener(
          'pointerdown',
          (e) => {
            const fn = (window as any).__qaInspect;
            const el = (e.target as Element | null)?.closest('button,a,input,select,textarea,label,[role],[aria-label],[tabindex]');
            if (!fn || !el || el.tagName === 'IFRAME' || el.closest('iframe')) return;
            const role = el.getAttribute('role') || ({ BUTTON: 'button', A: 'link', INPUT: 'textbox', SELECT: 'combobox', TEXTAREA: 'textbox' } as any)[el.tagName] || '';
            const name = (el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.getAttribute('placeholder') || el.getAttribute('title') || '').trim().split('\n')[0].slice(0, 60);
            if (!name) return;
            fn({
              type: 'html',
              role,
              name,
              tag: el.tagName,
              opensMenu: el.hasAttribute('aria-haspopup') || !!el.closest('[role=menubar]'),
              isOption: ['menuitem', 'menuitemradio', 'menuitemcheckbox', 'option'].includes(role) && !el.closest('[role=menubar]'),
            });
          },
          true,
        );
        return;
      }
      const canvas = () => document.querySelector('canvas');
      const send = (type: string, e: any) => {
        const c = canvas();
        const fn = (window as any).__qaInspect;
        if (!c || !fn) return;
        const r = c.getBoundingClientRect();
        fn({ type, x: (e.clientX ?? 0) - r.left, y: (e.clientY ?? 0) - r.top, key: e.key, w: r.width, h: r.height });
      };
      let last = 0;
      window.addEventListener('pointerdown', (e) => send('down', e), true);
      window.addEventListener('pointermove', (e) => {
        if (Date.now() - last > 250) {
          last = Date.now();
          send('move', e);
        }
      }, true);
      window.addEventListener('keydown', (e) => {
        if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) send('key', e);
      }, true);
    });
  }

  attach(panel: ControlPanel, gameName: string): void {
    this.panel = panel;
    this.add({ Action: 'OpenGame', Screenshot: 1, Description: `Open ${gameName}` });
    // keep a fresh "before" picture of the game, so a click is compared with the state just before it
    const refresh = async () => {
      if (!this.busy) this.last = await this.snapshot().catch(() => this.last);
      this.timer = setTimeout(refresh, 300);
    };
    void refresh();
    this.page.once('close', () => clearTimeout(this.timer));
  }

  // ------------------------------------------------------------ reading the game

  private async snapshot(): Promise<Snapshot> {
    const p = this.panel!;
    const s = await p.scene();
    const b = await p.buttons(s);
    const textures: Snapshot['textures'] = {};
    for (const k of KEYS) textures[k] = b[k]?.texture;
    let popup = 'NONE';
    if (await p.isGameMenuOpen()) popup = 'MENU';
    else if (await p.isBetMenuOpen()) popup = 'BET MENU';
    else if (await p.isAutoplayMenuOpen()) popup = 'AUTOPLAY';
    else if (await p.hasText(/are you sure/i)) popup = 'CONFIRM';
    else if (await p.isBuyBonusOpen()) popup = 'BUY BONUS';
    else if (await p.infoCloseButton.isVisible().catch(() => false)) popup = 'INFO';
    return { scene: s, popup, bet: await p.bet(), balance: await p.balance(), turbo: await p.turboLevel(), counter: await p.autoplayCounter(), textures };
  }

  /** The control-panel button under a point (smallest box wins), in a given scene or the live one. */
  private async buttonAt(pt: { x: number; y: number }, scene?: Scene): Promise<PanelButton | undefined> {
    const b = await this.panel!.buttons(scene);
    return KEYS.map((k) => b[k])
      .filter((x): x is PanelButton => !!x && inside(x, pt))
      .sort((a, z) => a.w * a.h - z.w * z.h)[0];
  }

  // ------------------------------------------------------------ events

  /** Menu trigger just clicked (e.g. "Screen"), held back so the option click makes one HtmlSelect row. */
  private openMenu?: { name: string; row: Row; at: number };

  /** A menu was opened but no option picked: record it as a plain HtmlClick. */
  private flushMenu() {
    if (this.openMenu) this.add(this.openMenu.row);
    this.openMenu = undefined;
  }

  /** Studio-page clicks -> HtmlClick, or HtmlSelect when an option is picked from a menu just opened. */
  private async onHtml(ev: HtmlEvent) {
    if (ev.isOption && this.openMenu && Date.now() - this.openMenu.at < 15_000) {
      const trigger = this.openMenu.name;
      const option = ev.name.replace(/\s*\(.*\)\s*$/, '').trim(); // "Laptop (1024×576)" -> "Laptop"
      const isScreen = /^screen$/i.test(trigger);
      this.openMenu = undefined;
      this.add({
        Action: 'HtmlSelect',
        Target: trigger,
        Text: option,
        ...(isScreen ? { Assert: 'screen', Value: option } : {}),
        Screenshot: 1,
        Description: `${trigger} > ${ev.name}`,
      });
      if (isScreen) await this.panel!.waitIdle(60_000).catch(() => undefined);
      return;
    }
    this.flushMenu();
    // play window layout buttons -> one PlayWindow row with a check of the new mode
    const mode = { 'enter fullscreen': 'Fullscreen', 'exit fullscreen': 'Normal', 'show sidebar': 'Sidebar', 'hide sidebar': 'NoSidebar' }[ev.name.trim().toLowerCase()];
    if (mode) {
      this.add({ Action: 'PlayWindow', Target: mode, Assert: 'playWindow', Value: mode, Screenshot: 1, Description: `Play window: ${ev.name}` });
      await this.panel?.waitIdle(60_000).catch(() => undefined);
      return;
    }
    const target = ev.role && !['button', 'link', 'menuitem', 'tab', 'textbox', 'combobox'].includes(ev.role) ? `role:${ev.role}|${ev.name}` : ev.name;
    const row: Row = { Action: 'HtmlClick', Target: target, Screenshot: 0, Description: `Click "${ev.name}" on the studio page` };
    if (ev.opensMenu) this.openMenu = { name: ev.name, row, at: Date.now() };
    else this.add(row);
  }

  private async onMove(ev: GameEvent) {
    const btn = await this.buttonAt(ev).catch(() => undefined);
    const key = btn?.key ?? '';
    if (key !== this.hover.key) this.hover = { key, since: Date.now(), printed: false };
    else if (key && !this.hover.printed && Date.now() - this.hover.since > 1200 && btn?.state === 'hover') {
      this.hover.printed = true;
      this.add({ Action: 'Hover', Target: key, Assert: 'state', Value: 'hover', Screenshot: 1, Description: `Hover ${key}: shows hover state` });
    }
  }

  private async onEvent(ev: GameEvent) {
    this.busy = true;
    try {
      await this.handle(ev);
    } finally {
      this.busy = false;
    }
  }

  private async handle(ev: GameEvent) {
    this.flushMenu();
    const p = this.panel!;
    const before = this.last ?? (await this.snapshot());
    const since = Date.now() - 300;

    if (ev.type === 'key') {
      const key = KEY_NAMES[ev.key ?? ''] ?? ev.key ?? '';
      await this.page.waitForTimeout(1200);
      const played = p.rgs.playsSince(since).length;
      this.add({ Action: 'KeyPress', Key: key, ...(played ? { Assert: 'played', Value: '>=1' } : {}), Screenshot: 0, Description: `Press ${key}${played ? ' (starts a spin)' : ''}` });
      this.last = await this.snapshot().catch(() => undefined);
      return;
    }

    // ---- click: what was clicked? (judged on the screen as it was just before the click)
    const pt = { x: ev.x, y: ev.y };
    const s = before.scene;
    const btn = await this.buttonAt(pt, s);
    if (btn) this.hover = { key: btn.key, since: Date.now(), printed: true }; // no "Hover" row for a button just clicked
    const overlay = s.buttons.find((b) => b.w >= s.width * 0.98 && b.h >= s.height * 0.98) && before.popup === 'NONE';

    if (btn?.key === 'spin' && before.popup === 'AUTOPLAY') {
      const opt = await p.selectedAutoplayOption();
      this.add({ Action: 'StartAutoplay', Text: opt?.text.replace('x', '') ?? '10', Assert: 'autoplayCounter', Value: '>0', Screenshot: 1, Description: `Start autoplay ${opt?.text ?? ''}` });
      return;
    }
    if (btn?.key === 'spin' && before.counter === undefined) {
      this.add({ Action: 'Spin', Assert: 'serverBalance', Screenshot: 1, Description: 'Spin and wait for the round to finish' });
      await p.waitIdle(300_000).catch(() => undefined);
      this.last = await this.snapshot().catch(() => undefined);
      return;
    }
    if (before.popup === 'BET MENU' && !btn) {
      const opt = s.texts.find((t) => /^\d[\d,]*\.\d{2}$/.test(t.text) && inView(t) && inside({ x: t.x - 30, y: t.y - 8, w: t.w + 60, h: t.h + 16 }, pt));
      if (opt) {
        const v = money(parseMoney(opt.text));
        this.add({ Action: 'SelectBet', Text: v, Assert: 'BET', Value: v, Screenshot: 1, Description: `Select bet ${v}` });
        await this.page.waitForTimeout(800);
        this.last = await this.snapshot().catch(() => undefined);
        return;
      }
    }
    let target = btn?.key ?? '';
    if (!target && before.popup === 'AUTOPLAY') {
      const cell = s.buttons.find((b) => b.label === 'Graphics' && b.w < 200 && b.h < 60 && inside(b, pt));
      const label = cell && s.texts.find((t) => /^\d+x$/.test(t.text) && inside(cell, { x: t.x + t.w / 2, y: t.y + t.h / 2 }));
      if (cell) target = `autoplay:${label?.text ?? '∞'}`;
    }
    if (!target && !overlay) {
      const t = s.texts.filter((x) => x.text.length <= 30 && inView(x) && inside(x, pt)).sort((a, z) => a.w * a.h - z.w * z.h)[0];
      if (t) target = `text:${t.text.replace(/\s+/g, ' ')}`;
    }

    // ---- what changed? -> suggested Assert
    await this.page.waitForTimeout(1000);
    const after = await this.snapshot();
    this.last = after;
    let assert: Row = {};
    if (after.popup !== before.popup) assert = { Assert: 'popup', Value: after.popup };
    else if (after.bet !== before.bet && !Number.isNaN(after.bet)) assert = { Assert: 'BET', Value: money(after.bet) };
    else if (after.turbo !== before.turbo) assert = { Assert: 'turbo', Value: String(after.turbo) };
    else if (btn && after.textures[btn.key] !== before.textures[btn.key] && after.textures[btn.key])
      assert = { Assert: 'state', Value: `not:${(before.textures[btn.key] ?? '').replace(/_(normal|hover|press|disabled)$/, '')}` };
    else if (after.balance !== before.balance && !Number.isNaN(after.balance)) assert = { Assert: 'BALANCE', Value: money(after.balance) };

    const where: Row = target ? { Target: target } : { X: pct(pt.x, ev.w), Y: pct(pt.y, ev.h) };
    const what = target || (overlay ? 'screen (press anywhere)' : `point ${where.X}, ${where.Y}`);
    this.add({ Action: 'MouseClick', ...where, ...assert, Screenshot: assert.Assert ? 1 : 0, Description: `Click ${what}${assert.Assert ? ` -> ${assert.Assert} ${assert.Value ?? ''}` : ''}` });
  }

  // ------------------------------------------------------------ output

  private add(row: Row) {
    this.step += 1;
    const full: Row = { TestCaseID: this.testCaseId, StepID: this.step, Enabled: 1, OnFail: row.Assert ? 'Continue' : 'Stop', ...row };
    if (full.Screenshot) full.ScreenshotName = `${String(this.step).padStart(2, '0')}-${String(full.Action).toLowerCase()}.png`;
    this.rows.push(full);
    const tsv = COLUMNS.map((c) => full[c] ?? '').join('\t');
    const pretty = [full.Action, full.Target ?? (full.X ? `${full.X},${full.Y}` : ''), full.Key, full.Text, full.Assert, full.Value].filter((x) => x !== undefined && x !== '').join(' | ');
    console.log(`\n[step ${this.step}] ${pretty}\n${tsv}`);
  }

  /** Saves all recorded rows as a TSV (paste into MainSheet) next to the run results. */
  save(dir: string): string {
    this.flushMenu();
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const file = path.join(dir, `${this.testCaseId}-${stamp}.tsv`);
    fs.writeFileSync(file, [COLUMNS.join('\t'), ...this.rows.map((r) => COLUMNS.map((c) => r[c] ?? '').join('\t'))].join('\n'));
    return file;
  }
}
