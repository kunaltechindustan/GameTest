/* Shared helpers for the controller workbook (exceljs):
 *  - upgrade(): removes things that are no longer used (ResolutionConfig sheet, ResolutionIDs column)
 *  - enhance(): Settings sheet (missing keys only), hidden Lists sheet, dropdowns and the Help sheet */

const SCREENS = ['Desktop', 'Laptop', 'Popout L', 'Popout S'];
const PLAY_WINDOW = ['Fullscreen', 'Normal', 'Sidebar', 'NoSidebar'];

const ACTIONS = [
  ['OpenGame', 'Opens the game from the Games sheet (Games list > Play Game, or direct link). Text = demo balance for this case (e.g. 100 for low-balance cases; opens by direct link)', '(Text) balance', 'OpenGame | Text 100'],
  ['HtmlSelect', 'Studio page: opens a menu/dropdown (Target) and picks the option in Text. Use it to choose the game Screen', 'Target, Text', 'HtmlSelect | Screen | Text Laptop | Assert screen | Value Laptop'],
  ['HtmlClick', 'Studio page: clicks a button / link / menu item by its visible name', 'Target', 'HtmlClick | Replay'],
  ['HtmlFill', 'Studio page: types Text into an input', 'Target, Text', 'HtmlFill | Search games | Text Sol'],
  ['PlayWindow', 'Play window layout: Fullscreen, Normal, Sidebar or NoSidebar (clicks only if needed)', 'Target', 'PlayWindow | Fullscreen | Assert playWindow | Value Fullscreen'],
  ['MouseClick', 'Game: clicks the Target (or X/Y)', 'Target or X/Y', 'MouseClick | plus'],
  ['DoubleClick', 'Game: double-clicks the Target (or X/Y)', 'Target or X/Y', 'DoubleClick | 50% | 50%'],
  ['Hover', 'Game: moves the mouse onto the Target', 'Target or X/Y', 'Hover | spin'],
  ['MouseDown', 'Game: presses and holds the mouse button on the Target', 'Target or X/Y', 'MouseDown | spin'],
  ['MouseUp', 'Releases the mouse button', '(Target optional)', 'MouseUp'],
  ['Drag', 'Game: drags from the Target by DeltaX / DeltaY pixels', 'Target or X/Y, DeltaX, DeltaY', 'Drag | 50% | 70% | DeltaY -200'],
  ['Scroll', 'Game: mouse wheel on the Target (DeltaY 120 = one notch down)', 'Target or X/Y, DeltaY', 'Scroll | text:BET MENU | DeltaY 240'],
  ['KeyPress', 'Presses a key', 'Key', 'KeyPress | Key Space'],
  ['TypeText', 'Types text', 'Text', 'TypeText | Text hello'],
  ['Wait', 'Waits DurationMs', 'DurationMs', 'Wait | 1000'],
  ['WaitIdle', 'Waits until the round/animation is finished (max DurationMs)', '(DurationMs)', 'WaitIdle'],
  ['Spin', 'Presses spin and waits for the whole round (the round is recorded and checked against the win rules)', '', 'Spin | Assert serverBalance'],
  ['SpinMany', 'Spins Text times; every round is checked against the Paytable / GameRules sheets (fails if one breaks a rule)', 'Text (number of spins)', 'SpinMany | Text 50 | Assert winRules'],
  ['SpinUntil', 'Spins until the Target condition happens (max Text spins, default 200); every round is checked', 'Target (condition), Text (max spins)', 'SpinUntil | scatters=2 | Text 100 | Assert winRules'],
  ['BuyBonus', 'Buys a bonus like QA (Buy Bonus > card > CONFIRM) and plays it to the end (press-anywhere screens, FIRE ...); the round is checked. Target = mode (draw, loaded_draw ...; empty = cheapest)', '(Target mode)', 'BuyBonus | draw | Assert winRules'],
  ['Replay', 'Studio Replay menu: plays a stored round of the game again (Target = game mode as in the menu: base, draw ...; Text = event ID 0-150000, optionally @amount); the round is checked like a live one', 'Target (mode), Text (event or event@amount)', 'Replay | base | Text 42@1 | Assert winRules'],
  ['SelectBet', 'Opens the bet popup (if needed) and picks the amount in Text', 'Text', 'SelectBet | Text 2.00'],
  ['SetTurbo', 'Sets turbo to the level in Text', 'Text (1-3)', 'SetTurbo | Text 3'],
  ['StartAutoplay', 'Picks the autoplay count in Text and starts it', 'Text (10, 25, ... or ∞)', 'StartAutoplay | Text 10'],
  ['Reload', 'Reloads the game (e.g. during a spin) and waits for it', '', 'Reload'],
  ['Screenshot', 'Only takes a screenshot', '', 'Screenshot | ScreenshotName 05-board.png'],
  ['Assert', 'Only checks (no action)', 'Assert, Value', 'Assert | BALANCE | 1000'],
];

const TARGETS = [
  ['spin', 'Game: spin button'],
  ['menu', 'Game: hamburger (three lines) / cross'],
  ['buyBonus', 'Game: BUY BONUS (DISABLE in ante mode)'],
  ['betValue', 'Game: the bet amount (opens the bet popup)'],
  ['plus', 'Game: bet +'],
  ['minus', 'Game: bet −'],
  ['turbo', 'Game: turbo (lightning) button'],
  ['autoplay', 'Game: autoplay button'],
  ['text:BUY BONUS', 'Game: any words drawn on the game, e.g. text:MUSIC, text:CONFIRM, text:CANCEL'],
  ['autoplay:25x', 'Game: an option in the open autoplay popup (autoplay:∞ for infinite)'],
  ['bet:2.00', 'Game: an option visible in the open bet popup (SelectBet is easier)'],
  ['(empty) + X/Y', 'Game: pixels or % of the game area, e.g. X 50% Y 50% = centre. Use only when nothing above fits'],
];

const HTML_TARGETS = [
  ['Screen', 'Visible name of a studio button / menu item / link / tab / input (most common). Examples: Screen, Replay, Versions, Play Game, Close play modal, Search games'],
  ['role:button|Minimize', 'Role + name, when the same name exists twice. Roles: button, menuitem, link, tab, option, checkbox, textbox'],
  ['text:Play Game', 'Exact visible text'],
  ['label:Search games', 'Input by its label;  placeholder:Search games = by its placeholder'],
  ['id:main  /  testid:play  /  css:.modal button', 'Developer selectors (ask a developer)'],
  ['game:Close', 'Any of the above, but inside the game (HTML parts of the game, e.g. the Info screen close button)'],
];

const ASSERTS = [
  ['BALANCE', 'Number under BALANCE', '1000   >0   !=1000'],
  ['BET', 'Number under BET', '1.20   2'],
  ['WIN', 'Number under WIN (centre of control panel)', '>0'],
  ['TOTAL WIN', 'Number under TOTAL WIN (bonus)', '>=0'],
  ['ENHANCED PLAY', 'Stake shown in ante mode', '3'],
  ['text', 'Some words on the game (part of the text is enough)', 'Insuff   ^\\$[\\d,]+\\.\\d{2}$'],
  ['notext', 'These words are NOT on the game', 'Insuff'],
  ['state', 'How the Target game button looks (Target required)', 'normal  hover  press  disabled  visible  hidden  not:menu'],
  ['turbo', 'Turbo speed shown by the icon', '1   2   3'],
  ['popup', 'Which game window is open', 'MENU  BET MENU  AUTOPLAY  BUY BONUS  CONFIRM  INFO  NONE'],
  ['autoplayCounter', 'Remaining autoplay spins', '>0   9   none'],
  ['played', 'Spins sent to the server during this step', '1   >=1   0'],
  ['serverBalance', 'Balance on screen = balance from the game server', '(leave empty)'],
  ['balanceDelta', 'After a Spin row: balance = before − bet + win', '(leave empty)'],
  ['screen', 'Game area has the size of that Screen menu option', 'Desktop  Laptop  Popout L  Popout S   or 1024x576'],
  ['playWindow', 'Play window is in that mode', 'Fullscreen  Normal  Sidebar  NoSidebar   or Fullscreen + Sidebar'],
  ['html', 'A studio-page element (Target = HTML target)', 'visible  hidden  enabled  disabled  or text to find'],
  ['winRules', 'Every round played in this step matches the win rules: paytable x bet, left to right, symbols on the board, scatters, trigger, anticipation, max win, WIN on screen. Value all = every round of the case (e.g. after autoplay)', '(empty)   all'],
  ['roundWin', 'What the last round paid (from the game server)', '0   >0   1.30'],
  ['symbolsSeen', 'Every symbol of the game (Paytable + scatter + wilds + GameRules OtherSymbols) appeared on a server board in this case. Missing ones = RETEST (yellow: re-run or check by hand, not a failure); a code the rules do not know = FAIL', '(leave empty)'],
];

/** SpinUntil conditions (Target). */
const SPIN_UNTIL = [
  ['scatters=2', 'A board with exactly 2 scatters (also scatters>=3, scatters<3 ...)'],
  ['win', 'Any winning round;  nowin = a round that pays nothing'],
  ['trigger', 'The feature (free spins / draw) started'],
  ['anticipation', 'A board where reels show anticipation'],
  ['line:9x3', 'A win of 3 x symbol 9 in a row;  line:*x5 = any 5 in a row'],
  ['multiplier>=10', 'A round paying at least 10 x bet'],
  ['cover:3', 'Until every Paytable symbol has paid 3 in a row (in this test case)'],
  ['zero balance', 'Until the balance is $0.00 (bet = balance, e.g. OpenGame Text 100 + SelectBet 100). After a win the game is opened again with the OpenGame balance and the same bet. Text = tries (default 3); never $0.00 = RETEST, not FAIL'],
  ['symbols', 'Until every symbol of the game has landed on a board (Text = max spins, default 60); not all seen = RETEST, not FAIL. Boards with a new symbol get a screenshot (artwork check by hand)'],
];

/** GameRules sheet: rule names (must match src/excel/workbookReader.ts GAME_RULES). */
const GAME_RULES = [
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
];

const KEYS = ['Space', 'Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Control+A'];

/** Settings sheet: [Key, default Value, Description]. Existing values in a workbook are never overwritten. */
const SETTINGS = [
  ['StudioURL', 'https://studio.engine.io', 'Stake Engine studio address'],
  ['Team', 'sunnie-gaming-stage', 'Team slug: the part after /teams/ in the studio URL'],
  ['LoginURL', 'https://stake-engine.com/signin', 'Page opened by npm run auth to sign in'],
  ['Currency', 'USD', 'Currency for demo game sessions'],
  ['Language', 'en', 'Game language'],
  ['WindowSize', '1920x1080', 'Browser size when BrowserConfig Maximize = 0, and for headless runs. The GAME size is chosen per step: HtmlSelect | Screen | Laptop'],
  ['PlayWindowDefault', 'Auto', 'Play window mode right after OpenGame. Auto = Fullscreen when the game fits the window, otherwise Normal (on small or 150% screens Normal fills the window). Or Fullscreen / Normal. Change it inside a case with a PlayWindow step'],
  ['Workers', 1, 'Test cases running at the same time INSIDE one browser. Keep 1: cases share one demo wallet, so balance checks of two games at once disturb each other'],
  ['ParallelBrowsers', 0, '1 = every enabled BrowserConfig row runs at the same time, one window each (npm run suite); 0 = one browser after another. In a parallel run, cases with balance checks (or tag serial) are SKIPPED: "parallel execution may fail"'],
  ['Retries', 0, 'Re-run a failed test case this many times'],
  ['TestTimeoutMin', 15, 'Max minutes for one test case'],
  ['AssertTimeoutMs', 10000, 'How long an Assert keeps retrying before it fails'],
  ['ActionTimeoutMs', 15000, 'Max wait for a single click / key / HTML element'],
  ['Screenshots', 'AsSheet', 'AsSheet = use the Screenshot column; OnFail = only failed steps; Off'],
  ['Trace', 'OnFail', 'Playwright trace (step-by-step replay): OnFail, Always, Off'],
  ['Video', 'Off', 'Screen recording: OnFail, Always, Off'],
];

const BLUE = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF245A81' } };
const LIGHT = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F0F7' } };
const norm = (v) => String(v ?? '').replace(/\s+/g, '').toLowerCase();

/** Writes a row right after the last row that has data (sheets saved by Excel/Google often carry ~1000 empty formatted rows). */
function appendRow(ws, values) {
  let last = 0;
  ws.eachRow((r, n) => {
    if (r.values.some((v) => v !== null && v !== undefined && String(v).trim() !== '')) last = n;
  });
  const row = ws.getRow(last + 1);
  row.values = values;
  row.commit();
  return row;
}

/** Removes what the framework no longer uses: ResolutionConfig sheet, ResolutionID(s)/BaseURL columns. */
function upgrade(wb) {
  const changes = [];
  const res = wb.getWorksheet('ResolutionConfig');
  if (res) {
    wb.removeWorksheet(res.id);
    changes.push('removed sheet ResolutionConfig');
  }
  const browsers = wb.getWorksheet('BrowserConfig');
  if (browsers) {
    const cols = [];
    browsers.getRow(1).eachCell((c, n) => ['resolutionids', 'resolutionid', 'baseurl'].includes(norm(c.value)) && cols.push(n));
    for (const n of cols.sort((a, b) => b - a)) {
      changes.push(`removed BrowserConfig column ${browsers.getRow(1).getCell(n).value}`);
      browsers.spliceColumns(n, 1);
    }
    // Maximize column (after Headless): 1 = open the browser maximized at the machine's real size
    let headless = 0;
    let has = false;
    browsers.getRow(1).eachCell((c, n) => {
      if (norm(c.value) === 'headless') headless = n;
      if (norm(c.value) === 'maximize') has = true;
    });
    if (!has && headless) {
      browsers.spliceColumns(headless + 1, 0, []);
      const head = browsers.getRow(1);
      head.getCell(headless + 1).value = 'Maximize';
      head.getCell(headless + 1).style = head.getCell(headless).style;
      browsers.eachRow((r, n) => {
        if (n > 1 && String(r.getCell(1).value ?? '').trim()) r.getCell(headless + 1).value = 1;
      });
      browsers.getColumn(headless + 1).width = 11;
      changes.push('added BrowserConfig column Maximize (1 on every browser)');
    }
  }
  // TestCases: EstimatedMin + Notes (long cases from MCPTestConvertor are switched off with a note)
  const tcs = wb.getWorksheet('TestCases');
  if (tcs) {
    const heads = [];
    let last = 0;
    tcs.getRow(1).eachCell((c, n) => {
      heads.push(norm(c.value));
      if (String(c.value ?? '').trim()) last = n;
    });
    for (const [name, width] of [['EstimatedMin', 13], ['Notes', 60]]) {
      if (heads.includes(name.toLowerCase()) || !last) continue;
      last++;
      const head = tcs.getRow(1);
      head.getCell(last).value = name;
      head.getCell(last).style = head.getCell(last - 1).style;
      tcs.getColumn(last).width = width;
      changes.push(`added TestCases column ${name}`);
    }
  }
  // MainSheet: Rule column at the end (filled by MCPTestConvertor: the rule that made the row; empty for hand-written rows)
  const main = wb.getWorksheet('MainSheet');
  if (main) {
    let has = false;
    let last = 0;
    main.getRow(1).eachCell((c, n) => {
      if (norm(c.value) === 'rule') has = true;
      if (String(c.value ?? '').trim()) last = n;
    });
    if (!has && last) {
      const head = main.getRow(1);
      head.getCell(last + 1).value = 'Rule';
      head.getCell(last + 1).style = head.getCell(last).style;
      main.getColumn(last + 1).width = 26;
      changes.push('added MainSheet column Rule');
    }
  }
  return changes;
}

function addSettings(wb) {
  let ws = wb.getWorksheet('Settings');
  const have = new Map();
  if (!ws) {
    ws = wb.addWorksheet('Settings');
    ws.addRow(['Key', 'Value', 'Description']);
  } else {
    ws.eachRow((r, n) => n > 1 && have.set(String(r.getCell(1).value ?? '').trim().toLowerCase(), n));
  }
  for (const [key, value, desc] of SETTINGS) if (!have.has(key.toLowerCase())) appendRow(ws, [key, value, desc]);
  ws.columns = [{ width: 18 }, { width: 36 }, { width: 80 }];
  const h = ws.getRow(1);
  h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  h.fill = BLUE;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  return ws;
}

function addHelp(wb) {
  const old = wb.getWorksheet('Help');
  if (old) wb.removeWorksheet(old.id);
  const ws = wb.addWorksheet('Help', { properties: { tabColor: { argb: 'FF2E7D32' } } });
  ws.columns = [{ width: 22 }, { width: 62 }, { width: 34 }, { width: 44 }];
  const title = (t) => {
    const r = ws.addRow([t]);
    r.font = { bold: true, size: 13, color: { argb: 'FF245A81' } };
    ws.addRow([]);
  };
  const table = (head, rows) => {
    const h = ws.addRow(head);
    h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    h.eachCell((c) => (c.fill = BLUE));
    rows.forEach((r, i) => {
      const row = ws.addRow(r);
      row.alignment = { wrapText: true, vertical: 'top' };
      if (i % 2) row.eachCell((c) => (c.fill = LIGHT));
    });
    ws.addRow([]);
  };

  title('How to write a step (one MainSheet row = one thing a manual tester does)');
  table(
    ['Question', 'Column', 'Where the answer comes from', 'Example'],
    [
      ['What do I do?', 'Action (+ Target)', 'Lists below (dropdowns in MainSheet)', 'MouseClick | plus'],
      ['What do I check?', 'Assert', 'Assert list below', 'BET'],
      ['What should I see?', 'Value', 'What the screen shows / the Testiny expected result', '1.20'],
    ],
  );
  title('Every sheet: what it controls and how to add or change rows');
  table(
    ['Sheet', 'What it controls', 'To ADD', 'To CHANGE / switch off'],
    [
      ['Settings', 'Studio address, team, currency, language, browser WindowSize, workers, timeouts, screenshots, trace, video', 'Rows are fixed; only edit the Value column', 'Change the Value. Example: AssertTimeoutMs 15000, Trace Always, WindowSize 1920x1080'],
      ['BrowserConfig', 'Which browsers run (one row = one browser instance; every enabled test case runs on each)', 'New row: unique BrowserInstanceID (EDGE_02), BrowserType from the dropdown, Enabled 1, Headless 0/1, Maximize 1/0', 'Enabled 0 = not run. Headless 1 = no window. Maximize 1 = maximized at the real screen size (like opening it by hand); 0 = Settings > WindowSize'],
      ['Games', 'Which games can be opened', 'New row: GameID (GOLDEN_BOOT_ALPHA), GameName exactly as in the studio games list (Golden Boot - alpha), Slug = last part of the game URL (golden-boot-alpha), StartBalance, LaunchMode, Enabled 1', 'LaunchMode GamesList = open like QA (balance 1000); DirectLink = uses StartBalance'],
      ['TestCases', 'The list of test cases and which game each uses', 'New row: unique TestCaseID (SR_007), Title, GameID from Games (dropdown), Enabled 1, Tags (smoke, bet ...)', 'Enabled 0 = skipped. Change GameID to run the same steps on another game'],
      ['MainSheet', 'The steps of every test case (one row = one step)', 'New rows with the TestCaseID from TestCases and StepID 1, 2, 3 ... First step is usually OpenGame', 'Edit cells; Enabled 0 = step skipped. Steps run in StepID order. Insert a step between 2 and 3 with StepID 2.5'],
    ],
  );
  title('Game screen size: chosen in the steps, like QA does in the play window (Screen menu)');
  table(
    ['#', 'Step (MainSheet)', 'Columns', 'Notes'],
    [
      ['1', 'OpenGame', '', 'The game starts on the studio default screen: Desktop (1200x675)'],
      ['2', 'HtmlSelect', 'Target Screen | Text Laptop | Assert screen | Value Laptop', 'Screens: Desktop, Laptop, Popout L, Popout S (landscape only for now)'],
      ['3', 'WaitIdle / your checks', 'as usual', 'Change screen again any time with another HtmlSelect | Screen row'],
    ],
  );
  title('Play window mode: every test starts in Settings > PlayWindowDefault (Auto = Fullscreen when the game fits the window, else Normal). Change it inside a case with a PlayWindow step');
  table(
    ['Target', 'What happens', 'Example row', 'Notes'],
    [
      ['Fullscreen', 'Clicks "Enter fullscreen": the play window fills the page, its bar moves to the bottom', 'PlayWindow | Fullscreen | Assert playWindow | Value Fullscreen', 'Same as the expand button QA clicks by hand'],
      ['Normal', 'Clicks "Exit fullscreen": back to the popup', 'PlayWindow | Normal | Assert playWindow | Value Normal', ''],
      ['Sidebar', 'Clicks "Show sidebar": Bets / Guidelines panel next to the game', 'PlayWindow | Sidebar | Assert playWindow | Value Sidebar', ''],
      ['NoSidebar', 'Clicks "Hide sidebar"', 'PlayWindow | NoSidebar', 'Already in that mode = nothing is clicked'],
    ],
  );
  title('Win tracking: every round is read from the game server and checked against the Paytable and GameRules sheets');
  table(
    ['#', 'Do this', 'Where', 'Example'],
    [
      ['1', 'Paytable: one row per symbol. Symbol = the code the server sends (9, J, HS ...), columns 3 / 4 / 5 = pay x bet for that many in a row', 'Paytable', 'LAST_MAN_STANDING | HS | Horseshoe | 1.5 | 7 | 50'],
      ['2', 'GameRules: the rules that matter for the game (leave out what does not apply)', 'GameRules', 'LAST_MAN_STANDING | TriggerScatters | 3'],
      ['3', 'Spin a lot and check every round', 'MainSheet', 'SpinMany | Text 50 | Assert winRules'],
      ['4', 'Or spin until something happens', 'MainSheet', 'SpinUntil | Target scatters=2 | Text 100 | Assert winRules'],
      ['5', 'Read Results.xlsx', 'Rounds sheet / Coverage sheet', 'Rounds = every board, win line, expected vs server vs screen. Coverage = which symbol x in-a-row was seen and paid right'],
    ],
  );
  title('How a win is calculated: pay = Paytable value x bet. Example: 3 x J pays 0.5 -> bet $1 = $0.50, bet $10 = $5.00, bet $100 = $50.00');
  title('SpinUntil conditions (Target)');
  table(['Condition', 'Means', '', ''], SPIN_UNTIL);
  title('GameRules sheet: rule names');
  table(['Rule', 'Example value', 'Means', ''], GAME_RULES);
  title('Walkthrough: add a new test case');
  table(
    ['#', 'Do this', 'Where', 'Example'],
    [
      ['1', 'Add the case', 'TestCases', 'SR_007 | Autoplay 10 spins on Laptop | SOL_REACTOR_BETA | 1 | autoplay'],
      ['2', 'Step 1 opens the game', 'MainSheet', 'SR_007 | 1 | OpenGame'],
      ['3', 'Pick the screen (optional)', 'MainSheet', 'SR_007 | 2 | HtmlSelect | Target Screen | Text Laptop | Assert screen | Value Laptop'],
      ['4', 'Add one row per action, with a check', 'MainSheet', 'SR_007 | 3 | SelectBet | Text 0.01 | Assert BET | Value 0.01'],
      ['5', 'Keep adding steps', 'MainSheet', 'SR_007 | 4 | StartAutoplay | Text 10 | Assert autoplayCounter | Value >0'],
      ['6', 'Wait for it to finish and check', 'MainSheet', 'SR_007 | 5 | WaitIdle | Target spin | DurationMs 240000 | Assert state | Value normal'],
      ['7', 'Run only this case', 'Terminal', "$env:CASES='SR_007'; npm run excel:headed"],
      ['8', 'Read the result', 'results\\<run>\\Results.xlsx', 'Summary = pass/fail per case; Steps = Expected vs Actual and the Screen of every step'],
    ],
  );
  title('Walkthrough: add a new game / browser');
  table(
    ['Goal', 'Steps', '', ''],
    [
      ['New game', '1) Games: add a row (GameID, exact GameName, Slug). 2) TestCases: set GameID on the cases that should use it (or add new cases).', '', ''],
      ['New browser', '1) BrowserConfig: add a row (e.g. EDGE_01 | msedge | 1 | 0). 2) Run: every enabled test case runs on it.', '', ''],
      ['Run less', 'Set Enabled 0 on browsers / cases / steps you do not want. Or for one run only: $env:CASES, $env:TAGS, $env:BROWSER_IDS', '', ''],
    ],
  );
  title('Commands: npm run excel:headed (watch)  |  npm run excel (no window if Headless=1)  |  npm run excel:list (what will run)  |  npm run excel:report  |  npm run inspect  |  npm run auth (login expired)');
  title("Don't know the Value?  Put ?  in Value, run once, then copy the 'Actual' column of Results.xlsx");
  title('Faster: npm run inspect  - opens the game; every click/key (game and studio page) prints the ready Excel row to copy');
  title('Actions');
  table(['Action', 'What it does', 'Needs', 'Example row'], ACTIONS);
  title('Targets for game actions (MouseClick, Hover, ...)');
  table(['Target', 'Means', '', ''], TARGETS);
  title('Targets for HtmlClick / HtmlSelect / HtmlFill and Assert html (studio page)');
  table(['Target', 'Means', '', ''], HTML_TARGETS);
  title('Asserts (what to check) and Value');
  table(['Assert', 'Checks', 'Value examples', ''], ASSERTS);
  title('Value: numbers may be written 1.2, 1.20 or $1.20. Comparisons: =  !=  >  >=  <  <=   e.g. >0');
  title('OnFail: Stop = skip the rest of this test case when the step fails. Continue = record and go on.');
  return ws;
}

function addLists(wb) {
  const old = wb.getWorksheet('Lists');
  if (old) wb.removeWorksheet(old.id);
  const ws = wb.addWorksheet('Lists', { state: 'hidden' });
  const cols = {
    Action: ACTIONS.map((a) => a[0]),
    Target: TARGETS.slice(0, 8).map((t) => t[0]).concat(['Screen', ...PLAY_WINDOW, 'text:', 'autoplay:', 'bet:', 'game:', ...SPIN_UNTIL.map((c) => c[0])]),
    Assert: ASSERTS.map((a) => a[0]),
    OnFail: ['Stop', 'Continue'],
    Flag: [1, 0],
    BrowserType: ['chrome', 'msedge', 'firefox', 'chromium', 'webkit'],
    LaunchMode: ['GamesList', 'DirectLink'],
    Key: KEYS,
    Text: SCREENS,
    Rule: GAME_RULES.map((r) => r[0]),
  };
  const ranges = {};
  Object.entries(cols).forEach(([name, values], i) => {
    const col = ws.getColumn(i + 1);
    col.values = [name, ...values];
    const letter = col.letter;
    ranges[name] = `Lists!$${letter}$2:$${letter}$${values.length + 1}`;
  });
  return ranges;
}

/** Dropdown on every data row of the column with this header. strict=false lets people type other values. */
function dropdown(ws, header, range, strict = true, note) {
  if (!ws) return;
  let colNo;
  ws.getRow(1).eachCell((c, n) => {
    if (norm(c.value) === header.toLowerCase()) colNo = n;
  });
  if (!colNo) return;
  const letter = ws.getColumn(colNo).letter;
  ws.dataValidations.add(`${letter}2:${letter}2000`, {
    type: 'list',
    allowBlank: true,
    formulae: [range],
    showErrorMessage: true,
    errorStyle: strict ? 'stop' : 'information',
    errorTitle: header,
    error: strict ? 'Pick a value from the list (see the Help sheet).' : note || 'Not in the list - OK if it is text:..., autoplay:..., bet:... or an HTML name (see Help).',
    showInputMessage: true,
    promptTitle: header,
    prompt: note || 'Pick from the list. See the Help sheet for meanings.',
  });
}

/** Paytable and GameRules sheets (win tracking), added empty when missing. */
function addRulesSheets(wb) {
  const changes = [];
  const make = (name, headers, widths) => {
    if (wb.getWorksheet(name)) return;
    const ws = wb.addWorksheet(name);
    ws.addRow(headers);
    ws.columns = widths.map((width) => ({ width }));
    const h = ws.getRow(1);
    h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    h.fill = BLUE;
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    changes.push(`added sheet ${name}`);
  };
  make('Paytable', ['GameID', 'Symbol', 'Name', '3', '4', '5'], [20, 9, 16, 9, 9, 9]);
  make('GameRules', ['GameID', 'Rule', 'Value', 'Description'], [20, 22, 36, 70]);
  return changes;
}

function enhance(wb) {
  const changes = upgrade(wb);
  changes.push(...addRulesSheets(wb));
  // dropdowns are rebuilt from scratch so none point at moved/removed columns
  wb.eachSheet((ws) => (ws.dataValidations.model = {}));
  addSettings(wb);
  const ranges = addLists(wb);
  addHelp(wb);
  const main = wb.getWorksheet('MainSheet');
  dropdown(main, 'Action', ranges.Action);
  dropdown(main, 'Target', ranges.Target, false);
  dropdown(main, 'Assert', ranges.Assert);
  dropdown(main, 'OnFail', ranges.OnFail);
  dropdown(main, 'Key', ranges.Key, false);
  dropdown(main, 'Text', ranges.Text, false, 'Screens for HtmlSelect | Screen. Any other text is fine (bet amount, autoplay count, text to type).');
  dropdown(main, 'Screenshot', ranges.Flag);
  dropdown(main, 'Enabled', ranges.Flag);
  const browsers = wb.getWorksheet('BrowserConfig');
  dropdown(browsers, 'BrowserType', ranges.BrowserType);
  dropdown(browsers, 'Enabled', ranges.Flag);
  dropdown(browsers, 'Headless', ranges.Flag);
  dropdown(browsers, 'Maximize', ranges.Flag);
  dropdown(wb.getWorksheet('Games'), 'LaunchMode', ranges.LaunchMode);
  dropdown(wb.getWorksheet('Games'), 'Enabled', ranges.Flag);
  dropdown(wb.getWorksheet('TestCases'), 'Enabled', ranges.Flag);
  const ids = (sheet, col) => `${sheet}!$${col}$2:$${col}$500`;
  dropdown(wb.getWorksheet('TestCases'), 'GameID', ids('Games', 'A'));
  dropdown(main, 'TestCaseID', ids('TestCases', 'A'));
  dropdown(wb.getWorksheet('Paytable'), 'GameID', ids('Games', 'A'));
  dropdown(wb.getWorksheet('GameRules'), 'GameID', ids('Games', 'A'));
  dropdown(wb.getWorksheet('GameRules'), 'Rule', ranges.Rule);
  return changes;
}

/** SR_006: the control panel on every landscape Screen of the play window (HtmlSelect | Screen | ...). */
const SR_006_ROWS = [
  ['SR_006', 1, 'OpenGame', '', '', '', '', '', '', '', '', '', '', 0, '', 'Games list > Sol Reactor - Beta > Play Game', 1, 'Stop'],
  ['SR_006', 2, 'Assert', '', '', '', '', '', '', '', '', 'screen', 'Desktop', 1, '02-desktop.png', 'Starts on the studio default screen', 1, 'Continue'],
  ['SR_006', 3, 'HtmlSelect', 'Screen', '', '', '', 'Laptop', '', '', '', 'screen', 'Laptop', 1, '03-laptop.png', 'Screen menu > Laptop (1024x576)', 1, 'Stop'],
  ['SR_006', 4, 'MouseClick', 'plus', '', '', '', '', '', '', '', 'BET', '1.20', 0, '', 'Bet + works on Laptop', 1, 'Continue'],
  ['SR_006', 5, 'MouseClick', 'minus', '', '', '', '', '', '', '', 'BET', '1.00', 0, '', 'Bet - works on Laptop', 1, 'Continue'],
  ['SR_006', 6, 'HtmlSelect', 'Screen', '', '', '', 'Popout L', '', '', '', 'screen', 'Popout L', 1, '06-popout-l.png', 'Screen menu > Popout L (800x450)', 1, 'Stop'],
  ['SR_006', 7, 'MouseClick', 'turbo', '', '', '', '', '', '', '', 'turbo', '2', 0, '', 'Turbo works on Popout L', 1, 'Continue'],
  ['SR_006', 8, 'MouseClick', 'turbo', '', '', '', '', '', '', '', 'turbo', '3', 0, '', '', 1, 'Continue'],
  ['SR_006', 9, 'MouseClick', 'turbo', '', '', '', '', '', '', '', 'turbo', '1', 0, '', '', 1, 'Continue'],
  ['SR_006', 10, 'HtmlSelect', 'Screen', '', '', '', 'Popout S', '', '', '', 'screen', 'Popout S', 1, '10-popout-s.png', 'Screen menu > Popout S (400x225)', 1, 'Stop'],
  ['SR_006', 11, 'MouseClick', 'menu', '', '', '', '', '', '', '', 'popup', 'MENU', 1, '11-menu-small.png', 'Hamburger menu on the smallest screen', 1, 'Continue'],
  ['SR_006', 12, 'MouseClick', 'menu', '', '', '', '', '', '', '', 'popup', 'NONE', 0, '', '', 1, 'Continue'],
  ['SR_006', 13, 'Spin', '', '', '', '', '', '', '', '', 'serverBalance', '', 1, '13-spin-small.png', 'Spin + balance on Popout S', 1, 'Continue'],
  ['SR_006', 14, 'HtmlSelect', 'Screen', '', '', '', 'Desktop', '', '', '', 'screen', 'Desktop', 1, '14-back-desktop.png', 'Back to Desktop (1200x675)', 1, 'Continue'],
  ['SR_006', 15, 'Assert', 'Close play modal', '', '', '', '', '', '', '', 'html', 'visible', 0, '', 'Studio play window buttons are there (HTML check)', 1, 'Continue'],
];

/** SR_014: play window modes (PlayWindow | Fullscreen / Sidebar / Normal) with the control panel working in each. */
const SR_014_ROWS = [
  ['SR_014', 1, 'OpenGame', '', '', '', '', '', '', '', '', '', '', 0, '', 'Opens in Settings > PlayWindowDefault', 1, 'Stop'],
  ['SR_014', 2, 'HtmlSelect', 'Screen', '', '', '', 'Popout L', '', '', '', 'screen', 'Popout L', 0, '', 'Popout L (800x450) fits in fullscreen on laptops too', 1, 'Stop'],
  ['SR_014', 3, 'PlayWindow', 'Fullscreen', '', '', '', '', '', '', '', 'playWindow', 'Fullscreen', 1, '03-fullscreen.png', 'Fullscreen (bar moves to the bottom)', 1, 'Stop'],
  ['SR_014', 4, 'Assert', '', '', '', '', '', '', '', '', 'screen', 'Popout L', 0, '', 'Game keeps its Screen size in fullscreen', 1, 'Continue'],
  ['SR_014', 5, 'MouseClick', 'betValue', '', '', '', '', '', '', '', 'popup', 'BET MENU', 0, '', 'Bet popup opens in fullscreen', 1, 'Stop'],
  ['SR_014', 6, 'SelectBet', '', '', '', '', '2', '', '', '', 'BET', '2', 0, '', 'Pick 2.00', 1, 'Continue'],
  ['SR_014', 7, 'SelectBet', '', '', '', '', '1', '', '', '', 'BET', '1', 0, '', 'Restore bet 1.00', 1, 'Continue'],
  ['SR_014', 8, 'Spin', '', '', '', '', '', '', '', '', 'serverBalance', '', 1, '08-spin-fullscreen.png', 'Spin works in fullscreen', 1, 'Continue'],
  ['SR_014', 9, 'PlayWindow', 'Sidebar', '', '', '', '', '', '', '', 'playWindow', 'Fullscreen + Sidebar', 1, '09-sidebar.png', 'Show the Bets / Guidelines sidebar', 1, 'Continue'],
  ['SR_014', 10, 'PlayWindow', 'NoSidebar', '', '', '', '', '', '', '', 'playWindow', 'NoSidebar', 0, '', 'Hide the sidebar', 1, 'Continue'],
  ['SR_014', 11, 'PlayWindow', 'Normal', '', '', '', '', '', '', '', 'playWindow', 'Normal', 1, '11-normal.png', 'Exit fullscreen, back to the popup', 1, 'Continue'],
  ['SR_014', 12, 'Assert', 'spin', '', '', '', '', '', '', '', 'state', 'normal', 0, '', 'Game still ready after the mode changes', 1, 'Continue'],
];

module.exports = { enhance, upgrade, appendRow, SCREENS, PLAY_WINDOW, SR_006_ROWS, SR_014_ROWS, ACTIONS, TARGETS, HTML_TARGETS, ASSERTS, KEYS, SPIN_UNTIL, GAME_RULES };
