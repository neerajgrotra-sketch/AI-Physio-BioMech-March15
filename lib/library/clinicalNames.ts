// ============================================================
// lib/library/clinicalNames.ts
// ============================================================
// Clinical names for the exercise templates, for the admin's Movement Library (the owner's request: the proper
// clinical name first, the simple name the patient hears underneath). Worked out from the slug, so a clinic's own
// template with a known slug gets one too; anything else keeps its own name.
// Pure. Tested by clinicalNames.test.ts.
// ============================================================

type Side = "right" | "left" | "bilateral" | null;

const MOVEMENTS: Array<{ prefix: string; name: string; region: string }> = [
  { prefix: "shoulder_flexion", name: "Shoulder Flexion", region: "Shoulder" },
  { prefix: "shoulder_abduction", name: "Shoulder Abduction", region: "Shoulder" },
  { prefix: "knee_extension", name: "Seated Knee Extension", region: "Knee" },
  { prefix: "standing_side_bend", name: "Lateral Trunk Flexion", region: "Trunk" },
  { prefix: "sit_to_stand", name: "Sit-to-Stand", region: "Functional" },
];

function sideOf(slug: string): Side {
  const m = /_(right|left|bilateral)$/.exec(slug);
  return m ? (m[1] as Side) : null;
}

/** The clinical name, e.g. "Shoulder Abduction (Left)", "Bilateral Shoulder Flexion", or null when the slug is unknown. */
export function clinicalName(slug: string): string | null {
  const m = MOVEMENTS.find((x) => slug === x.prefix || slug.startsWith(`${x.prefix}_`));
  if (!m) return null;
  // v0.58.0: left and right in turn.
  if (slug.endsWith("_alternating")) return `${m.name} (Alternating Left and Right)`;
  const side = sideOf(slug);
  if (side === "bilateral") return `Bilateral ${m.name}`;
  if (side) return `${m.name} (${side === "right" ? "Right" : "Left"})`;
  return m.name;
}

/** The body region, for grouping: Shoulder, Knee, Trunk, Functional, or Other. */
export function regionOf(slug: string): string {
  return MOVEMENTS.find((x) => slug === x.prefix || slug.startsWith(`${x.prefix}_`))?.region ?? "Other";
}

/** What to show: the clinical name as the title, the template's own (simple) name under it when it differs. */
export function templateNames(t: { slug: string; display_name: string }): { title: string; simple: string | null } {
  const c = clinicalName(t.slug);
  if (!c || c.toLowerCase() === t.display_name.toLowerCase()) return { title: c ?? t.display_name, simple: null };
  return { title: c, simple: t.display_name };
}

/** One line, e.g. "Shoulder Abduction (Left) · Left Arm Out". */
export function templateLine(t: { slug: string; display_name: string }): string {
  const n = templateNames(t);
  return n.simple ? `${n.title} · ${n.simple}` : n.title;
}
