import fs from 'node:fs';
import { request } from '@playwright/test';
import { env } from '../../config/env';

/**
 * Saved login session (created once by `npm run auth`, Stake Engine cookies only).
 * Every browser and context in a run reuses it, so nobody logs in again during a run.
 */
export const sessionManager = {
  file: env.authFile,

  exists(): boolean {
    return fs.existsSync(env.authFile);
  },

  /** storageState option for new contexts (undefined when there is no saved session). */
  storageState(): string | undefined {
    return this.exists() ? env.authFile : undefined;
  },

  /** Checks once, before any browser opens, that the saved session still works for the studio. */
  async verify(): Promise<void> {
    if (!this.exists()) throw new Error(`No saved login session (${env.authFile}). Run: npm run auth`);
    const ctx = await request.newContext({ storageState: env.authFile });
    try {
      const res = await ctx.get(`${env.studioUrl}/api/teams/${env.team}/games`);
      if (res.status() !== 200) throw new Error(`Saved login session has expired (studio answered HTTP ${res.status()}). Run: npm run auth`);
    } finally {
      await ctx.dispose();
    }
  },
};
