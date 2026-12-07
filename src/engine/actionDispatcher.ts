import type { Page } from '@playwright/test';
import { env } from '../../config/env';
import { ControlPanel, type ButtonKey } from '../components/ControlPanel';
import { centre } from '../core/PixiProbe';
import { checkRound, missingCoverage, roundMatches, symbolCoverage, type GameRules, type RoundRecord } from '../core/RoundCheck';
import { RetestError } from './retest';
import type { GameRow, StepRow } from '../excel/schema';
import { openFromGamesList, openWithBalance, type StudioGame } from './gameLauncher';
import { runAssert } from './assertions';
import { htmlClick, htmlFill, htmlSelect } from './html';
import { fullscreenFits, setPlayWindow } from './playWindow';
import type { Evidence } from './evidence';
import type { RunTarget } from './masterEngine';

export interface RunContext {
  page: Page;
  target: RunTarget;
  game: GameRow;
  evidence: Evidence;
  /** Set by OpenGame. */
  studio?: StudioGame;
  /** Win-tracking rules of this case's game (Paytable + GameRules sheets). */
  rules?: GameRules;
  /** Every game round played in this case, checked against the rules. */
  rounds: RoundRecord[];
  vars: {
    /** How many /wallet/play calls of the open game were already turned into rounds. */
    playsSeen?: number;
    /** SpinUntil symbols: screenshot every round that shows a symbol for the first time. */
    symbolShots?: boolean;
    /** WIN shown on the game after a round, by betID (read by Spin / SpinMany / SpinUntil). */
    screenWins?: Map<string, number>;
    /** Last Spin: balance before, amount bet, cost multiplier and payout (currency units). */
    lastSpin?: { before: number; amount: number; cost: number; payout: number };
    /** Time the current step started (for "played" asserts). */
    stepStart?: number;
    /** Game screen in use (play window's Screen menu), e.g. "Laptop (1024×576)". */
    screen: string;
    /** Set when the last HTML / PlayWindow step made the studio load the game again. */
    gameReloaded?: boolean;
    /** OpenGame Text: the demo balance this case opened the game with (SpinUntil zero balance opens it again with it). */
    openBalance?: number;
    /** Last SelectBet amount (chosen again after the game is opened again). */
    lastBet?: number;
  };
}

/** After an HTML action that may resize or cover the game: wait until the game area stops changing, then idle. */
async function settleGame(ctx: RunContext): Promise<void> {
  if (!ctx.studio) return;
  const { dashboard } = ctx.studio;
  let last = '';
  for (let i = 0; i < 20; i++) {
    const b = await dashboard.gameIframe.boundingBox().catch(() => null);
    const now = b ? `${Math.round(b.width)}x${Math.round(b.height)}` : 'none';
    if (now === last) break;
    last = now;
    await ctx.page.waitForTimeout(400);
  }
  if (last === 'none') return;
  // Fullscreen / Normal re-creates the game iframe (the game loads again): follow the new frame
  if (ctx.studio.panel.frame.isDetached()) {
    const frame = await dashboard.waitForGameFrame();
    const old = ctx.studio.panel;
    ctx.studio.panel = new ControlPanel(ctx.page, frame, dashboard.gameIframe.contentFrame().locator('canvas'), old.rgs);
    ctx.studio.panel.continueKey = old.continueKey;
    await ctx.studio.panel.waitReady();
    ctx.vars.gameReloaded = true;
  }
  await ctx.studio.panel.waitIdle(60_000).catch(() => undefined);
}

const BUTTON_KEYS: ButtonKey[] = ['menu', 'buyBonus', 'betValue', 'plus', 'minus', 'turbo', 'spin', 'autoplay'];

const need = (ctx: RunContext): StudioGame => {
  if (!ctx.studio) throw new Error('No game is open: add an OpenGame step first');
  return ctx.studio;
};

/** "50%" of size, or a plain number of pixels. */
const coord = (v: string, size: number) => (/%$/.test(v) ? (parseFloat(v) / 100) * size : Number(v));

/**
 * Where a step points. Target wins over X/Y:
 *  - spin | menu | plus | minus | turbo | buyBonus | betValue | autoplay  (found by the button's image)
 *  - text:BUY BONUS   (any text drawn on the canvas, exact, case-insensitive)
 *  - autoplay:25x     (an option in the open autoplay popup; autoplay:∞ for infinite)
 *  - bet:2.00         (an option visible in the open bet popup)
 *  - X/Y              (pixels, or "50%", relative to the game canvas; to the page when no game is open)
 * Returns a point in canvas coordinates (game open) or page coordinates (no game).
 */
export async function resolvePoint(step: StepRow, ctx: RunContext): Promise<{ x: number; y: number; onCanvas: boolean }> {
  const t = step.target.trim();
  if (t) {
    const { panel } = need(ctx);
    const key = BUTTON_KEYS.find((k) => k.toLowerCase() === t.toLowerCase());
    if (key) {
      const b = await panel.button(key);
      if (!b) throw new Error(`Target "${t}" is not shown or not clickable right now`);
      return { ...centre(b), onCanvas: true };
    }
    const [kind, ...rest] = t.split(':');
    const arg = rest.join(':').trim();
    if (/^text$/i.test(kind)) {
      const found = await panel.findText(new RegExp(`^${arg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
      if (!found) throw new Error(`No text "${arg}" on the game screen`);
      return { ...centre(found), onCanvas: true };
    }
    if (/^autoplay$/i.test(kind)) {
      const opt = (await panel.autoplayOptions()).find((o) => o.text.toLowerCase() === arg.toLowerCase() || (arg === '∞' && o.value === Infinity));
      if (!opt) throw new Error(`Autoplay option "${arg}" not found (is the autoplay popup open?)`);
      return { ...centre(opt), onCanvas: true };
    }
    if (/^bet$/i.test(kind)) {
      const opt = (await panel.betMenuOptions()).find((o) => o.value === Number(arg));
      if (!opt) throw new Error(`Bet option "${arg}" not found (is the bet popup open?)`);
      return { ...centre(opt), onCanvas: true };
    }
    throw new Error(`Unknown Target "${t}". Use ${BUTTON_KEYS.join(', ')}, text:..., autoplay:..., bet:...`);
  }
  if (step.x !== '' && step.y !== '') {
    if (ctx.studio) {
      const box = (await ctx.studio.panel.canvas.boundingBox())!;
      return { x: coord(step.x, box.width), y: coord(step.y, box.height), onCanvas: true };
    }
    const vp = ctx.page.viewportSize()!;
    return { x: coord(step.x, vp.width), y: coord(step.y, vp.height), onCanvas: false };
  }
  throw new Error('This action needs a Target or X/Y');
}

/** Moves the real mouse to a resolved point (canvas points are converted to page coordinates). */
async function moveTo(ctx: RunContext, p: { x: number; y: number; onCanvas: boolean }, steps = 1) {
  let { x, y } = p;
  if (p.onCanvas) {
    const box = (await need(ctx).panel.canvas.boundingBox())!;
    x += box.x;
    y += box.y;
  }
  await ctx.page.mouse.move(x, y, { steps });
  return { x, y };
}

const number = (v: string, what: string) => {
  const n = Number(v.replace(/[$,x]/gi, ''));
  if (Number.isNaN(n)) throw new Error(`${what}: "${v}" is not a number`);
  return n;
};

/**
 * Turns the game's new /wallet/play calls into checked rounds (ctx.rounds), tagged with this step.
 * Screenshots: every round that breaks a rule, and the first time a symbol pays N in a row in this case.
 */
export async function trackRounds(ctx: RunContext, step: StepRow, opts: { screenshot?: boolean } = {}): Promise<RoundRecord[]> {
  const studio = ctx.studio;
  if (!studio) return [];
  const plays = studio.rgs.plays;
  const fresh = plays.slice(ctx.vars.playsSeen ?? 0);
  ctx.vars.playsSeen = plays.length;
  const out: RoundRecord[] = [];
  for (const play of fresh) {
    if (!play.body?.round) continue;
    const betId = String(play.body.round.betID ?? '');
    const seenBefore = new Set(ctx.rounds.flatMap((r) => r.lines.map((l) => `${l.symbol}x${l.kind}`)));
    const symbolsBefore = new Set(ctx.rounds.flatMap((r) => r.symbols ?? []));
    const rec = checkRound(play.body, ctx.rules, {
      stepId: step.stepId,
      n: ctx.rounds.length + 1,
      cost: studio.rgs.costMultiplier(String(play.body.round.mode ?? 'base')),
      screenWin: ctx.vars.screenWins?.get(betId),
    });
    ctx.rounds.push(rec);
    out.push(rec);
    const newPattern = rec.lines.some((l) => !seenBefore.has(`${l.symbol}x${l.kind}`));
    // SpinUntil symbols: a picture of every board that shows a symbol for the first time (artwork check by hand)
    const newSymbols = ctx.vars.symbolShots ? rec.symbols.filter((s) => !symbolsBefore.has(s)) : [];
    if (opts.screenshot && (rec.status === 'FAIL' || newPattern || newSymbols.length))
      rec.screenshot = await ctx.evidence.screenshot(
        ctx.page,
        `${String(step.stepId).padStart(2, '0')}-round-${rec.n}-${rec.status === 'FAIL' ? 'FAILED' : newPattern ? rec.lines.map((l) => `${l.kind}x${l.symbol}`).join('_').slice(0, 40) : `symbols-${newSymbols.join('_')}`.slice(0, 48)}.png`,
      );
  }
  return out;
}

/** One spin: press spin, wait for the round, remember the WIN shown, check the round (balanceDelta can follow). */
async function spinOnce(ctx: RunContext, step: StepRow): Promise<{ rec: RoundRecord; durationMs: number }> {
  const { panel } = need(ctx);
  const before = await panel.balance();
  const r = await panel.spin(step.durationMs || 180_000);
  const betId = String(r.play.body?.round?.betID ?? '');
  (ctx.vars.screenWins ??= new Map()).set(betId, r.winsSeen.length ? r.winsSeen.at(-1)! : 0);
  const rec = await roundOf(ctx, step, betId);
  ctx.vars.lastSpin = { before, amount: rec.bet, cost: rec.cost, payout: rec.payout };
  return { rec, durationMs: r.durationMs };
}

/** The checked round of this betID (tracks the new server calls first). */
async function roundOf(ctx: RunContext, step: StepRow, betId: string): Promise<RoundRecord> {
  const recs = await trackRounds(ctx, step, { screenshot: true });
  const rec = recs.find((x) => x.betId === betId) ?? ctx.rounds.find((x) => x.betId === betId) ?? recs.at(-1);
  if (!rec) throw new Error('The round finished but no game round was recorded');
  return rec;
}

const roundsNote = (rs: RoundRecord[]) => {
  const fails = rs.filter((r) => r.status === 'FAIL');
  const wins = rs.filter((r) => r.payout > 0);
  const paid = Math.round(rs.reduce((a, r) => a + r.payout, 0) * 100) / 100;
  return `${rs.length} round(s), ${wins.length} won (paid ${paid}), ${fails.length ? `${fails.length} broke a rule: round ${fails[0].n}: ${fails[0].problems[0]}` : 'all match the win rules'}`;
};

/** Opens the game: with a chosen demo balance (direct link), or as the Games sheet says. */
async function openGame(ctx: RunContext, balance?: number): Promise<string> {
  const { page } = ctx;
  const game = { name: ctx.game.gameName, slug: ctx.game.slug };
  // ContinueKey also finishes a feature left open by an earlier run (the game resumes it on open)
  const open = { continueKey: ctx.rules?.continueKey };
  const direct = balance !== undefined || ctx.game.launchMode === 'DirectLink';
  ctx.studio = direct ? await openWithBalance(page, game, balance ?? ctx.game.startBalance, open) : await openFromGamesList(page, game, open);
  ctx.vars.playsSeen = 0;
  let note = `${ctx.game.gameName} opened (${balance !== undefined ? `demo balance ${balance}` : ctx.game.launchMode})`;
  // Settings > PlayWindowDefault (Fullscreen loads the game once more inside the studio)
  const fit = await fullscreenFits(page, ctx.vars.screen);
  if (env.playWindowDefault === 'Fullscreen' || (env.playWindowDefault === 'Auto' && fit.fits)) {
    await setPlayWindow(page, 'Fullscreen');
    await settleGame(ctx);
    note += `, play window Fullscreen${fit.fits ? '' : ` (${fit.why})`}`;
  } else if (env.playWindowDefault === 'Auto') {
    note += `, play window Normal (${fit.why})`;
  }
  return note;
}

/**
 * SpinUntil zero balance: spin once; a win leaves money, so open the game again with the same demo balance
 * (OpenGame Text), pick the same bet and spin again - up to Text tries (default 3). Never reached = RETEST.
 */
async function spinToZero(ctx: RunContext, step: StepRow): Promise<string> {
  const tries = step.text ? number(step.text, 'SpinUntil tries') : 3;
  const start = ctx.vars.openBalance;
  const mine: RoundRecord[] = [];
  let left = NaN;
  for (let t = 1; t <= tries; t++) {
    if (t > 1) {
      if (start === undefined) break; // nothing to refill with
      await openGame(ctx, start);
      if (ctx.vars.lastBet !== undefined) await need(ctx).panel.selectBet(ctx.vars.lastBet);
    }
    const { rec } = await spinOnce(ctx, step);
    mine.push(rec);
    left = await need(ctx).panel.balance();
    if (left < 0.005) {
      const note = `balance $0.00 on try ${t} of ${tries}${t > 1 ? ` (the game was opened again with ${start} after each win)` : ''}; ${roundsNote(mine)}`;
      if (mine.some((r) => r.status === 'FAIL')) throw new Error(note);
      return note;
    }
  }
  if (mine.some((r) => r.status === 'FAIL')) throw new Error(roundsNote(mine));
  throw new RetestError(
    start === undefined
      ? `RETEST: the spin won (balance ${left}) and the game cannot be refilled - give OpenGame a demo balance in Text (e.g. 100) so the case can try again; ${roundsNote(mine)}`
      : `RETEST: every spin won in ${mine.length} tr${mine.length === 1 ? 'y' : 'ies'} (opened again with ${start} each time), so the balance never reached $0.00 - re-run the case; ${roundsNote(mine)}`,
  );
}

/** Runs one MainSheet row: the action, then its Assert (if any). Returns a short "actual" note for the results. */
export async function dispatch(step: StepRow, ctx: RunContext): Promise<string> {
  const { page } = ctx;
  ctx.vars.stepStart = Date.now();
  const input = step.text || step.value;
  let note = '';

  switch (step.action.toLowerCase()) {
    case 'opengame': {
      // Text = demo balance for this case (e.g. 100 for low-balance cases); empty = the Games sheet's LaunchMode / StartBalance
      ctx.vars.openBalance = step.text.trim() ? number(step.text, 'OpenGame balance') : undefined;
      note = await openGame(ctx, ctx.vars.openBalance);
      break;
    }
    case 'mouseclick': {
      const p = await resolvePoint(step, ctx);
      if (p.onCanvas) await need(ctx).panel.clickAt(p);
      else await page.mouse.click(p.x, p.y);
      break;
    }
    case 'doubleclick': {
      const p = await resolvePoint(step, ctx);
      if (p.onCanvas) await need(ctx).panel.canvas.dblclick({ position: p });
      else await page.mouse.dblclick(p.x, p.y);
      break;
    }
    case 'hover': {
      const p = await resolvePoint(step, ctx);
      await page.mouse.move(1, 1); // move off first so the game sees a real pointer-over
      await moveTo(ctx, p, 5);
      break;
    }
    case 'mousedown':
      await moveTo(ctx, await resolvePoint(step, ctx));
      await page.mouse.down();
      break;
    case 'mouseup':
      if (step.target || step.x) await moveTo(ctx, await resolvePoint(step, ctx));
      await page.mouse.up();
      break;
    case 'drag': {
      const from = await moveTo(ctx, await resolvePoint(step, ctx));
      await page.mouse.down();
      await page.mouse.move(from.x + step.deltaX, from.y + step.deltaY, { steps: 15 });
      await page.mouse.up();
      break;
    }
    case 'scroll':
      await moveTo(ctx, await resolvePoint(step, ctx));
      await page.mouse.wheel(step.deltaX, step.deltaY || 120);
      break;
    case 'keypress':
      if (!step.key) throw new Error('KeyPress needs a Key (e.g. Space, Enter, ArrowUp, Control+A)');
      await page.keyboard.press(step.key);
      break;
    case 'typetext':
      await page.keyboard.type(step.text);
      break;
    case 'wait':
      await page.waitForTimeout(step.durationMs || 1000);
      break;
    case 'waitidle':
      await need(ctx).panel.waitIdle(step.durationMs || 120_000);
      break;
    case 'buybonus': {
      const { panel } = need(ctx);
      const before = await panel.balance();
      const { play, card } = await panel.buyBonus(step.target || step.text);
      await panel.playThrough(step.durationMs || 300_000);
      const rec = await roundOf(ctx, step, String(play.body?.round?.betID ?? ''));
      ctx.vars.lastSpin = { before, amount: rec.bet, cost: rec.cost, payout: rec.payout };
      note = `bought ${card.mode ?? '?'} for ${card.price}: ${rec.boards} board(s)${rec.trigger ? ` (${rec.trigger})` : ''}, paid ${rec.payout} = ${rec.multiplier}x bet, ${rec.lines.length} win line(s) ${rec.status === 'PASS' ? 'all match the rules' : `- ${rec.problems[0]}`}`;
      break;
    }
    case 'spin': {
      const { durationMs, rec } = await spinOnce(ctx, step);
      note =`bet ${rec.bet} ${rec.mode}, payout ${rec.payout}${rec.wins ? ` (${rec.wins})` : ''}, ${Math.round(durationMs / 100) / 10}s`;
      break;
    }
    case 'spinmany': {
      const n = number(step.text, 'SpinMany');
      const mine: RoundRecord[] = [];
      for (let i = 0; i < n; i++) mine.push((await spinOnce(ctx, step)).rec);
      note = roundsNote(mine);
      if (mine.some((r) => r.status === 'FAIL')) throw new Error(note);
      break;
    }
    case 'spinuntil': {
      const cond = step.target.trim();
      if (/^(zero\s*balance|balance\s*=?\s*\$?0(\.0+)?)$/i.test(cond)) {
        note = await spinToZero(ctx, step);
        break;
      }
      const cover = cond.match(/^cover:\s*(\d+)$/i);
      const symbols = /^(all\s*)?symbols$/i.test(cond);
      const max = step.text ? number(step.text, 'SpinUntil') : symbols ? 60 : 200;
      if (cover && !ctx.rules) throw new Error('SpinUntil cover:N needs the game in the Paytable sheet');
      if (symbols && !ctx.rules) throw new Error('SpinUntil symbols needs the game\'s Paytable + GameRules sheets (they list the symbols to expect)');
      if (symbols) ctx.vars.symbolShots = true;
      const symbolsLeft = () => symbolCoverage(ctx.rules!, ctx.rounds).missing;
      const done = (r: RoundRecord) => (cover ? missingCoverage(ctx.rules!, ctx.rounds, Number(cover[1])).length === 0 : symbols ? symbolsLeft().length === 0 : roundMatches(cond, r));
      const mine: RoundRecord[] = [];
      let hit: RoundRecord | undefined;
      // a condition already met by an earlier round of this case (cover:N, symbols) needs no spin
      if ((cover && missingCoverage(ctx.rules!, ctx.rounds, Number(cover[1])).length === 0) || (symbols && ctx.rounds.length && !symbolsLeft().length)) hit = ctx.rounds.at(-1);
      // symbols: max counts every round of the case, so a second SpinUntil symbols row does not start over
      while (!hit && (symbols ? ctx.rounds.length : mine.length) < max) {
        const { rec } = await spinOnce(ctx, step);
        mine.push(rec);
        if (done(rec)) hit = rec;
      }
      note = roundsNote(mine);
      if (symbols) {
        const cov = symbolCoverage(ctx.rules!, ctx.rounds);
        if (cov.unknown.length) throw new Error(`the server sent symbol code(s) the game's Paytable / GameRules do not know: ${cov.unknown.join(', ')} - possible game bug (or add them to GameRules OtherSymbols); ${note}`);
        if (mine.some((r) => r.status === 'FAIL')) throw new Error(note);
        if (!hit)
          throw new RetestError(
            `RETEST: ${cov.seen.length} of ${cov.expected.length} symbols seen in ${ctx.rounds.length} spin(s); not seen: ${cov.missing.join(', ')} - rare symbols did not land. Re-run the case, or check them by hand (manual observation needed); ${note}`,
          );
        note = `all ${cov.expected.length} symbols seen in ${ctx.rounds.length} spin(s) (${cov.seen.join(' ')}); artwork: manual visual check - board screenshots in the Rounds sheet; ${note}`;
        break;
      }
      if (!hit) {
        const left = cover ? ` - still not seen: ${missingCoverage(ctx.rules!, ctx.rounds, Number(cover[1])).map((s) => `${s}x${cover[1]}`).join(', ')}` : '';
        throw new Error(`"${cond}" did not happen in ${max} spins${left}; ${note}`);
      }
      note = `"${cond}" after ${mine.length} spin(s) (round ${hit.n}: ${hit.wins || 'no win'}${hit.scatters ? `, ${hit.scatters} scatter(s)` : ''}); ${note}`;
      if (mine.some((r) => r.status === 'FAIL')) throw new Error(note);
      break;
    }
    case 'replay': {
      // Studio Replay menu: Game Mode + Event # (+ Amount) + Play Event. The game reloads in replay mode and
      // fetches the stored round (GET /bet/replay/...), which is checked like a live round.
      const studio = need(ctx);
      const mode = step.target.trim();
      const [event, amountText] = step.text.split('@').map((s) => s.trim());
      const amount = amountText ? number(amountText, 'Replay amount') : 1;
      const since = Date.now();
      await page.getByRole('menuitem', { name: 'Replay', exact: true }).click({ timeout: env.actionTimeoutMs });
      const menu = page.getByRole('menu', { name: 'Replay' });
      await menu.getByRole('button').first().click({ timeout: env.actionTimeoutMs }); // the Game Mode picker
      const option = page.getByRole('option', { name: mode, exact: true });
      if (!(await option.isVisible({ timeout: 3_000 }).catch(() => false)))
        throw new Error(`Replay: game mode "${mode}" not in the menu (modes: ${(await page.getByRole('option').allInnerTexts()).join(', ')})`);
      await option.click();
      await menu.getByRole('spinbutton', { name: /event/i }).fill(event);
      await menu.getByRole('spinbutton', { name: /amount/i }).fill(String(amount));
      await menu.getByRole('button', { name: 'Play Event' }).click();
      const call = await studio.rgs.waitForReplay(since);
      // close the menu (it covers part of the game); Escape would close the whole play window
      if (await menu.isVisible().catch(() => false)) await page.getByRole('menuitem', { name: 'Replay', exact: true }).click().catch(() => undefined);
      if (!call.body?.state) throw new Error(`Replay ${mode} #${event}: the studio returned no round (${call.status})`);
      // the round, shaped like a /wallet/play body so the same checks apply
      const body = {
        round: {
          betID: `replay ${mode} #${event}`,
          mode,
          amount: Math.round(amount * 1e6),
          payout: Math.round(amount * Number(call.body.payoutMultiplier ?? 0) * 1e6),
          payoutMultiplier: call.body.payoutMultiplier,
          state: call.body.state,
        },
      };
      const rec = checkRound(body, ctx.rules, { stepId: step.stepId, n: ctx.rounds.length + 1, cost: Number(call.body.costMultiplier ?? 1) });
      ctx.rounds.push(rec);
      // play it on screen too: past the intro, then let it run (spin if the game waits for it)
      let shown = 'played on screen';
      try {
        // the studio loads the game again in replay mode: follow the game frame whose URL says replay=true
        let frame = page.frames().find((f) => !f.isDetached() && /\.live\.engine\.io\/.*replay=true/.test(f.url()));
        for (let i = 0; i < 30 && !frame; i++) {
          await page.waitForTimeout(500);
          frame = page.frames().find((f) => !f.isDetached() && /\.live\.engine\.io\/.*replay=true/.test(f.url()));
        }
        if (!frame) throw new Error('replay game frame not found');
        const old = studio.panel;
        const panel = new ControlPanel(page, frame, frame.locator('canvas'), old.rgs);
        panel.continueKey = old.continueKey;
        studio.panel = panel;
        // the game shows a "Play Replay" dialog (HTML: mode, amounts, Win multiplier, Total win, REPLAY);
        // the intro ("press to continue") may come first
        const replayButton = frame.getByRole('button', { name: /^replay$/i });
        const deadline = Date.now() + 120_000;
        while (!(await replayButton.isVisible().catch(() => false))) {
          if (Date.now() > deadline) throw new Error('the Play Replay dialog did not appear');
          const intro = await panel.findText(/press (anywhere )?to continue/i).catch(() => undefined);
          if (intro) await panel.clickAt(centre(intro)).catch(() => undefined);
          await page.waitForTimeout(1000);
        }
        const dialog = (await frame.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
        const shownMult = Number(dialog.match(/Win multiplier\s*([\d.,]+)x/i)?.[1]?.replace(/,/g, '') ?? NaN);
        if (!Number.isNaN(shownMult) && Math.abs(shownMult - rec.multiplier) > 0.005) {
          rec.problems.push(`Play Replay dialog shows ${shownMult}x, the stored round pays ${rec.multiplier}x`);
          rec.status = 'FAIL';
        }
        await replayButton.click();
        await panel.waitIdle(step.durationMs || 300_000);
        shown = `played on screen (dialog: ${Number.isNaN(shownMult) ? 'no win multiplier shown' : `${shownMult}x`})`;
      } catch (e) {
        shown = `not played through on screen (${e instanceof Error ? e.message.split('\n')[0] : e})`;
      }
      rec.screenshot = await ctx.evidence.screenshot(page, `${String(step.stepId).padStart(2, '0')}-replay-${mode}-${event}.png`);
      ctx.vars.playsSeen = studio.rgs.plays.length;
      note = `replay ${mode} #${event} at ${amount}: ${rec.boards} board(s), ${rec.scatters} scatter(s), paid ${rec.payout} = ${rec.multiplier}x${rec.wins ? ` (${rec.wins.slice(0, 120)})` : ''}, ${rec.status === 'PASS' ? 'matches the rules' : `- ${rec.problems[0]}`}; ${shown}`;
      break;
    }
    case 'reload': {
      const { panel } = need(ctx);
      await panel.frame.goto(panel.frame.url());
      await panel.waitReady();
      break;
    }
    case 'selectbet':
      ctx.vars.lastBet = number(input, 'SelectBet');
      await need(ctx).panel.selectBet(ctx.vars.lastBet);
      break;
    case 'setturbo':
      await need(ctx).panel.setTurbo(number(input, 'SetTurbo'));
      break;
    case 'startautoplay':
      await need(ctx).panel.startAutoplay(/∞|inf/i.test(input) ? Infinity : number(input, 'StartAutoplay'));
      break;
    case 'htmlclick':
      ctx.vars.gameReloaded = false;
      note = await htmlClick(page, step.target);
      await settleGame(ctx);
      if (ctx.vars.gameReloaded) note += ' (the studio loaded the game again)';
      break;
    case 'htmlselect': {
      const picked = await htmlSelect(page, step.target, step.text);
      if (/^screen$/i.test(step.target.trim())) ctx.vars.screen = picked;
      note = `picked "${picked}"`;
      await settleGame(ctx);
      break;
    }
    case 'htmlfill':
      note = await htmlFill(page, step.target, step.text);
      break;
    case 'playwindow': {
      ctx.vars.gameReloaded = false;
      note = await setPlayWindow(page, step.target || step.text);
      if (/^full/i.test(step.target || step.text)) {
        const fit = await fullscreenFits(page, ctx.vars.screen);
        if (!fit.fits) note += ` - warning: ${fit.why}, parts of the game are outside the window`;
      }
      await settleGame(ctx);
      if (ctx.vars.gameReloaded) note += ' (the studio loaded the game again)';
      break;
    }
    case 'screenshot':
    case 'assert':
      break;
    default:
      throw new Error(`Unknown Action "${step.action}"`);
  }

  if (step.assert) {
    // rounds played by this step (autoplay, a resumed bonus ...) are checked before its Assert
    await trackRounds(ctx, step, { screenshot: true }).catch(() => undefined);
    const actual = await runAssert(step, ctx);
    note = note ? `${note}; ${actual}` : actual;
  }
  return note;
}
