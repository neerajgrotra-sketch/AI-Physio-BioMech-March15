// Engine step 1: short ways to write a movement's `behaviours` (types.ts BehaviourDecl).
import type { BehaviourDecl, Proof } from "./types";
export const works = (proof: Proof, why?: string): BehaviourDecl => (why ? { s: "works", proof, why } : { s: "works", proof });
export const unreliable = (proof: Proof, why: string): BehaviourDecl => ({ s: "unreliable", proof, why });
export const missing = (why: string): BehaviourDecl => ({ s: "missing", why });
export const na = (why: string): BehaviourDecl => ({ s: "n/a", why });
// Reasons said the same way across movements.
export const ONE_LIMB = na("one side: there's no second side to keep together");
export const BOTH_MOVE = na("both sides move: there's no wrong side");
export const FROM_HANGING = na("it starts from the arm hanging, so nothing starts bent");
export const STAYS_SIDE_ON = missing("a both-sides exercise: she stays side on");
export const FACES_ONLY = missing("she faces the patient throughout (it reads best from the front) and doesn't walk round");
export const NOT_GRADED = missing("not graded yet (docs/GRADED_REPS.md step 5)");
