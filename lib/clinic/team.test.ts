import { describe, expect, it } from "vitest";
import {
  addressLine, adminGuard, careTeamLine, caseloads, checkAccount, checkClinic, checkInvite, checkPassword, clinicForm,
  filterPatients, initialsOf, sortStaff, staffState, type CareLink, type StaffRow,
} from "@/lib/clinic/team";

const staff = (s: Partial<StaffRow>): StaffRow => ({ id: "a", full_name: "Ann Lee", role: "physio", title: null, email: "ann@x.ca", phone: null, active: true, invited_at: null, joined_at: "2026-12-01T00:00:00Z", ...s });

describe("the clinic", () => {
  it("cleans and checks the form", () => {
    const r = checkClinic({ ...clinicForm(null), name: "  Bloor  Physio ", email: "Front@Bloor.CA", website: "bloorphysio.ca", postal_code: "m5s 1a1", city: "Toronto", region: "ON", address: "1 Bloor St" });
    expect(r).toMatchObject({ row: { name: "Bloor Physio", email: "front@bloor.ca", website: "https://bloorphysio.ca", postal_code: "M5S 1A1", country_code: "CA", timezone: "America/Toronto", phone: null } });
    expect(addressLine((r as any).row)).toBe("1 Bloor St, Toronto, ON M5S 1A1");
  });
  it("refuses a missing name, a bad email or time zone", () => {
    expect(checkClinic({ ...clinicForm(null), name: "" })).toHaveProperty("error");
    expect(checkClinic({ ...clinicForm(null), name: "X", email: "nope" })).toHaveProperty("error");
    expect(checkClinic({ ...clinicForm(null), name: "X", timezone: "Mars/Base" })).toHaveProperty("error");
  });
});

describe("the team", () => {
  it("states", () => {
    expect(staffState(staff({}))).toBe("active");
    expect(staffState(staff({ joined_at: null, invited_at: "2026-12-05T00:00:00Z" }))).toBe("invited");
    expect(staffState(staff({ active: false }))).toBe("inactive");
  });
  it("sorts active admins first, then invited, then inactive", () => {
    const rows = [staff({ id: "i", active: false }), staff({ id: "p", full_name: "Zed" }), staff({ id: "n", joined_at: null }), staff({ id: "ad", role: "clinic_admin", full_name: "Zoe" })];
    expect(sortStaff(rows).map((r) => r.id)).toEqual(["ad", "p", "n", "i"]);
  });
  it("checks an invite", () => {
    expect(checkInvite({ full_name: " Sam  Ray ", email: "SAM@x.ca", role: "physio", title: "Doctor" })).toEqual({ row: { full_name: "Sam Ray", email: "sam@x.ca", role: "physio", title: "Doctor" } });
    expect(checkInvite({ full_name: "Sam", email: "sam", role: "physio", title: "" })).toHaveProperty("error");
    expect(checkInvite({ full_name: "Sam", email: "s@x.ca", role: "super_admin" as any, title: "" })).toHaveProperty("error");
  });
  it("keeps an active admin", () => {
    const team = [staff({ id: "a", role: "clinic_admin" }), staff({ id: "b" })];
    expect(adminGuard(team, "a", { role: "physio" })).toMatch(/at least one/);
    expect(adminGuard(team, "a", { active: false })).toMatch(/at least one/);
    expect(adminGuard(team, "b", { role: "clinic_admin" })).toBeNull();
    expect(adminGuard([...team, staff({ id: "c", role: "clinic_admin" })], "a", { active: false })).toBeNull();
  });
  it("initials", () => {
    expect(initialsOf("ann marie lee")).toBe("AM");
    expect(initialsOf("")).toBe("?");
  });
});

describe("care teams", () => {
  const links: CareLink[] = [
    { patient_id: "p1", physio_id: "a", is_primary: false },
    { patient_id: "p1", physio_id: "b", is_primary: true },
    { patient_id: "p2", physio_id: "a", is_primary: true },
  ];
  const patients = [{ id: "p1" }, { id: "p2" }, { id: "p3" }];
  it("names the team, the primary first", () => {
    expect(careTeamLine(links, "p1", { a: "Ann", b: "Ben" })).toBe("Ben (primary), Ann");
    expect(careTeamLine(links, "p2", { a: "Ann" })).toBe("Ann");
    expect(careTeamLine(links, "p3", {})).toBe("No physio assigned");
  });
  it("filters", () => {
    expect(filterPatients(patients, links, "mine", "b").map((p) => p.id)).toEqual(["p1"]);
    expect(filterPatients(patients, links, { physio: "a" }, null).map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(filterPatients(patients, links, "none", null).map((p) => p.id)).toEqual(["p3"]);
    expect(filterPatients(patients, links, "all", null)).toHaveLength(3);
  });
  it("caseloads", () => {
    expect(caseloads(links)).toEqual({ a: 2, b: 1 });
  });
});

describe("account", () => {
  it("checks", () => {
    expect(checkAccount({ full_name: "", title: "", phone: "" })).toHaveProperty("error");
    expect(checkAccount({ full_name: "Ann", title: "", phone: " 416 " })).toEqual({ row: { full_name: "Ann", title: null, phone: "416" } });
    expect(checkPassword("short", "short")).toMatch(/8/);
    expect(checkPassword("longenough", "different")).toMatch(/match/);
    expect(checkPassword("longenough", "longenough")).toBeNull();
  });
});
