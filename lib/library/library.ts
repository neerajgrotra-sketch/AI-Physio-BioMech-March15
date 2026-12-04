// ============================================================
// lib/library/library.ts
// ============================================================
// The Movement Library's rules for the admin (docs/ARCHITECTURE.md D4, step 0b PR 2): rows as the database gives
// them (migration 20261203000000_movement_library.sql), each person's consent state, a template's recordings summed
// up and filtered, a person's profile in a line, and what withdrawing a consent does (the owner's decision: capture
// recordings are deleted, therapy recordings leave the Library and stay with the session record).
// Pure. Tested by library.test.ts.
// ============================================================

import { postureConflict, postureOf } from "@/lib/library/seenPosture";
import type { RecordingContext } from "@/lib/library/recordingContext";

export type ConsentKind = "coached" | "recordings" | "video";
export const CONSENT_KINDS: ConsentKind[] = ["coached", "recordings", "video"];
export const CONSENT_LABEL: Record<ConsentKind, string> = {
  coached: "Coached by Rehably",
  recordings: "Recordings to improve Rehably",
  video: "Video (recording sessions)",
};

export type Stage = "captured" | "labelled" | "reviewed" | "second_review" | "in_dataset";
export const STAGES: Stage[] = ["captured", "labelled", "reviewed", "second_review", "in_dataset"];
export const STAGE_LABEL: Record<Stage, string> = {
  captured: "Captured", labelled: "Labelled", reviewed: "Physio reviewed", second_review: "Second review", in_dataset: "In a dataset",
};

export type Source = "capture" | "therapy";
export const SOURCE_LABEL: Record<Source, string> = { capture: "Recorded", therapy: "Therapy session" };

export type Subject = {
  id: string; code: string; kind: "patient" | "volunteer"; patient_id: string | null;
  profile: Profile; created_at: string;
};

export type Consent = {
  id: string; subject_id: string; kind: ConsentKind; version: string; given_at: string; given_via: string;
  covers_earlier?: boolean; withdrawn_at: string | null;
};

export type ConsentText = { kind: ConsentKind; version: string; body: string; status: "draft" | "approved" | "retired" };

export type LibraryRecording = {
  id: string; session_id: string; exercise_index: number; slug: string; template_id: string | null;
  template_version: number | null; subject_id: string | null; source: Source; script: string | null;
  context: Partial<RecordingContext> & { backfilled?: boolean }; stage: Stage; storage_path: string | null;
  video_path: string | null; frame_count: number; byte_size: number; app_version: string | null; created_at: string;
  /** The capture's video (v0.43.0): what it holds, its size and when it is deleted (null: kept until consent is withdrawn). */
  video_meta?: import("./captureVideo").VideoMeta | null; video_bytes?: number | null; video_expires_at?: string | null;
};

// ── Consent ────────────────────────────────────────────────

export type ConsentState = { state: "active" | "withdrawn" | "none"; latest: Consent | null };

/** A person's consent of one kind now: their newest record of it, given and not withdrawn, or withdrawn, or none. */
export function consentState(consents: Consent[], subjectId: string, kind: ConsentKind): ConsentState {
  const mine = consents.filter((c) => c.subject_id === subjectId && c.kind === kind)
    .sort((a, b) => b.given_at.localeCompare(a.given_at));
  const latest = mine[0] ?? null;
  if (!latest) return { state: "none", latest: null };
  return { state: latest.withdrawn_at ? "withdrawn" : "active", latest };
}

/** The wording to offer when recording a new consent of a kind: the newest approved, else the newest draft. */
export function currentText(texts: ConsentText[], kind: ConsentKind): ConsentText | null {
  const ofKind = texts.filter((t) => t.kind === kind && t.status !== "retired")
    .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
  return ofKind.find((t) => t.status === "approved") ?? ofKind[0] ?? null;
}

export type WithdrawalPlan = {
  /** Capture recordings deleted, rows and files. */
  deleteCaptures: { id: string; storage_path: string | null }[];
  /** Video files deleted. */
  deleteVideos: { id: string; video_path: string }[];
  /** Therapy recordings that leave the Library and stay with the session record. */
  therapyLeaving: number;
  /** What to tell the physio before they confirm. */
  summary: string;
};

/** What withdrawing a person's consent of one kind does to their recordings (the owner's decision 2). */
export function withdrawalPlan(kind: ConsentKind, recordings: LibraryRecording[], subjectId: string): WithdrawalPlan {
  const theirs = recordings.filter((r) => r.subject_id === subjectId);
  const plan: WithdrawalPlan = { deleteCaptures: [], deleteVideos: [], therapyLeaving: 0, summary: "" };
  if (kind === "recordings") {
    plan.deleteCaptures = theirs.filter((r) => r.source === "capture").map((r) => ({ id: r.id, storage_path: r.storage_path }));
    // A deleted capture takes its video with it (v0.43.0).
    plan.deleteVideos = theirs.filter((r) => r.source === "capture" && r.video_path).map((r) => ({ id: r.id, video_path: r.video_path! }));
    plan.therapyLeaving = theirs.filter((r) => r.source === "therapy").length;
    const parts: string[] = [];
    if (plan.deleteCaptures.length) parts.push(`${plural(plan.deleteCaptures.length, "recording")} made for the library will be deleted`);
    if (plan.therapyLeaving) parts.push(`${plural(plan.therapyLeaving, "therapy recording")} will leave the library and stay with the session record`);
    plan.summary = parts.length ? `${cap(parts.join("; "))}.` : "They have no recordings in the library.";
  } else if (kind === "video") {
    plan.deleteVideos = theirs.filter((r) => r.video_path).map((r) => ({ id: r.id, video_path: r.video_path! }));
    plan.summary = plan.deleteVideos.length ? `${cap(plural(plan.deleteVideos.length, "video"))} will be deleted.` : "They have no videos.";
  } else {
    plan.summary = "They can no longer be coached by Rehably until they consent again. Nothing is deleted.";
  }
  return plan;
}

// ── Profiles ───────────────────────────────────────────────

export const AGE_BANDS = ["18-39", "40-59", "60-69", "70-79", "80+"] as const;
export const SEXES = ["female", "male", "other"] as const;
export const SIDES = ["left", "right", "both", "none"] as const;
export const HANDS = ["right", "left"] as const;

export type Profile = {
  age_band?: (typeof AGE_BANDS)[number];
  sex?: (typeof SEXES)[number];
  condition?: string;
  affected_side?: (typeof SIDES)[number];
  dominant_hand?: (typeof HANDS)[number];
  mobility?: Record<string, unknown>;
};

const pick = <T extends string>(v: unknown, options: readonly T[]): T | undefined =>
  typeof v === "string" && (options as readonly string[]).includes(v) ? (v as T) : undefined;

/**
 * A profile as stored: only the listed values, the condition trimmed to a short phrase. Context, never identity: the
 * condition is a description ("frozen shoulder"), and anything that looks like a date, an email or a phone number is
 * refused so a name or birth date can't slip in.
 */
export function cleanProfile(input: Record<string, unknown>): Profile {
  const out: Profile = {};
  const age = pick(input.age_band, AGE_BANDS); if (age) out.age_band = age;
  const sex = pick(input.sex, SEXES); if (sex) out.sex = sex;
  const side = pick(input.affected_side, SIDES); if (side) out.affected_side = side;
  const hand = pick(input.dominant_hand, HANDS); if (hand) out.dominant_hand = hand;
  if (typeof input.condition === "string") {
    const c = input.condition.trim().replace(/\s+/g, " ").slice(0, 80);
    if (c && !looksIdentifying(c)) out.condition = c;
  }
  if (input.mobility && typeof input.mobility === "object") out.mobility = input.mobility as Record<string, unknown>;
  return out;
}

/** Dates, emails, phone numbers and health-card style numbers. */
export function looksIdentifying(s: string): boolean {
  return /@/.test(s) || /\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/.test(s) || /\d[\d\s-]{6,}\d/.test(s);
}

/** A profile in a line, e.g. "70-79 · female · frozen shoulder · right side · right-handed". */
export function profileLine(p: Profile | null | undefined): string {
  if (!p) return "No profile yet";
  const bits: string[] = [];
  if (p.age_band) bits.push(p.age_band);
  if (p.sex) bits.push(p.sex);
  if (p.condition) bits.push(p.condition);
  if (p.affected_side && p.affected_side !== "none") bits.push(p.affected_side === "both" ? "both sides" : `${p.affected_side} side`);
  if (p.dominant_hand) bits.push(`${p.dominant_hand}-handed`);
  return bits.length ? bits.join(" · ") : "No profile yet";
}

// ── Recordings ─────────────────────────────────────────────

export type TemplateSummary = {
  recordings: number;
  people: number;
  byStage: Record<Stage, number>;
  bySource: Record<Source, number>;
  latest: string | null;
};

/** A template's recordings summed up: how many, how many different people, by stage and source, the newest. */
export function summarise(recordings: LibraryRecording[]): TemplateSummary {
  const byStage = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  const bySource: Record<Source, number> = { capture: 0, therapy: 0 };
  const people = new Set<string>();
  let latest: string | null = null;
  for (const r of recordings) {
    byStage[r.stage] = (byStage[r.stage] ?? 0) + 1;
    bySource[r.source] = (bySource[r.source] ?? 0) + 1;
    if (r.subject_id) people.add(r.subject_id);
    if (!latest || r.created_at > latest) latest = r.created_at;
  }
  return { recordings: recordings.length, people: people.size, byStage, bySource, latest };
}

export type RecordingFilter = { source?: Source | "all"; stage?: Stage | "all"; subject?: string | "all"; query?: string };

/** The recordings shown: by source, stage and person, and a search over the assignment code, script and app version. */
export function filterRecordings(rows: LibraryRecording[], f: RecordingFilter, codeOf: (sessionId: string) => string): LibraryRecording[] {
  const q = (f.query ?? "").trim().toLowerCase();
  return rows.filter((r) =>
    (!f.source || f.source === "all" || r.source === f.source) &&
    (!f.stage || f.stage === "all" || r.stage === f.stage) &&
    (!f.subject || f.subject === "all" || r.subject_id === f.subject) &&
    (!q || [codeOf(r.session_id), r.script ?? "", r.app_version ?? "", postureOf(r.context)].some((s) => s.toLowerCase().includes(q))))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** A recording's set-up and outcome in a line, e.g. "seated · target 65° · 6 reps, 2 missed · 1:24". */
export function recordingLine(r: Pick<LibraryRecording, "context" | "frame_count">): string {
  const c = r.context ?? {};
  const bits: string[] = [];
  const seen = postureOf(c);
  if (seen !== "unknown") bits.push(postureConflict(c) ? `${seen} (asked ${c.posture})` : seen);
  else if (c.posture) bits.push(c.posture === "either" ? "either · posture not seen" : c.posture);
  if (typeof c.target === "number") bits.push(`target ${Math.round(c.target)}°`);
  if (c.live) bits.push(`${plural(c.live.reps, "rep")} counted${c.live.misses ? `, ${c.live.misses} missed` : ""}`);
  if (typeof c.durationMs === "number") bits.push(clock(c.durationMs));
  else bits.push(`${r.frame_count} frames`);
  return bits.join(" · ");
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Whether a person can be recorded for the Library ("Record new"): coached and recordings consent, both active. */
export function canRecord(consents: Consent[], subjectId: string): { ok: boolean; why: string | null } {
  const missing = (["coached", "recordings"] as const).filter((k) => consentState(consents, subjectId, k).state !== "active");
  if (!missing.length) return { ok: true, why: null };
  return { ok: false, why: `needs ${missing.map((k) => (k === "coached" ? "the coached consent" : "the recordings consent")).join(" and ")}` };
}
