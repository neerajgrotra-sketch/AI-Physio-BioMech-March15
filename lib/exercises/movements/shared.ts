// ============================================================
// lib/exercises/movements/shared.ts
// ============================================================
// Words and side lists more than one movement uses (moved from lib/exercises/rulebook.ts).
// ============================================================

import type { Side, Words } from "./types";

export const ONE: readonly Side[] = ["right", "left"];
export const ALL: readonly Side[] = ["right", "left", "both"];
export const BOTH: readonly Side[] = ["both"];

export const height: Words = { from: "strings", key: "failedHeight", fallback: "Lift a little higher." };
export const holdW: Words = { from: "strings", key: "failedHold", fallback: "Hold for the full duration." };
export const balance: Words = { from: "strings", key: "failedBalance", fallback: "Keep your posture steady." };
// v0.122.0 (R2): templates rarely have correction_isolation, and nothing was said; now the app's own line.
export const isolation: Words = { from: "strings", key: "failedIsolation", fallback: "Keep your other arm resting by your side." };
// v0.122.0 (R2): "arms uneven" was said with the height line ("Lift a little higher."); now its own.
export const unevenArms: Words = { from: "code", text: { both: "Lift both arms together, to the same height." } };
export const unevenLegs: Words = { from: "code", text: { both: "Straighten both legs together." } };
export const unevenStand: Words = { from: "code", text: { both: "Push up evenly through both legs." } };
export const all3 = (t: string): Partial<Record<Side, string>> => ({ right: t, left: t, both: t });
export const straightArm: Words = { from: "code", text: { right: "Keep your arm straight, and lift it from the shoulder.", left: "Keep your arm straight, and lift it from the shoulder.", both: "Keep your arm straight, and lift it from the shoulder." } };

