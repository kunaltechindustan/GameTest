import { env } from '../../config/env';
import type { ButtonKey } from '../components/ControlPanel';
import { parseMoney } from '../core/PixiProbe';
import type { StepRow } from '../excel/schema';
import type { RunContext } from './actionDispatcher';
import { PLAY_WINDOW_MODES, SCREEN_NAMES, SCREENS } from './actionNames';
import { htmlState } from './html';
import { symbolCoverage } from '../core/RoundCheck';
import { RetestError } from './retest';
import { describePlayWindow, isInMode, playWindowMode, playWindowState } from './playWindow';

/**
 * Assert column (checked after the step's action, retried until it holds or ~10 s pass):
 *
 *  BALANCE | BET | WIN | TOTAL WIN | ENHANCED PLAY   Value: 1000, ">0", "!=2", "<=5.50"   (number under that label)
 *  text                                              Value: regex that some on-canvas text must match
 *  notext                                            Value: regex that no on-canvas text may match
 *  state      (Target = button)                      Value: visible | hidden | normal | hover | press | disabled |
 *                                                           <texture base, e.g. menu> | not:<base>
 *  turbo                                             Value: 1 | 2 | 3
 *  popup                                             Value: MENU | BET MENU | AUTOPLAY | BUY BONUS | CONFIRM | INFO | NONE
 *  autoplayCounter                                   Value: number or comparison, or "none"
 *  played                                            Value: number of server spins since this step started (">=1")
 *  serverBalance                                     balance shown = latest balance from the game server
 *  balanceDelta                                      after a Spin step: balance = before − bet × cost + win
 *  html       (Target = HTML element, see html.ts)   Value: visible | hidden | enabled | disabled | text to find (regex)
 *  screen                                            Value: Desktop | Laptop | Popout L | Popout S  or  1024x576
 *                                                           (game area matches that Screen menu size)
 *  playWindow                                        Value: Fullscreen | Normal | Sidebar | NoSidebar
 *                                                           (several with "+", e.g. "Fullscreen + Sidebar")
 *  winRules                                          every round played in this step matches the game's win rules
 *                                                    (Paytable + GameRules sheets); Value empty, or "all" = every round of the case
 *  roundWin                                          what the last round paid (server), Value: 0, ">0", "1.30"
 *  symbolsSeen                                       every symbol of the game (Paytable + scatter + wilds + OtherSymbols)
 *                                                    appeared on a server board in this case; missing ones = RETEST
 *                                                    (not FAIL: re-run or check by hand), an unknown code = FAIL
 */

const TIMEOUT = env.assertTimeoutMs; // Settings > AssertTimeoutMs
const BUTTON_KEYS: ButtonKey[] = ['menu', 'buyBonus', 'betValue', 'plus', 'minus', 'turbo', 'spin', 'autoplay'];

interface Check {
  pass: boolean;
  actual: string;
}

function compare(actual: number, expr: string): boolean {
  const m = expr.trim().match(/^(<=|>=|!=|=|<|>)?\s*(.+)$/)!;
  const op = m[1] ?? '=';
  const want = parseMoney(m[2]);
  const eq = Math.abs(actual - want) < 0.005;
  return { '=': eq, '!=': !eq, '<': actual < want, '>': actual > want, '<=': actual <= want || eq, '>=': actual >= want || eq }[op]!;
}

async function check(step: StepRow, ctx: RunContext): Promise<Check> {
  const kind = step.assert.trim();
  const value = step.value.trim();

  if (/^html$/i.test(kind)) {
    if (!step.target) throw new Error('Assert html needs a Target (the HTML element)');
    const s = await htmlState(ctx.page, step.target);
    const actual = s.visible ? `"${step.target}" visible${s.enabled ? '' : ', disabled'}${s.text ? `, text "${s.text.slice(0, 60)}"` : ''}` : `"${step.target}" not visible`;
    switch (value.toLowerCase()) {
      case 'visible':
        return { pass: s.visible, actual };
      case 'hidden':
        return { pass: !s.visible, actual };
      case 'enabled':
        return { pass: s.visible && s.enabled, actual };
      case 'disabled':
        return { pass: s.visible && !s.enabled, actual };
      default:
        return { pass: s.visible && new RegExp(value, 'i').test(s.text), actual };
    }
  }

  if (/^playwindow$/i.test(kind)) {
    const modes = value.split(/[+,]/).map((v) => v.trim()).filter(Boolean);
    const bad = modes.filter((m) => !playWindowMode(m));
    if (!modes.length || bad.length) throw new Error(`Assert playWindow: Value "${value}" should be ${PLAY_WINDOW_MODES.join(' | ')} (several with "+")`);
    const s = await playWindowState(ctx.page);
    return { pass: !!s && modes.every((m) => isInMode(s, playWindowMode(m)!)), actual: `play window ${describePlayWindow(s)}` };
  }

  const studio = ctx.studio;
  if (!studio) throw new Error(`Assert "${kind}" needs an open game (add an OpenGame step first)`);

  if (/^screen$/i.test(kind)) {
    const named = Object.entries(SCREENS).find(([n]) => n.toLowerCase() === value.toLowerCase())?.[1];
    const [w, h] = named ? [named.width, named.height] : value.toLowerCase().split(/[x×*]/).map(Number);
    if (!(w > 0 && h > 0)) throw new Error(`Assert screen: Value "${value}" should be ${SCREEN_NAMES.join(' | ')} or a size like 1024x576`);
    const box = await studio.dashboard.gameIframe.boundingBox();
    const aw = Math.round(box?.width ?? 0);
    const ah = Math.round(box?.height ?? 0);
    // the game area is the Screen size minus the play window's padding (~16 px)
    const ok = aw <= w + 2 && aw >= w - 32 && ah <= h + 2 && ah >= h - 32;
    if (ok) return { pass: true, actual: `game area ${aw}x${ah} (screen: ${ctx.vars.screen})` };
    // window smaller than that Screen size (maximized laptop, 150% scaling): the studio
    // stretches the game over the whole play window instead
    const vp = await ctx.page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    const small = vp.w < w + 32 || vp.h - 60 < h + 16;
    const fills = aw >= vp.w - 40;
    return {
      pass: small && fills,
      actual: small && fills ? `window ${vp.w}x${vp.h} is smaller than ${w}x${h}: game fills the window (${aw}x${ah})` : `game area ${aw}x${ah} (screen: ${ctx.vars.screen}, window ${vp.w}x${vp.h})`,
    };
  }
  const { panel, rgs } = studio;

  if (/^(balance|bet|win|total win|enhanced play)$/i.test(kind)) {
    const shown = await panel.value(kind.toUpperCase());
    const n = parseMoney(shown);
    return { pass: !Number.isNaN(n) && compare(n, value), actual: `${kind.toUpperCase()} shows ${shown ?? 'nothing'}` };
  }

  switch (kind.toLowerCase()) {
    case 'text':
    case 'notext': {
      const re = new RegExp(value, 'i');
      const hit = (await panel.probe.texts()).find((t) => re.test(t.text));
      return kind.toLowerCase() === 'text'
        ? { pass: !!hit, actual: hit ? `found "${hit.text.replace(/\s+/g, ' ')}"` : `no text matches /${value}/` }
        : { pass: !hit, actual: hit ? `found "${hit.text.replace(/\s+/g, ' ')}"` : 'not shown' };
    }
    case 'state': {
      const key = BUTTON_KEYS.find((k) => k.toLowerCase() === step.target.trim().toLowerCase());
      if (!key) throw new Error(`Assert state needs Target = ${BUTTON_KEYS.join(' | ')}`);
      const b = await panel.button(key);
      const actual = b ? `${key} = ${b.texture || 'shape'}${b.state ? ` (${b.state})` : ''}` : `${key} not shown/clickable`;
      const want = value.toLowerCase();
      if (want === 'visible') return { pass: !!b, actual };
      if (want === 'hidden') return { pass: !b, actual };
      if (!b) return { pass: false, actual };
      if (['normal', 'hover', 'press', 'pressed', 'disabled'].includes(want)) return { pass: b.state === want, actual };
      if (want.startsWith('not:')) return { pass: b.base !== want.slice(4), actual };
      return { pass: b.base === want || b.texture === want, actual };
    }
    case 'turbo': {
      const level = await panel.turboLevel();
      return { pass: level === Number(value), actual: `turbo level ${level}` };
    }
    case 'popup': {
      const open: string[] = [];
      if (await panel.isGameMenuOpen()) open.push('MENU');
      if (await panel.isBetMenuOpen()) open.push('BET MENU');
      if (await panel.isAutoplayMenuOpen()) open.push('AUTOPLAY');
      if (await panel.isBuyBonusOpen()) open.push('BUY BONUS');
      if (await panel.hasText(/are you sure/i)) open.push('CONFIRM');
      if (await panel.infoCloseButton.isVisible().catch(() => false)) open.push('INFO');
      const want = value.toUpperCase();
      return { pass: want === 'NONE' ? open.length === 0 : open.includes(want), actual: open.length ? `open: ${open.join(', ')}` : 'no popup open' };
    }
    case 'autoplaycounter': {
      const n = await panel.autoplayCounter();
      if (/^none$/i.test(value)) return { pass: n === undefined, actual: n === undefined ? 'no autoplay' : `counter ${n}` };
      return { pass: n !== undefined && compare(n, value), actual: n === undefined ? 'no autoplay' : `counter ${n}` };
    }
    case 'played': {
      const n = rgs.playsSince(ctx.vars.stepStart ?? 0).length;
      return { pass: compare(n, value || '>=1'), actual: `${n} spin(s) sent to the server` };
    }
    case 'serverbalance': {
      const shown = await panel.balance();
      return { pass: shown === rgs.balance, actual: `shown ${shown}, server ${rgs.balance}` };
    }
    case 'winrules': {
      // Value "all" = every round of this case so far (autoplay: rounds start in the StartAutoplay step)
      const rs = /^all$/i.test(value) ? ctx.rounds : ctx.rounds.filter((r) => r.stepId === step.stepId);
      if (!rs.length) return { pass: false, actual: /^all$/i.test(value) ? 'no game round was played in this case' : 'no game round was played in this step' };
      const fails = rs.filter((r) => r.status === 'FAIL');
      const wins = rs.filter((r) => r.payout > 0).length;
      return {
        pass: !fails.length,
        actual: fails.length
          ? `${fails.length} of ${rs.length} round(s) broke a rule - round ${fails[0].n}: ${fails[0].problems.slice(0, 2).join('; ')}`
          : `${rs.length} round(s) checked (${wins} won), all match the win rules`,
      };
    }
    case 'symbolsseen': {
      if (!ctx.rules) throw new Error('Assert symbolsSeen needs the game\'s Paytable + GameRules sheets (they list the symbols to expect)');
      if (!ctx.rounds.length) return { pass: false, actual: 'no game round was played in this case' };
      const cov = symbolCoverage(ctx.rules, ctx.rounds);
      // decided at once (no retry): more waiting does not add boards
      if (cov.unknown.length) throw new Error(`Assert symbolsSeen: the server sent symbol code(s) the game's Paytable / GameRules do not know: ${cov.unknown.join(', ')} - possible game bug (or add them to GameRules OtherSymbols)`);
      if (cov.missing.length)
        throw new RetestError(`RETEST: ${cov.seen.length} of ${cov.expected.length} symbols seen in ${ctx.rounds.length} spin(s); not seen: ${cov.missing.join(', ')} - re-run the case, or check them by hand (manual observation needed)`);
      return { pass: true, actual: `all ${cov.expected.length} symbols seen in ${ctx.rounds.length} spin(s): ${cov.seen.join(' ')}` };
    }
    case 'roundwin': {
      const r = ctx.rounds.at(-1);
      if (!r) return { pass: false, actual: 'no game round played yet' };
      return { pass: compare(r.payout, value || '>=0'), actual: `last round paid ${r.payout} at bet ${r.bet} (${r.multiplier}x)${r.wins ? `: ${r.wins}` : ''}` };
    }
    case 'balancedelta': {
      const s = ctx.vars.lastSpin;
      if (!s) throw new Error('Assert balanceDelta needs a Spin step before it');
      const expected = Math.round((s.before - s.amount * s.cost + s.payout) * 100) / 100;
      const shown = await panel.balance();
      return { pass: Math.abs(shown - expected) < 0.005, actual: `shown ${shown}, expected ${s.before} - ${s.amount}×${s.cost} + ${s.payout} = ${expected}` };
    }
  }
  throw new Error(`Unknown Assert "${kind}"`);
}

/** Retries the check until it passes or times out; throws with expected vs actual. */
export async function runAssert(step: StepRow, ctx: RunContext): Promise<string> {
  const deadline = Date.now() + TIMEOUT;
  let last: Check = { pass: false, actual: '' };
  while (Date.now() < deadline) {
    last = await check(step, ctx);
    if (last.pass) return last.actual;
    await ctx.page.waitForTimeout(250);
  }
  throw new Error(`Assert ${step.assert} ${step.target ? `(${step.target}) ` : ''}expected "${step.value}" but ${last.actual}`);
}
