// This is the configuration file for the GameTest project. It reads settings from a .env file and an Excel workbook, providing default values and environment variable overrides for various test parameters.
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { readXlsxSync } from '../src/excel/xlsxSync';


// GAMETEST_ROOT: the tester package folder (results, .auth); otherwise this project folder
const root = path.resolve(process.env.GAMETEST_ROOT?.trim() || path.resolve(__dirname, '..'));
dotenv.config({ path: path.join(root, '.env'), quiet: true });


export const workbookPath = path.resolve(process.env.WORKBOOK?.trim() || path.join(root, 'test-data', 'GameAutomation.xlsx'));

function readSettings(): Record<string, string> {
  if (!fs.existsSync(workbookPath)) return {};
  const sheet = [...readXlsxSync(workbookPath).entries()].find(([name]) => name.toLowerCase() === 'settings')?.[1] ?? [];
  const out: Record<string, string> = {};
  for (const row of sheet.slice(1)) if (row?.[0]) out[row[0].trim().toLowerCase()] = (row[1] ?? '').trim();
  return out;
}

const settings = readSettings();
const get = (key: string, envName: string, fallback: string) => process.env[envName]?.trim() || settings[key.toLowerCase()] || fallback;
const num = (key: string, envName: string, fallback: number) => {
  const n = Number(get(key, envName, String(fallback)));
  return Number.isFinite(n) ? n : fallback;
};
const mode = <T extends string>(key: string, envName: string, allowed: T[], fallback: T): T => {
  const v = get(key, envName, fallback).toLowerCase();
  return allowed.find((a) => a.toLowerCase() === v) ?? fallback;
};

export const env = {
  workbookPath,
  studioUrl: get('StudioURL', 'STUDIO_URL', 'https://studio.engine.io').replace(/\/$/, ''),
  team: get('Team', 'STUDIO_TEAM', ''),
  loginUrl: get('LoginURL', 'LOGIN_URL', 'https://stake-engine.com/signin'),
  currency: get('Currency', 'CURRENCY', 'USD'),
  language: get('Language', 'LANGUAGE', 'en'),

  /** test cases at the same time inside ONE browser (ParallelBrowsers in the Settings sheet runs browsers side by side: scripts/run-suite.cjs) */
  workers: Math.max(1, num('Workers', 'WORKERS', 1)),
  retries: Math.max(0, num('Retries', 'RETRIES', 0)),
  testTimeoutMs: num('TestTimeoutMin', 'TEST_TIMEOUT_MIN', 15) * 60_000,
  assertTimeoutMs: num('AssertTimeoutMs', 'ASSERT_TIMEOUT_MS', 10_000),
  actionTimeoutMs: num('ActionTimeoutMs', 'ACTION_TIMEOUT_MS', 15_000),
  screenshots: mode('Screenshots', 'SCREENSHOTS', ['AsSheet', 'OnFail', 'Off'], 'AsSheet'),
  /**
   * Play window mode right after OpenGame (a PlayWindow step can change it later):
   * Auto = Fullscreen when the game's Screen size fits the window, otherwise Normal (which then fills the window).
   */
  playWindowDefault: mode('PlayWindowDefault', 'PLAY_WINDOW_DEFAULT', ['Auto', 'Fullscreen', 'Normal'], 'Auto'),
  trace: mode('Trace', 'TRACE', ['OnFail', 'Always', 'Off'], 'OnFail'),
  video: mode('Video', 'VIDEO', ['OnFail', 'Always', 'Off'], 'Off'),

  /** Browser window (viewport) for every run, "1920x1080". Game screen size is picked in steps via the Screen menu. */
  windowSize: (() => {
    const [w, h] = get('WindowSize', 'WINDOW_SIZE', '1920x1080').toLowerCase().split(/[x×*]/).map((v) => Number(v.trim()));
    return w > 0 && h > 0 ? { width: w, height: h } : { width: 1920, height: 1080 };
  })(),

  isCI: !!process.env.CI,
  authFile: path.join(root, '.auth', 'state.json'),
};

export const recordMode = (v: 'OnFail' | 'Always' | 'Off') => ({ OnFail: 'retain-on-failure', Always: 'on', Off: 'off' } as const)[v];
