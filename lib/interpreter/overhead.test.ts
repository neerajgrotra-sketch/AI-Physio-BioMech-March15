import { describe, expect, it } from "vitest";
import { DEFAULT_FORM, OVERHEAD_DEG, sidewaysAtTop } from "./formSettings";

// v0.164.1 (run A-38ECBED2, the owner: "why does coach say no when they raise their hand very high?").
describe("the sideways check at the top of a forward raise", () => {
  it("is judged below overhead: a high sideways reading there is out to the side", () => {
    expect(sidewaysAtTop(DEFAULT_FORM, "right", 90, 110)).toBe(true);
    expect(sidewaysAtTop(DEFAULT_FORM, "right", 60, 110)).toBe(false);
  });

  it("is not judged once the arm is nearly overhead, where the reading means nothing (81-100° at 148-157° in that run)", () => {
    expect(OVERHEAD_DEG).toBeLessThanOrEqual(130);
    for (const [plane, elev] of [[96.6, 147.8], [99.8, 146.6], [80.1, 139.7], [89.2, 129.7]]) expect(sidewaysAtTop(DEFAULT_FORM, "right", plane, elev)).toBe(false);
  });

  it("with no reading, nothing is said", () => {
    expect(sidewaysAtTop(DEFAULT_FORM, "left", null, 100)).toBe(false);
    expect(sidewaysAtTop(DEFAULT_FORM, "left", 90, null)).toBe(true);
  });
});
