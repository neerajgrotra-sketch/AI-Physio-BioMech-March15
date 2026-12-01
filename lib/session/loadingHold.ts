// How long the session loading screen stays up once the page is ready (v0.28.5): at least MIN_MS since the page
// began loading, then a FADE_MS fade. Pure; used by components/session/LoadingHold.tsx. Tested by loadingHold.test.ts.
export const MIN_MS = 2200;
export const FADE_MS = 500;

/** What's left of `min` since the page began loading (never negative). */
export function holdFor(sincePageStartMs: number, min = MIN_MS): number {
  return Math.max(0, min - Math.max(0, sincePageStartMs));
}
