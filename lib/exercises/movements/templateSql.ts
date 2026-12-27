// ============================================================
// lib/exercises/movements/templateSql.ts
// ============================================================
// Step 5 (docs/NEW_EXERCISE.md): the template generated from the definition. A movement's file gives its template rows
// (`templates`); this writes the migration that adds them to public.exercise_templates, so the values the app is tested
// with (the pretend patient reads the same rows) are the values the database gets. Run it with
// scripts/template-sql.ts. Each insert is guarded by `where not exists` (running it twice adds nothing), and the
// exercise type check is rewritten to allow every type the app knows.
// Pure. Tested by templateSql.test.ts.
// ============================================================

import { REGISTRY } from "./index";
import type { MovementDef, Side, TemplateRow } from "./types";

/** Every exercise_type the database allows: today's types, the legacy ones (knee_flexion, custom) and each movement's. */
export const LEGACY_TYPES = ["shoulder_flexion", "shoulder_abduction", "sit_to_stand", "knee_extension", "knee_flexion", "side_bend", "custom"];
export function exerciseTypes(): string[] {
  const out = [...LEGACY_TYPES];
  for (const m of REGISTRY) for (const r of templateRows(m)) if (!out.includes(r.exercise_type)) out.splice(out.length - 1, 0, r.exercise_type);
  return out;
}

/** The movement's template rows, one per slug that has one, in the order of its slugs. */
export function templateRows(m: MovementDef): TemplateRow[] {
  if (!m.templates) return [];
  const out: TemplateRow[] = [];
  for (const side of Object.keys(m.slugs) as Array<Side | "alternating">) {
    const row = m.templates(side);
    if (row) out.push(row);
  }
  return out;
}

const COLUMNS: Array<keyof TemplateRow> = [
  "slug", "clinical_name", "display_name", "exercise_type", "description", "clinical_objective", "default_reps",
  "default_hold_ms", "default_rest_ms", "target_metric_degrees", "bilateral", "coaching_strings", "measurement_spec",
  "plane_of_motion", "laterality", "coaching_persona", "coaching_focus", "rom_start_degrees", "rom_norm_degrees",
  "rom_max_degrees", "rom_acceptable_min", "patient_position", "camera_position", "rom_unit", "required_coverage",
];

const text = (s: string) => `'${s.replace(/'/g, "''")}'`;
function literal(v: unknown): string {
  if (typeof v === "string") return text(v);
  if (typeof v === "number") { if (!Number.isFinite(v)) throw new Error(`not a number: ${v}`); return String(v); }
  if (typeof v === "boolean") return v ? "true" : "false";
  return `${text(JSON.stringify(v))}::jsonb`;
}

/** The insert for one row (only when its slug isn't there yet). */
export function insertSql(r: TemplateRow): string {
  return [
    `insert into public.exercise_templates`,
    `  (is_vanilla, ${COLUMNS.join(", ")})`,
    `select true, ${COLUMNS.map((c) => literal(r[c])).join(",\n  ")}`,
    `where not exists (select 1 from public.exercise_templates t where t.slug = ${text(r.slug)});`,
  ].join("\n");
}

/** The whole migration for a movement: a header, the exercise type check, then each row's insert. */
export function templateSql(m: MovementDef, note: string): string {
  const rows = templateRows(m);
  if (!rows.length) throw new Error(`${m.movement} has no templates`);
  const types = exerciseTypes();
  return [
    `-- ${note}`,
    `-- Generated from lib/exercises/movements/ (${m.movement}) by scripts/template-sql.ts: change the movement's file and`,
    `-- generate again rather than editing this by hand.`,
    ``,
    `alter table public.exercise_templates drop constraint if exists exercise_templates_exercise_type_check;`,
    `alter table public.exercise_templates add constraint exercise_templates_exercise_type_check`,
    `  check (exercise_type = any (array[${types.map(text).join(", ")}]));`,
    ``,
    ...rows.map(insertSql).flatMap((s) => [s, ""]),
  ].join("\n");
}
