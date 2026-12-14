import { describe, expect, it } from "vitest";
import { billingLines, checkPortalPhone, clinicAddress, websiteUrl } from "./account";

describe("portal account", () => {
  it("checks a phone", () => {
    expect(checkPortalPhone("")).toEqual({ phone: null });
    expect(checkPortalPhone("  +1 (604) 555-0199 ")).toEqual({ phone: "+1 (604) 555-0199" });
    expect(checkPortalPhone("call me")).toHaveProperty("error");
    expect(checkPortalPhone("12345")).toHaveProperty("error");
    expect(checkPortalPhone("1".repeat(31))).toHaveProperty("error");
  });
  it("writes the clinic's address and website", () => {
    const c = { name: "C", phone: null, email: null, website: "clinic.ca", address: "1 Main St", city: "Vancouver", region: "BC", postal_code: "V5K 0A1" };
    expect(clinicAddress(c)).toBe("1 Main St, Vancouver, BC V5K 0A1");
    expect(clinicAddress({ ...c, address: null, city: null, region: null, postal_code: null })).toBeNull();
    expect(websiteUrl(c.website)).toBe("https://clinic.ca");
    expect(websiteUrl("http://x.ca")).toBe("http://x.ca");
    expect(websiteUrl(" ")).toBeNull();
  });
  it("says billing honestly", () => {
    expect(billingLines("Rehab Co").join(" ")).toMatch(/Rehab Co/);
    expect(billingLines(null)[0]).toMatch(/your clinic/);
    expect(billingLines(null).join(" ")).toMatch(/Nothing is charged/);
  });
});
