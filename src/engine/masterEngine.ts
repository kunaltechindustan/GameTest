import { test, type Page, type TestInfo } from '@playwright/test';
import { env, workbookPath } from '../../config/env';
import { readWorkbook } from '../excel/workbookReader';
import type { BrowserRow, GameRow, StepRow, TestCaseRow, Workbook } from '../excel/schema';
import { dispatch, trackRounds, type RunContext } from './actionDispatcher';
import type { GameRules } from '../core/RoundCheck';
import { Evidence, runId, type StepResult } from './evidence';
import { isRetest } from './retest';
import { describePlayWindow, playWindowState, viewportInfo } from './playWindow';

/** One enabled BrowserConfig row = one Playwright project. Game screen size is chosen by steps (HtmlSelect | Screen). */
export interface RunTarget {
  projectName: string;
  browser: BrowserRow;
}

/** Screen in use until a step picks another one in the play window's Screen menu. */
export const DEFAULT_SCREEN = 'Desktop (studio default)';

export interface RunCase {
  testCase: TestCaseRow;
  game: GameRow;
  steps: StepRow[];
  /** Win-tracking rules of the case's game (Paytable + GameRules sheets), if any. */
  rules?: GameRules;
}

export interface RunPlan {
  workbook: Workbook;
  targets: RunTarget[];
  cases: RunCase[];
}

const list = (v?: string) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/**
 * Reads the workbook and builds what to run: every enabled browser, and every enabled
 * test case with its enabled steps in StepID order.
 * Optional one-run filters: CASES=SR_001,SR_003  TAGS=smoke  BROWSER_IDS=CHROME_01
 * BROWSER_TYPES=msedge,chrome runs the BrowserConfig rows of these types even when Enabled = 0 (per-game run.yaml)
 */
export function buildRunPlan(file = workbookPath): RunPlan {
  const workbook = readWorkbook(file);
  const onlyCases = list(process.env.CASES);
  const onlyTags = list(process.env.TAGS);
  const onlyBrowsers = list(process.env.BROWSER_IDS);
  const byType = list(process.env.BROWSER_TYPES).map((t) => t.toLowerCase());

  const targets = workbook.browsers
    .filter((b) => (byType.length ? byType.includes(b.browserType.toLowerCase()) : b.enabled) && (!onlyBrowsers.length || onlyBrowsers.includes(b.browserInstanceId)))
    .map((browser) => ({ projectName: browser.browserInstanceId, browser }));

  const cases = workbook.testCases
    .filter((t) => t.enabled)
    .filter((t) => !onlyCases.length || onlyCases.includes(t.testCaseId))
    .filter((t) => !onlyTags.length || t.tags.some((tag) => onlyTags.includes(tag)))
    .map((testCase) => ({
      testCase,
      game: workbook.games.find((g) => g.gameId === testCase.gameId)!,
      steps: workbook.steps.filter((s) => s.enabled && s.testCaseId === testCase.testCaseId).sort((a, b) => a.stepId - b.stepId),
      rules: workbook.rules.get(testCase.gameId),
    }))
    .filter((c) => c.steps.length);

  return { workbook, targets, cases };
}

/** True when games run at the same time: browsers side by side (run-suite --parallel) or Settings Workers > 1. */
export const isParallelRun = () => process.env.PARALLEL_RUN === '1' || env.workers > 1;

/**
 * Why a case should not run in a parallel run, or '' when it is safe. Balance checks (balanceDelta,
 * serverBalance, BALANCE) read the one demo wallet every game shares, so another game's bets and wins
 * would make them fail although the game is fine. TestCases tag "serial" forces the same for any case.
 */
export function parallelRisk(c: RunCase): string {
  if (c.testCase.tags.some((t) => /^(serial|no-?parallel)$/i.test(t))) return 'tagged serial';
  const s = c.steps.find((st) => /^(balancedelta|serverbalance|balance)$/i.test(st.assert.trim()));
  return s ? `step ${s.stepId} checks the balance (Assert ${s.assert}); all games share one demo wallet` : '';
}

/** Records a case that was not run because the run is parallel: one SKIPPED row per step, with the reason. */
export function skipForParallel(target: RunTarget, c: RunCase, testInfo: TestInfo, why: string): string {
  const evidence = new Evidence(testInfo, target.projectName, c.testCase.testCaseId);
  const reason = `Skipped: parallel execution may fail (${why}) - run it with --no-parallel (Settings ParallelBrowsers = 0, Workers = 1)`;
  for (const step of c.steps)
    evidence.record({
      runId: runId(),
      browserInstanceId: target.browser.browserInstanceId,
      browserType: target.browser.browserType,
      screen: '',
      playWindow: '-',
      viewport: '',
      testCaseId: step.testCaseId,
      title: c.testCase.title,
      gameId: c.game.gameId,
      stepId: step.stepId,
      excelRow: step.row,
      action: step.action,
      target: step.target,
      assert: step.assert,
      expected: step.value,
      description: step.description,
      executedAt: new Date().toISOString(),
      status: 'SKIPPED',
      actual: '',
      error: reason,
      durationMs: 0,
      screenshot: '',
    });
  evidence.save();
  return reason;
}

/**
 * Runs one test case step by step on an open page. Each step: action -> optional
 * Assert -> optional screenshot -> result row. OnFail=Stop skips the remaining
 * steps; OnFail=Continue keeps going. Throws at the end if any step failed.
 */
export async function runCase(page: Page, target: RunTarget, runCase: RunCase, testInfo: TestInfo): Promise<StepResult[]> {
  const evidence = new Evidence(testInfo, target.projectName, runCase.testCase.testCaseId);
  const ctx: RunContext = { page, target, game: runCase.game, evidence, rules: runCase.rules, rounds: [], vars: { screen: DEFAULT_SCREEN } };
  if (runCase.rules) evidence.saveRules(runCase.game.gameId, runCase.rules);
  const failures: string[] = [];
  const retests: string[] = [];
  let stopped = false;
  let playWindow = '-';
  let viewport = '';

  for (const step of runCase.steps) {
    const base = {
      runId: runId(),
      browserInstanceId: target.browser.browserInstanceId,
      browserType: target.browser.browserType,
      screen: ctx.vars.screen,
      playWindow,
      viewport,
      testCaseId: step.testCaseId,
      title: runCase.testCase.title,
      gameId: runCase.game.gameId,
      stepId: step.stepId,
      excelRow: step.row,
      action: step.action,
      target: step.target || (step.x || step.y ? `${step.x},${step.y}` : step.key || step.text),
      assert: step.assert,
      expected: step.value,
      description: step.description,
      executedAt: new Date().toISOString(),
    };
    if (stopped) {
      evidence.record({ ...base, status: 'SKIPPED', actual: '', error: 'Skipped: an earlier step failed with OnFail=Stop', durationMs: 0, screenshot: '' });
      continue;
    }

    const started = Date.now();
    let status: StepResult['status'] = 'PASS';
    let error = '';
    let actual = '';
    const title = `Step ${step.stepId} ${step.action}${step.target ? ` ${step.target}` : ''}${step.assert ? ` | assert ${step.assert} ${step.value}` : ''}`;
    try {
      actual = (await test.step(title, () => dispatch(step, ctx))) ?? '';
    } catch (e) {
      error = e instanceof Error ? e.message.split('\n').slice(0, 6).join(' ') : String(e);
      if (isRetest(e)) {
        // not decided in this run (rare symbol not seen ...): yellow, not a failure; the next steps still run
        status = 'RETEST';
        retests.push(`step ${step.stepId}: ${error}`);
      } else {
        status = 'FAIL';
        failures.push(`${step.testCaseId} step ${step.stepId} (${step.action}, Excel row ${step.row}): ${error}`);
        if (step.onFail === 'Stop') stopped = true;
      }
    }

    // rounds the game played during this step (also after a failure, e.g. autoplay still running)
    await trackRounds(ctx, step).catch(() => undefined);
    const rounds = ctx.rounds.filter((r) => r.stepId === step.stepId);

    let screenshot = '';
    // Settings > Screenshots: AsSheet = Screenshot column (+ failures), OnFail = failures only, Off = none
    const wantShot = env.screenshots === 'Off' ? false : env.screenshots === 'OnFail' ? status === 'FAIL' : step.screenshot || status === 'FAIL';
    if (wantShot) {
      const name = step.screenshotName || `${String(step.stepId).padStart(2, '0')}-${step.action}${status === 'FAIL' ? '-FAILED' : ''}.png`;
      screenshot = await evidence.screenshot(page, name);
    }
    // layout after the step (cheap checks of the play window's buttons and the page size)
    playWindow = describePlayWindow(await playWindowState(page).catch(() => null));
    viewport = (await viewportInfo(page)) || viewport;
    evidence.record({ ...base, screen: ctx.vars.screen, playWindow, viewport, status, actual, error, durationMs: Date.now() - started, screenshot, ...(rounds.length ? { rounds } : {}) });
  }

  evidence.save();
  // RETEST shows in the Playwright report next to the test (the test itself passes unless a step failed)
  for (const r of retests) testInfo.annotations.push({ type: 'RETEST - re-run or manual observation needed', description: r.slice(0, 400) });
  if (retests.length) console.log(`  RETEST ${runCase.testCase.testCaseId} [${target.projectName}] (not a failure - re-run or check by hand): ${retests[0].slice(0, 220)}`);
  if (failures.length) throw new Error(`${failures.length} step(s) failed:\n${failures.join('\n')}`);
  return evidence.steps;
}
