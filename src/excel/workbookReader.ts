import fs from 'node:fs';
import path from 'node:path';
import { ACTIONS, PLAY_WINDOW_MODES, SCREEN_NAMES, SPIN_UNTIL_PATTERNS } from '../engine/actionNames';
import type { GameRules } from '../core/RoundCheck';
import { readXlsxSync } from './xlsxSync';
import {
  BROWSER_TYPES,
  SHEETS,
  type BrowserRow,
  type BrowserType,
  type GameRow,
  type StepRow,
  type TestCaseRow,
  type Workbook,
} from './schema';

type Raw = Record<string, string>;

/** Header-keyed rows of a sheet. Header names are matched case-insensitively, ignoring spaces. */
function rows(grid: string[][]): { row: number; data: Raw }[] {
  const headers = (grid[0] ?? []).map((h) => (h ?? '').toLowerCase().replace(/\s+/g, ''));
  const out: { row: number; data: Raw }[] = [];
  grid.forEach((cells, i) => {
    if (i === 0) return;
    const data: Raw = {};
    headers.forEach((h, col) => {
      if (h) data[h] = cells?.[col] ?? '';
    });
    if (Object.values(data).some((v) => v !== '')) out.push({ row: i + 1, data });
  });
  return out;
}

const bool = (v: string | undefined, dflt: boolean) => {
  if (v === undefined || v === '') return dflt;
  return /^(1|true|yes|y|on)$/i.test(v);
};
const num = (v: string | undefined, dflt = 0) => (v === undefined || v === '' ? dflt : Number(v));
const list = (v: string | undefined) => (v ?? '').split(/[,;]/).map((s) => s.trim()).filter(Boolean);

export class WorkbookError extends Error {
  constructor(readonly problems: string[]) {
    super(`Workbook has ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
  }
}

/**
 * Reads and validates the controller workbook. Throws WorkbookError listing every
 * problem with its sheet and row, so a broken sheet fails before any browser opens.
 * Screen sizes are not configured here: steps pick them with HtmlSelect | Screen | Laptop.
 * Older layouts still load: ResolutionConfig sheet, ResolutionIDs and BaseURL columns are ignored.
 */
export function readWorkbook(file: string): Workbook {
  const full = path.resolve(file);
  if (!fs.existsSync(full)) throw new WorkbookError([`Workbook not found: ${full}`]);
  const wb = readXlsxSync(full);
  const problems: string[] = [];
  const sheet = (name: string, required: boolean) => {
    const grid = [...wb.entries()].find(([n]) => n.toLowerCase() === name.toLowerCase())?.[1];
    if (!grid && required) problems.push(`Missing sheet "${name}"`);
    return grid ? rows(grid) : [];
  };

  const browsers: BrowserRow[] = sheet(SHEETS.browsers, true).map(({ row, data }) => {
    const b: BrowserRow = {
      browserInstanceId: data.browserinstanceid,
      browserType: (data.browsertype ?? '').toLowerCase() as BrowserType,
      enabled: bool(data.enabled, true),
      headless: bool(data.headless, false),
      maximize: bool(data.maximize, true),
    };
    if (!b.browserInstanceId) problems.push(`${SHEETS.browsers} row ${row}: BrowserInstanceID is empty`);
    if (!BROWSER_TYPES.includes(b.browserType)) problems.push(`${SHEETS.browsers} row ${row}: BrowserType "${data.browsertype}" (use ${BROWSER_TYPES.join(', ')})`);
    return b;
  });
  const dupes = browsers.map((b) => b.browserInstanceId).filter((id, i, all) => id && all.indexOf(id) !== i);
  for (const id of new Set(dupes)) problems.push(`${SHEETS.browsers}: BrowserInstanceID "${id}" is used more than once`);

  const games: GameRow[] = sheet(SHEETS.games, true).map(({ row, data }) => {
    const g: GameRow = {
      gameId: data.gameid,
      gameName: data.gamename,
      slug: data.slug,
      startBalance: num(data.startbalance, 1000),
      launchMode: /direct/i.test(data.launchmode ?? '') ? 'DirectLink' : 'GamesList',
      enabled: bool(data.enabled, true),
    };
    if (!g.gameId || !g.gameName || !g.slug) problems.push(`${SHEETS.games} row ${row}: GameID, GameName and Slug are required`);
    else if (!/^[a-z0-9-]+$/.test(g.slug))
      problems.push(`${SHEETS.games} row ${row}: Slug "${g.slug}" should look like "${g.gameName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}" (lowercase, hyphens; it is the last part of the game's studio URL)`);
    return g;
  });

  const steps: StepRow[] = sheet(SHEETS.steps, true).map(({ row, data }) => {
    const s: StepRow = {
      row,
      testCaseId: data.testcaseid,
      stepId: num(data.stepid),
      action: data.action,
      target: data.target ?? '',
      x: data.x ?? '',
      y: data.y ?? '',
      key: data.key ?? '',
      text: data.text ?? '',
      deltaX: num(data.deltax),
      deltaY: num(data.deltay),
      durationMs: num(data.durationms),
      assert: data.assert ?? '',
      value: data.value ?? '',
      screenshot: bool(data.screenshot, true),
      screenshotName: data.screenshotname ?? '',
      description: data.description ?? '',
      enabled: bool(data.enabled, true),
      onFail: /^continue$/i.test(data.onfail ?? '') ? 'Continue' : 'Stop',
      rule: data.rule ?? '',
    };
    const where = `${SHEETS.steps} row ${row}`;
    if (!s.testCaseId) problems.push(`${where}: TestCaseID is empty`);
    if (!s.action) problems.push(`${where}: Action is empty`);
    else if (!ACTIONS.some((a) => a.toLowerCase() === s.action.toLowerCase())) problems.push(`${where}: unknown Action "${s.action}" (use ${ACTIONS.join(', ')})`);
    if (Number.isNaN(s.stepId)) problems.push(`${where}: StepID must be a number`);
    if (/^html(click|select|fill)$/i.test(s.action ?? '') && !s.target) problems.push(`${where}: ${s.action} needs a Target (the element's visible name, e.g. Screen)`);
    if (/^html(select|fill)$/i.test(s.action ?? '') && !s.text) problems.push(`${where}: ${s.action} needs a Text (the option to pick / text to type)`);
    if (/^htmlselect$/i.test(s.action ?? '') && /^screen$/i.test(s.target.trim()) && !SCREEN_NAMES.some((n) => s.text.trim().toLowerCase().startsWith(n.toLowerCase())))
      problems.push(`${where}: Screen "${s.text}" is not supported - use ${SCREEN_NAMES.join(', ')} (landscape only for now)`);
    const isMode = (v: string) => PLAY_WINDOW_MODES.some((m) => m.toLowerCase() === v.replace(/[\s_-]/g, '').toLowerCase());
    if (/^playwindow$/i.test(s.action ?? '') && !isMode(s.target || s.text))
      problems.push(`${where}: PlayWindow needs a Target of ${PLAY_WINDOW_MODES.join(', ')} (got "${s.target || s.text}")`);
    if (/^spinmany$/i.test(s.action ?? '') && !(Number(s.text) >= 1)) problems.push(`${where}: SpinMany needs Text = how many spins (e.g. 50)`);
    if (/^spinuntil$/i.test(s.action ?? '') && s.target && !Object.values(SPIN_UNTIL_PATTERNS).some((p) => new RegExp(p, 'i').test(s.target.trim())))
      problems.push(`${where}: SpinUntil condition "${s.target}" is not known (use scatters>=3, scatters=2, win, nowin, trigger, anticipation, line:9x3, line:*x5, multiplier>=10, cover:3, symbols)`);
    if (/^spinuntil$/i.test(s.action ?? '') && !s.target) problems.push(`${where}: SpinUntil needs a Target condition (scatters>=3, scatters=2, win, nowin, trigger, line:9x3, cover:3 ...)`);
    if (/^spinuntil$/i.test(s.action ?? '') && s.text && !(Number(s.text) >= 1)) problems.push(`${where}: SpinUntil Text = most spins to try (a number, default 200)`);
    if (/^replay$/i.test(s.action ?? '') && (!s.target || !/^\d+\s*(@\s*[\d.]+)?$/.test(s.text.trim())))
      problems.push(`${where}: Replay needs Target = game mode (base, draw ...) and Text = event ID, optionally @amount (42 or 42@0.10)`);
    if (/^playwindow$/i.test(s.assert) && !s.value.split(/[+,]/).every((v) => v.trim() && isMode(v.trim())))
      problems.push(`${where}: Assert playWindow needs a Value of ${PLAY_WINDOW_MODES.join(', ')} (several with "+"), got "${s.value}"`);
    return s;
  });

  const caseIds = [...new Set(steps.map((s) => s.testCaseId).filter(Boolean))];
  const defaultGame = games.find((g) => g.enabled)?.gameId ?? '';
  const caseRows = sheet(SHEETS.testCases, false);
  const testCases: TestCaseRow[] = caseRows.length
    ? caseRows.map(({ row, data }) => {
        const t: TestCaseRow = {
          testCaseId: data.testcaseid,
          title: data.title ?? '',
          gameId: data.gameid || defaultGame,
          enabled: bool(data.enabled, true),
          tags: list(data.tags),
          estimatedMin: num(data.estimatedmin, 0),
          notes: data.notes ?? '',
        };
        if (!games.some((g) => g.gameId === t.gameId))
          problems.push(`${SHEETS.testCases} row ${row}: unknown GameID "${t.gameId}" (${SHEETS.games} sheet has: ${games.map((g) => g.gameId).join(', ') || 'none'})`);
        if (!caseIds.includes(t.testCaseId)) problems.push(`${SHEETS.testCases} row ${row}: no steps in ${SHEETS.steps} for "${t.testCaseId}"`);
        return t;
      })
    : caseIds.map((id) => ({ testCaseId: id, title: '', gameId: defaultGame, enabled: true, tags: [], estimatedMin: 0, notes: '' }));

  for (const id of caseIds) if (!testCases.some((t) => t.testCaseId === id)) problems.push(`${SHEETS.steps}: TestCaseID "${id}" is not listed in ${SHEETS.testCases}`);
  if (!browsers.some((b) => b.enabled)) problems.push(`${SHEETS.browsers}: no enabled browser`);

  const rules = readRules(sheet(SHEETS.paytable, false), sheet(SHEETS.gameRules, false), games, problems);
  // without win rules, rounds are still checked (lines add up, payout, WIN on screen); only cover:N needs a paytable
  for (const s of steps) if (/^spinuntil$/i.test(s.action ?? '') && /^cover:/i.test(s.target.trim())) {
    const tc = testCases.find((t) => t.testCaseId === s.testCaseId);
    if (tc && !rules.get(tc.gameId)?.paytable.size) problems.push(`${SHEETS.steps} row ${s.row}: SpinUntil ${s.target} needs the paytable of ${tc.gameId} (add its rows to the ${SHEETS.paytable} sheet)`);
  }

  if (problems.length) throw new WorkbookError(problems);
  return { path: full, browsers, games, testCases, steps, rules };
}

/** Rule names allowed in the GameRules sheet (Rule column). */
export const GAME_RULES = [
  ['Grid', '5x4', 'Reels x rows of every board'],
  ['Scatter', 'SC', 'Scatter symbol code (as the server sends it)'],
  ['Wilds', '', 'Wild symbol codes, comma separated (empty = no wild)'],
  ['ScatterSubstitutesIn', 'freegame', 'Game types where the scatter also counts as any paying symbol (empty = never)'],
  ['TriggerScatters', '3', 'Scatters on one base board that start the feature (fewer must never start it)'],
  ['TriggerEvents', 'freeSpinTrigger', 'Server event type(s) that mean the feature started'],
  ['TriggerModes', '3=draw, 4=loaded_draw, 5=most_wanted', 'Scatters = feature variant the trigger event must name'],
  ['AnticipationAfter', '2', 'Reels after the one where this many scatters landed must anticipate'],
  ['MaxWinX', '20000', 'A round never pays more than this x bet'],
  ['LeftToRight', '1', '1 = line wins start on reel 1 and run left to right without gaps'],
  ['ContinueKey', 'Space', 'Key that plays a feature on while it waits for the player and shows no button GameTest can find (Last Man Standing: Space = FIRE in the draw)'],
  ['OtherSymbols', '', 'Symbol codes the board may show that are not in the Paytable and are not scatter / wild (blank, multiplier ...), comma separated; used by SpinUntil symbols / Assert symbolsSeen'],
] as const;

function readRules(pay: { row: number; data: Raw }[], gr: { row: number; data: Raw }[], games: GameRow[], problems: string[]): Map<string, GameRules> {
  const out = new Map<string, GameRules>();
  const known = new Set(games.map((g) => g.gameId));
  const get = (id: string) => {
    if (!out.has(id))
      out.set(id, { gameId: id, paytable: new Map(), names: new Map(), wilds: [], scatterSubstitutesIn: [], triggerEvents: [], triggerModes: new Map(), leftToRight: true });
    return out.get(id)!;
  };
  for (const { row, data } of pay) {
    const id = data.gameid;
    const where = `${SHEETS.paytable} row ${row}`;
    if (!id || !data.symbol) {
      problems.push(`${where}: GameID and Symbol are required`);
      continue;
    }
    if (!known.has(id)) problems.push(`${where}: unknown GameID "${id}"`);
    const r = get(id);
    const kinds = new Map<number, number>();
    for (const [h, v] of Object.entries(data)) {
      if (!/^\d+$/.test(h) || v === '') continue;
      const n = Number(String(v).replace(/x$/i, '').replace(/,/g, ''));
      if (Number.isNaN(n)) problems.push(`${where}: "${v}" under ${h} is not a number`);
      else kinds.set(Number(h), n);
    }
    r.paytable.set(String(data.symbol).trim(), kinds);
    if (data.name) r.names.set(String(data.symbol).trim(), data.name);
  }
  for (const { row, data } of gr) {
    const id = data.gameid;
    const rule = (data.rule ?? '').trim().toLowerCase();
    const v = String(data.value ?? '').trim();
    const where = `${SHEETS.gameRules} row ${row}`;
    if (!id || !rule) {
      problems.push(`${where}: GameID and Rule are required`);
      continue;
    }
    if (!known.has(id)) problems.push(`${where}: unknown GameID "${id}"`);
    const r = get(id);
    const n = Number(v);
    switch (rule) {
      case 'grid': {
        const m = v.match(/^(\d+)\s*[x×*]\s*(\d+)$/i);
        if (m) r.grid = { reels: Number(m[1]), rows: Number(m[2]) };
        else problems.push(`${where}: Grid "${v}" should look like 5x4 (reels x rows)`);
        break;
      }
      case 'scatter':
        r.scatter = v || undefined;
        break;
      case 'wilds':
        r.wilds = list(v);
        break;
      case 'scattersubstitutesin':
        r.scatterSubstitutesIn = list(v);
        break;
      case 'triggerevents':
        r.triggerEvents = list(v);
        break;
      case 'triggermodes':
        for (const part of list(v)) {
          const m = part.match(/^(\d+)\s*[=:]\s*(.+)$/);
          if (m) r.triggerModes.set(Number(m[1]), m[2].trim());
          else problems.push(`${where}: TriggerModes part "${part}" should look like 3=draw`);
        }
        break;
      case 'triggerscatters':
      case 'anticipationafter':
      case 'maxwinx':
        if (v === '') break;
        if (Number.isNaN(n)) problems.push(`${where}: ${data.rule} "${v}" is not a number`);
        else if (rule === 'triggerscatters') r.triggerScatters = n;
        else if (rule === 'anticipationafter') r.anticipationAfter = n;
        else r.maxWinX = n;
        break;
      case 'othersymbols':
        r.otherSymbols = list(v);
        break;
      case 'continuekey':
        r.continueKey = v || undefined;
        break;
      case 'lefttoright':
        r.leftToRight = bool(v, true);
        break;
      default:
        problems.push(`${where}: unknown Rule "${data.rule}" (use ${GAME_RULES.map((g) => g[0]).join(', ')})`);
    }
  }
  for (const r of out.values()) if (!r.paytable.size) problems.push(`${SHEETS.gameRules}: ${r.gameId} has rules but no rows in the ${SHEETS.paytable} sheet`);
  return out;
}
