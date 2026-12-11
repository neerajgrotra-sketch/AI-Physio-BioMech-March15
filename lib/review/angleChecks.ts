// ============================================================
// lib/review/angleChecks.ts: the app's angles against an instrument (v0.76.0)
// ============================================================
// The physio validating the measured angles holds a goniometer (or an inclinometer) on the patient while the session
// shows the angles (Coach Lab `showAnglesLive`). A press of 📏 Check keeps the app's readings at that moment
// (`snapshotOf`: every joint the exercise shows, the number the reps are counted with, the view, posture and rep
// stage, and the 17 body points); the physio types the instrument's reading for one joint, and it is saved
// (app/api/session/angle-check, `cleanCheck`, table angle_checks). Then `agreementOf` / `summarise` say how far off the
// camera is per exercise, joint, view and posture: the mean difference (app − instrument: the bias), the mean absolute
// difference, the 95% limits of agreement (Bland and Altman: bias ± 1.96 SD) and the share within 5° and 10°.
// A side bend's lean is compared as a size, whatever the side (the instrument reads the lean, not its direction).
// Pure: no DOM, no database.
// ============================================================

import { angleRows, angleValues, rowNotes } from "@/lib/review/angleSet";

export const INSTRUMENTS = ["goniometer", "inclinometer", "other"] as const;
export type Instrument = (typeof INSTRUMENTS)[number];
export const INSTRUMENT_WORDS: Record<Instrument, string> = { goniometer: "Goniometer", inclinometer: "Inclinometer", other: "Other" };
export const MAX_NOTE = 300;

export type SnapReading = { key: string; label: string; deg: number | null; counted: boolean; src: string | null; trunk: boolean };
export type Snapshot = {
  slug: string; takenAt: number; readings: SnapReading[]; counted: number | null;
  view: string | null; posture: string | null; phase: string | null;
  points: Array<[number, number, number]> | null;
};

type Arm = { elbowDeg: number | null } | null;
const round1 = (v: number) => Math.round(v * 10) / 10;

/** The app's readings at this moment, for the joints the exercise shows. */
export function snapshotOf(slug: string, at: number, f: Record<string, unknown> | null, w3: { right: Arm; left: Arm } | null,
  extra: { counted: number | null; view?: string | null; posture?: string | null; phase?: string | null; points?: Array<[number, number, number]> | null }): Snapshot {
  const rows = angleRows(slug);
  const values = angleValues(slug, f, w3);
  const notes = rowNotes(rows, { right: w3?.right?.elbowDeg != null, left: w3?.left?.elbowDeg != null });
  return {
    slug, takenAt: at,
    readings: rows.map((r, i) => ({
      key: r.key, label: r.label, deg: values[i] == null ? null : round1(values[i] as number), counted: r.counted, src: notes[i], trunk: r.kind === "trunk",
    })),
    counted: extra.counted == null ? null : round1(extra.counted),
    view: extra.view ?? null, posture: extra.posture ?? null, phase: extra.phase ?? null, points: extra.points ?? null,
  };
}

/** The joint to offer first: the counted one that is seen, else the first seen. */
export function defaultJoint(s: Snapshot): string | null {
  return (s.readings.find((r) => r.counted && r.deg != null) ?? s.readings.find((r) => r.deg != null) ?? null)?.key ?? null;
}

/** The difference app − instrument; a lean compared as a size. */
export function diffOf(app: number, instrument: number, trunk: boolean): number {
  return trunk ? Math.abs(app) - Math.abs(instrument) : app - instrument;
}

export type CheckInput = {
  slug: string; takenAt: number; joint: string; instrument: Instrument; instrumentDeg: number; note: string | null;
  readings: SnapReading[]; counted: number | null; view: string | null; posture: string | null; phase: string | null;
  points: Array<[number, number, number]> | null;
};

const SHORT = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
const NUM = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A check sent from the session screen, checked: the joint must be one the exercise shows, the instrument known, the
 *  reading a number, the time near now. Null when it isn't usable. */
export function cleanCheck(b: any, now: number): (CheckInput & { label: string; appDeg: number | null }) | null {
  if (!b || typeof b !== "object") return null;
  const slug = SHORT(b.slug, 80);
  if (!slug) return null;
  const rows = angleRows(slug);
  const row = rows.find((r) => r.key === b.joint);
  if (!row) return null;
  if (!INSTRUMENTS.includes(b.instrument)) return null;
  const instrumentDeg = NUM(b.instrumentDeg);
  if (instrumentDeg === null || instrumentDeg < -180 || instrumentDeg > 360) return null;
  const takenAt = NUM(b.takenAt);
  if (takenAt === null || Math.abs(now - takenAt) > 24 * 3600_000) return null;
  const given: any[] = Array.isArray(b.readings) ? b.readings : [];
  const readings: SnapReading[] = rows.map((r) => {
    const g = given.find((x) => x && x.key === r.key);
    const deg = NUM(g?.deg);
    return { key: r.key, label: r.label, deg: deg === null ? null : round1(deg), counted: r.counted, src: SHORT(g?.src, 8), trunk: r.kind === "trunk" };
  });
  const points = Array.isArray(b.points) && b.points.length <= 40
    && b.points.every((p: unknown) => Array.isArray(p) && p.length === 3 && p.every((x) => typeof x === "number" && Number.isFinite(x)))
    ? (b.points as Array<[number, number, number]>).map((p) => p.map((x) => Math.round(x * 10000) / 10000) as [number, number, number]) : null;
  const counted = NUM(b.counted);
  return {
    slug, takenAt, joint: row.key, label: row.label, instrument: b.instrument, instrumentDeg: round1(instrumentDeg),
    note: SHORT(b.note, MAX_NOTE), readings, counted: counted === null ? null : round1(counted),
    appDeg: readings.find((r) => r.key === row.key)?.deg ?? null,
    view: SHORT(b.view, 12), posture: SHORT(b.posture, 12), phase: SHORT(b.phase, 12), points,
  };
}

export type Agreement = {
  n: number; bias: number | null; meanAbs: number | null; sd: number | null;
  loa: [number, number] | null; within5: number | null; within10: number | null;
};

/** How differences (app − instrument) agree: the bias, mean absolute difference, 95% limits of agreement, shares within
 *  5° and 10°. The SD and limits need two or more. */
export function agreementOf(diffs: number[]): Agreement {
  const n = diffs.length;
  if (!n) return { n: 0, bias: null, meanAbs: null, sd: null, loa: null, within5: null, within10: null };
  const bias = diffs.reduce((a, d) => a + d, 0) / n;
  const meanAbs = diffs.reduce((a, d) => a + Math.abs(d), 0) / n;
  const sd = n > 1 ? Math.sqrt(diffs.reduce((a, d) => a + (d - bias) ** 2, 0) / (n - 1)) : null;
  return {
    n, bias: round1(bias), meanAbs: round1(meanAbs), sd: sd === null ? null : round1(sd),
    loa: sd === null ? null : [round1(bias - 1.96 * sd), round1(bias + 1.96 * sd)],
    within5: diffs.filter((d) => Math.abs(d) <= 5).length / n,
    within10: diffs.filter((d) => Math.abs(d) <= 10).length / n,
  };
}

/** A saved check as read back (angle_checks row). */
export type StoredCheck = {
  id: string; session_id: string; exercise_slug: string; taken_at: string; joint: string; label: string;
  app_deg: number | null; counted_deg: number | null; instrument: string; instrument_deg: number;
  view: string | null; posture: string | null; phase: string | null; note: string | null; app_version?: string | null;
};

export const isTrunk = (c: { joint: string }) => c.joint.startsWith("trunk");
export const checkDiff = (c: StoredCheck): number | null => (c.app_deg == null ? null : round1(diffOf(c.app_deg, c.instrument_deg, isTrunk(c))));

export type Group = { joint: string; label: string; view: string; posture: string; agreement: Agreement };

/** Agreement per joint, view and posture, then per joint overall ("all"). Checks the app couldn't read are left out. */
export function summarise(checks: StoredCheck[]): Group[] {
  const groups = new Map<string, { joint: string; label: string; view: string; posture: string; diffs: number[] }>();
  const add = (k: string, c: StoredCheck, view: string, posture: string, d: number) => {
    const g = groups.get(k) ?? { joint: c.joint, label: c.label, view, posture, diffs: [] };
    g.diffs.push(d); groups.set(k, g);
  };
  for (const c of checks) {
    const d = checkDiff(c); if (d === null) continue;
    const view = c.view ?? "?", posture = c.posture ?? "?";
    add(`${c.joint}|all|all`, c, "all", "all", d);
    add(`${c.joint}|${view}|${posture}`, c, view, posture, d);
  }
  return Array.from(groups.values())
    .filter((g, _i, all) => g.view === "all" || all.filter((o) => o.joint === g.joint && o.view !== "all").length > 1)
    .sort((a, b) => a.label.localeCompare(b.label) || (a.view === "all" ? -1 : b.view === "all" ? 1 : a.view.localeCompare(b.view) || a.posture.localeCompare(b.posture)))
    .map((g) => ({ joint: g.joint, label: g.label, view: g.view, posture: g.posture, agreement: agreementOf(g.diffs) }));
}

/** "+2.4°" / "−3.0°". */
export function signed(v: number | null): string {
  if (v === null) return "—";
  return `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(1)}°`;
}

/** The checks as CSV, for the physio's own analysis. */
export function toCsv(checks: StoredCheck[], code: (sessionId: string) => string): string {
  const head = ["taken_at", "assignment", "exercise", "joint", "app_deg", "instrument", "instrument_deg", "difference", "counted_deg", "view", "posture", "phase", "note", "app_version"];
  const q = (v: unknown) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = checks.map((c) => [c.taken_at, code(c.session_id), c.exercise_slug, c.label, c.app_deg, c.instrument, c.instrument_deg,
    checkDiff(c), c.counted_deg, c.view, c.posture, c.phase, c.note, c.app_version ?? null].map(q).join(","));
  return [head.join(","), ...lines].join("\n") + "\n";
}
