// ============================================================
// lib/interpreter/sitDepth.ts
// ============================================================
// v0.168.0 (Test 004, the owner: "Sit to stand did not care how the exercise was done. Even slight bends while standing
// was counted"): the tracker's seated flag comes on once the knees bend, standing or not, so a dip while standing
// (knees to 134-160°, the hips half way down) ended a rep as if the patient had sat. Sitting now also needs the hips
// back most of the way (SIT_SHARE) from where they stood to where they sat at the start. Over the owner's four runs:
// the two with real sits came back 77-100% of the way; Test 004's dips and an earlier run's half sits (knees 128-139°,
// where sitting read 99-109°) 21-67%. Pure: sitDepth.test.ts.
// ============================================================

export const SIT_SHARE = 0.75;

export type SitLevels = { seatHipY?: number | null; standHipY?: number | null };

/** Back on the chair: seated by the tracker and, once both heights have been seen, the hips (picture y, down is larger)
 *  at least SIT_SHARE of the way from standing down to the seat. */
export function sitsDown(isSeated: boolean, hipY: number | null, s: SitLevels): boolean {
  if (!isSeated) return false;
  const seat = s.seatHipY ?? null, stand = s.standHipY ?? null;
  if (hipY === null || seat === null || stand === null || seat - stand < 0.03) return true;
  return hipY >= stand + SIT_SHARE * (seat - stand);
}
