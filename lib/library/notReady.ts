// ============================================================
// lib/library/notReady.ts
// ============================================================
// v0.167.2: exercises kept out of the protocol builder until the coach can check them properly. Each has the reason.
// They stay in the database (old protocols and sessions still name them); they just can't be picked for a new one.
// Pure: notReady.test.ts.
// ============================================================

export const NOT_READY: Readonly<Record<string, string>> = {
  // The owner's Test 002 (30 Dec): six one-arm curls counted as full. Filmed side on, the far arm hides behind the body
  // (seen in 1-2% of frames, v0.160.0), so one arm curling alone is only caught while the other is seen hanging.
  elbow_flexion_bilateral: "The far arm can't be seen side on, so one arm curling alone isn't caught.",
};

export const isReady = (slug: string | null | undefined): boolean => !slug || !(slug in NOT_READY);
