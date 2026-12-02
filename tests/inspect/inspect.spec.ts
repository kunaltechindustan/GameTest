/**
 * Inspector / recorder for writing Excel steps. Run: npm run inspect
 * Opens the game in Chrome (saved login); every click / key / hover in the game prints a
 * ready MainSheet row (tab-separated: copy the line and paste it into Excel).
 * Close the browser window to finish; all rows are also saved to results/inspector/*.tsv.
 *
 * Options (set before running):  $env:INSPECT_CASE='SR_010'   $env:INSPECT_GAME='Golden Boot - alpha'
 */
import path from 'node:path';
import { test } from '@playwright/test';
import { workbookPath } from '../../config/env';
import { readWorkbook } from '../../src/excel/workbookReader';
import { openFromGamesList } from '../../src/engine/gameLauncher';
import { Inspector } from '../../src/inspector/Inspector';

function gameToOpen(): { name: string; slug: string } {
  const wanted = process.env.INSPECT_GAME?.trim();
  try {
    const games = readWorkbook(workbookPath).games;
    const g = (wanted ? games.find((x) => x.gameName === wanted || x.gameId === wanted) : games.find((x) => x.enabled)) ?? games[0];
    if (g) return { name: g.gameName, slug: g.slug };
  } catch {
    // workbook has problems: fall back to the name given / default game
  }
  const name = wanted || 'Sol Reactor - Beta';
  return { name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') };
}

test('inspector', async ({ page, context }) => {
  test.setTimeout(0);
  const game = gameToOpen();
  const recorder = new Inspector(page, process.env.INSPECT_CASE?.trim() || 'NEW_001');
  await recorder.install(context);

  console.log(`\nOpening "${game.name}" from the studio games list ...`);
  const { panel } = await openFromGamesList(page, game);
  recorder.attach(panel, game.name);
  console.log(
    '\n=== Inspector ready ===\n' +
      'Use the game normally: click buttons, open popups, press keys, rest the mouse on a button to record a hover.\n' +
      'Each step prints a readable line and a tab-separated line - copy the tab-separated line into MainSheet.\n' +
      'Close the browser window when you are done.\n',
  );

  await page.waitForEvent('close', { timeout: 0 });
  const file = recorder.save(path.resolve(__dirname, '..', '..', 'results', 'inspector'));
  console.log(`\nSaved ${recorder.rows.length} rows to ${file}`);
});
