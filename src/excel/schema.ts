/** Types for the Excel test controller workbook (test-data/GameAutomation.xlsx). */
import type { GameRules } from '../core/RoundCheck';

export type BrowserType = 'chromium' | 'chrome' | 'msedge' | 'firefox' | 'webkit';

export interface BrowserRow {
  browserInstanceId: string;
  browserType: BrowserType;
  enabled: boolean;
  headless: boolean;
  /** 1 (default) = open the browser maximized at the machine's real screen size and scaling. */
  maximize: boolean;
}

export type LaunchMode = 'GamesList' | 'DirectLink';

export interface GameRow {
  gameId: string;
  gameName: string;
  slug: string;
  startBalance: number;
  launchMode: LaunchMode;
  enabled: boolean;
}

export interface TestCaseRow {
  testCaseId: string;
  title: string;
  gameId: string;
  enabled: boolean;
  tags: string[];
  /** expected run time (minutes) for long cases; their time limit is raised to fit (TestCases EstimatedMin) */
  estimatedMin: number;
  /** free text, e.g. why a long case is switched off */
  notes: string;
}

export type OnFail = 'Stop' | 'Continue';

export interface StepRow {
  /** Excel row number, for error messages. */
  row: number;
  testCaseId: string;
  stepId: number;
  action: string;
  target: string;
  x: string;
  y: string;
  key: string;
  text: string;
  deltaX: number;
  deltaY: number;
  durationMs: number;
  assert: string;
  value: string;
  screenshot: boolean;
  screenshotName: string;
  description: string;
  enabled: boolean;
  onFail: OnFail;
  /** converter rule(s) that made the row (MCPTestConvertor); empty for hand-written rows */
  rule: string;
}

export interface Workbook {
  path: string;
  browsers: BrowserRow[];
  games: GameRow[];
  testCases: TestCaseRow[];
  steps: StepRow[];
  /** Win-tracking rules per GameID (Paytable + GameRules sheets); games without rows are not win-checked. */
  rules: Map<string, GameRules>;
}

export const SHEETS = {
  browsers: 'BrowserConfig',
  games: 'Games',
  testCases: 'TestCases',
  steps: 'MainSheet',
  paytable: 'Paytable',
  gameRules: 'GameRules',
} as const;

export const BROWSER_TYPES: BrowserType[] = ['chromium', 'chrome', 'msedge', 'firefox', 'webkit'];
