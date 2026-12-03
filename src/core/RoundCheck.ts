/**
 * Win tracking: reads a Stake Engine round (the /wallet/play response) and checks it against the
 * game's rules from the workbook (Paytable + GameRules sheets).
 *
 * Stake Engine math-sdk rounds carry their whole story in round.state (a list of events):
 *   reveal   { board: [reel][row] {name}, gameType: basegame | freegame, anticipation: [per reel] }
 *   winInfo  { totalWin, wins: [{ symbol, kind, win, positions: [{reel,row}], meta: { lineIndex, multiplier? } }] }
 *   setWin / setTotalWin / finalWin { amount }  and game-specific events (freeSpinTrigger, ...)
 * Amounts inside events are in hundredths of the bet: win 30 at bet $1 = $0.30, at bet $10 = $3.00.
 */
import { fromEngine } from './RgsSpy';
import { SPIN_UNTIL_PATTERNS } from '../engine/actionNames';

export interface GameRules {
  gameId: string;
  /** symbol code -> number of symbols in a row -> pay (× bet) */
  paytable: Map<string, Map<number, number>>;
  /** symbol code -> name shown in the game (Horseshoe), for the results */
  names: Map<string, string>;
  grid?: { reels: number; rows: number };
  scatter?: string;
  wilds: string[];
  /** game types (freegame ...) where the scatter also counts as any paying symbol */
  scatterSubstitutesIn: string[];
  /** scatters needed on one base board to start the feature */
  triggerScatters?: number;
  /** event types that mean "the feature started" (default freeSpinTrigger) */
  triggerEvents: string[];
  /** scatters -> game mode the feature must use, e.g. 3 -> draw */
  triggerModes: Map<number, string>;
  /** reels after the reel where this many scatters have landed must show anticipation */
  anticipationAfter?: number;
  /** a round may never pay more than this × bet */
  maxWinX?: number;
  /** line wins start on reel 1 and run left to right without gaps (default on) */
  leftToRight: boolean;
  /** key that plays a feature on while it waits for the player (Last Man Standing: Space = FIRE) */
  continueKey?: string;
  /** symbol codes the board may show that are not in the Paytable and are not scatter / wild (blank, multiplier ...) */
  otherSymbols?: string[];
}

export interface WinLine {
  reveal: number;
  gameType: string;
  symbol: string;
  kind: number;
  line: string;
  /** pay from the server, × bet */
  pay: number;
  /** pay from the paytable × multiplier, × bet (NaN when the paytable has no entry) */
  expected: number;
  ok: boolean;
}

export interface RoundRecord {
  stepId: number;
  /** 1, 2, 3 ... inside the test case */
  n: number;
  betId: string;
  mode: string;
  bet: number;
  cost: number;
  payout: number;
  /** payout ÷ bet */
  multiplier: number;
  boards: number;
  /** first board, reels separated by " / " (top to bottom inside a reel) */
  board: string;
  /** every symbol code on any board of this round (unique) */
  symbols: string[];
  scatters: number;
  anticipation: string;
  events: string;
  trigger: string;
  wins: string;
  lines: WinLine[];
  /** sum of paytable × bet over all lines (currency), NaN when a line is not in the paytable */
  expectedWin: number;
  /** WIN shown on the game after the round, when it was read */
  screenWin?: number;
  status: 'PASS' | 'FAIL';
  problems: string[];
  screenshot: string;
}

const NUM = (v: number) => Math.round(v * 1e6) / 1e6;
const money = (v: number) => (Number.isFinite(v) ? `${Math.round(v * 100) / 100}` : '?');
const near = (a: number, b: number, tol = 0.005) => Math.abs(a - b) <= tol;

interface Ev {
  type?: string;
  [k: string]: any;
}

/** Board as text: "J 9 HS A / 9 9 9 Q / ..." */
export function boardText(board: { name: string }[][]): string {
  return board.map((reel) => reel.map((c) => c?.name ?? '?').join(' ')).join(' / ');
}

/** Checks one /wallet/play body. `screenWin` = last WIN seen on the game for this round (if read). */
export function checkRound(body: any, rules: GameRules | undefined, info: { stepId: number; n: number; cost: number; screenWin?: number }): RoundRecord {
  const round = body?.round ?? {};
  const bet = fromEngine(round.amount ?? 0);
  const payout = fromEngine(round.payout ?? 0);
  const state: Ev[] = Array.isArray(round.state) ? round.state : [];
  const problems: string[] = [];
  const lines: WinLine[] = [];
  const reveals = state.filter((e) => e.type === 'reveal');
  const firstBoard = reveals[0]?.board ?? [];
  const sc = rules?.scatter;
  const countScatters = (board: { name: string }[][]) => board.flat().filter((c) => c?.name === sc).length;

  const rec: RoundRecord = {
    stepId: info.stepId,
    n: info.n,
    betId: String(round.betID ?? ''),
    mode: String(round.mode ?? ''),
    bet,
    cost: info.cost,
    payout,
    multiplier: bet ? NUM(payout / bet) : 0,
    boards: reveals.length,
    board: reveals.length ? boardText(firstBoard) : '',
    symbols: [...new Set(reveals.flatMap((e) => (Array.isArray(e.board) ? e.board : []).flat().map((c: { name?: string }) => c?.name).filter((s: unknown): s is string => typeof s === 'string' && s !== '')))],
    scatters: sc && reveals.length ? countScatters(firstBoard) : 0,
    anticipation: Array.isArray(reveals[0]?.anticipation) ? reveals[0].anticipation.join('') : '',
    events: [...new Set(state.map((e) => e.type).filter(Boolean))].join(', '),
    trigger: '',
    wins: '',
    lines,
    expectedWin: 0,
    screenWin: info.screenWin,
    status: 'PASS',
    problems,
    screenshot: '',
  };

  if (!reveals.length) {
    problems.push('the server sent no board (round.state has no reveal event) - this game cannot be win-tracked');
    rec.status = 'FAIL';
    return rec;
  }

  // ---- walk the events in order: every winInfo belongs to the reveal before it
  let current: Ev | undefined;
  let revealNo = 0;
  let lastFinal: number | undefined;
  for (const e of state) {
    if (e.type === 'reveal') {
      current = e;
      revealNo++;
      const board: { name: string }[][] = e.board ?? [];
      const gameType = String(e.gameType ?? '');
      if (rules?.grid && (board.length !== rules.grid.reels || board.some((r) => r.length !== rules.grid!.rows)))
        problems.push(`board ${revealNo} is ${board.length}x${board[0]?.length ?? 0}, rules say ${rules.grid.reels}x${rules.grid.rows}`);
      if (rules?.anticipationAfter && sc && /base/i.test(gameType) && Array.isArray(e.anticipation)) {
        // reels after the one where the Nth scatter landed should anticipate, the others not
        let seen = 0;
        const want = board.map((reel) => {
          const before = seen;
          seen += reel.filter((c) => c?.name === sc).length;
          return before >= rules.anticipationAfter!;
        });
        const got = e.anticipation.map((a: number) => a > 0);
        const wrong = want.map((w, i) => (w !== got[i] ? i + 1 : 0)).filter(Boolean);
        if (wrong.length) problems.push(`anticipation ${e.anticipation.join('')} is wrong on reel(s) ${wrong.join(',')} (scatters per reel ${board.map((r) => r.filter((c) => c?.name === sc).length).join('')})`);
      }
      continue;
    }
    if (e.type === 'winInfo') {
      const board: { name: string }[][] = current?.board ?? [];
      const gameType = String(current?.gameType ?? '');
      let sum = 0;
      for (const w of e.wins ?? []) {
        const pay = (w.win ?? 0) / 100;
        sum += w.win ?? 0;
        const meta = w.meta ?? {};
        const mult = Number(meta.multiplier ?? meta.globalMult ?? 1) || 1;
        const base = rules?.paytable.get(String(w.symbol))?.get(Number(w.kind));
        const expected = base === undefined ? NaN : NUM(base * mult);
        const line = meta.lineIndex !== undefined ? `L${meta.lineIndex}` : meta.waysIndex !== undefined ? `W${meta.waysIndex}` : '';
        const label = `${w.kind}x${w.symbol}${line ? ` ${line}` : ''}`;
        const lineProblems: string[] = [];
        if (rules) {
          if (base === undefined) lineProblems.push(`${label}: ${w.symbol} x${w.kind} is not in the Paytable`);
          else if (!near(pay, expected, 0.0001)) lineProblems.push(`${label}: paid ${pay}x, paytable says ${base}x${mult !== 1 ? ` × ${mult}` : ''} = ${expected}x`);
          const positions: { reel: number; row: number }[] = w.positions ?? [];
          for (const p of positions) {
            const name = board[p.reel]?.[p.row]?.name;
            const okSym =
              name === w.symbol ||
              rules.wilds.includes(String(name)) ||
              (name === sc && rules.scatterSubstitutesIn.some((t) => t.toLowerCase() === gameType.toLowerCase()));
            if (!okSym) lineProblems.push(`${label}: reel ${p.reel + 1} row ${p.row + 1} is ${name ?? 'empty'}${name === sc ? ' (scatter does not substitute in ' + (gameType || 'this game type') + ')' : ''}`);
          }
          if (rules.leftToRight && positions.length && meta.lineIndex !== undefined) {
            const reels = positions.map((p) => p.reel).sort((a, b) => a - b);
            if (reels[0] !== 0 || reels.some((r, i) => r !== i) || reels.length !== Number(w.kind))
              lineProblems.push(`${label}: positions on reels ${reels.map((r) => r + 1).join(',')} - not ${w.kind} in a row from reel 1`);
          }
        }
        problems.push(...lineProblems);
        lines.push({ reveal: revealNo, gameType, symbol: String(w.symbol), kind: Number(w.kind), line, pay, expected, ok: !lineProblems.length });
      }
      if (typeof e.totalWin === 'number' && e.totalWin !== sum) problems.push(`winInfo total ${e.totalWin / 100}x but its lines add up to ${sum / 100}x`);
      continue;
    }
    if (e.type === 'finalWin' && typeof e.amount === 'number') lastFinal = e.amount;
  }

  // ---- totals
  const linesSum = lines.reduce((a, l) => a + l.pay, 0);
  rec.expectedWin = lines.some((l) => Number.isNaN(l.expected)) ? NaN : NUM(lines.reduce((a, l) => a + l.expected, 0) * bet);
  rec.wins = lines.map((l) => `${l.kind}x${l.symbol}${l.line ? ` ${l.line}` : ''}=${l.pay}x`).join('; ');
  // every board's wins together = the round's final win (free spins add up over their boards)
  const infoSum = state.filter((e) => e.type === 'winInfo').reduce((a, e) => a + (typeof e.totalWin === 'number' ? e.totalWin : 0), 0) / 100;
  if (lastFinal !== undefined) {
    if (!near((lastFinal / 100) * bet, payout)) problems.push(`finalWin ${lastFinal / 100}x × bet ${bet} = ${money((lastFinal / 100) * bet)}, but the server paid ${payout}`);
    if (!near(lastFinal / 100, infoSum, 0.0001) || !near(infoSum, linesSum, 0.0001))
      problems.push(`finalWin ${lastFinal / 100}x but the boards' wins add up to ${NUM(infoSum)}x (win lines ${NUM(linesSum)}x)`);
  } else if (!near(linesSum * bet, payout)) {
    problems.push(`win lines add up to ${NUM(linesSum)}x × bet ${bet} = ${money(linesSum * bet)}, but the server paid ${payout}`);
  }
  if (rules?.maxWinX && bet && payout / bet > rules.maxWinX + 1e-9) problems.push(`paid ${NUM(payout / bet)}x bet, more than the ${rules.maxWinX}x max win`);

  // ---- feature trigger (scatters on the first, base-game board)
  const triggerTypes = (rules?.triggerEvents.length ? rules.triggerEvents : ['freeSpinTrigger']).map((t) => t.toLowerCase());
  const triggerEvent = state.find((e) => triggerTypes.includes(String(e.type).toLowerCase()));
  const featureBoards = reveals.filter((r) => !/base/i.test(String(r.gameType ?? 'basegame'))).length;
  const triggered = !!triggerEvent || featureBoards > 0;
  rec.trigger = triggerEvent ? `${triggerEvent.type}${featureBoards ? `, ${featureBoards} free spin board(s)` : ''}` : featureBoards ? `${featureBoards} feature board(s)` : '';
  if (rules?.triggerScatters && sc) {
    if (rec.scatters >= rules.triggerScatters && !triggered) problems.push(`${rec.scatters} scatters landed but the feature did not start (needs ${rules.triggerScatters})`);
    // bought features (mode DRAW ...) start without the scatters being "natural": only the base game must not start early
    if (/^base$/i.test(rec.mode) && rec.scatters < rules.triggerScatters && triggered) problems.push(`the feature started with only ${rec.scatters} scatter(s) (needs ${rules.triggerScatters})`);
  }
  if (triggerEvent && sc) {
    // the trigger event reports the scatters it saw: same count, and every position really holds a scatter
    if (typeof triggerEvent.scatterCount === 'number' && triggerEvent.scatterCount !== rec.scatters)
      problems.push(`${triggerEvent.type} says ${triggerEvent.scatterCount} scatters, the board has ${rec.scatters}`);
    const off = (Array.isArray(triggerEvent.positions) ? triggerEvent.positions : []).filter((p: { reel: number; row: number }) => firstBoard[p.reel]?.[p.row]?.name !== sc);
    if (off.length) problems.push(`${triggerEvent.type} points at ${off.map((p: { reel: number; row: number }) => `reel ${p.reel + 1} row ${p.row + 1}`).join(', ')}, which hold no scatter`);
  }
  if (triggered && rules?.triggerModes.size && sc && /^base$/i.test(rec.mode)) {
    // e.g. 3 = draw, 4 = loaded_draw, 5 = most_wanted: some event must name that variant exactly (drawStart.drawBoard = "draw")
    const top = Math.max(...rules.triggerModes.keys());
    const wantMode = rules.triggerModes.get(Math.min(rec.scatters, top));
    const named = (v: unknown): boolean => (typeof v === 'string' ? v.toLowerCase() === wantMode?.toLowerCase() : Array.isArray(v) ? false : !!v && typeof v === 'object' && Object.values(v).some(named));
    if (wantMode && !state.some((e) => e.type !== 'reveal' && Object.entries(e).some(([k, v]) => k !== 'type' && named(v))))
      problems.push(`${rec.scatters} scatters should start "${wantMode}" but no event names it`);
  }

  // ---- what the player saw (one board only: bonus rounds show their total elsewhere)
  if (info.screenWin !== undefined && reveals.length === 1 && !near(info.screenWin, payout)) problems.push(`WIN on screen ${info.screenWin}, server paid ${payout}`);
  if (info.screenWin === undefined && reveals.length === 1 && payout > 0 && rec.screenWin === undefined) {
    // nothing read (autoplay / replay): not a failure, just not compared
  }

  rec.status = problems.length ? 'FAIL' : 'PASS';
  return rec;
}

/** "line:9x3", "scatters>=3", "win", "nowin", "trigger", "anticipation", "cover:3" ... used by SpinUntil. */
export function roundMatches(cond: string, r: RoundRecord): boolean {
  const c = cond.trim();
  const P = (k: string) => c.match(new RegExp(SPIN_UNTIL_PATTERNS[k], 'i'));
  let m: RegExpMatchArray | null;
  if ((m = P('scatters'))) return cmp(r.scatters, m[1], Number(m[2]));
  if (P('win')) return r.payout > 0;
  if (P('nowin')) return r.payout === 0;
  if (P('trigger')) return !!r.trigger;
  if (P('anticipation')) return /[1-9]/.test(r.anticipation);
  if ((m = P('line'))) return r.lines.some((l) => (m![1] === '*' || l.symbol.toLowerCase() === m![1].toLowerCase()) && l.kind === Number(m![2]));
  if ((m = P('multiplier'))) return cmp(r.multiplier, m[2], Number(m[3]));
  throw new Error(`SpinUntil: unknown condition "${cond}" - use scatters>=3, scatters=2, win, nowin, trigger, anticipation, line:9x3, line:*x5, multiplier>=10, cover:3, symbols`);
}

function cmp(a: number, op: string, b: number): boolean {
  return { '=': a === b, '!=': a !== b, '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b }[op] ?? false;
}

/** Every symbol code the game's boards may show: Paytable symbols + scatter + wilds + GameRules OtherSymbols. */
export function expectedSymbols(rules: GameRules): string[] {
  return [...new Set([...rules.paytable.keys(), ...(rules.scatter ? [rules.scatter] : []), ...rules.wilds, ...(rules.otherSymbols ?? [])])];
}

/**
 * Symbol coverage of a case (SpinUntil symbols / Assert symbolsSeen): which expected codes the server's boards
 * showed, which are still missing, and codes the game's rules do not know (possible game bug).
 */
export function symbolCoverage(rules: GameRules, rounds: RoundRecord[]): { expected: string[]; seen: string[]; missing: string[]; unknown: string[] } {
  const expected = expectedSymbols(rules);
  const seen = [...new Set(rounds.flatMap((r) => r.symbols ?? []))];
  return { expected, seen, missing: expected.filter((s) => !seen.includes(s)), unknown: seen.filter((s) => !expected.includes(s)) };
}

/** Symbols of the paytable that have not yet been seen paying `kind` in a row (for cover:N). */
export function missingCoverage(rules: GameRules, rounds: RoundRecord[], kind: number): string[] {
  const seen = new Set(rounds.flatMap((r) => r.lines.filter((l) => l.kind === kind && l.ok).map((l) => l.symbol)));
  return [...rules.paytable.entries()].filter(([, kinds]) => kinds.has(kind)).map(([s]) => s).filter((s) => !seen.has(s));
}
