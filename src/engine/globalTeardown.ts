import { writeResults } from '../excel/resultsWriter';
import { runDir } from './evidence';

/** After the run: merge every test's step results into Results.xlsx. */
export default async function globalTeardown() {
  const file = await writeResults(runDir());
  if (file) console.log(`[excel-runner] Results workbook: ${file}`);
}
