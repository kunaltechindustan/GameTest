import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { env } from '../../config/env';

test('sign in once and save the session', async ({ page, context }) => {
  if (!env.team) throw new Error('Set STUDIO_TEAM in .env first.');
  await page.goto(env.loginUrl);

  console.log(
    '\n>>> Sign in to Stake Engine in the Chrome window that just opened (tick the agreements, then Google).\n' +
      '>>> Nothing else to click: the session is saved automatically as soon as you are logged in.\n',
  );

  // Poll the studio API until the login works (up to the 10 min test timeout).
  const teamGames = `${env.studioUrl}/api/teams/${env.team}/games`;
  for (;;) {
    const res = await page.request.get(teamGames).catch(() => undefined);
    if (res?.status() === 200) break;
    await page.waitForTimeout(2_000);
  }

  // Keep only Stake Engine cookies/storage; drop Google/YouTube account cookies from the file.
  const keep = (domain: string) => /(^|\.)(engine\.io|stake-engine\.com)$/.test(domain.replace(/^\./, '').replace(/^https?:\/\//, ''));
  const state = await context.storageState({ indexedDB: true });
  state.cookies = state.cookies.filter((c) => keep(c.domain));
  state.origins = state.origins.filter((o) => keep(new URL(o.origin).hostname));

  fs.mkdirSync(path.dirname(env.authFile), { recursive: true });
  fs.writeFileSync(env.authFile, JSON.stringify(state, null, 2));
  console.log(`>>> Logged in. Session saved to ${env.authFile}. The browser closes by itself.`);
});
