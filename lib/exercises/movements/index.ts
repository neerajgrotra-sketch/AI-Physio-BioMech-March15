// ============================================================
// lib/exercises/movements/index.ts
// ============================================================
// The registry (docs/NEW_EXERCISE.md, step 1): every movement the app knows, one file each. Adding a
// movement is adding its file and one line here; movements.test.ts checks each one is whole and agrees with the code.
// ============================================================

import type { MovementDef } from "./types";
import { shoulderFlexion } from "./shoulderFlexion";
import { shoulderAbduction } from "./shoulderAbduction";
import { kneeExtension } from "./kneeExtension";
import { sideBend } from "./sideBend";
import { sitToStand } from "./sitToStand";
import { elbowFlexion } from "./elbowFlexion";
import { hipFlexion } from "./hipFlexion";
import { miniSquat } from "./miniSquat";
import { elbowToKnee } from "./elbowToKnee";

export const REGISTRY: readonly MovementDef[] = [shoulderFlexion, shoulderAbduction, kneeExtension, sideBend, sitToStand, elbowFlexion, hipFlexion, miniSquat, elbowToKnee];

export * from "./types";
