/* Writes vocab.json: everything a tool needs to know to write valid MainSheet rows
 * (actions, targets, checks and their values, screens, play window modes, columns, rules, example rows).
 * Used by the separate MCPTestConvertor project. Generated - never edit vocab.json by hand.
 *
 * Sources (single source of truth):
 *  - src/engine/actionNames.ts     ACTIONS, SCREENS, PLAY_WINDOW_MODES (loaded directly)
 *  - scripts/workbook-tools.cjs    descriptions / examples shown on the Help sheet
 *  - src/engine/assertions.ts, actionDispatcher.ts   cross-checked: a check, button or popup added there
 *                                                    but not described here makes this script fail
 *  - test-data/GameAutomation.xlsx TestCases + MainSheet rows as examples
 *
 * Run: npm run vocab:export              (also runs inside workbook:enhance and before test runs)
 *      node scripts/export-vocab.cjs --soft   (warn instead of failing; used before test runs) */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ExcelJS = require('exceljs');
const tools = require('./workbook-tools.cjs');

/** Bump the major number when vocab.json's *shape* changes (consumers warn on a major change). */
const SCHEMA_VERSION = '1.1';

const root = path.join(__dirname, '..');
const soft = process.argv.includes('--soft');
const src = (f) => fs.readFileSync(path.join(root, f), 'utf8');

/** How each check's Value is written. */
const VALUE_KIND = {
  BALANCE: 'number',
  BET: 'number',
  WIN: 'number',
  'TOTAL WIN': 'number',
  'ENHANCED PLAY': 'number',
  text: 'regex',
  notext: 'regex',
  state: 'enum',
  turbo: 'enum',
  popup: 'enum',
  autoplayCounter: 'number|none',
  played: 'number',
  serverBalance: 'empty',
  balanceDelta: 'empty',
  screen: 'enum|size',
  playWindow: 'enum+',
  html: 'enum|regex',
  winRules: 'enum',
  roundWin: 'number',
  symbolsSeen: 'empty',
};

/** Declarative versions of the rules in src/excel/workbookReader.ts and src/engine/actionDispatcher.ts. */
const RULES = [
  { id: 'caseId', message: 'TestCaseID is required' },
  { id: 'stepId', message: 'StepID must be a number' },
  { id: 'action', message: 'Action must be one of actions[].name' },
  { id: 'firstOpenGame', message: 'Step 1 of a case is OpenGame (game actions and checks need an open game)' },
  { action: ['HtmlClick', 'HtmlSelect', 'HtmlFill'], require: ['Target'], message: 'needs a Target (the element\'s visible name)' },
  { action: ['HtmlSelect', 'HtmlFill'], require: ['Text'], message: 'needs a Text (option to pick / text to type)' },
  { action: ['HtmlSelect'], when: { Target: 'Screen' }, textIn: 'screens', message: 'Screen Text must be one of screens' },
  { action: ['PlayWindow'], targetIn: 'playWindowModes', message: 'Target must be one of playWindowModes' },
  { action: ['MouseClick', 'DoubleClick', 'Hover', 'MouseDown', 'Drag', 'Scroll'], requireOneOf: [['Target'], ['X', 'Y']], message: 'needs a Target or X and Y' },
  { action: ['Drag'], requireOneOf: [['DeltaX'], ['DeltaY']], message: 'needs DeltaX and/or DeltaY' },
  { action: ['KeyPress'], require: ['Key'], message: 'needs a Key (e.g. Space)' },
  { action: ['TypeText'], require: ['Text'], message: 'needs a Text' },
  { action: ['SelectBet', 'SetTurbo', 'StartAutoplay'], require: ['Text'], message: 'needs a Text (amount / level / count)' },
  { action: ['Assert'], require: ['Assert'], message: 'Assert row needs an Assert (check)' },
  { assert: ['state'], targetIn: 'gameButtons', message: 'Assert state needs Target = one of gameButtons' },
  { assert: ['html'], require: ['Target'], message: 'Assert html needs a Target (HTML element)' },
  { assert: ['playWindow'], valueIn: 'playWindowModes', multi: '+', message: 'Value must be playWindowModes (several with "+")' },
  { assert: ['balanceDelta'], after: ['Spin', 'SpinMany', 'SpinUntil', 'BuyBonus'], message: 'balanceDelta needs a Spin / SpinMany / SpinUntil / BuyBonus step before it' },
  { action: ['SpinMany'], require: ['Text'], textPattern: '^\\s*[1-9]\\d*\\s*$', message: 'needs Text = number of spins (e.g. 50)' },
  { action: ['SpinUntil'], require: ['Target'], targetPattern: 'SPIN_UNTIL', message: 'needs Target = a spinUntil condition (scatters=2, win, line:9x3 ...); Text = max spins (optional)' },
  { action: ['Replay'], require: ['Target', 'Text'], textPattern: '^\\s*\\d+\\s*(@\\s*[\\d.]+)?\\s*$', message: 'needs Target = game mode (base, draw ...) and Text = a stored event ID or event@amount (42, 42@0.10) - not a condition like scatters=4' },
  { action: ['SpinUntil'], when: { Target: 'cover:' }, gameHasRules: true, message: 'cover:N needs the game\'s rows in the Paytable sheet (see winRules[])' },
  { action: ['SpinUntil'], when: { Target: 'symbols' }, gameHasRules: true, message: 'SpinUntil symbols needs the game\'s Paytable + GameRules sheets (see winRules[]) - add them for a new game first' },
  { assert: ['symbolsSeen'], gameHasRules: true, message: 'symbolsSeen needs the game\'s Paytable + GameRules sheets (see winRules[]) - add them for a new game first' },
  { assert: ['winRules'], message: 'winRules checks the rounds played in the same step (Spin, SpinMany, SpinUntil, BuyBonus, Replay); full checks need the game in winRules[] (Paytable + GameRules sheets)' },
];

function fail(problems) {
  const msg = `vocab:export found differences between the engine code and scripts/workbook-tools.cjs:\n- ${problems.join('\n- ')}\nDescribe them in workbook-tools.cjs (ACTIONS / TARGETS / ASSERTS), then run npm run vocab:export again.`;
  if (soft) {
    console.warn(`WARNING ${msg}`);
    return;
  }
  console.error(msg);
  process.exit(1);
}

const cellText = (c) => {
  let v = c && c.value;
  if (v && typeof v === 'object') v = v.richText ? v.richText.map((t) => t.text).join('') : v.result ?? v.text ?? '';
  return v === null || v === undefined ? '' : String(v);
};

async function examples() {
  const file = path.join(root, 'test-data', 'GameAutomation.xlsx');
  if (!fs.existsSync(file)) return { columns: [], cases: [] };
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const read = (name) => {
    const ws = wb.getWorksheet(name);
    if (!ws) return { header: [], rows: [] };
    const header = ws.getRow(1).values.slice(1).map((v) => cellText({ value: v }).trim());
    const rows = [];
    ws.eachRow((r, i) => {
      if (i === 1) return;
      const o = {};
      header.forEach((h, n) => (o[h] = cellText(r.getCell(n + 1)).trim()));
      if (Object.values(o).some(Boolean)) rows.push(o);
    });
    return { header, rows };
  };
  const tc = read('TestCases');
  const ms = read('MainSheet');
  const cases = tc.rows.map((t) => ({
    testCaseId: t.TestCaseID,
    title: t.Title,
    gameId: t.GameID,
    tags: t.Tags,
    steps: ms.rows.filter((s) => s.TestCaseID === t.TestCaseID),
  }));
  // win-tracking rules per game: which games can use SpinMany / SpinUntil / winRules
  const pay = read('Paytable').rows;
  const gr = read('GameRules').rows;
  const winRules = [...new Set(pay.map((r) => r.GameID).filter(Boolean))].map((id) => ({
    gameId: id,
    paytable: pay.filter((r) => r.GameID === id).map(({ GameID, ...rest }) => rest),
    rules: Object.fromEntries(gr.filter((r) => r.GameID === id).map((r) => [r.Rule, r.Value])),
  }));
  return { columns: ms.header, testCaseColumns: tc.header, games: read('Games').rows, winRules, cases };
}

(async () => {
  const names = require(path.join(root, 'src', 'engine', 'actionNames.ts'));
  const problems = [];

  // actions: engine list vs described list
  const described = new Map(tools.ACTIONS.map((a) => [a[0], a]));
  for (const a of names.ACTIONS) if (!described.has(a)) problems.push(`Action "${a}" (actionNames.ts) has no description`);
  for (const a of described.keys()) if (!names.ACTIONS.includes(a)) problems.push(`Action "${a}" is described but not in actionNames.ts`);

  // game buttons (BUTTON_KEYS) in the dispatcher / assertions
  const keysIn = (file) => {
    const m = src(file).match(/BUTTON_KEYS[^=]*=\s*\[([^\]]*)\]/);
    return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
  };
  const buttons = keysIn('src/engine/assertions.ts');
  const targetNames = tools.TARGETS.map((t) => t[0]);
  for (const b of buttons) if (!targetNames.includes(b)) problems.push(`Game button "${b}" (assertions.ts BUTTON_KEYS) has no description in TARGETS`);

  // checks: case '...' in the check() switch + the regex-based ones
  const asrc = src('src/engine/assertions.ts');
  const body = asrc.slice(asrc.indexOf('async function check('), asrc.indexOf('export async function runAssert'));
  const mainSwitch = body.slice(body.indexOf('switch (kind.toLowerCase())'));
  const cases = [...mainSwitch.matchAll(/^ {4}case '([a-z]+)'/gm)].map((m) => m[1]);
  const regexChecks = [...body.matchAll(/\/\^\(?([a-z |]+)\)?\$\/i\.test\(kind\)/gi)].flatMap((m) => m[1].split('|'));
  const engineChecks = [...new Set([...cases, ...regexChecks].map((c) => c.toLowerCase()))];
  const describedChecks = tools.ASSERTS.map((a) => a[0]);
  for (const c of engineChecks) if (!describedChecks.some((d) => d.toLowerCase() === c)) problems.push(`Check "${c}" (assertions.ts) has no description in ASSERTS`);
  for (const d of describedChecks) {
    if (!engineChecks.includes(d.toLowerCase())) problems.push(`Check "${d}" is described but not handled in assertions.ts`);
    if (!VALUE_KIND[d]) problems.push(`Check "${d}" has no VALUE_KIND in export-vocab.cjs`);
  }

  // popup names
  const popups = [...asrc.matchAll(/open\.push\('([^']+)'\)/g)].map((m) => m[1]).concat('NONE');

  if (problems.length) fail(problems);

  const split = (s) => s.split(/\s{2,}/).map((v) => v.trim()).filter((v) => v && !v.startsWith('('));
  const enums = {
    gameButtons: buttons,
    screens: names.SCREEN_NAMES,
    playWindowModes: [...names.PLAY_WINDOW_MODES],
    popup: popups,
    state: ['visible', 'hidden', 'normal', 'hover', 'press', 'disabled', 'not:<texture>'],
    turbo: ['1', '2', '3'],
    html: ['visible', 'hidden', 'enabled', 'disabled'],
    keys: tools.KEYS,
    onFail: ['Stop', 'Continue'],
    spinUntil: tools.SPIN_UNTIL.map((c) => c[0]),
    winRules: ['', 'all'],
    gameRules: tools.GAME_RULES.map((r) => r[0]),
  };

  const vocab = {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    generatedBy: 'GameTest scripts/export-vocab.cjs',
    actions: tools.ACTIONS.map(([name, description, needs, example]) => ({ name, description, needs, example })),
    targets: {
      game: tools.TARGETS.map(([name, description]) => ({ name, description })),
      html: tools.HTML_TARGETS.map(([name, description]) => ({ name, description })),
      playWindow: [...names.PLAY_WINDOW_MODES],
      prefixes: ['text:', 'autoplay:', 'bet:', 'game:', 'role:', 'css:', 'id:', 'testid:', 'label:', 'placeholder:'],
    },
    checks: tools.ASSERTS.map(([name, description, examples]) => ({ name, description, valueKind: VALUE_KIND[name], examples: split(examples) })),
    enums,
    screens: names.SCREENS,
    numberCompare: ['=', '!=', '<', '>', '<=', '>='],
    rules: RULES.map((r) => (r.targetPattern === 'SPIN_UNTIL' ? { ...r, targetPattern: Object.values(names.SPIN_UNTIL_PATTERNS).map((p) => `(?:${p})`).join('|') } : r)),
    spinUntilPatterns: names.SPIN_UNTIL_PATTERNS,
    spinUntil: tools.SPIN_UNTIL.map(([name, description]) => ({ name, description })),
    gameRules: tools.GAME_RULES.map(([name, example, description]) => ({ name, example, description })),
    ...(await examples()),
  };
  const { generatedAt, ...stable } = vocab;
  vocab.contentHash = crypto.createHash('sha256').update(JSON.stringify(stable)).digest('hex').slice(0, 16);

  const out = path.join(root, 'vocab.json');
  fs.writeFileSync(out, JSON.stringify(vocab, null, 2) + '\n');
  console.log(`vocab.json written (${vocab.actions.length} actions, ${vocab.checks.length} checks, ${vocab.cases.length} example cases) -> ${out}`);
})().catch((e) => {
  if (soft) console.warn(`WARNING vocab:export failed: ${e.message}`);
  else {
    console.error(e);
    process.exit(1);
  }
});
