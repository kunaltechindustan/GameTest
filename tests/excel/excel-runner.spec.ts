/**
 * Generic Excel runner: one test per enabled TestCase, run on every browser x resolution
 * from the workbook (each is a Playwright project). All steps come from MainSheet.
 * No test logic lives here: change the workbook, not this file.
 */
import { test } from '@playwright/test';
import { env } from '../../config/env';
import { createContext, finishContext } from '../../src/engine/contextManager';
import { buildRunPlan, runCase } from '../../src/engine/masterEngine';

const plan = buildRunPlan();

for (const c of plan.cases) {
  const title = `${c.testCase.testCaseId} ${c.testCase.title}`.trim();
  test(title, { tag: [`@${c.testCase.testCaseId}`, ...c.testCase.tags.map((t) => `@${t}`)] }, async ({ browser }, testInfo) => {
    // long cases (TestCases EstimatedMin): time limit = 1.5 x the estimate, never below Settings TestTimeoutMin
    if (c.testCase.estimatedMin > 0) test.setTimeout(Math.max(env.testTimeoutMs, c.testCase.estimatedMin * 1.5 * 60_000));
    const target = plan.targets.find((t) => t.projectName === testInfo.project.name);
    if (!target) throw new Error(`No browser/resolution in the workbook for project ${testInfo.project.name}`);
    const context = await createContext(browser, target, testInfo);
    let failed = false;
    try {
      const page = await context.newPage();
      await runCase(page, target, c, testInfo);
    } catch (e) {
      failed = true;
      throw e;
    } finally {
      await finishContext(context, testInfo, failed);
    }
  });
}
