/* Runs any controller workbook (e.g. a file made by MCPTestConvertor) without touching GameAutomation.xlsx.
 *
 *   npm run suite -- "C:\...\Sol Reactor control panel-2026-11-30-10-00-00.xlsx"
 *   npm run suite -- "<file>.xlsx" --headed                    watch it
 *   npm run suite -- "<file>.xlsx" --cases T2808,T4391         only these cases
 *   npm run suite -- "<file>.xlsx" --browsers EDGE_01          only these BrowserConfig rows
 *   npm run suite -- "<file>.xlsx" --tags smoke                only cases with this tag
 *   npm run suite -- "<file>.xlsx" --list                      show what would run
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

const pw = ['playwright', 'test'];
if (args.includes('--headed')) pw.push('--headed');
// --repeat 3: run every selected case 3 times (random pattern checks: different rounds each time)
if (value('repeat')) pw.push(`--repeat-each=${Number(value('repeat'))}`);
if (args.includes('--list')) pw.push('--list', '--reporter=list');

console.log(`Workbook: ${workbook}`);
const r = spawnSync('npx', pw, { stdio: 'inherit', env, shell: true, cwd: path.join(__dirname, '..') });
process.exit(r.status ?? 1);
