/* Opens the HTML report of the latest Excel run (results/<run-id>/html-report). */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..', 'results');
const runs = fs.existsSync(root) ? fs.readdirSync(root).filter((d) => fs.existsSync(path.join(root, d, 'html-report'))).sort() : [];
if (!runs.length) {
  console.error('No Excel run with an HTML report yet. Run: npm run excel');
  process.exit(1);
}
const dir = path.join(root, runs.at(-1), 'html-report');
console.log(`Opening ${dir}`);
spawnSync('npx', ['playwright', 'show-report', dir], { stdio: 'inherit', shell: true });
