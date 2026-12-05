// ============================================================
// lib/playbook/placementLines.ts
// ============================================================
// The placement ladder's words (v0.51.0, moved from useInferenceLoop's prerequisite gate): the problem's own message
// first, then its short retry (`retryMessage`, else `buildPrereqRetryMessage`) every PLACEMENT_RETRY_MS while it lasts.
// Pure.
// ============================================================

export const PLACEMENT_RETRY_MS = 8000;

/** What the placement ladder says for a step ("say": the message, "retry": the short repeat); null when silent. */
export function placementLine(step: string, f: { id: string; patientMessage: string; retryMessage?: string } | null | undefined): string | null {
  if (!f) return null;
  const t = step === "say" ? f.patientMessage : step === "retry" ? (f.retryMessage ?? buildPrereqRetryMessage(f.id)) : "";
  return t && t.trim() ? t : null;
}

// Shorter, more specific follow-up for each failure type (the older checks' ids; the positioning coach gives its own).
export function buildPrereqRetryMessage(failureId: string): string {
  switch (failureId) {
    case "coverage_full_body":        return "I still can't see your feet — try stepping a little further back.";
    case "coverage_torso_hips":       return "I still need to see your knees — move the camera down or step back.";
    case "coverage_upper_body":       return "I still can't see your shoulders — step back from the camera.";
    case "posture_must_be_seated":    return "Please sit down in your chair before we start.";
    case "posture_must_be_standing":  return "Please stand up straight before we begin.";
    case "posture_indeterminate":     return "Sit fully back in the chair so I can confirm your position.";
    case "side_landmarks_right":      return "Make sure your full right arm is visible — shoulder to wrist.";
    case "side_landmarks_left":       return "Make sure your full left arm is visible — shoulder to wrist.";
    case "side_landmarks_bilateral":  return "Step back so both arms are fully in frame.";
    case "side_landmarks_bilateral_right": return "Shift slightly left so your right arm is fully visible.";
    case "side_landmarks_bilateral_left":  return "Shift slightly right so your left arm is fully visible.";
    case "bilateral_asymmetry":       return "Centre yourself so both arms are equally in view.";
    default:                          return "Adjust your position so I can see you clearly.";
  }
}

