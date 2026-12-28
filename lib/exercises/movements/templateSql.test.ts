// Step 5: the template generated from the definition (templateSql.ts).
import { describe, expect, it } from "vitest";
import { REGISTRY } from "./index";
import { elbowFlexion } from "./elbowFlexion";
import { shoulderFlexion } from "./shoulderFlexion";
import { exerciseTypes, insertSql, LEGACY_TYPES, templateRows, templateSql } from "./templateSql";
import type { TemplateRow } from "./types";

describe("templates generated from the movement files", () => {
  it("the bicep curl gives one row per side (and both, v0.160.0), the alternating raise one row", () => {
    expect(templateRows(elbowFlexion).map((r) => r.slug)).toEqual(["elbow_flexion_right", "elbow_flexion_left", "elbow_flexion_bilateral"]);
    expect(templateRows(shoulderFlexion).map((r) => r.slug)).toEqual(["shoulder_flexion_alternating"]);
  });

  it("every type the database already allowed stays allowed, and the curl's is added before custom", () => {
    const t = exerciseTypes();
    for (const x of LEGACY_TYPES) expect(t).toContain(x);
    expect(t).toContain("elbow_flexion");
    expect(t[t.length - 1]).toBe("custom");
    expect(new Set(t).size).toBe(t.length);
  });

  it("the migration rewrites the type check and inserts each row only once", () => {
    const sql = templateSql(elbowFlexion, "note");
    expect(sql).toContain("drop constraint if exists exercise_templates_exercise_type_check");
    expect(sql.match(/insert into public\.exercise_templates/g)).toHaveLength(3);
    expect(sql).toContain("where not exists (select 1 from public.exercise_templates t where t.slug = 'elbow_flexion_left');");
    expect(sql).toContain('"correction_height":"Curl your hand up a little more, towards your shoulder."');
  });

  it("quotes are escaped and JSON goes in as jsonb", () => {
    const row = { ...templateRows(elbowFlexion)[0], description: "Don't rush" } as TemplateRow;
    const sql = insertSql(row);
    expect(sql).toContain("'Don''t rush'");
    expect(sql).toMatch(/'\{"intro":.*\}'::jsonb/);
  });

  it("a movement without templates says so", () => {
    const none = REGISTRY.find((m) => !m.templates)!;
    expect(() => templateSql(none, "x")).toThrow(/no templates/);
  });

  it("every row has every column, with sane numbers", () => {
    for (const m of REGISTRY) for (const r of templateRows(m)) {
      expect(r.default_reps).toBeGreaterThan(0);
      expect(r.rom_start_degrees).toBeLessThan(r.rom_norm_degrees);
      expect(r.rom_norm_degrees).toBeLessThanOrEqual(r.rom_max_degrees);
      expect(Object.values(r).every((v) => v !== undefined && v !== null)).toBe(true);
    }
  });
});
