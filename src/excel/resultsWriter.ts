import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import type { StepResult } from '../engine/evidence';

const HEADER_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF245A81' } };
const STATUS_FILL: Record<string, string> = { PASS: 'FFD9F2D9', FAIL: 'FFF8D7D7', SKIPPED: 'FFEDEDED', RETEST: 'FFFFE699' };

function styleHeader(ws: ExcelJS.Worksheet) {
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = HEADER_FILL;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

/** Merges every test's step JSON into <runDir>/Results.xlsx (sheets: Summary, Steps). Returns the file path. */
export async function writeResults(runDir: string): Promise<string | undefined> {
  const jsonDir = path.join(runDir, 'json');
  if (!fs.existsSync(jsonDir)) return undefined;

  // keep only the last retry of each browser x test case
  const byKey = new Map<string, { retry: number; steps: StepResult[] }>();
  for (const f of fs.readdirSync(jsonDir).filter((x) => x.endsWith('.json'))) {
    const [label, testCase, retry] = f.replace(/\.json$/, '').split('__');
    const key = `${label}__${testCase}`;
    const r = Number(retry);
    if (!byKey.has(key) || byKey.get(key)!.retry < r) byKey.set(key, { retry: r, steps: JSON.parse(fs.readFileSync(path.join(jsonDir, f), 'utf8')) });
  }
  const steps = [...byKey.values()].flatMap((v) => v.steps);
  if (!steps.length) return undefined;

  const wb = new ExcelJS.Workbook();
  const summary = wb.addWorksheet('Summary');
  summary.columns = [
    { header: 'BrowserInstanceID', key: 'browser', width: 18 },
    { header: 'BrowserType', key: 'type', width: 12 },
    { header: 'Screens', key: 'screens', width: 30 },
    { header: 'PlayWindow', key: 'playWindows', width: 24 },
    { header: 'Viewport', key: 'viewport', width: 18 },
    { header: 'TestCaseID', key: 'tc', width: 12 },
    { header: 'Title', key: 'title', width: 36 },
    { header: 'Status', key: 'status', width: 10 },
    { header: 'Passed', key: 'pass', width: 8 },
    { header: 'Failed', key: 'fail', width: 8 },
    { header: 'Skipped', key: 'skip', width: 8 },
    { header: 'DurationSec', key: 'dur', width: 12 },
    { header: 'Rounds', key: 'rounds', width: 22 },
    { header: 'FirstError', key: 'err', width: 70 },
  ];
  styleHeader(summary);
  for (const { steps: s } of byKey.values()) {
    if (!s.length) continue;
    const fail = s.filter((x) => x.status === 'FAIL');
    const retest = s.filter((x) => x.status === 'RETEST');
    const caseStatus = fail.length ? 'FAIL' : retest.length ? 'RETEST' : s.every((x) => x.status === 'SKIPPED') ? 'SKIPPED' : 'PASS';
    const row = summary.addRow({
      browser: s[0].browserInstanceId,
      type: s[0].browserType,
      screens: [...new Set(s.map((x) => x.screen))].join(', '),
      playWindows: [...new Set(s.map((x) => x.playWindow).filter((v) => v && v !== '-'))].join(', '),
      viewport: [...new Set(s.map((x) => x.viewport).filter(Boolean))].join(', '),
      tc: s[0].testCaseId,
      title: s[0].title,
      status: caseStatus,
      pass: s.filter((x) => x.status === 'PASS').length,
      fail: fail.length,
      skip: s.filter((x) => x.status === 'SKIPPED').length,
      dur: Math.round(s.reduce((a, x) => a + x.durationMs, 0) / 100) / 10,
      rounds: (() => {
        const rs = s.flatMap((x) => x.rounds ?? []);
        if (!rs.length) return '';
        const bad = rs.filter((r) => r.status === 'FAIL').length;
        return `${rs.length} (${rs.filter((r) => r.payout > 0).length} won${bad ? `, ${bad} FAIL` : ''})`;
      })(),
      err: fail[0] ? `Step ${fail[0].stepId}: ${fail[0].error}` : retest[0] ? `Step ${retest[0].stepId}: ${retest[0].error}` : s.every((x) => x.status === 'SKIPPED') ? s[0].error : '',
    });
    row.getCell('status').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STATUS_FILL[caseStatus] } };
  }
  summary.autoFilter = { from: 'A1', to: 'N1' };

  const ws = wb.addWorksheet('Steps');
  ws.columns = [
    { header: 'RunID', key: 'runId', width: 20 },
    { header: 'BrowserInstanceID', key: 'browserInstanceId', width: 18 },
    { header: 'Screen', key: 'screen', width: 22 },
    { header: 'PlayWindow', key: 'playWindow', width: 20 },
    { header: 'TestCaseID', key: 'testCaseId', width: 12 },
    { header: 'StepID', key: 'stepId', width: 8 },
    { header: 'ExcelRow', key: 'excelRow', width: 9 },
    { header: 'Action', key: 'action', width: 14 },
    { header: 'Target', key: 'target', width: 16 },
    { header: 'Assert', key: 'assert', width: 14 },
    { header: 'Expected', key: 'expected', width: 18 },
    { header: 'Actual', key: 'actual', width: 50 },
    { header: 'Status', key: 'status', width: 10 },
    { header: 'Error', key: 'error', width: 60 },
    { header: 'DurationMs', key: 'durationMs', width: 11 },
    { header: 'Screenshot', key: 'screenshot', width: 60 },
    { header: 'Description', key: 'description', width: 40 },
    { header: 'ExecutedAt', key: 'executedAt', width: 24 },
  ];
  styleHeader(ws);
  for (const s of steps) {
    const row = ws.addRow({ ...s, screenshot: s.screenshot ? path.relative(runDir, s.screenshot) : '' });
    row.getCell('status').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STATUS_FILL[s.status] } };
    if (s.screenshot) row.getCell('screenshot').value = { text: path.relative(runDir, s.screenshot), hyperlink: path.relative(runDir, s.screenshot) };
  }
  ws.autoFilter = { from: 'A1', to: 'R1' };

  writeRounds(wb, runDir, [...byKey.values()].map((v) => v.steps), jsonDir);

  const out = path.join(runDir, 'Results.xlsx');
  await wb.xlsx.writeFile(out);
  return out;
}

interface SavedRules {
  gameId: string;
  paytable: Record<string, Record<string, number>>;
  names: Record<string, string>;
}

/** Rounds sheet (every game round and its check) + Coverage sheet (every paytable line: seen? paid right?). */
function writeRounds(wb: ExcelJS.Workbook, runDir: string, tests: StepResult[][], jsonDir: string) {
  const all = tests.flatMap((steps) => steps.flatMap((st) => (st.rounds ?? []).map((r) => ({ st, r }))));
  const rulesFiles = fs.readdirSync(jsonDir).filter((f) => f.endsWith('.rules'));
  if (!all.length && !rulesFiles.length) return;

  const ws = wb.addWorksheet('Rounds');
  ws.columns = [
    { header: 'BrowserInstanceID', key: 'browser', width: 16 },
    { header: 'TestCaseID', key: 'tc', width: 12 },
    { header: 'GameID', key: 'game', width: 18 },
    { header: 'StepID', key: 'step', width: 7 },
    { header: 'Round', key: 'n', width: 7 },
    { header: 'BetID', key: 'betId', width: 12 },
    { header: 'Mode', key: 'mode', width: 10 },
    { header: 'Bet', key: 'bet', width: 8 },
    { header: 'Board (reel 1 / reel 2 / ...)', key: 'board', width: 46 },
    { header: 'Symbols', key: 'symbols', width: 30 },
    { header: 'Boards', key: 'boards', width: 7 },
    { header: 'Scatters', key: 'scatters', width: 8 },
    { header: 'Anticipation', key: 'anticipation', width: 12 },
    { header: 'WinLines (kind x symbol, line = pay x bet)', key: 'wins', width: 40 },
    { header: 'ExpectedWin', key: 'expected', width: 11 },
    { header: 'ServerWin', key: 'payout', width: 10 },
    { header: 'ScreenWin', key: 'screen', width: 10 },
    { header: 'xBet', key: 'mult', width: 8 },
    { header: 'Trigger', key: 'trigger', width: 16 },
    { header: 'Events', key: 'events', width: 30 },
    { header: 'Status', key: 'status', width: 8 },
    { header: 'Problems', key: 'problems', width: 70 },
    { header: 'Screenshot', key: 'shot', width: 40 },
  ];
  styleHeader(ws);
  for (const { st, r } of all) {
    const row = ws.addRow({
      browser: st.browserInstanceId,
      tc: st.testCaseId,
      game: st.gameId,
      step: r.stepId,
      n: r.n,
      betId: r.betId,
      mode: r.mode,
      bet: r.bet,
      board: r.board,
      symbols: (r.symbols ?? []).join(' '),
      boards: r.boards,
      scatters: r.scatters,
      anticipation: r.anticipation,
      wins: r.wins,
      expected: Number.isFinite(r.expectedWin) ? r.expectedWin : 'not in paytable',
      payout: r.payout,
      screen: r.screenWin ?? '',
      mult: r.multiplier,
      trigger: r.trigger,
      events: r.events,
      status: r.status,
      problems: r.problems.join('; '),
      shot: '',
    });
    row.getCell('status').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STATUS_FILL[r.status] } };
    if (r.screenshot) row.getCell('shot').value = { text: path.relative(runDir, r.screenshot), hyperlink: path.relative(runDir, r.screenshot) };
  }
  ws.autoFilter = { from: 'A1', to: 'W1' };

  // ---- Coverage: one row per game x symbol x N-in-a-row
  const cov = wb.addWorksheet('Coverage');
  cov.columns = [
    { header: 'GameID', key: 'game', width: 18 },
    { header: 'Symbol', key: 'symbol', width: 8 },
    { header: 'Name', key: 'name', width: 14 },
    { header: 'InARow', key: 'kind', width: 8 },
    { header: 'Paytable (x bet)', key: 'pay', width: 14 },
    { header: 'TimesSeen', key: 'seen', width: 10 },
    { header: 'PaidRight', key: 'ok', width: 10 },
    { header: 'PaidWrong', key: 'bad', width: 10 },
    { header: 'Status', key: 'status', width: 12 },
  ];
  styleHeader(cov);
  const games = new Map<string, SavedRules>();
  for (const f of rulesFiles) {
    const r: SavedRules = JSON.parse(fs.readFileSync(path.join(jsonDir, f), 'utf8'));
    games.set(r.gameId, r);
  }
  const lines = all.flatMap(({ st, r }) => r.lines.map((l) => ({ game: st.gameId, l })));
  const keys = new Map<string, { game: string; symbol: string; kind: number; pay?: number; name?: string }>();
  for (const [game, r] of games)
    for (const [symbol, kinds] of Object.entries(r.paytable))
      for (const [kind, pay] of Object.entries(kinds)) keys.set(`${game}|${symbol}|${kind}`, { game, symbol, kind: Number(kind), pay, name: r.names?.[symbol] });
  for (const { game, l } of lines) if (!keys.has(`${game}|${l.symbol}|${l.kind}`)) keys.set(`${game}|${l.symbol}|${l.kind}`, { game, symbol: l.symbol, kind: l.kind });
  const COV_FILL: Record<string, string> = { VERIFIED: 'FFD9F2D9', WRONG: 'FFF8D7D7', 'NOT SEEN': 'FFEDEDED', 'NOT IN PAYTABLE': 'FFFFF2CC' };
  for (const k of keys.values()) {
    const mine = lines.filter((x) => x.game === k.game && x.l.symbol === k.symbol && x.l.kind === k.kind).map((x) => x.l);
    const ok = mine.filter((l) => l.ok).length;
    const status = k.pay === undefined ? 'NOT IN PAYTABLE' : mine.length - ok ? 'WRONG' : ok ? 'VERIFIED' : 'NOT SEEN';
    const row = cov.addRow({ game: k.game, symbol: k.symbol, name: k.name ?? '', kind: k.kind, pay: k.pay ?? '', seen: mine.length, ok, bad: mine.length - ok, status });
    row.getCell('status').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COV_FILL[status] } };
  }
  cov.autoFilter = { from: 'A1', to: 'I1' };
}
