/* Adds Last Man Standing to a controller workbook: Games row, Paytable rows and GameRules rows
 * (from the game's own INFO screen, Symbols & Payouts table). Existing rows for the game are replaced.
 *
 *   node scripts/add-last-man-standing.cjs [workbook.xlsx]      default: test-data/GameAutomation.xlsx
 *
 * Also a worked example of how to add any game's win rules: copy it, change GAME / PAYTABLE / RULES. */
const path = require('node:path');
const ExcelJS = require('exceljs');
const { enhance, appendRow } = require('./workbook-tools.cjs');

const GAME = { id: 'LAST_MAN_STANDING', name: 'Last Man Standing', slug: 'last-one-standing-beta', balance: 100000, launch: 'DirectLink' };

// Symbol code (as the server sends it), name in the game, pay x bet for 3 / 4 / 5 in a row
const PAYTABLE = [
  ['9', '9', 0.3, 1, 20],
  ['10', '10', 0.3, 1, 20],
  ['J', 'Jack', 0.5, 1.8, 25],
  ['Q', 'Queen', 0.5, 1.8, 25],
  ['K', 'King', 1, 2.5, 30],
  ['A', 'Ace', 1, 2.5, 30],
  ['HS', 'Horseshoe', 1.5, 7, 50],
  ['BT', 'Boots', 1.5, 7, 50],
  ['HT', 'Hat', 2, 10, 80],
  ['WH', 'Whiskey', 2, 10, 80],
  ['RV', 'Revolver', 2.5, 15, 130],
  ['BD', 'Badge', 3, 25, 250],
  ['GD', 'Gold', 8, 60, 500],
];

const RULES = [
  ['Grid', '5x4', '5 columns x 4 rows (20 positions)'],
  ['Scatter', 'SC', 'Scatter symbol'],
  ['Wilds', '', 'No standard wild'],
  ['ScatterSubstitutesIn', 'freegame', 'In free spins the scatter substitutes for all paying symbols; never in the base game'],
  ['TriggerScatters', '3', '3 or more scatters trigger the Shooting Draw; 0-2 never do'],
  ['TriggerEvents', 'freeSpinTrigger', 'Server event that starts the draw (it also reports scatterCount and positions)'],
  ['TriggerModes', '3=draw, 4=loaded_draw, 5=most_wanted', '3 scatters = Draw, 4 = Loaded Draw, 5 = Most Wanted (drawStart.drawBoard)'],
  ['AnticipationAfter', '2', 'After 2 scatters the remaining reels anticipate'],
  ['MaxWinX', '20000', 'Max win 20,000x total bet per round'],
  ['LeftToRight', '1', '20 fixed paylines, wins pay left to right from reel 1'],
  ['ContinueKey', 'Space', 'The Shooting Draw waits for FIRE; Space presses it (found 2026-12-01)'],
];

const norm = (v) => String(v ?? '').trim();
function removeGameRows(ws) {
  const rows = [];
  ws.eachRow((r, n) => n > 1 && norm(r.getCell(1).value) === GAME.id && rows.push(n));
  for (const n of rows.sort((a, b) => b - a)) ws.spliceRows(n, 1);
}

(async () => {
  const file = path.resolve(process.argv[2] || path.join(__dirname, '..', 'test-data', 'GameAutomation.xlsx'));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  enhance(wb); // makes sure the Paytable and GameRules sheets exist

  const games = wb.getWorksheet('Games');
  removeGameRows(games);
  appendRow(games, [GAME.id, GAME.name, GAME.slug, GAME.balance, GAME.launch, 1]);

  const pay = wb.getWorksheet('Paytable');
  removeGameRows(pay);
  for (const [code, name, k3, k4, k5] of PAYTABLE) appendRow(pay, [GAME.id, code, name, k3, k4, k5]);

  const gr = wb.getWorksheet('GameRules');
  removeGameRows(gr);
  for (const [rule, value, desc] of RULES) appendRow(gr, [GAME.id, rule, value, desc]);

  enhance(wb); // dropdowns for the new rows
  await wb.xlsx.writeFile(file);
  console.log(`${GAME.id}: Games row, ${PAYTABLE.length} paytable rows and ${RULES.length} rules written to ${file}`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
