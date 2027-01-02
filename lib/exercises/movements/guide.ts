// ============================================================
// lib/exercises/movements/guide.ts
// ============================================================
// Leena's guide figure, per movement (docs/NEW_EXERCISE.md, step 3). A movement's `guide` part says which figure
// draws it (lib/pose/exampleCard.ts `movement`), how the guide is seen, and two pure functions: what drives the figure
// (`drive`: the demonstration at time t 0..1, or the patient's own reading during a rep) and the caption. Until step 3
// SessionRunner chose all of this from the exercise's name; lib/session/guideFrame.ts now reads it from here.
// Pure. The shared arm helpers are here, used by Arm Raise and Arm Out.
// ============================================================

/** What the guide knows this frame. `feats`: the patient's readings it may mirror. */
export type GuideIn = {
  phase: string;
  /** Lifting, at the top, holding or lowering. */
  active: boolean;
  metric: number | null;
  target: number;
  /** The demonstration's clock, 0 (rest) .. 1 (the target). */
  t: number;
  both: boolean;
  /** The exercise's side ("right", "left", "both"), and the arm the guide shows ("right" or "left"). */
  side: string | undefined;
  armSide: string;
  holdLeft: number | null;
  feats: Partial<Record<string, number | boolean | null | undefined>> | null;
  /** Arms only: Leena leading the range check (0..1), and whether that check is for both arms. */
  reachLift: number | null;
  reachBoth: boolean;
  reaching: boolean;
  reachCaption: string;
  wrongArm: boolean;
  wrongPath: boolean;
  wrongPlane: boolean;
  bent: boolean | null | undefined;
};

/** The figures Leena can demonstrate (lib/pose/exampleCard.ts `movement`), also the rep coach's movements. */
export type Figure = "forward" | "side" | "knee" | "stand" | "bend" | "curl" | "raise" | "squat" | "cross";

export type MovementGuide = {
  /** The figure that draws it (exampleCard `movement`). */
  figure: Figure;
  /** How the guide is seen: "orbit" walks round (side on at the start of a demonstration, facing to show "in front"),
   *  else a fixed angle for one side and for both (0 facing, 90 side on). */
  yaw: "orbit" | { one: number; both: number };
  /** Always seated (a seated exercise), else seated or standing like the patient. */
  alwaysSeated: boolean;
  /** Side on, the guide faces the way the patient faces on the screen. */
  followFacing: boolean;
  /** The figure's drive value (exampleCard `armDeg`), and the left arm's or knee's own when it has one. */
  drive: (g: GuideIn) => number;
  driveLeft: (g: GuideIn) => number | undefined;
  caption: (g: GuideIn) => string;
};

const clamp = (lo: number, hi: number, v: number) => Math.max(lo, Math.min(hi, v));
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const holdWords = (g: GuideIn, otherwise: string) =>
  g.holdLeft !== null ? `Hold… ${Math.max(1, Math.ceil(g.holdLeft / 1000))}` : otherwise;

/** An arm movement's drive: Leena leading the range check, else the patient's arm during a rep (each arm on its own
 *  for both arms), else the demonstration. `feature` is the angle's feature without its side ("ArmElevationDeg"). */
export const armDrive = (feature: string) => (g: GuideIn): number =>
  g.reachLift !== null ? g.reachLift * g.target
  : g.active && g.metric !== null ? clamp(0, 180, g.both ? (num(g.feats?.[`right${feature}`]) ?? g.metric) : g.metric)
  : g.t * g.target;
export const armDriveLeft = (feature: string) => (g: GuideIn): number | undefined =>
  (g.both || g.reachBoth) && g.reachLift !== null ? g.reachLift * g.target
  : g.both && g.active && g.metric !== null ? clamp(0, 180, num(g.feats?.[`left${feature}`]) ?? g.metric)
  : undefined;

/** An arm movement's caption. `out`: out to the side (Arm Out), else forward. */
export const armCaption = (out: boolean, words: { lift: (target: number) => string }) => (g: GuideIn): string =>
  g.reaching ? g.reachCaption
  : g.wrongArm ? `Use your ${g.armSide} arm`
  : g.wrongPath ? (out ? (g.both ? "Lower, then out to the sides" : "Lower, then out to the side") : "Lower, then lift in front")
  : g.wrongPlane ? "Arm in front of you"
  : g.active && g.bent && g.phase !== "lowering" ? "Keep your arm straight"
  : g.phase === "holding" || g.phase === "top" ? holdWords(g, "Hold it there")
  : g.phase === "lowering" ? "Lower slowly"
  : g.phase === "lifting" ? (g.metric !== null && g.metric < g.target ? "Higher…" : "That's it")
  : words.lift(g.target);

export const guideHelpers = { clamp, num, holdWords };
