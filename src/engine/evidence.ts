import fs from 'node:fs';
import path from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import type { RoundRecord } from '../core/RoundCheck';

/** RETEST = could not be decided in this run (e.g. a rare symbol did not land): not a failure, re-run or check by hand. */
export type StepStatus = 'PASS' | 'FAIL' | 'SKIPPED' | 'RETEST';

export interface StepResult {
  runId: string;
  browserInstanceId: string;
  browserType: string;
  /** Game screen in use after this step (e.g. "Laptop (1024×576)"). */
  screen: string;
  /** Play window mode after this step, e.g. "Fullscreen + sidebar" ("-" before the game is open). */
  playWindow: string;
  /** Browser page size and scaling, e.g. "1920×1080 @100%". */
  viewport: string;
  testCaseId: string;
  title: string;
  /** GameID of the case (Games sheet). */
  gameId: string;
  stepId: number;
  excelRow: number;
  action: string;
  target: string;
  assert: string;
  expected: string;
  actual: string;
  status: StepStatus;
  error: string;
  durationMs: number;
  screenshot: string;
  description: string;
  executedAt: string;
  /** Game rounds played during this step, each checked against the game's win rules. */
  rounds?: RoundRecord[];
}

/** results folder of this project, or of the tester package (GAMETEST_ROOT). */
export const resultsRoot = () => (process.env.GAMETEST_ROOT?.trim() ? path.resolve(process.env.GAMETEST_ROOT.trim(), 'results') : path.resolve(__dirname, '..', '..', 'results'));
export const runId = () => process.env.RUN_ID ?? 'local';
export const runDir = () => path.join(resultsRoot(), runId());

const safe = (s: string) => s.replace(/[<>:"/\\|?*]+/g, '_');

/** Screenshots and step results for one test case on one browser. */
export class Evidence {
  readonly dir: string;
  readonly steps: StepResult[] = [];

  constructor(
    readonly testInfo: TestInfo,
    readonly label: string,
    readonly testCaseId: string,
  ) {
    this.dir = path.join(runDir(), safe(label), safe(testCaseId));
    fs.mkdirSync(this.dir, { recursive: true });
  }

  /** Full-page screenshot saved to the run folder and attached to the HTML report. Returns its path. */
  async screenshot(page: Page, name: string): Promise<string> {
    const file = path.join(this.dir, safe(name.endsWith('.png') ? name : `${name}.png`));
    const body = await page.screenshot({ path: file }).catch(() => undefined);
    if (!body) return '';
    await this.testInfo.attach(path.basename(file), { body, contentType: 'image/png' });
    return file;
  }

  record(r: StepResult): void {
    this.steps.push(r);
  }

  /** Saves a game's win rules once per run, so Results.xlsx can list paytable lines never seen (Coverage sheet). */
  saveRules(gameId: string, rules: unknown): void {
    const jsonDir = path.join(runDir(), 'json');
    fs.mkdirSync(jsonDir, { recursive: true });
    const file = path.join(jsonDir, `rules__${safe(gameId)}.rules`);
    if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(rules, (_k, v) => (v instanceof Map ? Object.fromEntries(v) : v), 2));
  }

  /** Writes this test's step results as JSON; the global teardown merges them into Results.xlsx. */
  save(): void {
    const jsonDir = path.join(runDir(), 'json');
    fs.mkdirSync(jsonDir, { recursive: true });
    const file = path.join(jsonDir, `${safe(this.label)}__${safe(this.testCaseId)}__${this.testInfo.retry}.json`);
    fs.writeFileSync(file, JSON.stringify(this.steps, null, 2));
  }
}
