/* Runs any controller workbook (e.g. a file made by MCPTestConvertor) without touching GameAutomation.xlsx.
 *
 *   npm run suite -- "C:\...\Sol Reactor control panel-2026-11-30-10-00-00.xlsx"
 *   npm run suite -- "<file>.xlsx" --headed                    watch it
 *   npm run suite -- "<file>.xlsx" --cases T2808,T4391         only these cases
 *   npm run suite -- "<file>.xlsx" --browsers EDGE_01          only these BrowserConfig rows
 *   npm run suite -- "<file>.xlsx" --tags smoke                only cases with this tag
 *   npm run suite -- "<file>.xlsx" --list                      show what would run
 *   npm run suite -- "<file>.xlsx" --parallel                  all enabled browsers at the same time (one window each)
 *   npm run suite -- "<file>.xlsx" --no-parallel               one browser after another
 *   (default for both: Settings sheet ParallelBrowsers = 1 / 0)
 *
 * Results go to results\<date-time>_<file name>\ (Results.xlsx, screenshots, HTML report). */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const args = process.argv.slice(2);
const value = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = args.find((a, i) => !a.startsWith('--') && !(i > 0 && /^--(cases|browsers|tags|repeat)$/.test(args[i - 1])));
if (!file) {
  console.error('Give the workbook to run, e.g.  npm run suite -- "C:\\path\\My scope.xlsx" --headed');
  process.exit(1);
}
const workbook = path.resolve(file);
if (!fs.existsSync(workbook)) {
  console.error(`Workbook not found: ${workbook}`);
  process.exit(1);
}

const d = new Date();
const p = (n) => String(n).padStart(2, '0');
const name = path.basename(workbook, path.extname(workbook)).replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(0, 60);
const env = {
  ...process.env,
  WORKBOOK: workbook,
  RUN_ID: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}_${name}`,
};
if (value('cases')) env.CASES = value('cases');
if (value('browsers')) env.BROWSER_IDS = value('browsers');
if (value('tags')) env.TAGS = value('tags');

// Playwright's own CLI, run by this same node.exe (works in the tester package, which has no npx)
const pw = [require.resolve('@playwright/test/cli'), 'test'];
if (args.includes('--headed')) pw.push('--headed');
// --repeat 3: run every selected case 3 times (random pattern checks: different rounds each time)
if (value('repeat')) pw.push(`--repeat-each=${Number(value('repeat'))}`);
if (args.includes('--list')) pw.push('--list', '--reporter=list');

console.log(`Workbook: ${workbook}`);
const cwd = path.join(__dirname, '..');

/** Settings ParallelBrowsers and the enabled BrowserConfig rows (after --browsers). */
async function browserPlan() {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(workbook);
  const text = (v) => (v === null || v === undefined ? '' : typeof v === 'object' && v.richText ? v.richText.map((t) => t.text).join('') : String(typeof v === 'object' && 'result' in v ? v.result : v)).trim();
  let parallel = false;
  wb.getWorksheet('Settings')?.eachRow((r, n) => {
    if (n > 1 && /^parallelbrowsers$/i.test(text(r.getCell(1).value))) parallel = /^(1|true|yes|on)$/i.test(text(r.getCell(2).value));
  });
  const ws = wb.getWorksheet('BrowserConfig');
  const head = {};
  ws?.getRow(1).eachCell((c, i) => (head[text(c.value).toLowerCase()] = i));
  const only = (env.BROWSER_IDS ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  // BROWSER_TYPES (per-game run.yaml): rows of these types run even when Enabled = 0
  const types = (env.BROWSER_TYPES ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const ids = [];
  ws?.eachRow((r, n) => {
    const id = text(r.getCell(head.browserinstanceid ?? 1).value);
    const on = types.length ? types.includes(text(r.getCell(head.browsertype ?? 2).value).toLowerCase()) : /^(1|true|yes)$/i.test(text(r.getCell(head.enabled ?? 3).value));
    if (n > 1 && id && on && (!only.length || only.includes(id.toUpperCase()))) ids.push(id);
  });
  if (/^(0|1|true|false)$/i.test(env.PARALLEL_BROWSERS ?? '')) parallel = /^(1|true)$/i.test(env.PARALLEL_BROWSERS); // per-game run.yaml
  if (args.includes('--parallel')) parallel = true;
  if (args.includes('--no-parallel')) parallel = false;
  return { parallel, ids };
}

(async () => {
  const { parallel, ids } = args.includes('--list') ? { parallel: false, ids: [] } : await browserPlan();
  if (!parallel || ids.length < 2) {
    const r = spawnSync(process.execPath, pw, { stdio: 'inherit', env, cwd });
    process.exit(r.status ?? 1);
  }
  // one Playwright run per browser, all at the same time, same run folder (Results.xlsx holds every browser)
  console.log(`Parallel browsers: ${ids.join(', ')} - one window each, at the same time (Settings ParallelBrowsers / --parallel)`);
  console.log('Cases with balance checks are SKIPPED in a parallel run (they share one demo wallet) - run them with --no-parallel');
  const { spawn } = require('node:child_process');
  const codes = await Promise.all(
    ids.map(
      (id) =>
        new Promise((resolve) => {
          const child = spawn(process.execPath, pw, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, BROWSER_IDS: id, SUITE_PART: id, PARALLEL_RUN: '1' }, cwd });
          const tag = (chunk) => chunk.toString().split(/\r?\n/).filter((l) => l.trim()).map((l) => `[${id}] ${l}`).join('\n');
          child.stdout.on('data', (d) => console.log(tag(d)));
          child.stderr.on('data', (d) => console.error(tag(d)));
          child.on('close', (code) => resolve(code ?? 1));
        }),
    ),
  );
  // every test saves its results as it ends, so the browser run that finishes last writes Results.xlsx with all browsers
  const out = path.join(env.GAMETEST_ROOT || '', 'results', env.RUN_ID);
  console.log(`Results.xlsx (all browsers): ${path.join(out, 'Results.xlsx')}`);
  console.log(`HTML reports: ${path.join(out, 'html-report-<browser>')}`);
  process.exit(codes.some((c) => c !== 0) ? 1 : 0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
