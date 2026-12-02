/* Creates test-data/GameAutomation.xlsx: the Excel test controller with sample Sol Reactor cases.
 * Run: npm run workbook:create   (add --force to overwrite an existing file) */
const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');

const out = path.resolve(__dirname, '..', 'test-data', 'GameAutomation.xlsx');
if (fs.existsSync(out) && !process.argv.includes('--force')) {
  console.error(`${out} already exists. Use --force to overwrite.`);
  process.exit(1);
}

const { SR_006_ROWS, SR_014_ROWS } = require('./workbook-tools.cjs');

const sheets = {
  BrowserConfig: [
    ['BrowserInstanceID', 'BrowserType', 'Enabled', 'Headless', 'Maximize', 'Notes'],
    ['CHROME_01', 'chrome', 1, 0, 1, 'Installed Google Chrome'],
    ['FIREFOX_01', 'firefox', 1, 0, 1, "Playwright's Firefox"],
    ['EDGE_01', 'msedge', 0, 0, 1, 'Installed Microsoft Edge'],
    ['WEBKIT_01', 'webkit', 0, 0, 1, 'Safari engine (not real Safari)'],
  ],
  Games: [
    ['GameID', 'GameName', 'Slug', 'StartBalance', 'LaunchMode', 'Enabled'],
    ['SOL_REACTOR_BETA', 'Sol Reactor - Beta', 'sol-reactor-beta', 1000, 'GamesList', 1],
  ],
  TestCases: [
    ['TestCaseID', 'Title', 'GameID', 'Enabled', 'Tags'],
    ['SR_001', 'Default control panel', 'SOL_REACTOR_BETA', 1, 'smoke'],
    ['SR_002', 'Hamburger menu opens and closes', 'SOL_REACTOR_BETA', 1, 'menu'],
    ['SR_003', 'Bet popup, + and -', 'SOL_REACTOR_BETA', 1, 'bet'],
    ['SR_004', 'Turbo cycles 1 > 2 > 3 > 1', 'SOL_REACTOR_BETA', 1, 'turbo'],
    ['SR_005', 'Spin, hover and balance', 'SOL_REACTOR_BETA', 1, 'spin'],
    ['SR_006', 'Control panel on every landscape screen', 'SOL_REACTOR_BETA', 1, 'screen'],
    ['SR_014', 'Play window modes: fullscreen and sidebar', 'SOL_REACTOR_BETA', 1, 'playwindow'],
  ],
  MainSheet: [
    ['TestCaseID', 'StepID', 'Action', 'Target', 'X', 'Y', 'Key', 'Text', 'DeltaX', 'DeltaY', 'DurationMs', 'Assert', 'Value', 'Screenshot', 'ScreenshotName', 'Description', 'Enabled', 'OnFail'],
    ['SR_001', 1, 'OpenGame', '', '', '', '', '', '', '', '', '', '', 1, '01-open.png', 'Games list > Sol Reactor - Beta > Play Game', 1, 'Stop'],
    ['SR_001', 2, 'Assert', '', '', '', '', '', '', '', '', 'BALANCE', '1000', 0, '', 'Default balance $1,000.00', 1, 'Continue'],
    ['SR_001', 3, 'Assert', '', '', '', '', '', '', '', '', 'text', '^\\$[\\d,]+\\.\\d{2}$', 0, '', 'Balance shown with 2 decimals', 1, 'Continue'],
    ['SR_001', 4, 'Assert', 'spin', '', '', '', '', '', '', '', 'state', 'normal', 0, '', 'Spin button idle', 1, 'Continue'],
    ['SR_001', 5, 'Assert', '', '', '', '', '', '', '', '', 'turbo', '1', 0, '', 'Turbo at speed 1', 1, 'Continue'],
    ['SR_001', 6, 'Assert', 'buyBonus', '', '', '', '', '', '', '', 'state', 'visible', 1, '06-panel.png', 'Buy Bonus visible', 1, 'Continue'],

    ['SR_002', 1, 'OpenGame', '', '', '', '', '', '', '', '', '', '', 0, '', '', 1, 'Stop'],
    ['SR_002', 2, 'MouseClick', 'menu', '', '', '', '', '', '', '', 'popup', 'MENU', 1, '02-menu-open.png', 'Hamburger opens Info / Music / Audio', 1, 'Stop'],
    ['SR_002', 3, 'Assert', 'menu', '', '', '', '', '', '', '', 'state', 'not:menu', 0, '', 'Icon changed to the cross', 1, 'Continue'],
    ['SR_002', 4, 'MouseClick', 'menu', '', '', '', '', '', '', '', 'popup', 'NONE', 1, '04-menu-closed.png', 'Cross closes the menu', 1, 'Stop'],

    ['SR_003', 1, 'OpenGame', '', '', '', '', '', '', '', '', '', '', 0, '', '', 1, 'Stop'],
    ['SR_003', 2, 'MouseClick', 'betValue', '', '', '', '', '', '', '', 'popup', 'BET MENU', 1, '02-bet-menu.png', 'Tap bet value opens the bet popup', 1, 'Stop'],
    ['SR_003', 3, 'SelectBet', '', '', '', '', '2', '', '', '', 'BET', '2', 1, '03-bet-2.png', 'Pick 2.00', 1, 'Stop'],
    ['SR_003', 4, 'MouseClick', 'plus', '', '', '', '', '', '', '', 'BET', '3', 0, '', '+ goes to next level', 1, 'Continue'],
    ['SR_003', 5, 'MouseClick', 'minus', '', '', '', '', '', '', '', 'BET', '2', 0, '', '- goes back', 1, 'Continue'],
    ['SR_003', 6, 'SelectBet', '', '', '', '', '1', '', '', '', 'BET', '1', 0, '', 'Restore bet 1.00', 1, 'Stop'],

    ['SR_004', 1, 'OpenGame', '', '', '', '', '', '', '', '', '', '', 0, '', '', 1, 'Stop'],
    ['SR_004', 2, 'MouseClick', 'turbo', '', '', '', '', '', '', '', 'turbo', '2', 1, '02-turbo2.png', 'Speed 1 > 2', 1, 'Continue'],
    ['SR_004', 3, 'MouseClick', 'turbo', '', '', '', '', '', '', '', 'turbo', '3', 1, '03-turbo3.png', 'Speed 2 > 3', 1, 'Continue'],
    ['SR_004', 4, 'MouseClick', 'turbo', '', '', '', '', '', '', '', 'turbo', '1', 1, '04-turbo1.png', 'Speed 3 > 1', 1, 'Continue'],

    ['SR_005', 1, 'OpenGame', '', '', '', '', '', '', '', '', '', '', 0, '', '', 1, 'Stop'],
    ['SR_005', 2, 'Hover', 'spin', '', '', '', '', '', '', '', 'state', 'hover', 1, '02-hover.png', 'Spin shows hover state', 1, 'Continue'],
    ['SR_005', 3, 'Spin', '', '', '', '', '', '', '', '', 'serverBalance', '', 1, '03-after-spin.png', 'Balance on screen = server balance after the round', 1, 'Stop'],
    ['SR_005', 4, 'Assert', '', '', '', '', '', '', '', '', 'balanceDelta', '', 0, '', 'Balance = before - bet + win', 1, 'Continue'],
    ['SR_005', 5, 'MouseClick', '', '3%', '35%', '', '', '', '', '', '', '', 0, '', 'Focus game (click background, X/Y in %)', 1, 'Stop'],
    ['SR_005', 6, 'KeyPress', '', '', '', 'Space', '', '', '', '', 'played', '1', 0, '', 'Space starts a spin', 1, 'Continue'],
    ['SR_005', 7, 'WaitIdle', 'spin', '','', '', '', '', '', 120000, 'state', 'normal', 1, '07-idle.png', 'Round finished', 1, 'Stop'],
    ...SR_006_ROWS,
    ...SR_014_ROWS,
  ],
};

(async () => {
  const wb = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = wb.addWorksheet(name);
    rows.forEach((r) => ws.addRow(r));
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF245A81' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.columns.forEach((c, i) => (c.width = Math.min(48, Math.max(10, ...rows.map((r) => String(r[i] ?? '').length + 2)))));
  }
  require('./workbook-tools.cjs').enhance(wb); // Help sheet + dropdowns
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await wb.xlsx.writeFile(out);
  console.log(`Created ${out}`);
})();
