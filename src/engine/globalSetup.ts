import fs from 'node:fs';
import { sessionManager } from './sessionManager';
import { runDir } from './evidence';
import { env, workbookPath } from '../../config/env';

/** Before any browser opens: name the run, copy the workbook used, and check the saved login. */
export default async function globalSetup() {
  if (!process.env.RUN_ID) {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    process.env.RUN_ID = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  }
  fs.mkdirSync(runDir(), { recursive: true });
  fs.copyFileSync(workbookPath, `${runDir()}/workbook-used.xlsx`);
  if (!env.team) throw new Error('Settings sheet: Team is empty (the part after /teams/ in the studio URL)');
  await sessionManager.verify();
  console.log(`[excel-runner] Run ${process.env.RUN_ID} -> ${runDir()}`);
}
