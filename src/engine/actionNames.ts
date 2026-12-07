/** Every Action name the MainSheet accepts (case-insensitive). */
export const ACTIONS = [
  // game
  'OpenGame',
  'Spin',
  'SpinMany',
  'SpinUntil',
  'BuyBonus',
  'Replay',
  'WaitIdle',
  'Reload',
  'SelectBet',
  'SetTurbo',
  'StartAutoplay',
  // game canvas: mouse
  'MouseClick',
  'DoubleClick',
  'Hover',
  'MouseDown',
  'MouseUp',
  'Drag',
  'Scroll',
  // keyboard
  'KeyPress',
  'TypeText',
  // studio page (HTML elements: buttons, menus, inputs)
  'HtmlClick',
  'HtmlSelect',
  'HtmlFill',
  'PlayWindow',
  // wait / evidence / checks
  'Wait',
  'Screenshot',
  'Assert',
] as const;

export type ActionName = (typeof ACTIONS)[number];

/**
 * Game screen sizes offered by the studio play window's "Screen" menu (landscape only for now).
 * Size = the option's nominal size; the game area is a few pixels smaller (window padding).
 */
export const SCREENS: Record<string, { width: number; height: number }> = {
  Desktop: { width: 1200, height: 675 },
  Laptop: { width: 1024, height: 576 },
  'Popout L': { width: 800, height: 450 },
  'Popout S': { width: 400, height: 225 },
};
export const SCREEN_NAMES = Object.keys(SCREENS);

/**
 * Play window modes (buttons at the right of the play window's bar).
 * Every test starts in Normal with no sidebar; the studio does not carry the choice over.
 */
export const PLAY_WINDOW_MODES = ['Fullscreen', 'Normal', 'Sidebar', 'NoSidebar'] as const;
export type PlayWindowMode = (typeof PLAY_WINDOW_MODES)[number];

/**
 * SpinUntil conditions (Target). One pattern per condition; also exported to vocab.json so the
 * converter only writes conditions GameTest understands.
 */
export const SPIN_UNTIL_PATTERNS: Record<string, string> = {
  scatters: String.raw`^scatters?\s*(<=|>=|!=|=|<|>)\s*(\d+)$`,
  win: String.raw`^win$`,
  nowin: String.raw`^no\s*win$`,
  trigger: String.raw`^trigger(ed)?$`,
  anticipation: String.raw`^anticipation$`,
  line: String.raw`^line:\s*([^x\s]+|\*)\s*x\s*(\d+)$`,
  multiplier: String.raw`^(multiplier|x)\s*(<=|>=|!=|=|<|>)\s*([\d.]+)$`,
  cover: String.raw`^cover:\s*(\d+)$`,
  symbols: String.raw`^(all\s*)?symbols$`,
  // spin (opening the game again with OpenGame's demo balance after a win) until the balance is $0.00
  zerobalance: String.raw`^(zero\s*balance|balance\s*=?\s*\$?0(\.0+)?)$`,
};
