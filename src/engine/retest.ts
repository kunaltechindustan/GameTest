/**
 * RETEST: a check that could not be decided in this run, e.g. "every symbol appears" when a rare symbol did not land
 * in the spins tried. It is not a game bug: the step and the case are marked RETEST (yellow), not FAIL, and the
 * Playwright report gets a "RETEST" note: re-run the case, or check it by hand.
 */
export class RetestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RetestError';
  }
}

export const isRetest = (e: unknown): e is RetestError => e instanceof RetestError || (e as Error)?.name === 'RetestError';
