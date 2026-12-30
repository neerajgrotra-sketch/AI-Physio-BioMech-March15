"use client";

// app/admin/page.tsx — Module 7
// Five tabs: Exercise Library | Patients | Protocols | Coach Lab | Movement Library (components/admin/library)
// Sessions tab → Template Builder (no patient assignment)
// Patient profile → Assign Session flow (picks template, applies overrides)
// Patient profile → View Results (completed session drill-down)

import { doneCount, isToDo, outcomeOf, totalCount } from "@/lib/session/outcome";
import { closeOverdue } from "@/lib/session/closeOverdue";
import PortalPanel, { PortalLink, notifyPatient } from "@/components/admin/PortalPanel";
import CareTeamPanel from "@/components/admin/CareTeamPanel";
import VideoConsentPanel from "@/components/admin/VideoConsentPanel";
import SessionVideos from "@/components/admin/SessionVideos";
import ClinicSettings from "@/components/admin/ClinicSettings";
import TeamTab from "@/components/admin/TeamTab";
import AccountTab from "@/components/admin/AccountTab";
import BillingTab from "@/components/admin/BillingTab";
import { ClinicProvider, useClinic } from "@/components/admin/clinicContext";
import { careTeamLine, careTeamOf, filterPatients, initialsOf, isAdminRole, type PatientFilter } from "@/lib/clinic/team";
import GoalsPanel from "@/components/admin/GoalsPanel";
import { patientOverview, sinceWords, upNext } from "@/lib/patient/overview";
import LeenaLooks from "@/components/admin/LeenaLooks";
import CoachPlans from "@/components/admin/CoachPlans";
import CalibrationChecks from "@/components/admin/CalibrationChecks";
import { cleanSavedPlans } from "@/lib/coach/exercisePlan";
import { cleanChecks } from "@/lib/session/calibrationRecord";
import { cleanLooks, type LookRecord } from "@/lib/vision/look";
import { looksLikeEmail } from "@/lib/portal/portal";
import { useState, useEffect, useCallback, useRef } from "react";
import { VARIANTS as LEENA_VARIANTS } from "@/lib/coach/leena";
import { allVariantLines } from "@/lib/voice/lineVariants";
import { getSupabaseClient } from "@/lib/supabase/client";
import CoachScoreboard from "@/components/admin/CoachScoreboard";
import { CoachingSpecPanel } from "@/components/admin/library/CoachingSpecPanel";
import CoachPreview from "@/components/admin/CoachPreview";
import MoveLab from "@/components/admin/MoveLab";
import type { TemplateRow } from "@/components/admin/library/TemplatesView";
import { specStatusOf, specsByKey, type SpecRow } from "@/lib/coach/specStatus";
import { ExerciseTemplate, CoachingStrings } from "@/lib/supabase/types";
import { BRAND, BrandLogo } from "@/components/brand/brand";
import { versionLabel, APP_BUILT_AT } from "@/lib/app/version";
import { assignmentCode } from "@/lib/app/assignment";
import { sessionMinutes } from "@/lib/app/sessionDuration";
import { COACH_DEFAULTS, COACH_SETTING_DEFS, resolveCoachSettings, changedFromDefaults, orbitYaw, guideFigure, type CoachSettings } from "@/lib/coach/coachSettings";
import { pickVoice } from "@/lib/voice/pickVoice";
import { PRESETS, TOLERANCE_DEFS, cleanTolerances, effectiveTolerances, presetOf, type PatientTolerances, type PresetName, type ToleranceKey } from "@/lib/coach/patientTolerances";
import { drawExampleCard } from "@/lib/pose/exampleCard";
import { demoCycle, DEMO_CYCLE_S } from "@/lib/pose/ghostAnimator";
import { liftCaption, targetPhrase } from "@/lib/coaching/plainHeight";
import { C, Badge, Field, Input, Textarea, Select, UnitToggle, Btn, SectionHeader, Toast } from "@/components/admin/ui";
import { AlertChips, flaggedWords, loadRuns, RunRef, RunsList, type RunItem } from "@/components/admin/SessionRuns";
import { byPriority, runRef, runSummary } from "@/lib/review/runs";
import { QUESTIONS, answerWords, cleanQuestionnaire, PAIN_ATTENTION, PAIN_SAFETY, LOW_COACH } from "@/lib/session/questionnaire";
import { AREA_WORDS, readFeedbackReview, type FeedbackReview } from "@/lib/review/feedbackReview";
import { LibraryTab } from "@/components/admin/library/LibraryTab";
import { adaptationLine, type Adaptation } from "@/lib/brain/gate";
import { sumUsage, money, tokenCount, ROUTE_NAMES, type UsageRow } from "@/lib/ai/pricing";
import { clinicalName, templateLine, templateNames } from "@/lib/library/clinicalNames";
import { kneeTargetToInterior } from "@/lib/exercises/kneeThresholds";
import { compileBrief, knows, MAX_NOTE } from "@/lib/brief/brief";
import { ageOn, movementOf, shoulderLine, shoulderNorm, sideOf } from "@/lib/clinical/referenceValues";
import { planItemFor, planLines, planSession, stationLabel } from "@/lib/plan/sessionPlan";
import { AID_OPTIONS, armPosture, choosesPosture, cleanMobility, exerciseCheck, isEmpty, mobilitySummary, MOBILITY_OPTIONS, type Aid, type Mobility } from "@/lib/patient/mobility";
import { ceilingFor, cleanPrecautions, isActive, MAX_PRECAUTION_NOTE, MAX_PRECAUTIONS, MIN_CEILING, precautionLine, PRECAUTION_MOVEMENTS, PRECAUTION_SIDES, type Precaution, type PrecautionMovement, type PrecautionSide } from "@/lib/brief/precautions";
import { alsoSeen, cleanWatch, defaultWatch, SAY_MAX, tallyLine, watchFor, watchItems, watchTally } from "@/lib/brief/watchFor";
import { cleanCommunication, communicationSummary, COMMUNICATION_OPTIONS, type Communication } from "@/lib/brief/communication";
import { linesWords, type RepLines } from "@/lib/interpreter/formSettings";
import { cleanRepeat, DEFAULT_REPEATS, LIMIT_CHOICES, repeatBadge, repeatWords, type RepeatSetting } from "@/lib/session/repeats";
import { isReady } from "@/lib/library/notReady";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Patient {
  id: string; first_name: string; last_name: string; full_name: string;
  patient_type: string; condition_notes: string | null; goals: string | null;
  date_of_birth: string | null; height_cm: number | null; weight_kg: number | null;
  photo_url: string | null; created_at: string;
  /** v0.60.1: for the patient portal's link and emails. */
  email: string | null; phone: string | null;
  mobility: Mobility;
  /** v0.48.0 (the Session Brief, S2). */
  precautions: Precaution[];
  communication: Communication;
}

interface PatientForm {
  first_name: string; last_name: string; date_of_birth: string; patient_type: string;
  condition_notes: string; goals: string; height_cm: string; weight_kg: string;
  height_unit: "cm" | "ft"; weight_unit: "kg" | "lbs";
  height_ft: string; height_in: string; weight_lbs: string;
  email: string; phone: string;
  mobility: Mobility;
  precautions: Precaution[];
  communication: Communication;
}

interface SessionTemplate {
  id: string; title: string; objective: string | null;
  session_coaching_context?: string | null;
  estimated_duration_mins: number; tags: string[]; created_at: string;
  exercises: SessionTemplateExercise[];
}

interface SessionTemplateExercise {
  id: string; template_id: string; exercise_template_id: string;
  sequence_order: number; default_reps: number | null; default_hold_ms: number | null;
  exercise_template?: {
    id: string; display_name: string; default_reps: number; default_hold_ms: number; exercise_type: string;
    slug?: string;
    rom_start_degrees: number | null; rom_norm_degrees: number | null;
    rom_max_degrees: number | null; rom_acceptable_min: number | null;
    clinical_objective?: string | null;
    /** v0.54.0: for the session plan (where the camera must be). */
    camera_position?: string | null;
  };
}

interface PrescribedSession {
  id: string; title: string; objective: string | null; patient_id: string | null;
  status: string; estimated_duration_mins: number; created_at: string;
  source_protocol_id: string | null;
  exercises: { display_name: string; slug?: string | null; reps: number; hold_ms: number; sequence_order: number; }[];
  progress?: { done: number[]; total: number; updated_at: string } | null;
  paused_at?: string | null;
  pause_reason?: string | null;
  repeats_allowed?: boolean; repeat_limit?: number | null; // v0.95.0
}

interface SessionResult {
  id: string; prescription_id: string | null; patient_id: string | null;
  started_at: string; completed_at: string | null; duration_ms: number | null;
  mobility_score: number | null; claude_summary: string | null;
  physio_notes?: string | null; // v0.89.0: the physio's own notes on the run
  physio_notes_by?: string | null; physio_notes_at?: string | null; // v0.90.0
  physio_exercise_notes?: Record<string, { text: string; by: string | null; at: string }> | null; // v0.90.0: per exercise
  reviewed_by?: string | null;
  physio_reviewed?: boolean; reviewed_at?: string | null; // v0.65.0
  patient_feedback?: "great" | "okay" | "hard" | null; // the patient's own answer at the end (v0.24.2)
  questionnaire?: unknown; // v0.92.0: the after-session questions (lib/session/questionnaire.ts)
  feedback_review?: unknown; // v0.93.0: Claude's review after a thumbs down (lib/review/feedbackReview.ts)
  scan_quality?: Array<{ group: string; rating: string; seenPct: number | null; lighting: string; brightness: number | null; why: string }> | null; // v0.31.0
  adaptations?: Adaptation[] | null; // v0.44.0: what Leena's brain did
  calibration?: Array<{ at: string; station: string | null; kind: "arm" | "rest" | "change"; text: string }> | null; // v0.55.0
  looks?: LookRecord[] | null; // v0.67.0: Leena's looks at the space
  calibration_checks?: unknown; // v0.71.0: each arm check (lib/session/calibrationRecord.ts)
  coach_plans?: unknown; // v0.85.0: Leena's plan per exercise (lib/coach/exercisePlan.ts)
  plan_cycle?: unknown; // v0.86.0: built, track, review (lib/coach/planCycle.ts)
  coach_agreement?: unknown; // v0.87.0: the physio's agreement per exercise (lib/coach/agreement.ts)
  exercise_results: ExerciseResult[];
}

interface RepTimelineEntry {
  rep: number; outcome: "success" | "failed"; failureReason: string | null;
  peakRomDeg: number | null; holdMs: number | null; timestampMs: number;
  lines?: RepLines; // v0.77.0: what the rep was judged against
}

interface ExerciseResult {
  id: string; sequence_order: number;
  reps_prescribed: number; reps_attempted: number; reps_successful: number; reps_failed: number;
  hold_compliance_rate: number | null;
  failed_hold_count: number; failed_height_count: number;
  failed_balance_count: number; failed_isolation_count: number;
  avg_metric_degrees: number | null; target_metric_degrees: number | null;
  avg_hold_ms: number | null; landmark_confidence_pct: number | null;
  comfortable_range_deg?: number | null; // the range check before the first rep (v0.12.0)
  posture?: "standing" | "seated" | "mixed" | null; // how it was done (v0.22.0)
  movement_timeline: RepTimelineEntry[] | null;
}

// ─── Design tokens ────────────────────────────────────────────────────────────

// Light theme matching the landing page (components/brand/brand.tsx).


const PATIENT_TYPE_LABELS: Record<string, string> = {
  general_fitness: "General Fitness", post_surgery: "Post Surgery",
  senior: "Senior / Elderly", chronic_pain: "Chronic Pain",
};
const PATIENT_TYPE_COLORS: Record<string, string> = {
  general_fitness: C.blue, post_surgery: C.orange, senior: C.purple, chronic_pain: C.green,
};

const SUGGESTED_TAGS = [
  "shoulder","knee","hip","back","ankle","wrist",
  "strength","balance","mobility","flexibility","stability",
  "post_surgery","chronic_pain","senior","general_fitness",
  "upper_body","lower_body","full_body","beginner","intermediate","advanced",
];

// Exercise type metadata — label + accent colour + icon
const EXERCISE_TYPE_META: Record<string, { label: string; accent: string; accentDim: string; icon: string }> = {
  shoulder_flexion:   { label: "Shoulder Flexion",   accent: C.blue,   accentDim: C.blueDim,   icon: "💪" },
  shoulder_abduction: { label: "Shoulder Abduction",  accent: C.purple, accentDim: C.purpleDim, icon: "🙌" },
  sit_to_stand:       { label: "Sit to Stand",        accent: C.green,  accentDim: C.greenDim,  icon: "🦵" },
  knee_extension:     { label: "Knee Extension",      accent: C.orange, accentDim: C.orangeDim, icon: "🦵" },
  knee_flexion:       { label: "Knee Flexion",        accent: C.orange, accentDim: C.orangeDim, icon: "🦵" },
  side_bend:          { label: "Side Bend",           accent: C.green,  accentDim: C.greenDim,  icon: "🧘" },
  elbow_flexion:      { label: "Elbow Flexion",       accent: C.purple, accentDim: C.purpleDim, icon: "💪" },
  custom:             { label: "Custom",              accent: C.blue,   accentDim: C.blueDim,   icon: "⚡" },
};

/** The Exercise Library's order of types; the protocol builder's dropdown groups the same way (v0.23.2). */
const TYPE_ORDER = ["shoulder_flexion", "shoulder_abduction", "elbow_flexion", "side_bend", "sit_to_stand", "knee_extension", "knee_flexion", "custom"];
const SIDE_RANK = (slug: string) => (/_right$/.test(slug) ? 0 : /_left$/.test(slug) ? 1 : /_bilateral$/.test(slug) ? 2 : 3);
/** Templates grouped by type (library order, unknown types last), Right, Left, Both within each. */
function groupTemplates<T extends { exercise_type: string; slug?: string | null; display_name: string; clinical_name?: string | null }>(list: T[]) {
  const rank = (t: string) => { const i = TYPE_ORDER.indexOf(t); return i < 0 ? TYPE_ORDER.length : i; };
  const types = Array.from(new Set(list.map((t) => t.exercise_type))).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return types.map((type) => ({
    type,
    items: list.filter((t) => t.exercise_type === type).sort((a, b) =>
      SIDE_RANK(a.slug ?? "") - SIDE_RANK(b.slug ?? "") || (a.clinical_name ?? a.display_name).localeCompare(b.clinical_name ?? b.display_name)),
  }));
}

function getTypeMeta(type: string) {
  return EXERCISE_TYPE_META[type] ?? { label: type, accent: C.blue, accentDim: C.blueDim, icon: "⚡" };
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function calcAge(dob: string) {
  const b = new Date(dob), t = new Date();
  let a = t.getFullYear() - b.getFullYear();
  if (t.getMonth() - b.getMonth() < 0 || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) a--;
  return a;
}
/** The age and sex norm for a shoulder exercise's comfortable range (v0.42.0), when the patient's age and sex are known. */
function typicalRange(slug: string | null | undefined, patient: Pick<Patient, "date_of_birth" | "mobility"> | null | undefined, on: string | null | undefined) {
  const movement = movementOf(slug);
  const sex = patient?.mobility?.sex;
  const age = patient?.date_of_birth ? ageOn(patient.date_of_birth, on ? new Date(on) : new Date()) : null;
  return movement && slug && sex && age != null ? shoulderNorm(movement, sideOf(slug), sex, age) : null;
}
function calcBMI(h: number, w: number) { const hm = h / 100; return Math.round(w / (hm * hm) * 10) / 10; }
function bmiCategory(bmi: number) {
  if (bmi < 18.5) return { label: "Underweight", color: C.blue };
  if (bmi < 25)   return { label: "Normal",      color: C.green };
  if (bmi < 30)   return { label: "Overweight",  color: C.orange };
  return               { label: "Obese",         color: C.red };
}
function cmToFtIn(cm: number) { const i = cm / 2.54; return { ft: Math.floor(i / 12), inches: Math.round(i % 12) }; }
function ftInToCm(ft: number, inches: number) { return Math.round((ft * 12 + inches) * 2.54); }
function kgToLbs(kg: number) { return Math.round(kg * 2.20462 * 10) / 10; }
function lbsToKg(lbs: number) { return Math.round(lbs / 2.20462 * 10) / 10; }
function msToSeconds(ms: number) { return (ms / 1000).toFixed(1); }
function secondsToMs(s: string) { return Math.round(parseFloat(s) * 1000); }
function formatDateTime(d: string) { return new Date(d).toLocaleString("en-CA", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); }
// A protocol's time, worked out from its exercises (lib/app/sessionDuration);
// the stored estimated_duration_mins was a typed-in 10 for every protocol.
function protocolMinutes(list: Array<{ default_reps: number | null; default_hold_ms: number | null; exercise_template?: { default_reps?: number; default_hold_ms?: number } | null }>) {
  return sessionMinutes(list.map((e) => ({
    reps: e.default_reps ?? e.exercise_template?.default_reps ?? 6,
    holdMs: e.default_hold_ms ?? e.exercise_template?.default_hold_ms ?? 2000,
  })));
}
function formatDate(d: string) { return new Date(d).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" }); }
function formatDuration(ms: number) { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}m ${s % 60}s`; }
function emptyForm(): PatientForm {
  return { first_name: "", last_name: "", date_of_birth: "", patient_type: "general_fitness",
    condition_notes: "", goals: "", height_cm: "", weight_kg: "", height_ft: "", height_in: "",
    weight_lbs: "", height_unit: "cm", weight_unit: "kg", email: "", phone: "", mobility: {}, precautions: [], communication: {} };
}

// ─── Patient Photo ────────────────────────────────────────────────────────────

function PatientPhoto({ photoUrl, name, size = 64, editable = false, onUpload }: { photoUrl: string | null; name: string; size?: number; editable?: boolean; onUpload?: (url: string) => void; }) {
  const supabase = getSupabaseClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const initials = name.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2);

  const uploadFile = async (file: File) => {
    setUploading(true);
    try {
      const ext = file.name.split(".").pop() ?? "jpg";
      const path = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const { error } = await supabase.storage.from("patient-photos").upload(path, file);
      if (error) throw error;
      const { data } = supabase.storage.from("patient-photos").getPublicUrl(path);
      onUpload?.(data.publicUrl);
    } catch (err) { console.error("Upload failed:", err); }
    finally { setUploading(false); }
  };

  const startCamera = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
      setStream(s); setShowCamera(true);
      setTimeout(() => { if (videoRef.current) videoRef.current.srcObject = s; }, 100);
    } catch (err) { console.error("Camera error:", err); }
  };

  const capturePhoto = async () => {
    if (!videoRef.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = videoRef.current.videoWidth; canvas.height = videoRef.current.videoHeight;
    canvas.getContext("2d")?.drawImage(videoRef.current, 0, 0);
    canvas.toBlob(async blob => {
      if (blob) {
        await uploadFile(new File([blob], "capture.jpg", { type: "image/jpeg" }));
        stream?.getTracks().forEach(t => t.stop()); setStream(null); setShowCamera(false);
      }
    }, "image/jpeg", 0.9);
  };

  const stopCamera = () => { stream?.getTracks().forEach(t => t.stop()); setStream(null); setShowCamera(false); };

  return (
    <div style={{ position: "relative", display: "inline-block" }}>
      <div style={{ width: size, height: size, borderRadius: "50%", background: photoUrl ? "transparent" : BRAND.grad, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.3, fontWeight: 700, color: "#fff", overflow: "hidden", border: `2px solid ${C.border}`, flexShrink: 0 }}>
        {photoUrl ? <img src={photoUrl} alt={name} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : initials}
      </div>
      {editable && (
        <div style={{ marginTop: 8, display: "flex", gap: 6, flexDirection: "column", alignItems: "center" }}>
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={() => fileRef.current?.click()} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6, padding: "4px 10px", fontSize: 11, color: C.textMuted, cursor: "pointer", fontFamily: "inherit" }}>{uploading ? "Uploading…" : "📁 Upload"}</button>
            <button onClick={startCamera} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6, padding: "4px 10px", fontSize: 11, color: C.textMuted, cursor: "pointer", fontFamily: "inherit" }}>📷 Camera</button>
          </div>
          <input ref={fileRef} type="file" accept="image/*" onChange={e => { const f = e.target.files?.[0]; if (f) uploadFile(f); }} style={{ display: "none" }} />
        </div>
      )}
      {showCamera && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", zIndex: 400, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16 }}>
          <video ref={videoRef} autoPlay playsInline style={{ width: 320, height: 240, borderRadius: 10, border: `2px solid ${C.border}` }} />
          <div style={{ display: "flex", gap: 12 }}><Btn onClick={capturePhoto} variant="primary">📸 Capture</Btn><Btn onClick={stopCamera} variant="danger">Cancel</Btn></div>
        </div>
      )}
    </div>
  );
}

// ─── Patient Form ─────────────────────────────────────────────────────────────

function PatientFormPanel({ initial, onSave, onCancel, saving, title, patientId, patientName }: { initial: PatientForm; onSave: (form: PatientForm, photoUrl: string | null) => Promise<void>; onCancel: () => void; saving: boolean; title: string; patientId?: string; patientName?: string; }) {
  const [form, setForm] = useState<PatientForm>(initial);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const setF = (key: keyof PatientForm, value: string) => setForm(f => ({ ...f, [key]: value }));
  const setMobility = (m: Mobility) => setForm(f => ({ ...f, mobility: m }));
  const setPrecautions = (p: Precaution[]) => setForm(f => ({ ...f, precautions: p }));
  const setCommunication = (c: Communication) => setForm(f => ({ ...f, communication: c }));

  const onHeightFtChange = (v: string) => { setF("height_ft", v); setF("height_cm", String(ftInToCm(parseInt(v) || 0, parseInt(form.height_in) || 0) || "")); };
  const onHeightInChange = (v: string) => { setF("height_in", v); setF("height_cm", String(ftInToCm(parseInt(form.height_ft) || 0, parseInt(v) || 0) || "")); };
  const onHeightCmChange = (v: string) => { setF("height_cm", v); const { ft, inches } = cmToFtIn(parseFloat(v) || 0); setF("height_ft", String(ft)); setF("height_in", String(inches)); };
  const onWeightLbsChange = (v: string) => { setF("weight_lbs", v); setF("weight_kg", String(lbsToKg(parseFloat(v) || 0))); };
  const onWeightKgChange = (v: string) => { setF("weight_kg", v); setF("weight_lbs", String(kgToLbs(parseFloat(v) || 0))); };

  const heightCm = parseFloat(form.height_cm) || 0;
  const weightKg = parseFloat(form.weight_kg) || 0;
  const bmi = heightCm > 0 && weightKg > 0 ? calcBMI(heightCm, weightKg) : null;
  const bmiInfo = bmi ? bmiCategory(bmi) : null;
  const age = form.date_of_birth ? calcAge(form.date_of_birth) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <h3 style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0 }}>{title}</h3>
      <div style={{ display: "flex", justifyContent: "center", paddingBottom: 8, borderBottom: `1px solid ${C.border}` }}>
        <PatientPhoto photoUrl={photoUrl} name={`${form.first_name} ${form.last_name}`.trim() || "Patient"} size={80} editable onUpload={setPhotoUrl} />
      </div>
      <SectionHeader title="Personal Information" />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <Field label="First Name"><Input value={form.first_name} onChange={v => setF("first_name", v)} placeholder="Jane" /></Field>
        <Field label="Last Name"><Input value={form.last_name} onChange={v => setF("last_name", v)} placeholder="Smith" /></Field>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, alignItems: "end" }}>
        <Field label="Date of Birth"><Input type="date" value={form.date_of_birth} onChange={v => setF("date_of_birth", v)} /></Field>
        {age !== null && <div style={{ background: C.blueDim, border: `1px solid ${C.blue}30`, borderRadius: 8, padding: "10px 14px", textAlign: "center" }}><div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>Age</div><div style={{ fontSize: 28, fontWeight: 700, color: C.blue }}>{age}</div></div>}
      </div>
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: C.textMuted, letterSpacing: "0.04em", textTransform: "uppercase" as const }}>Height</label>
          <UnitToggle value={form.height_unit} options={["cm", "ft"]} onChange={v => setF("height_unit", v as "cm" | "ft")} />
        </div>
        {form.height_unit === "cm" ? <Input type="number" value={form.height_cm} onChange={onHeightCmChange} placeholder="167" min={50} max={250} /> : <div style={{ display: "flex", gap: 8 }}><Input type="number" value={form.height_ft} onChange={onHeightFtChange} placeholder="5" min={1} max={8} style={{ flex: 1 }} /><span style={{ color: C.textMuted, alignSelf: "center" }}>ft</span><Input type="number" value={form.height_in} onChange={onHeightInChange} placeholder="6" min={0} max={11} style={{ flex: 1 }} /><span style={{ color: C.textMuted, alignSelf: "center" }}>in</span></div>}
        {heightCm > 0 && <div style={{ fontSize: 11, color: C.textDim, marginTop: 4 }}>{form.height_unit === "cm" ? `${cmToFtIn(heightCm).ft}′ ${cmToFtIn(heightCm).inches}″` : `${heightCm} cm`}</div>}
      </div>
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: C.textMuted, letterSpacing: "0.04em", textTransform: "uppercase" as const }}>Weight</label>
          <UnitToggle value={form.weight_unit} options={["kg", "lbs"]} onChange={v => setF("weight_unit", v as "kg" | "lbs")} />
        </div>
        {form.weight_unit === "kg" ? <Input type="number" value={form.weight_kg} onChange={onWeightKgChange} placeholder="64" min={20} max={300} /> : <Input type="number" value={form.weight_lbs} onChange={onWeightLbsChange} placeholder="142" min={44} max={660} />}
        {weightKg > 0 && <div style={{ fontSize: 11, color: C.textDim, marginTop: 4 }}>{form.weight_unit === "kg" ? `${kgToLbs(weightKg)} lbs` : `${weightKg} kg`}</div>}
      </div>
      {bmi && bmiInfo && <div style={{ display: "flex", alignItems: "center", gap: 16, background: bmiInfo.color + "15", border: `1px solid ${bmiInfo.color}30`, borderRadius: 8, padding: "12px 16px" }}><div><div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>BMI</div><div style={{ fontSize: 28, fontWeight: 700, color: bmiInfo.color }}>{bmi}</div></div><Badge label={bmiInfo.label} color={bmiInfo.color} /></div>}
      <SectionHeader title="Contact" />
      <Field label="Email" hint="Needed for the patient portal: their sign-in. Saving makes their own portal link, shown here and on their profile, ready to copy and send."><Input type="email" value={form.email} onChange={v => setF("email", v)} placeholder="name@example.com" /></Field>
      {/* v0.62.0: the patient's portal link, right under their email (the owner looked for it here). */}
      {patientId && initial.email.trim() && form.email.trim().toLowerCase() === initial.email.trim().toLowerCase() && (
        <Field label="Patient portal link"><PortalLink patientId={patientId} patientName={patientName ?? ""} compact /></Field>
      )}
      {patientId && form.email.trim() && form.email.trim().toLowerCase() !== initial.email.trim().toLowerCase() && (
        <div style={{ fontSize: 12, color: C.textMuted, marginTop: -6, marginBottom: 12 }}>Save to make the portal link for this email.</div>
      )}
      <Field label="Phone" hint="Optional."><Input type="tel" value={form.phone} onChange={v => setF("phone", v)} placeholder="+1 555 123 4567" /></Field>
      <SectionHeader title="Clinical" />
      <Field label="Patient Type"><Select value={form.patient_type} onChange={v => setF("patient_type", v)}><option value="general_fitness">General Fitness</option><option value="post_surgery">Post Surgery</option><option value="senior">Senior / Elderly</option><option value="chronic_pain">Chronic Pain</option></Select></Field>
      <Field label="Condition Notes" hint="Diagnosis, relevant history"><Textarea value={form.condition_notes} onChange={v => setF("condition_notes", v)} rows={3} placeholder="e.g. Rotator cuff repair, 6 weeks post-op" /></Field>
      <Field label="Goals"><Textarea value={form.goals} onChange={v => setF("goals", v)} rows={2} placeholder="e.g. Restore full shoulder range of motion" /></Field>
      <SectionHeader title="Mobility" />
      <div style={{ fontSize: 12, color: C.textDim, marginTop: -6 }}>How the patient sits, stands and balances. Exercises adapt to it: arm exercises run seated or standing, and standing exercises warn or are left out.</div>
      {([
        ["sitting", "Sitting"], ["standing", "Standing"], ["balance", "Balance"], ["exercisePosture", "Exercise position"], ["affectedSide", "Affected side"], ["dominantHand", "Dominant hand"], ["sex", "Sex (for typical ranges by age)"],
      ] as const).map(([key, label]) => (
        <Field key={key} label={label}>
          <Select value={(form.mobility as Record<string, string | undefined>)[key] ?? ""} onChange={v => setMobility(cleanMobility({ ...form.mobility, [key]: v || undefined }))}>
            <option value="">Not set</option>
            {Object.entries(MOBILITY_OPTIONS[key]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
      ))}
      <Field label="Limits" hint="Anything to avoid, e.g. no overhead, no weight on left leg"><Textarea value={form.mobility.limits ?? ""} onChange={v => setMobility({ ...cleanMobility({ ...form.mobility, limits: undefined }), ...(v.trim() ? { limits: v.slice(0, 300) } : {}) })} rows={2} placeholder="e.g. No overhead reaching" /></Field>
      <Field label="Aids" hint="What the patient has with them during sessions">
        <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 12 }}>
          {(Object.entries(AID_OPTIONS) as [Aid, string][]).map(([a, l]) => (
            <label key={a} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: C.text, cursor: "pointer" }}>
              <input type="checkbox" checked={!!form.mobility.aids?.includes(a)} onChange={e => setMobility(cleanMobility({ ...form.mobility, aids: e.target.checked ? [...(form.mobility.aids ?? []), a] : (form.mobility.aids ?? []).filter(x => x !== a) }))} />{l}
            </label>
          ))}
        </div>
      </Field>
      {/* v0.48.0 (the Session Brief, S2): how Leena talks with the patient. */}
      <SectionHeader title="Communication" />
      <div style={{ fontSize: 12, color: C.textDim, marginTop: -6 }}>How Leena should talk with the patient: her pace, how she words things, and a volume tip for the hard of hearing.</div>
      {([["hearing", "Hearing"], ["vision", "Vision"], ["understanding", "Understanding"], ["pace", "Pace"]] as const).map(([key, label]) => (
        <Field key={key} label={label}>
          <Select value={(form.communication as Record<string, string | undefined>)[key] ?? ""} onChange={v => setCommunication(cleanCommunication({ ...form.communication, [key]: v || undefined }))}>
            <option value="">Not set</option>
            {Object.entries(COMMUNICATION_OPTIONS[key]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
      ))}
      {/* v0.48.0 (the owner's decision 2): precautions with a ceiling. Leena never coaches past it; a rep past it still counts and is flagged. */}
      <SectionHeader title="Precautions" />
      <div style={{ fontSize: 12, color: C.textDim, marginTop: -6 }}>A ceiling for a movement. The exercise&apos;s target is capped at it, Leena never encourages past it, and if the patient goes past it she says that&apos;s high enough: the rep still counts, and you see it in the session result.</div>
      {form.precautions.map((p, i) => {
        const set = (q: Partial<Precaution>) => setPrecautions(form.precautions.map((x, j) => j === i ? { ...x, ...q } : x));
        return (
          <div key={i} style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 0.7fr 1fr auto", gap: 8, alignItems: "end", padding: 10, border: `1px solid ${C.border}`, borderRadius: 8 }}>
            <Field label="Movement"><Select value={p.movement} onChange={v => set({ movement: v as PrecautionMovement })}>{Object.entries(PRECAUTION_MOVEMENTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
            <Field label="Side"><Select value={p.side} onChange={v => set({ side: v as PrecautionSide })}>{Object.entries(PRECAUTION_SIDES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
            <Field label="No higher than (°)"><Input type="number" value={String(p.maxDeg)} onChange={v => set({ maxDeg: parseFloat(v) || 0 })} min={MIN_CEILING} max={180} /></Field>
            <Field label="Until (optional)"><Input type="date" value={p.until ?? ""} onChange={v => set({ until: v || undefined })} /></Field>
            <Btn onClick={() => setPrecautions(form.precautions.filter((_, j) => j !== i))} variant="ghost">Remove</Btn>
            <div style={{ gridColumn: "1 / -1" }}><Input value={p.note ?? ""} onChange={v => set({ note: v.slice(0, MAX_PRECAUTION_NOTE) || undefined })} placeholder="Why (for you and Leena's AI; never read out), e.g. 6 weeks after rotator cuff repair" /></div>
          </div>
        );
      })}
      {form.precautions.length < MAX_PRECAUTIONS && <div><Btn onClick={() => setPrecautions([...form.precautions, { movement: "shoulder_flexion", side: form.mobility.affectedSide ?? "right", maxDeg: 90 }])} variant="ghost">+ Add a precaution</Btn></div>}
      <div style={{ display: "flex", gap: 10, paddingTop: 8, borderTop: `1px solid ${C.border}` }}>
        <Btn onClick={onCancel} variant="ghost">Cancel</Btn>
        <Btn onClick={() => onSave(form, photoUrl)} variant="primary" disabled={saving} fullWidth>{saving ? "Saving…" : "Save Patient"}</Btn>
      </div>
    </div>
  );
}

// ─── Session Results Drill-down ───────────────────────────────────────────────

/** v0.89.0 (the owner: the run's panel was "very long … Leena's plan and what Leena saw etc. should be all reorganized"):
 *  Leena's coaching on a run, one tab at a time (only the tabs with something in them). */
function LeenaTabs({ tabs }: { tabs: Array<{ id: string; label: string; show: boolean; node: React.ReactNode }> }) {
  const shown = tabs.filter((t) => t.show);
  const [tab, setTab] = useState<string | null>(null);
  if (!shown.length) return null;
  const cur = shown.find((t) => t.id === tab) ?? shown[0];
  return (
    <div>
      <SectionHeader title="Leena's coaching" />
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" as const, borderBottom: `1px solid ${C.border}`, marginBottom: 4 }}>
        {shown.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            background: "none", border: "none", borderBottom: `2px solid ${t.id === cur.id ? C.blue : "transparent"}`, marginBottom: -1,
            padding: "8px 12px", fontSize: 14, fontWeight: t.id === cur.id ? 700 : 500, color: t.id === cur.id ? C.blue : C.textMuted, cursor: "pointer",
          }}>{t.label}</button>
        ))}
      </div>
      <div>{cur.node}</div>
    </div>
  );
}

/** v0.90.0 (the owner: "where does the physio provide their own commentary when they review the session?"): the
 *  physio's review of a run in one place: their notes (session_results.physio_notes, who and when) and Mark reviewed
 *  beside them, so writing the review and marking it reviewed is one step. Their own client, the clinic's update policy;
 *  never shown to the patient nor sent to Leena. */
function RunReview({ result, names, reviewing, onReviewed, onSaved, boxRef }: {
  result: SessionResult; names: Record<string, string>; reviewing: boolean;
  onReviewed: (on: boolean) => Promise<void>; onSaved: (patch: Partial<SessionResult>) => void; boxRef?: React.Ref<HTMLTextAreaElement>;
}) {
  const supabase = getSupabaseClient();
  const initial = result.physio_notes ?? "";
  const [text, setText] = useState(initial);
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");
  const [err, setErr] = useState<string | null>(null);
  const dirty = text.trim() !== initial.trim();
  const save = async (): Promise<boolean> => {
    if (!dirty) return true;
    setState("saving"); setErr(null);
    const { data: { user } } = await supabase.auth.getUser();
    const value = text.trim() ? text.trim().slice(0, 4000) : null;
    const patch = { physio_notes: value, physio_notes_by: value ? user?.id ?? null : null, physio_notes_at: value ? new Date().toISOString() : null };
    const { error } = await supabase.from("session_results").update(patch).eq("id", result.id);
    if (error) { setState("error"); setErr(error.message); return false; }
    onSaved(patch); setText(value ?? ""); setState("idle");
    return true;
  };
  const who = (id: string | null | undefined) => (id && names[id]) || "a physio";
  const reviewed = !!result.physio_reviewed;
  return (
    <div style={{ background: reviewed ? C.greenDim : C.surface, border: `1.5px solid ${reviewed ? C.green + "55" : C.blue + "55"}`, borderRadius: 14, padding: "18px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" as const, marginBottom: 10 }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 800, color: C.text }}>📝 Your review</div>
          <div style={{ fontSize: 12.5, color: C.textMuted, marginTop: 2 }}>What you saw, what to change next time. Only your clinic sees this; never the patient or Leena.</div>
        </div>
        <span style={{ fontSize: 12, fontWeight: 700, padding: "4px 12px", borderRadius: 999, background: reviewed ? C.green : C.blueDim, color: reviewed ? "#fff" : C.blue }}>
          {reviewed ? `✓ Reviewed by ${who(result.reviewed_by)}${result.reviewed_at ? ` · ${formatDateTime(result.reviewed_at)}` : ""}` : "Not reviewed yet"}
        </span>
      </div>
      <textarea ref={boxRef} value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={4000}
        placeholder="e.g. Good range on the right. Left still drifts out to the side; next session keep the target and add 'thumb up' as the cue."
        style={{ width: "100%", boxSizing: "border-box" as const, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: "12px 14px", fontSize: 14, color: C.text, lineHeight: 1.6, fontFamily: "inherit", resize: "vertical" as const }} />
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, flexWrap: "wrap" as const }}>
        {!reviewed && <Btn variant="primary" disabled={reviewing || state === "saving"} onClick={async () => { if (await save()) await onReviewed(true); }}>
          {reviewing || state === "saving" ? "Saving…" : dirty ? "✓ Save and mark reviewed" : "✓ Mark reviewed"}</Btn>}
        <Btn variant="ghost" disabled={!dirty || state === "saving"} onClick={save}>{state === "saving" ? "Saving…" : "Save notes"}</Btn>
        {reviewed && <Btn variant="ghost" disabled={reviewing} onClick={() => onReviewed(false)}>Undo review</Btn>}
        <span style={{ fontSize: 12, color: state === "error" ? C.red : C.textMuted }}>
          {state === "error" ? `Not saved: ${err}` : dirty ? "Unsaved changes"
            : result.physio_notes && result.physio_notes_at ? `Saved · ${who(result.physio_notes_by)}, ${formatDateTime(result.physio_notes_at)}` : ""}
        </span>
      </div>
    </div>
  );
}

/** v0.90.0: the physio's comment on one exercise of a run (session_results.physio_exercise_notes, by sequence order). */
function ExerciseComment({ initial, names, onSave }: { initial: { text: string; by: string | null; at: string } | null; names: Record<string, string>; onSave: (text: string) => Promise<string | null> }) {
  const [text, setText] = useState(initial?.text ?? "");
  const [saved, setSaved] = useState(initial?.text ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const dirty = text.trim() !== saved.trim();
  const save = async () => {
    if (!dirty) return;
    setBusy(true); setErr(null);
    const e = await onSave(text.trim().slice(0, 1000));
    setBusy(false);
    if (e) setErr(e); else setSaved(text.trim());
  };
  return (
    <div style={{ marginTop: 10, display: "flex", gap: 8, alignItems: "flex-start" }}>
      <span aria-hidden style={{ fontSize: 14, paddingTop: 7 }}>💬</span>
      <div style={{ flex: 1 }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} onBlur={save} rows={text.length > 80 ? 2 : 1} maxLength={1000}
          placeholder="Your comment on this exercise (saved when you click away)"
          style={{ width: "100%", boxSizing: "border-box" as const, background: C.surface, border: `1px solid ${dirty ? C.blue + "88" : C.border}`, borderRadius: 8, padding: "7px 10px", fontSize: 13, color: C.text, lineHeight: 1.5, fontFamily: "inherit", resize: "vertical" as const }} />
        <div style={{ fontSize: 11, color: err ? C.red : C.textDim, marginTop: 2, minHeight: 14 }}>
          {err ? `Not saved: ${err}` : busy ? "Saving…" : dirty ? "Unsaved" : saved && initial?.at && saved === (initial?.text ?? "") ? `${(initial.by && names[initial.by]) || "a physio"}, ${formatDateTime(initial.at)}` : saved ? "Saved" : ""}
        </div>
      </div>
    </div>
  );
}

function SessionResultsPanel({ prescriptionId, resultId, sessionTitle, patient, onClose, onReviewed }: { prescriptionId: string; resultId?: string; sessionTitle: string; patient?: Pick<Patient, "date_of_birth" | "mobility"> | null; onClose: () => void; onReviewed?: () => void; }) {
  const supabase = getSupabaseClient();
  const [result, setResult] = useState<SessionResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [prescriptionExercises, setPrescriptionExercises] = useState<{ sequence_order: number; display_name: string; slug: string | null; watch?: string[]; }[]>([]);
  const [expandedExIdx, setExpandedExIdx] = useState<number | null>(null);
  const [usage, setUsage] = useState<UsageRow[]>([]);
  // v0.90.0: the run's reference (A-…, or A-…-n when the assignment was run more than once), the clinic's names, the review box
  const [runIds, setRunIds] = useState<string[]>([]);
  const { names } = useClinic();
  const reviewBoxRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    async function load() {
      supabase.from("session_results").select("id, started_at").eq("prescription_id", prescriptionId).order("started_at", { ascending: true })
        .then(({ data }) => setRunIds((data ?? []).map((r: { id: string }) => r.id)));
      // v0.44.3: the AI calls made for this assignment (every run of it), with their tokens and cost.
      supabase.from("ai_usage").select("route, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, chars, cost_usd").eq("session_id", prescriptionId).limit(5000)
        .then(({ data }) => setUsage((data ?? []) as UsageRow[]));
      const [{ data: res }, { data: blocks }, { data: peOld }] = await Promise.all([
        supabase.from("session_results").select("*, exercise_results(id, sequence_order, reps_prescribed, reps_attempted, reps_successful, reps_failed, hold_compliance_rate, failed_hold_count, failed_height_count, failed_balance_count, failed_isolation_count, avg_metric_degrees, target_metric_degrees, avg_hold_ms, landmark_confidence_pct, movement_timeline, comfortable_range_deg, posture, exercise_templates(slug))")// v0.65.0: one run when opened from the runs list, else the assignment's latest.
          .match(resultId ? { id: resultId } : { prescription_id: prescriptionId }).order("created_at", { ascending: false }).limit(1).single(),
        supabase.from("session_blocks").select("sequence_order, session_block_exercises(sequence_order, watch_for, exercise_templates(display_name, slug))").eq("session_id", prescriptionId).order("sequence_order"),
        supabase.from("prescription_exercises").select("sequence_order, exercise_templates(display_name, slug)").eq("prescription_id", prescriptionId).order("sequence_order"),
      ]);
      if (res) setResult(res as SessionResult);
      const blockExercises = (blocks ?? []).flatMap((b: Record<string, unknown>) =>
        ((b.session_block_exercises as Record<string, unknown>[]) ?? []).map(e => ({
          sequence_order: e.sequence_order as number,
          display_name: (e.exercise_templates as { display_name: string } | null)?.display_name ?? "Exercise",
          slug: (e.exercise_templates as { slug?: string | null } | null)?.slug ?? null,
          watch: Array.isArray(e.watch_for) ? (e.watch_for as string[]) : [],
        }))
      );
      const exercises = blockExercises.length > 0
        ? blockExercises
        : (peOld ?? []).map((e: Record<string, unknown>) => ({
            sequence_order: e.sequence_order as number,
            display_name: (e.exercise_templates as { display_name: string } | null)?.display_name ?? "Exercise",
          slug: (e.exercise_templates as { slug?: string | null } | null)?.slug ?? null,
          }));
      setPrescriptionExercises(exercises);
      setLoading(false);
    }
    load();
  }, [prescriptionId, resultId, supabase]);

  // v0.65.0 (docs/SESSION_REVIEW.md step 2): any physio in the clinic may mark a run reviewed, or undo it.
  const [reviewing, setReviewing] = useState(false);
  const setReviewed = async (on: boolean) => {
    if (!result) return;
    setReviewing(true);
    const { data: { user } } = await supabase.auth.getUser();
    const patch = on ? { physio_reviewed: true, reviewed_at: new Date().toISOString(), reviewed_by: user?.id ?? null } : { physio_reviewed: false, reviewed_at: null, reviewed_by: null };
    const { error } = await supabase.from("session_results").update(patch).eq("id", result.id);
    setReviewing(false);
    if (!error) { setResult((r) => (r ? { ...r, ...patch } : r)); onReviewed?.(); }
  };

  // v0.90.0: the physio's comment on one exercise, merged into the run's per-exercise notes.
  const saveExerciseNote = async (seq: number, text: string): Promise<string | null> => {
    if (!result) return "No run";
    const { data: { user } } = await supabase.auth.getUser();
    const next = { ...(result.physio_exercise_notes ?? {}) };
    if (text) next[String(seq)] = { text, by: user?.id ?? null, at: new Date().toISOString() }; else delete next[String(seq)];
    const { error } = await supabase.from("session_results").update({ physio_exercise_notes: next }).eq("id", result.id);
    if (error) return error.message;
    setResult((r) => (r ? { ...r, physio_exercise_notes: next } : r));
    return null;
  };
  const runNo = result ? runIds.indexOf(result.id) + 1 : 0;
  const ref = runRef(assignmentCode(prescriptionId), Math.max(1, runNo), Math.max(1, runIds.length));
  const summary = result ? runSummary({
    ...(result as any), physio_reviewed: result.physio_reviewed ?? false, patient_feedback: result.patient_feedback ?? null,
    exercises: (result.exercise_results ?? []).map((e: any) => ({ ...e, slug: e.exercise_templates?.slug ?? null })),
  }, prescriptionExercises.length || null) : null;

  const score = result?.mobility_score ?? null;
  const scoreColor = score === null ? C.textMuted : score >= 80 ? C.green : score >= 60 ? C.orange : C.red;

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(15,17,23,0.40)", zIndex: 300, display: "flex", justifyContent: "flex-end" }} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ width: "min(1200px, 100vw)", height: "100vh", background: C.surface, borderLeft: `1px solid ${C.border}`, display: "flex", flexDirection: "column", overflow: "hidden" }}>

        {/* Header */}
        <div style={{ padding: "16px 24px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" as const }}>
              <span style={{ fontSize: 17, fontWeight: 750, color: C.text }}>{sessionTitle}</span>
              <RunRef value={ref} big />
              {repeatBadge((result as any)?.repeat_round) && <span title={repeatBadge((result as any)?.repeat_round)!} style={{ fontSize: 12, fontWeight: 700, padding: "3px 9px", borderRadius: 999, background: C.greenDim, color: C.green }}>🔁 Extra round{(result as any).repeat_round > 1 ? ` ${(result as any).repeat_round}` : ""}</span>}
              {runIds.length > 1 && runNo > 0 && <span style={{ fontSize: 12, color: C.textDim }}>run {runNo} of {runIds.length}</span>}
            </div>
            <div style={{ fontSize: 12, color: C.textMuted, marginTop: 3 }}>Session results{result ? ` · ${formatDateTime(result.started_at)}` : ""}</div>
          </div>
          {result && (result.physio_reviewed
            ? <span style={{ marginLeft: "auto", marginRight: 8, padding: "6px 12px", borderRadius: 999, fontSize: 12, fontWeight: 700, background: C.greenDim, color: C.green }}>✓ Reviewed</span>
            : <button onClick={() => { reviewBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => reviewBoxRef.current?.focus(), 400); }} style={{ marginLeft: "auto", marginRight: 8, padding: "7px 14px", borderRadius: 8, fontSize: 12.5, fontWeight: 700, background: C.blue, color: "#fff", border: "none", cursor: "pointer" }}>📝 Review this run</button>)}
          <button onClick={onClose} style={{ background: "none", border: "none", color: C.textMuted, fontSize: 20, cursor: "pointer", padding: 4 }}>✕</button>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "24px" }}>
          {loading ? (
            <div style={{ textAlign: "center", padding: "60px 0", color: C.textMuted }}>Loading results…</div>
          ) : !result ? (
            <div style={{ textAlign: "center", padding: "60px 0", color: C.textDim }}>
              <div style={{ fontSize: 32, marginBottom: 12 }}>📊</div>
              <div>No results found for this session.</div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>

              {/* ── SUMMARY: one row of numbers (v0.89.0, the owner: metrics, then the replay) ── */}
              {(() => {
                const exs = result.exercise_results ?? [];
                const counted = exs.reduce((n, x) => n + (x.reps_successful ?? 0), 0);
                const prescribed = exs.reduce((n, x) => n + (x.reps_prescribed ?? 0), 0);
                const tried = exs.reduce((n, x) => n + (x.reps_attempted ?? 0), 0);
                const done = exs.filter((x) => (x.reps_successful ?? 0) >= (x.reps_prescribed ?? 1)).length;
                const card = (label: string, value: React.ReactNode, sub?: React.ReactNode, color: string = C.text, hint?: string) => (
                  <div title={hint} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "14px 16px" }}>
                    <div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em" }}>{label}</div>
                    <div style={{ fontSize: 26, fontWeight: 800, color, lineHeight: 1.2, marginTop: 4 }}>{value}</div>
                    {sub && <div style={{ fontSize: 12, color: C.textMuted, marginTop: 2 }}>{sub}</div>}
                  </div>
                );
                return (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
                    {card("Mobility score", score ?? "—", "out of 100", scoreColor)}
                    {card("Reps counted", `${counted}/${prescribed}`, tried > counted ? `${tried} tried` : undefined)}
                    {card("Exercises", `${done}/${prescriptionExercises.length || exs.length}`, "completed in full")}
                    {card("Duration", result.duration_ms ? formatDuration(result.duration_ms) : "—", result.completed_at ? formatDate(result.completed_at) : undefined)}
                    {(() => {
                      // v0.92.0: pain from the after-session questions, when answered.
                      const pain = cleanQuestionnaire(result.questionnaire)?.answers.pain;
                      return pain !== undefined ? card("Pain (patient)", `${pain}/10`, "during the exercises",
                        pain >= PAIN_SAFETY ? C.red : pain >= PAIN_ATTENTION ? C.orange : C.green,
                        "The patient's own rating of their pain during the exercises, 0 no pain to 10 the worst (asked after the session)") : null;
                    })()}
                    {result.patient_feedback && !cleanQuestionnaire(result.questionnaire) && card("Patient said",
                      result.patient_feedback === "great" ? "😊 Great" : result.patient_feedback === "okay" ? "😐 Okay" : "😞 Hard", undefined,
                      result.patient_feedback === "hard" ? C.red : result.patient_feedback === "great" ? C.green : C.text,
                      "The patient's own answer to \"How was today's session?\"")}
                    {Array.isArray(result.scan_quality) && result.scan_quality.length > 0 && card("Camera scan",
                      (() => { const worst = result.scan_quality!.some((q) => q.rating === "poor") ? "poor" : result.scan_quality!.some((q) => q.rating === "fair") ? "fair" : "good"; return worst; })(),
                      result.scan_quality.map((q) => `${q.group === "lower" ? "Legs" : "Upper body"}: ${q.seenPct ?? "?"}% seen, lighting ${q.lighting}`).join(" · "),
                      result.scan_quality.some((q) => q.rating === "poor") ? C.red : result.scan_quality.some((q) => q.rating === "fair") ? C.orange : C.green,
                      "How well the camera saw the patient in each body scan (lighting, body points seen)")}
                  </div>
                );
              })()}

              {/* v0.90.0: what needs the physio's eye, whatever the score says (lib/review/alerts.ts). */}
              {summary && summary.ended !== "none" && (
                summary.alerts.length ? (
                  <div style={{ background: summary.level === "safety" ? C.redDim : summary.level === "attention" ? C.orangeDim : C.blueDim,
                    border: `1px solid ${summary.level === "safety" ? C.red : summary.level === "attention" ? C.orange : C.blue}40`, borderRadius: 12, padding: "14px 16px" }}>
                    <div style={{ fontSize: 13, fontWeight: 750, color: C.text, marginBottom: 8 }}>Why this run needs a look</div>
                    <AlertChips alerts={summary.alerts} size={13} />
                    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
                      {summary.alerts.map((a) => (
                        <div key={a.id} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: "10px 14px" }}>
                          <div style={{ fontSize: 13.5, color: C.text, lineHeight: 1.55 }}><span aria-hidden>{a.icon}</span> <b>{a.label}.</b> {a.detail}</div>
                          {/* v0.91.0: the clinical breakdown behind the flag, per exercise */}
                          {a.more && a.more.length > 0 && (
                            <ul style={{ margin: "8px 0 0", paddingLeft: 20, fontSize: 13, color: C.text, lineHeight: 1.6 }}>
                              {a.more.map((m, i) => <li key={i} style={{ marginBottom: 4 }}>{m}</li>)}
                            </ul>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div style={{ background: C.greenDim, border: `1px solid ${C.green}40`, borderRadius: 12, padding: "10px 16px", fontSize: 13, color: C.text }}>
                    ✓ <b>No flags.</b> No safety events, struggles or set-up problems, and the plan (if any) was met.
                  </div>
                )
              )}

              {/* v0.69.0 (step 4): the run's exercise videos, when the patient consented. */}
              <PatientAnswers raw={result.questionnaire} />
              <FeedbackReviewCard resultId={result.id} questionnaire={result.questionnaire} raw={result.feedback_review}
                onSaved={(review) => setResult((r) => (r ? { ...r, feedback_review: review } : r))} />

              <SessionVideos run={result as any} />

              {/* ── CLINICAL SUMMARY ── */}
              {result.claude_summary && (
                <div>
                  <SectionHeader title="Clinical Summary" />
                  <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: "16px 18px", fontSize: 13, color: C.text, lineHeight: 1.8, whiteSpace: "pre-wrap" as const }}>{result.claude_summary}</div>
                </div>
              )}

              {/* v0.90.0: the physio's review (notes and Mark reviewed together; session_results.physio_notes, the clinic's update policy). */}
              <RunReview key={`review-${result.id}`} result={result} names={names} reviewing={reviewing} onReviewed={setReviewed} boxRef={reviewBoxRef}
                onSaved={(patch) => { setResult((r) => (r ? { ...r, ...patch } : r)); onReviewed?.(); }} />

              {/* ── EXERCISE BREAKDOWN ── */}
              <div>
                <SectionHeader title="Exercise Breakdown" />
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {result.exercise_results.sort((a, b) => a.sequence_order - b.sequence_order).map((ex, i) => {
                    const exPlan = prescriptionExercises.find(p => p.sequence_order === ex.sequence_order);
                    const exNames = exPlan ? templateNames({ slug: exPlan.slug ?? "", display_name: exPlan.display_name }) : { title: `Exercise ${i + 1}`, simple: null };
                    const norm = ex.comfortable_range_deg != null ? typicalRange(exPlan?.slug, patient, result.started_at) : null;
                    const completionPct = ex.reps_prescribed > 0 ? Math.round(ex.reps_successful / ex.reps_prescribed * 100) : 0;
                    const holdPct = ex.hold_compliance_rate !== null ? Math.round(ex.hold_compliance_rate * 100) : null;
                    const exColor = completionPct >= 80 ? C.green : completionPct >= 60 ? C.orange : C.red;
                    const confColor = ex.landmark_confidence_pct !== null ? (ex.landmark_confidence_pct >= 80 ? C.green : ex.landmark_confidence_pct >= 60 ? C.orange : C.red) : C.textDim;
                    const repTimeline = ex.movement_timeline ?? [];
                    const peaks = repTimeline.filter(r => r.outcome === "success" && r.peakRomDeg !== null).map(r => r.peakRomDeg as number);
                    const isExpanded = expandedExIdx === i;

                    return (
                      <div key={ex.id} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden" }}>
                        {/* Exercise header row */}
                        <div style={{ padding: "14px 16px" }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              <span style={{ width: 24, height: 24, borderRadius: "50%", background: exColor + "20", color: exColor, fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{i + 1}</span>
                              <span><span style={{ fontSize: 14, fontWeight: 600, color: C.text }}>{exNames.title}</span>{exNames.simple && <span style={{ display: "block", fontSize: 11, color: C.textMuted }}>Patient: {exNames.simple}</span>}</span>
                            </div>
                            <span style={{ fontSize: 18, fontWeight: 700, color: exColor }}>{completionPct}%</span>
                          </div>
                          <div style={{ height: 4, background: C.border, borderRadius: 2, marginBottom: 12, overflow: "hidden" }}>
                            <div style={{ height: "100%", width: `${completionPct}%`, background: exColor, borderRadius: 2 }} />
                          </div>

                          {/* Primary metrics grid */}
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginBottom: 10 }}>
                            {[
                              { label: "Prescribed", value: ex.reps_prescribed, color: C.textMuted },
                              { label: "Completed", value: ex.reps_successful, color: C.green },
                              { label: "Failed", value: ex.reps_failed, color: ex.reps_failed > 0 ? C.red : C.textDim },
                              { label: "Hold %", value: holdPct !== null ? `${holdPct}%` : "—", color: holdPct !== null && holdPct >= 80 ? C.green : C.orange },
                            ].map(({ label, value, color }) => (
                              <div key={label} style={{ background: C.surface, borderRadius: 6, padding: "8px", textAlign: "center" }}>
                                <div style={{ fontSize: 16, fontWeight: 700, color }}>{value}</div>
                                <div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>{label}</div>
                              </div>
                            ))}
                          </div>

                          {/* v0.48.0 (S2): what the physio asked Leena to watch for, counted from the reps where measured. */}
                          {/* v0.53.0: measured faults not ticked are counted too ("Also seen"). */}
                          {(() => {
                            const reps = repTimeline.map(r => ({ reason: r.failureReason }));
                            const ticked = exPlan?.watch ?? [];
                            const also = alsoSeen(exPlan?.slug ?? "", ticked, reps);
                            if (!ticked.length && !also.length) return null;
                            return (
                              <div style={{ background: C.surface, borderRadius: 6, padding: "8px 10px", marginBottom: 10, fontSize: 12, color: C.text }}>
                                {ticked.length > 0 && <div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em", marginBottom: 2 }}>Watched for</div>}
                                {watchTally(ticked, reps).map(c => (
                                  <div key={c.id} style={{ color: c.detected && c.reps > 0 ? C.orange : c.detected ? C.green : C.textMuted }}>{tallyLine(c)}</div>
                                ))}
                                {also.length > 0 && <div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em", margin: ticked.length ? "6px 0 2px" : "0 0 2px" }}>Also seen</div>}
                                {also.map(c => <div key={c.id} style={{ color: C.orange }}>{tallyLine(c)}</div>)}
                              </div>
                            );
                          })()}
                          {/* ROM + Hold metrics row */}
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginBottom: 10 }}>
                            <div style={{ background: C.surface, borderRadius: 6, padding: "8px", textAlign: "center" }}>
                              <div style={{ fontSize: 14, fontWeight: 700, color: C.blue }}>{ex.avg_metric_degrees !== null ? `${Math.round(ex.avg_metric_degrees)}°` : "—"}</div>
                              <div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>Avg ROM</div>
                              {ex.target_metric_degrees !== null && <div style={{ fontSize: 10, color: C.orange, marginTop: 2 }}>target {Math.round(ex.target_metric_degrees)}°</div>}
                              {ex.comfortable_range_deg != null && <div style={{ fontSize: 10, color: C.textMuted, marginTop: 2 }} title="The range check before the first rep: as high as was comfortable">comfortable range {Math.round(ex.comfortable_range_deg)}°</div>}
                              {ex.comfortable_range_deg != null && norm && <div style={{ fontSize: 10, color: C.textMuted, marginTop: 2 }} title={`Approximate: ${norm.source.citation} ${norm.source.method} ${norm.source.posture}. Rehably's camera has not yet been checked against an inclinometer, and reads lower near overhead.`}>≈ {shoulderLine(ex.comfortable_range_deg, norm)}</div>}
                              {ex.comfortable_range_deg != null && !norm && movementOf(exPlan?.slug) && !(patient?.date_of_birth && patient?.mobility?.sex) && <div style={{ fontSize: 10, color: C.textDim, marginTop: 2 }}>add date of birth and sex to compare with typical ranges</div>}
                              {ex.posture && <div style={{ fontSize: 10, color: C.textMuted, marginTop: 2 }} title="Seated or standing, as the camera saw it">{ex.posture === "standing" ? "done standing" : ex.posture === "seated" ? "done seated" : "partly standing"}</div>}
                            </div>
                            <div style={{ background: C.surface, borderRadius: 6, padding: "8px", textAlign: "center" }}>
                              <div style={{ fontSize: 14, fontWeight: 700, color: ex.avg_metric_degrees !== null && ex.target_metric_degrees !== null ? (ex.avg_metric_degrees >= ex.target_metric_degrees ? C.green : C.red) : C.textMuted }}>
                                {ex.avg_metric_degrees !== null && ex.target_metric_degrees !== null ? `${ex.avg_metric_degrees >= ex.target_metric_degrees ? "+" : ""}${Math.round(ex.avg_metric_degrees - ex.target_metric_degrees)}°` : "—"}
                              </div>
                              <div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>vs Target</div>
                            </div>
                            <div style={{ background: C.surface, borderRadius: 6, padding: "8px", textAlign: "center" }}>
                              <div style={{ fontSize: 14, fontWeight: 700, color: confColor }}>{ex.landmark_confidence_pct !== null ? `${ex.landmark_confidence_pct}%` : "—"}</div>
                              <div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>Confidence</div>
                            </div>
                          </div>

                          {/* Failure tags */}
                          {(ex.failed_height_count > 0 || ex.failed_hold_count > 0 || ex.failed_balance_count > 0 || ex.failed_isolation_count > 0) && (
                            <div style={{ marginBottom: 10, padding: "8px 12px", background: C.redDim, border: `1px solid ${C.red}20`, borderRadius: 6, fontSize: 12 }}>
                              <span style={{ color: C.textMuted, marginRight: 8 }}>Failures:</span>
                              {ex.failed_height_count > 0 && <span style={{ color: C.red, marginRight: 8 }}>Height ×{ex.failed_height_count}</span>}
                              {ex.failed_hold_count > 0 && <span style={{ color: C.orange, marginRight: 8 }}>Hold ×{ex.failed_hold_count}</span>}
                              {ex.failed_balance_count > 0 && <span style={{ color: C.purple, marginRight: 8 }}>Balance ×{ex.failed_balance_count}</span>}
                              {ex.failed_isolation_count > 0 && <span style={{ color: C.blue }}>Isolation ×{ex.failed_isolation_count}</span>}
                            </div>
                          )}

                          {/* v0.90.0: the physio's comment on this exercise */}
                          <ExerciseComment key={`exnote-${result.id}-${ex.sequence_order}`} initial={result.physio_exercise_notes?.[String(ex.sequence_order)] ?? null} names={names}
                            onSave={(text) => saveExerciseNote(ex.sequence_order, text)} />
                          <div style={{ height: 8 }} />

                          {/* Expand toggle */}
                          {repTimeline.length > 0 && (
                            <button
                              onClick={() => setExpandedExIdx(isExpanded ? null : i)}
                              style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 6, padding: "5px 12px", color: C.textMuted, fontSize: 11, cursor: "pointer", fontFamily: "inherit", width: "100%" }}
                            >
                              {isExpanded ? "▲ Hide per-rep breakdown" : `▼ Show ${repTimeline.length} reps`}
                            </button>
                          )}
                        </div>

                        {/* Per-rep breakdown — expanded */}
                        {isExpanded && repTimeline.length > 0 && (
                          <div style={{ borderTop: `1px solid ${C.border}`, padding: "14px 16px", background: BRAND.off }}>
                            <div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em", fontWeight: 700, marginBottom: 10 }}>Per-Rep Detail</div>
                            <div style={{ overflowX: "auto" as const }}>
                              <table style={{ width: "100%", borderCollapse: "collapse" as const, fontSize: 12 }}>
                                <thead>
                                  <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                                    {["Rep", "Outcome", "Peak ROM", "vs Target", "Hold", "Note", "Judged against"].map(h => (
                                      <th key={h} style={{ padding: "5px 10px", textAlign: "left" as const, fontSize: 10, fontWeight: 700, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em", whiteSpace: "nowrap" as const }}>{h}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {repTimeline.map((rep, ri) => {
                                    const isSuccess = rep.outcome === "success";
                                    // v0.77.0: against the target in force for that rep, where it was kept
                                    const repTarget = rep.lines?.target ?? ex.target_metric_degrees;
                                    const vsTarget = rep.peakRomDeg !== null && repTarget !== null
                                      ? rep.peakRomDeg - repTarget : null;
                                    return (
                                      <tr key={ri} style={{ borderBottom: `1px solid ${C.border}20` }}>
                                        <td style={{ padding: "6px 10px", color: C.textMuted, fontWeight: 600 }}>{rep.rep}</td>
                                        <td style={{ padding: "6px 10px", color: isSuccess ? C.green : C.red, fontWeight: 600 }}>{isSuccess ? "✓" : "✗"}</td>
                                        <td style={{ padding: "6px 10px", color: isSuccess ? C.blue : C.textMuted, fontWeight: 600 }}>{rep.peakRomDeg !== null ? `${rep.peakRomDeg.toFixed(1)}°` : "—"}</td>
                                        <td style={{ padding: "6px 10px", color: vsTarget === null ? C.textDim : vsTarget >= 0 ? C.green : C.red, fontWeight: 600 }}>
                                          {vsTarget !== null ? `${vsTarget >= 0 ? "+" : ""}${vsTarget.toFixed(0)}°` : "—"}
                                        </td>
                                        <td style={{ padding: "6px 10px", color: rep.holdMs !== null ? C.text : C.textDim }}>
                                          {rep.holdMs !== null ? `${(rep.holdMs / 1000).toFixed(1)}s` : "—"}
                                        </td>
                                        <td style={{ padding: "6px 10px", color: C.textMuted, fontSize: 11 }}>
                                          {!isSuccess && rep.failureReason ? rep.failureReason.replace(/_/g, " ") : ""}
                                        </td>
                                        <td style={{ padding: "6px 10px", color: C.textDim, fontSize: 11 }}>
                                          {rep.lines ? linesWords(rep.lines) : "—"}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                            {/* ROM sparkline — simple inline bars */}
                            {peaks.length >= 2 && (
                              <div style={{ marginTop: 12 }}>
                                <div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em", marginBottom: 6 }}>ROM Trend</div>
                                <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 36 }}>
                                  {peaks.map((p, pi) => {
                                    const maxP = Math.max(...peaks);
                                    const minP = Math.min(...peaks);
                                    const range = maxP - minP || 1;
                                    const h = Math.max(8, Math.round(((p - minP) / range) * 28 + 8));
                                    const aboveTarget = ex.target_metric_degrees !== null && p >= ex.target_metric_degrees;
                                    return (
                                      <div key={pi} title={`Rep ${pi + 1}: ${p.toFixed(1)}°`} style={{ flex: 1, height: h, borderRadius: 2, background: aboveTarget ? C.green : C.orange, minWidth: 8, cursor: "default" }} />
                                    );
                                  })}
                                </div>
                                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.textDim, marginTop: 4 }}>
                                  <span>Rep 1</span><span>Rep {peaks.length}</span>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* v0.89.0 (the owner: "Leena's plan and what Leena saw … should be all reorganized"): her coaching in tabs. */}
              <LeenaTabs tabs={[
                { id: "plan", label: "Plan and review", show: !!cleanSavedPlans(result.coach_plans), node: (<>
              {/* v0.85.0-v0.86.0 (C2-C4): the plan's full cycle (before, during, after), then what she decided during the session. */}
              <CoachPlans key={result.id} raw={result.coach_plans} cycleRaw={result.plan_cycle} agreementRaw={result.coach_agreement} resultId={result.id} />
                </>) },
                { id: "decided", label: `What she decided${Array.isArray(result.adaptations) && result.adaptations.length ? ` (${result.adaptations.filter((x) => x.action !== "refused").length})` : ""}`, show: Array.isArray(result.adaptations) && result.adaptations.length > 0, node: (<>
              {Array.isArray(result.adaptations) && result.adaptations.length > 0 && (() => {
                // v0.44.0: what Leena decided during the session (lib/brain), by exercise; refusals are her guardrails at work.
                const done = result.adaptations.filter((x) => x.action !== "refused");
                const refusedN = result.adaptations.reduce((n, x) => n + (x.refused?.length ?? 0), 0);
                const nameOf = (slug: string) => clinicalName(slug) ?? slug.replace(/_/g, " ");
                return (
                  <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "16px 20px", marginTop: 14 }}>
                    <div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", marginBottom: 8 }}>
                      What Leena decided · {done.length}{refusedN ? ` · ${refusedN} refused by the safety limits` : ""}
                    </div>
                    {done.length === 0 && <div style={{ fontSize: 13, color: C.textMuted }}>Nothing changed: every move she proposed was outside the limits.</div>}
                    {done.map((x, i) => (
                      <div key={i} style={{ fontSize: 13, color: C.text, padding: "5px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}
                        title={[x.why ? `Why: ${x.why}` : "", x.refused?.length ? `Refused: ${x.refused.join("; ")}` : ""].filter(Boolean).join("\n")}>
                        <span style={{ color: C.textMuted }}>{x.exercise ? nameOf(x.exercise) : "?"}{x.at ? ` · ${new Date(x.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}: </span>
                        <span style={{ fontWeight: x.action === "ease" || x.action === "move_on" || x.action === "flag_for_physio" ? 700 : 400, color: x.action === "flag_for_physio" ? C.orange : C.text }}>{adaptationLine(x)}</span>
                      </div>
                    ))}
                  </div>
                );
              })()}
                </>) },
                { id: "setup", label: "Calibration and set-up", show: (Array.isArray(result.calibration) && result.calibration.length > 0) || !!cleanChecks(result.calibration_checks)?.length, node: (<>
              {/* v0.71.0: each calibration, its rules and what was learned, for the physio to verify. */}
              <CalibrationChecks raw={result.calibration_checks} />

              {Array.isArray(result.calibration) && result.calibration.length > 0 && (
                // v0.55.0 (station set-up): what Leena measured about the set-up, and every time she took it again.
                <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "16px 20px", marginTop: 14 }}>
                  <div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", marginBottom: 8 }}>
                    What Leena learned · {result.calibration.filter((x) => x.kind === "change").length} change{result.calibration.filter((x) => x.kind === "change").length === 1 ? "" : "s"} noticed
                  </div>
                  {result.calibration.map((x, i) => (
                    <div key={i} style={{ fontSize: 13, color: x.kind === "change" ? C.orange : C.text, padding: "5px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
                      <span style={{ color: C.textMuted }}>{x.station ? `${stationLabel({ view: x.station.startsWith("front") ? "front" : "side", side: x.station.includes("right") ? "right" : x.station.includes("left") ? "left" : null })}` : ""}{x.at ? ` · ${new Date(x.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}: </span>
                      {x.text}
                    </div>
                  ))}
                </div>
              )}
                </>) },
                { id: "space", label: `How she saw the space${cleanLooks(result.looks)?.length ? ` (${cleanLooks(result.looks)!.length})` : ""}`, show: !!cleanLooks(result.looks)?.length, node: (<>
                  <LeenaLooks looks={cleanLooks(result.looks) ?? []} />
                </>) },
              ]} />

              {usage.length > 0 && (() => {
                // v0.44.3 (the owner): tokens and cost of the AI behind this assignment, by kind of call (lib/ai/pricing.ts).
                const { total, byRoute } = sumUsage(usage);
                const cell = (label: string, value: string, hint?: string) => (
                  <div title={hint}><div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>{label}</div><div style={{ fontSize: 15, color: C.text, marginTop: 2, fontWeight: 700 }}>{value}</div></div>
                );
                return (
                  <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "16px 20px", marginTop: 14 }}>
                    <div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", marginBottom: 10 }}>
                      AI use for this assignment · {total.calls} calls{" "}
                      <span style={{ textTransform: "none" as const, letterSpacing: 0 }}>(every run of it; list prices, voice estimated)</span>
                    </div>
                    <div style={{ display: "flex", gap: 28, flexWrap: "wrap" as const, marginBottom: 10 }}>
                      {cell("Cost", money(total.cost), "Claude at list prices; the voice estimated from the characters spoken")}
                      {cell("Tokens in", tokenCount(total.input + total.cacheRead + total.cacheWrite), total.cacheRead ? `${tokenCount(total.cacheRead)} read from the cache` : undefined)}
                      {cell("Tokens out", tokenCount(total.output))}
                      {cell("Voice", `${tokenCount(total.chars)} chars`, `About ${Math.round(total.chars / 15 / 60)} min of speech`)}
                    </div>
                    {Object.entries(byRoute).sort((a, b) => b[1].cost - a[1].cost).map(([route, t], i) => (
                      <div key={route} style={{ fontSize: 13, color: C.text, padding: "5px 0", borderTop: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", gap: 12 }}>
                        <span>{ROUTE_NAMES[route] ?? route} <span style={{ color: C.textMuted }}>· {t.calls} {t.calls === 1 ? "call" : "calls"} · {route === "tts" ? `${tokenCount(t.chars)} chars` : `${tokenCount(t.input + t.cacheRead + t.cacheWrite)} in / ${tokenCount(t.output)} out`}</span></span>
                        <span style={{ fontWeight: 700 }}>{money(t.cost)}</span>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {/* ── COPY TO CLIPBOARD ── */}
              <Btn onClick={() => {
                const lines = [
                  `Session: ${sessionTitle}${ref ? ` (#${ref})` : ""}`,
                  ...(repeatBadge((result as any)?.repeat_round) ? [repeatBadge((result as any)?.repeat_round)!] : []),
                  `Date: ${result.completed_at ? formatDate(result.completed_at) : "—"}`,
                  `Mobility Score: ${score ?? "—"}/100`,
                  `Duration: ${result.duration_ms ? formatDuration(result.duration_ms) : "—"}`,
                  (() => { const q = cleanQuestionnaire(result.questionnaire); return q ? `Patient's answers:\n${QUESTIONS.map((x) => `  - ${x.physio}: ${answerWords(x.id, q.answers[x.id]) ?? (q.skipped.includes(x.id) ? "skipped" : "not answered")}`).join("\n")}${q.overall ? `\n  - Overall: thumbs ${q.overall}` : ""}${q.comment ? `\n  - Comment: "${q.comment}"` : ""}` : ""; })(),
                  (() => { const fr = readFeedbackReview(result.feedback_review); return fr ? `Leena's review after the patient's feedback:\n  ${fr.complaint}\n  Updated commentary: ${fr.commentary}\n${fr.findings.map((f) => `  - ${AREA_WORDS[f.area]}: ${f.what} (${f.evidence})`).join("\n")}\n  Leena's self-review:\n${fr.selfReview.map((l) => `  - ${l.change} (${l.why})`).join("\n")}${fr.forPhysio ? `\n  For you: ${fr.forPhysio}` : ""}` : ""; })(),
                  summary?.alerts.length ? `Flags:\n${summary.alerts.map((x) => `  - ${x.label}: ${x.detail}${x.more?.length ? `\n${x.more.map((m) => `      ${m}`).join("\n")}` : ""}`).join("\n")}` : "Flags: none",
                  "", "Exercise Results:",
                  ...result.exercise_results.sort((a, b) => a.sequence_order - b.sequence_order).map((ex, i) => {
                    const plan = prescriptionExercises.find(p => p.sequence_order === ex.sequence_order);
                    const name = plan ? templateLine({ slug: plan.slug ?? "", display_name: plan.display_name }) : `Exercise ${i + 1}`;
                    const repLines = (ex.movement_timeline ?? []).map(r =>
                      `    Rep ${r.rep}: ${r.outcome} peak=${r.peakRomDeg?.toFixed(1) ?? "n/a"}° hold=${r.holdMs !== null ? (r.holdMs/1000).toFixed(1) + "s" : "n/a"}${r.failureReason ? " (" + r.failureReason + ")" : ""}`
                    ).join("\n");
                    const comment = result.physio_exercise_notes?.[String(ex.sequence_order)]?.text;
                    return `  ${i + 1}. ${name}: ${ex.reps_successful}/${ex.reps_prescribed} reps | avg ROM ${ex.avg_metric_degrees !== null ? Math.round(ex.avg_metric_degrees) + "°" : "n/a"} | target ${ex.target_metric_degrees !== null ? Math.round(ex.target_metric_degrees) + "°" : "n/a"}${comment ? `\n    Physio: ${comment}` : ""}\n${repLines}`;
                  }),
                  result.claude_summary ? `\nClinical Summary:\n${result.claude_summary}` : "",
                  result.physio_notes ? `\nPhysio's review:\n${result.physio_notes}` : "",
                ].join("\n");
                navigator.clipboard.writeText(lines);
              }} variant="ghost">📋 Copy Full Report</Btn>

            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Assign Protocol Flow ─────────────────────────────────────────────────────

/** v0.52.2 (testers: no way to change an assigned protocol): `editing` opens a session not yet run with its saved settings,
 *  and saving updates its exercises in place (the same link and assignment code). */
function AssignSessionPanel({ patient, templates, onAssign, onCancel, editing }: { patient: Patient; templates: SessionTemplate[]; onAssign: () => void; onCancel: () => void; editing?: { id: string; title: string; sourceProtocolId: string | null } }) {
  const supabase = getSupabaseClient();
  const [step, setStep] = useState<"pick" | "override">("pick");
  const [selectedTemplate, setSelectedTemplate] = useState<SessionTemplate | null>(null);
  const [tagFilter, setTagFilter] = useState<string>("");
  const [search, setSearch] = useState("");
  const [overrides, setOverrides] = useState<{ reps: number; hold_ms: number; note: string; rom_target: number | null; rom_encourage: number | null; watch?: string[]; }[]>([]);
  const [saving, setSaving] = useState(false);
  // v0.54.0: run the exercises in the physio's order instead of grouping them by position (sessions.keep_order).
  const [keepOrder, setKeepOrder] = useState(false);
  // v0.95.0: may the patient do the session again once it's finished, and how many extra rounds a day (null = no limit).
  const [repeats, setRepeats] = useState<RepeatSetting>(DEFAULT_REPEATS);
  // Per-patient tolerances for each exercise (lib/coach/patientTolerances.ts):
  // only what the physio changes is saved; the rest comes from the clinic.
  const [tols, setTols] = useState<PatientTolerances[]>([]);
  const [clinic, setClinic] = useState<CoachSettings>(COACH_DEFAULTS);
  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase.from("coach_settings").select("settings").maybeSingle();
        if (data) setClinic(resolveCoachSettings((data as { settings: unknown }).settings));
      } catch { /* clinic defaults stay the built-in ones */ }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    if (!editing) return;
    (async () => {
      const { data, error } = await supabase.from("session_blocks")
        .select("id, sequence_order, session_block_exercises(id, sequence_order, exercise_template_id, reps_override, hold_ms_override, coaching_notes, watch_for, rom_target_degrees, rom_encourage_degrees, tolerances, exercise_templates(id, slug, clinical_name, display_name, default_reps, default_hold_ms, exercise_type, rom_start_degrees, rom_norm_degrees, rom_max_degrees, rom_acceptable_min, clinical_objective, camera_position))")
        .eq("session_id", editing.id).order("sequence_order");
      if (error || !data) { setLoadError(error?.message ?? "Couldn't load this session."); return; }
      const rows = (data as Record<string, unknown>[]).flatMap(b => ((b.session_block_exercises as Record<string, unknown>[]) ?? []))
        .sort((a, b) => (a.sequence_order as number) - (b.sequence_order as number));
      const proto = templates.find(t => t.id === editing.sourceProtocolId);
      setSelectedTemplate({
        id: proto?.id ?? editing.id, title: editing.title, objective: proto?.objective ?? null, session_coaching_context: proto?.session_coaching_context ?? null,
        estimated_duration_mins: proto?.estimated_duration_mins ?? 0, tags: proto?.tags ?? [], created_at: proto?.created_at ?? "",
        exercises: rows.map((r, i) => ({ id: r.id as string, template_id: proto?.id ?? "", exercise_template_id: r.exercise_template_id as string, sequence_order: i,
          default_reps: r.reps_override as number | null, default_hold_ms: r.hold_ms_override as number | null, exercise_template: r.exercise_templates as SessionTemplateExercise["exercise_template"] })),
      });
      setOverrides(rows.map(r => {
        const t = r.exercise_templates as { default_reps?: number; default_hold_ms?: number } | null;
        return { reps: (r.reps_override as number | null) ?? t?.default_reps ?? 6, hold_ms: (r.hold_ms_override as number | null) ?? t?.default_hold_ms ?? 2000,
          note: (r.coaching_notes as string | null) ?? "", rom_target: r.rom_target_degrees as number | null, rom_encourage: r.rom_encourage_degrees as number | null,
          watch: (r.watch_for as string[] | null) ?? [] };
      }));
      setTols(rows.map(r => cleanTolerances(r.tolerances)));
      const { data: sess } = await supabase.from("sessions").select("keep_order, repeats_allowed, repeat_limit").eq("id", editing.id).maybeSingle();
      setKeepOrder(!!(sess as { keep_order?: boolean } | null)?.keep_order);
      const sr = sess as { repeats_allowed?: boolean; repeat_limit?: number | null } | null;
      setRepeats(cleanRepeat(sr?.repeats_allowed ?? true, sr?.repeat_limit ?? null));
      setStep("override");
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id]);

  const saveEdits = async () => {
    if (!editing || !selectedTemplate) return;
    setSaving(true);
    try {
      const { data: now } = await supabase.from("sessions").select("status, progress").eq("id", editing.id).single();
      if (!now || now.status !== "pending" || (now.progress && (now.progress as { done?: number[] }).done?.length)) {
        alert("This session has been started since you opened it, so it can't be changed. Assign a new one instead.");
        return;
      }
      for (const [i, ex] of selectedTemplate.exercises.entries()) {
        const { error } = await supabase.from("session_block_exercises").update({
          reps_override: overrides[i]?.reps ?? null, hold_ms_override: overrides[i]?.hold_ms ?? null, coaching_notes: overrides[i]?.note || null,
          watch_for: cleanWatch(overrides[i]?.watch, ex.exercise_template?.slug ?? ""), rom_target_degrees: overrides[i]?.rom_target ?? null,
          rom_encourage_degrees: overrides[i]?.rom_encourage ?? null, tolerances: Object.keys(cleanTolerances(tols[i])).length ? cleanTolerances(tols[i]) : null,
        }).eq("id", ex.id);
        if (error) throw error;
      }
      const mins = protocolMinutes(selectedTemplate.exercises.map((ex, i) => ({ ...ex, default_reps: overrides[i]?.reps ?? ex.default_reps, default_hold_ms: overrides[i]?.hold_ms ?? ex.default_hold_ms })));
      await supabase.from("sessions").update({ keep_order: keepOrder, repeats_allowed: repeats.allowed, repeat_limit: repeats.limit, ...(mins ? { estimated_duration_mins: mins } : {}) }).eq("id", editing.id);
      onAssign();
    } catch (err) { alert("Couldn't save: " + (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err))); }
    finally { setSaving(false); }
  };

  const filteredTemplates = templates.filter(t => {
    const matchSearch = search === "" || t.title.toLowerCase().includes(search.toLowerCase());
    const matchTag = tagFilter === "" || t.tags.includes(tagFilter);
    return matchSearch && matchTag;
  });

  const selectTemplate = (t: SessionTemplate) => {
    setSelectedTemplate(t);
    setOverrides(t.exercises.map(ex => ({
      reps: ex.default_reps ?? ex.exercise_template?.default_reps ?? 6,
      hold_ms: ex.default_hold_ms ?? ex.exercise_template?.default_hold_ms ?? 2000,
      note: "",
      rom_target: ex.exercise_template?.rom_acceptable_min ?? null,
      rom_encourage: null,
      watch: defaultWatch(ex.exercise_template?.slug ?? ""),
    })));
    setTols(t.exercises.map(() => ({})));
    setStep("override");
  };

  const assign = async () => {
    if (!selectedTemplate) return;
    setSaving(true);
    try {
      const { data: session, error: sErr } = await supabase
        .from("sessions").insert({ title: selectedTemplate.title, objective: selectedTemplate.objective, patient_id: patient.id, physio_id: null, estimated_duration_mins: protocolMinutes(selectedTemplate.exercises) || 1, status: "pending", source_protocol_id: selectedTemplate.id, keep_order: keepOrder, repeats_allowed: repeats.allowed, repeat_limit: repeats.limit }).select().single();
      if (sErr) throw sErr;
      const { data: block, error: bErr } = await supabase.from("session_blocks").insert({ session_id: session.id, protocol_id: selectedTemplate.id, sequence_order: 0, rest_before_ms: 0 }).select().single();
      if (bErr) throw bErr;
      const { error: eErr } = await supabase.from("session_block_exercises").insert(
        selectedTemplate.exercises.map((ex, i) => ({ session_block_id: block.id, exercise_template_id: ex.exercise_template_id, sequence_order: i, reps_override: overrides[i]?.reps ?? null, hold_ms_override: overrides[i]?.hold_ms ?? null, coaching_notes: overrides[i]?.note || null, watch_for: cleanWatch(overrides[i]?.watch, ex.exercise_template?.slug ?? ""), rom_target_degrees: overrides[i]?.rom_target ?? null, rom_encourage_degrees: overrides[i]?.rom_encourage ?? null, tolerances: Object.keys(cleanTolerances(tols[i])).length ? cleanTolerances(tols[i]) : null }))
      );
      if (eErr) throw eErr;
      onAssign();
    } catch (err) { console.error("Assign failed:", err); }
    finally { setSaving(false); }
  };

  const allTags = Array.from(new Set(templates.flatMap(t => t.tags))).sort();

  if (editing && step === "pick") return (
    <div style={{ padding: "24px 0", textAlign: "center", color: loadError ? C.red : C.textMuted, fontSize: 13 }}>
      {loadError ?? "Loading the session…"}
      <div style={{ marginTop: 12 }}><Btn small onClick={onCancel}>Back</Btn></div>
    </div>
  );

  if (step === "pick") return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>Assign Protocol to {patient.full_name}</div>
        <button onClick={onCancel} style={{ background: "none", border: "none", color: C.textMuted, fontSize: 18, cursor: "pointer" }}>✕</button>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search templates…" style={{ flex: 1, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "7px 12px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none" }} />
        <select value={tagFilter} onChange={e => setTagFilter(e.target.value)} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "7px 12px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none", cursor: "pointer" }}>
          <option value="">All tags</option>
          {allTags.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      {filteredTemplates.length === 0 ? (
        <div style={{ textAlign: "center", padding: "32px 0", color: C.textDim, fontSize: 13 }}>No templates match your filter.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 400, overflowY: "auto" }}>
          {filteredTemplates.map(t => (
            <div key={t.id} onClick={() => selectTemplate(t)} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 16px", cursor: "pointer" }} onMouseEnter={e => (e.currentTarget.style.borderColor = C.borderFocus)} onMouseLeave={e => (e.currentTarget.style.borderColor = C.border)}>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: C.text }}>{t.title}</div>
                <span style={{ fontSize: 11, color: C.textDim, whiteSpace: "nowrap" as const }}>{t.exercises.length} ex · about {protocolMinutes(t.exercises)} min</span>
              </div>
              {t.objective && <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 6 }}>{t.objective}</div>}
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" as const }}>
                {t.tags.map(tag => <span key={tag} style={{ fontSize: 10, padding: "2px 6px", borderRadius: 4, background: C.blueDim, color: C.blue, fontWeight: 600 }}>{tag}</span>)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button onClick={() => editing ? onCancel() : setStep("pick")} style={{ background: "none", border: "none", color: C.blue, cursor: "pointer", fontSize: 13, padding: 0 }}>← Back</button>
        <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{editing ? "Edit: " : ""}{selectedTemplate?.title}</div>
      </div>
      <div style={{ fontSize: 12, color: C.textMuted }}>Adjust reps, hold duration, ROM targets and how forgiving the coach is, per exercise, for {patient.full_name}.</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 480, overflowY: "auto" }}>
        {selectedTemplate?.exercises.sort((a, b) => a.sequence_order - b.sequence_order).map((ex, i) => {
          const romStart = ex.exercise_template?.rom_start_degrees ?? 0;
          const romNorm = ex.exercise_template?.rom_norm_degrees ?? null;
          const romMax = ex.exercise_template?.rom_max_degrees ?? romNorm ?? 180;
          const romMin = ex.exercise_template?.rom_acceptable_min ?? null;
          const hasRom = romNorm !== null;
          const currentTarget = overrides[i]?.rom_target ?? romMin ?? romNorm ?? null;
          const currentEncourage = overrides[i]?.rom_encourage ?? null;
          return (
            <div key={ex.id} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "12px 14px" }}>
              {(() => { const n = templateNames({ slug: ex.exercise_template?.slug ?? "", display_name: ex.exercise_template?.display_name ?? "" }); return (
                <div style={{ marginBottom: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{i + 1}. {n.title}</div>
                  {n.simple && <div style={{ fontSize: 11, color: C.textMuted, marginTop: 1 }}>Patient: {n.simple}</div>}
                </div>); })()}
              <div style={{ display: "flex", gap: 12, marginBottom: hasRom ? 12 : 0 }}>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>Reps</label>
                  <input type="number" value={overrides[i]?.reps ?? 6} min={1} max={30} onChange={e => setOverrides(prev => prev.map((o, j) => j === i ? { ...o, reps: parseInt(e.target.value) || 1 } : o))} style={{ width: "100%", marginTop: 4, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 8px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none" }} />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>Hold (s)</label>
                  <input type="number" value={msToSeconds(overrides[i]?.hold_ms ?? 2000)} min={0} max={10} step={0.5} onChange={e => setOverrides(prev => prev.map((o, j) => j === i ? { ...o, hold_ms: secondsToMs(e.target.value) } : o))} style={{ width: "100%", marginTop: 4, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 8px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none" }} />
                </div>
                <div style={{ flex: 2 }}>
                  <label title="Leena says this to the patient, word for word, after introducing the exercise." style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>Note Leena says to the patient</label>
                  <input value={overrides[i]?.note ?? ""} maxLength={MAX_NOTE} placeholder="e.g. Keep your elbow soft" onChange={e => setOverrides(prev => prev.map((o, j) => j === i ? { ...o, note: e.target.value } : o))} style={{ width: "100%", marginTop: 4, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 8px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none" }} />
                </div>
              </div>
              {/* v0.52.2: knees are set as degrees short of straight (the templates' flexion; the old sliders ran from 90 down
                  to 0, min above max, and didn't move); sit to stand has no angle to set (it counts standing up fully). */}
              {(ex.exercise_template?.slug ?? "") === "sit_to_stand" ? (
                <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 10, fontSize: 12, color: C.textMuted, lineHeight: 1.5 }}>
                  <b style={{ color: C.text }}>No angle to set.</b> A repetition counts when the patient stands up fully (hips and knees straight, held for the hold time) and sits back down. Reps and hold are the settings that matter here.
                </div>
              ) : (ex.exercise_template?.slug ?? "").startsWith("knee_extension") ? (() => {
                const bent = romStart || 90;                       // flexion at rest
                const tgt = currentTarget ?? romMin ?? 30;          // degrees short of straight
                const enc = currentEncourage;
                const words = (f: number) => f <= 0 ? "Fully straight" : `Within ${f}° of straight`;
                return (
                  <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 10, display: "flex", flexDirection: "column", gap: 10 }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                        <label style={{ fontSize: 11, color: C.orange, textTransform: "uppercase" as const, letterSpacing: "0.04em", fontWeight: 600 }}>Expected ROM — hold fires here</label>
                        <span style={{ fontSize: 12, fontWeight: 700, color: C.orange }}>{words(tgt)} <span style={{ fontWeight: 400, color: C.textDim }}>(knee {180 - tgt}°)</span></span>
                      </div>
                      <input type="range" min={10} max={bent} step={5} value={bent - tgt} onChange={e => { const f = bent - parseInt(e.target.value); setOverrides(prev => prev.map((o, j) => j !== i ? o : { ...o, rom_target: f, rom_encourage: o.rom_encourage !== null && o.rom_encourage >= f ? null : o.rom_encourage })); }} style={{ width: "100%", accentColor: C.orange, cursor: "pointer" }} />
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.textDim, marginTop: 2 }}>
                        <span>{bent - 10}° short (a little lift)</span><span>straight</span>
                      </div>
                    </div>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                        <label style={{ fontSize: 11, color: C.green, textTransform: "uppercase" as const, letterSpacing: "0.04em", fontWeight: 600 }}>Encourage-to ROM</label>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ fontSize: 12, fontWeight: 700, color: enc !== null ? C.green : C.textDim }}>{enc !== null ? words(enc) : "Not set"}</span>
                          {enc !== null && <button onClick={() => setOverrides(prev => prev.map((o, j) => j === i ? { ...o, rom_encourage: null } : o))} style={{ background: "none", border: "none", color: C.textDim, cursor: "pointer", fontSize: 11, padding: "0 2px", fontFamily: "inherit" }}>clear</button>}
                        </div>
                      </div>
                      {tgt > 0 ? (
                        <input type="range" min={bent - tgt + 5} max={bent} step={5} value={enc !== null ? bent - enc : Math.min(bent, bent - tgt + 10)} onChange={e => { const f = bent - parseInt(e.target.value); setOverrides(prev => prev.map((o, j) => j === i ? { ...o, rom_encourage: f } : o)); }} style={{ width: "100%", accentColor: C.green, cursor: "pointer", opacity: enc !== null ? 1 : 0.4 }} />
                      ) : <div style={{ fontSize: 11, color: C.textDim }}>The target is already fully straight.</div>}
                    </div>
                  </div>
                );
              })() : hasRom && (
                <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 10, display: "flex", flexDirection: "column", gap: 10 }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                      <label style={{ fontSize: 11, color: C.orange, textTransform: "uppercase" as const, letterSpacing: "0.04em", fontWeight: 600 }}>Expected ROM — hold fires here</label>
                      <span style={{ fontSize: 12, fontWeight: 700, color: C.orange }}>{currentTarget ?? "—"}°</span>
                    </div>
                    <input type="range" min={romStart} max={romNorm ?? romMax} step={5} value={currentTarget ?? (romMin ?? romNorm ?? romStart)} onChange={e => { const val = parseInt(e.target.value); setOverrides(prev => prev.map((o, j) => { if (j !== i) return o; const newEncourage = o.rom_encourage !== null && o.rom_encourage <= val ? null : o.rom_encourage; return { ...o, rom_target: val, rom_encourage: newEncourage }; })); }} style={{ width: "100%", accentColor: C.orange, cursor: "pointer" }} />
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.textDim, marginTop: 2 }}>
                      <span>{romStart}° (rest)</span>
                      {romNorm !== null && <span>norm {romNorm}°</span>}
                    </div>
                  </div>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                      <label style={{ fontSize: 11, color: C.green, textTransform: "uppercase" as const, letterSpacing: "0.04em", fontWeight: 600 }}>Encourage-to ROM</label>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ fontSize: 12, fontWeight: 700, color: currentEncourage !== null ? C.green : C.textDim }}>{currentEncourage !== null ? `${currentEncourage}°` : "Not set"}</span>
                        {currentEncourage !== null && <button onClick={() => setOverrides(prev => prev.map((o, j) => j === i ? { ...o, rom_encourage: null } : o))} style={{ background: "none", border: "none", color: C.textDim, cursor: "pointer", fontSize: 11, padding: "0 2px", fontFamily: "inherit" }}>clear</button>}
                      </div>
                    </div>
                    <input type="range" min={currentTarget ?? romMin ?? romStart} max={romMax} step={5} value={currentEncourage ?? (currentTarget !== null ? Math.min((currentTarget ?? 0) + 10, romMax) : romMax)} onChange={e => setOverrides(prev => prev.map((o, j) => j === i ? { ...o, rom_encourage: parseInt(e.target.value) } : o))} style={{ width: "100%", accentColor: C.green, cursor: "pointer", opacity: currentEncourage !== null ? 1 : 0.4 }} />
                  </div>
                </div>
              )}
              {/* v0.48.0 (S2): what Leena watches for in this exercise (a shared list per movement). v0.53.0: the usual ones are
                  pre-selected, no limit; she says the first SAY_MAX, her AI gets them all. */}
              {(() => {
                const slug = ex.exercise_template?.slug ?? "";
                const opts = watchFor(slug);
                if (!opts.length) return null;
                const chosen = overrides[i]?.watch ?? [];
                const toggle = (id: string) => setOverrides(prev => prev.map((o, j) => j !== i ? o : { ...o, watch: (o.watch ?? []).includes(id) ? (o.watch ?? []).filter(x => x !== id) : cleanWatch([...(o.watch ?? []), id], slug) }));
                return (
                  <div style={{ marginTop: 8 }}>
                    <div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.04em", fontWeight: 600, marginBottom: 4 }}>Leena watches for</div>
                    <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 6 }}>
                      {opts.map(w => {
                        const on = chosen.includes(w.id);
                        const full = false;
                        return <button key={w.id} onClick={() => toggle(w.id)} title={w.detect.length ? "Counted for you in the session result" : "Watched by Leena's AI only (not measured)"} style={{ fontSize: 12, padding: "4px 10px", borderRadius: 999, border: `1px solid ${on ? C.blue : C.border}`, background: on ? C.blueDim : "transparent", color: full ? C.textDim : on ? C.blue : C.text, cursor: full ? "default" : "pointer", fontFamily: "inherit" }}>{on ? "✓ " : ""}{w.label}{w.detect.length ? "" : " *"}</button>;
                      })}
                    </div>
                    <div style={{ fontSize: 10, color: C.textDim, marginTop: 3 }}>
                      {(() => { const said = watchItems(cleanWatch(chosen, slug)).slice(0, SAY_MAX); return said.length ? <>She tells the patient about {said.map(w => w.label.toLowerCase()).join(" and ")}; her AI watches for all the ticked ones. </> : null; })()}
                      * watched by her AI only, not measured. Measured faults are counted in the session result whether ticked or not.</div>
                  </div>
                );
              })()}
              {/* v0.21.0: what the patient's mobility profile means for this exercise. */}
              {(() => {
                const slug = ex.exercise_template?.slug ?? "";
                const check = exerciseCheck(slug, patient.mobility ?? {});
                const posture = choosesPosture(slug) && !isEmpty(patient.mobility ?? {}) ? armPosture(patient.mobility, null) : null;
                // v0.48.0: a precaution's ceiling for this exercise, and whether the target is capped by it.
                const ceil = ceilingFor(patient.precautions ?? [], slug, new Date().toISOString().slice(0, 10));
                const tgt = overrides[i]?.rom_target ?? ex.exercise_template?.rom_acceptable_min ?? null;
                if (!check.warning && !posture && !ceil) return null;
                return (
                  <div style={{ fontSize: 12, marginTop: 6, color: check.allowed ? C.textMuted : C.red }}>
                    {check.warning && <div style={{ color: check.allowed ? "#B7791F" : C.red, fontWeight: 600 }}>{check.warning}</div>}
                    {ceil && <div style={{ color: "#B7791F", fontWeight: 600 }}>Precaution: no higher than {ceil.maxDeg}°{ceil.note ? ` (${ceil.note})` : ""}.{tgt !== null && tgt > ceil.maxDeg ? ` The target ${tgt}° will be capped at ${ceil.maxDeg}°.` : ""}</div>}
                    {posture && <div>Runs {posture === "either" ? "seated or standing (standing when able)" : posture} for this patient.</div>}
                  </div>
                );
              })()}
              {/* How forgiving the coach is for this patient (per exercise). */}
              {(() => {
                const slug = ex.exercise_template?.slug ?? "";
                const flexion = slug.startsWith("shoulder_flexion");
                const oneArm = /_(right|left)$/.test(slug) && (slug.startsWith("shoulder_flexion") || slug.startsWith("shoulder_abduction"));
                const shown = TOLERANCE_DEFS.filter(d => d.key === "holdSlipSeconds" || (d.key === "sidewaysAllowanceDeg" && flexion) || (d.key === "otherArmAllowanceDeg" && oneArm));
                const mine = tols[i] ?? {};
                const eff = effectiveTolerances(mine, clinic);
                const preset = presetOf(mine);
                const setOne = (k: ToleranceKey, v: number | undefined) => setTols(prev => prev.map((t, j) => { if (j !== i) return t; const n = { ...t }; if (v === undefined) delete n[k]; else n[k] = v; return n; }));
                return (
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px dashed ${C.border}` }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" as const, marginBottom: 6 }}>
                      <span style={{ fontSize: 11, color: C.textDim, fontWeight: 700, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>How forgiving</span>
                      <div style={{ display: "flex", gap: 4 }}>
                        {(Object.keys(PRESETS) as PresetName[]).map(name => (
                          <button key={name} title={PRESETS[name].help} onClick={() => setTols(prev => prev.map((t, j) => j === i ? { ...PRESETS[name].values } : t))}
                            style={{ fontSize: 11, padding: "3px 10px", borderRadius: 12, cursor: "pointer", fontFamily: "inherit", fontWeight: 600, border: `1px solid ${preset === name ? C.blue : C.border}`, background: preset === name ? C.blueDim : C.surface, color: preset === name ? C.blue : C.textMuted }}>
                            {PRESETS[name].label}
                          </button>
                        ))}
                        {preset === "custom" && <span style={{ fontSize: 11, padding: "3px 8px", color: C.orange, fontWeight: 600 }}>Custom</span>}
                      </div>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {shown.map(d => {
                        const k = d.key as ToleranceKey;
                        const own = mine[k] !== undefined;
                        return (
                          <label key={k} style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 12, color: C.textMuted }}>
                            <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                              <span>{d.label}</span>
                              <span style={{ color: own ? C.blue : C.textDim, fontWeight: 700 }}>
                                {eff[k]}{d.unit === "°" ? "°" : ` ${d.unit ?? ""}`}{own ? "" : " (clinic)"}
                                {own && <button onClick={(e) => { e.preventDefault(); setOne(k, undefined); }} style={{ marginLeft: 6, background: "none", border: "none", color: C.textDim, cursor: "pointer", fontSize: 11, padding: 0 }}>reset</button>}
                              </span>
                            </span>
                            <input type="range" min={d.min} max={d.max} step={d.step} value={eff[k]} onChange={e => setOne(k, Number(e.target.value))} style={{ width: "100%", accentColor: C.blue, cursor: "pointer" }} />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          );
        })}
      </div>
      {(() => {
        // v0.47.0: "What Leena knows" (lib/brief/brief.ts): the Session Brief this assignment gives her, and its gaps.
        const exs = [...(selectedTemplate?.exercises ?? [])].sort((a, b) => a.sequence_order - b.sequence_order);
        const b = compileBrief({
          patientName: patient.full_name, goals: patient.goals, objective: selectedTemplate?.objective,
          context: selectedTemplate?.session_coaching_context, minutes: protocolMinutes(exs) || null,
          exercises: exs.map((ex, i) => {
            const slug = ex.exercise_template?.slug ?? "";
            const knee = slug.startsWith("knee_extension");
            return { slug, name: templateNames({ slug, display_name: ex.exercise_template?.display_name ?? "" }).title, clinicalObjective: ex.exercise_template?.clinical_objective,
              note: overrides[i]?.note, watch: overrides[i]?.watch, encourage: overrides[i]?.rom_encourage, target: knee ? (overrides[i]?.rom_target != null ? kneeTargetToInterior(overrides[i]!.rom_target!) : null) : (overrides[i]?.rom_target ?? null),
              ceiling: ceilingFor(patient.precautions ?? [], slug, new Date().toISOString().slice(0, 10))?.maxDeg ?? null };
          }),
          communication: patient.communication, caregiver: !!patient.mobility?.aids?.includes("caregiver"),
        });
        const k = knows(b, { affectedSide: patient.mobility?.affectedSide ?? null, seatedOrStanding: patient.mobility?.exercisePosture ? MOBILITY_OPTIONS.exercisePosture[patient.mobility.exercisePosture].toLowerCase() : null });
        return (
          <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em", fontWeight: 700 }}>What Leena knows</div>
            {k.lines.map((l, i) => <div key={i} style={{ fontSize: 13, color: C.text, lineHeight: 1.5 }}>{l}</div>)}
            {k.gaps.map((g, i) => <div key={`g${i}`} style={{ fontSize: 12, color: C.orange, lineHeight: 1.5 }}>⚠ <strong>{g.what}:</strong> {g.effect}</div>)}
          </div>
        );
      })()}
      {/* v0.54.0: the session plan (lib/plan/sessionPlan.ts): how Leena groups the exercises by position. */}
      {(() => {
        const exs = [...(selectedTemplate?.exercises ?? [])].sort((a, b) => a.sequence_order - b.sequence_order);
        const items = exs.map(ex => planItemFor(ex.exercise_template?.slug ?? "", templateNames({ slug: ex.exercise_template?.slug ?? "", display_name: ex.exercise_template?.display_name ?? "" }).title, ex.exercise_template?.camera_position));
        const plan = planSession(items, { keepOrder, mobility: patient.mobility ?? {} });
        const lines = planLines(plan, items);
        return (
          <div style={{ background: C.bg, border: `1px solid ${plan.conflicts.length ? C.red : C.border}`, borderRadius: 8, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em", fontWeight: 700 }}>What Leena will do</div>
            {lines.map((l, i) => <div key={i} style={{ fontSize: 13, color: plan.conflicts.some(c => c.text === l) ? C.red : C.text, lineHeight: 1.5, fontWeight: plan.conflicts.some(c => c.text === l) ? 600 : 400 }}>{l}</div>)}
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.text, cursor: "pointer", marginTop: 4 }}>
              <input type="checkbox" checked={keepOrder} onChange={e => setKeepOrder(e.target.checked)} />
              Keep my order (don't group the exercises by position)
            </label>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" as const, fontSize: 13, color: C.text, marginTop: 4 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input type="checkbox" checked={repeats.allowed} onChange={e => setRepeats(r => ({ ...r, allowed: e.target.checked }))} />
                Let the patient do it again once it's finished
              </label>
              {repeats.allowed && (
                <select value={repeats.limit === null ? "any" : String(repeats.limit)} onChange={e => setRepeats(r => ({ ...r, limit: e.target.value === "any" ? null : Number(e.target.value) }))}
                  style={{ fontSize: 13, padding: "3px 6px", border: `1px solid ${C.border}`, borderRadius: 6, background: C.surface, color: C.text }}>
                  {LIMIT_CHOICES.map(n => <option key={n ?? "any"} value={n === null ? "any" : String(n)}>{n === null ? "as often as they like" : `up to ${n} extra round${n === 1 ? "" : "s"} a day`}</option>)}
                </select>
              )}
            </div>
            <div style={{ fontSize: 12, color: C.textDim, lineHeight: 1.5 }}>Each extra round is saved as its own run, marked 🔁 for you, and Leena knows it's a repeat.</div>
            {plan.conflicts.length > 0 && <div style={{ fontSize: 12, color: C.red, lineHeight: 1.5 }}>This protocol has an exercise the patient can't do. Choose another protocol, or update the patient's profile if it has changed.</div>}
          </div>
        );
      })()}
      {(() => {
        const exs = [...(selectedTemplate?.exercises ?? [])].sort((a, b) => a.sequence_order - b.sequence_order);
        const blocked = exs.some(ex => !exerciseCheck(ex.exercise_template?.slug ?? "", patient.mobility ?? {}).allowed);
        return editing
          ? <Btn onClick={saveEdits} variant="primary" disabled={saving || blocked} fullWidth>{saving ? "Saving…" : "Save changes"}</Btn>
          : <Btn onClick={assign} variant="primary" disabled={saving || blocked} fullWidth>{saving ? "Assigning…" : `Assign Protocol to ${patient.full_name}`}</Btn>;
      })()}
    </div>
  );
}

// ─── Patient Profile Panel ────────────────────────────────────────────────────

// v0.70.0 (the owner: "too many things going on this patient panel and the panel is too skinny … protocol assignment
// is most important"): the patient is a full page, not a drawer. A header with who they are, their care team and the
// main action (Assign protocol), the numbers that need attention, then tabs: Overview, Protocols, Session runs, Goals,
// Health, Portal & consent. Rules for the numbers in lib/patient/overview.ts.
type PatientTab = "overview" | "protocols" | "runs" | "goals" | "health" | "portal";

function PCard({ title, action, children, tone }: { title?: string; action?: React.ReactNode; children: React.ReactNode; tone?: string }) {
  return (
    <section style={{ background: C.surface, border: `1px solid ${tone ? tone + "55" : C.border}`, borderRadius: 12, padding: "18px 20px", minWidth: 0 }}>
      {(title || action) && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 14, flexWrap: "wrap" as const }}>
          {title && <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: tone ?? C.text }}>{title}</h3>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

function sessionStatus(s: PrescribedSession): { label: string; color: string } {
  if (outcomeOf(s) === "finished_early") return { label: "Finished early", color: C.orange };
  if (outcomeOf(s) === "closed_unfinished") return { label: "Not finished in time", color: C.orange };
  if (s.status === "completed") return { label: "Completed", color: C.green };
  if (s.status === "pending") return { label: "Not started", color: C.blue };
  if (s.status === "paused") return { label: "Paused", color: C.orange };
  if (s.status === "in_progress") return { label: "In progress", color: C.orange };
  return { label: s.status, color: C.textMuted };
}

function PatientProfilePanel({ patient, prescriptions, templates, onClose, onEdit, onDelete, onRefresh }: { patient: Patient; prescriptions: PrescribedSession[]; templates: SessionTemplate[]; onClose: () => void; onEdit: () => void; onDelete: () => void; onRefresh: () => void; }) {
  const supabase = getSupabaseClient();
  const clinicData = useClinic();
  const age = patient.date_of_birth ? calcAge(patient.date_of_birth) : null;
  const bmi = patient.height_cm && patient.weight_kg ? calcBMI(patient.height_cm, patient.weight_kg) : null;
  const bmiInfo = bmi ? bmiCategory(bmi) : null;
  const patientSessions = prescriptions.filter(s => s.patient_id === patient.id).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  // v0.62.2: a session the patient finished early (End -> Finish now with exercises left) stays to do until the physio closes it.
  const completedSessions = patientSessions.filter(s => s.status === "completed" && !isToDo(s));
  const pendingSessions = patientSessions.filter(s => isToDo(s));
  const waiting = upNext(patientSessions);

  const [tab, setTab] = useState<PatientTab>("overview");
  const [moreOpen, setMoreOpen] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [editingSession, setEditingSession] = useState<{ id: string; title: string; sourceProtocolId: string | null } | null>(null);
  const [viewingResultsId, setViewingResultsId] = useState<string | null>(null);
  const [viewingResultsTitle, setViewingResultsTitle] = useState<string>("");
  const [viewingRunId, setViewingRunId] = useState<string | undefined>(undefined);
  // v0.65.0 (docs/SESSION_REVIEW.md step 2): every run of every session, with its numbers and review state.
  const [runs, setRuns] = useState<RunItem[] | null>(null);
  const reloadRuns = useCallback(() => { loadRuns(supabase, { patientId: patient.id }).then(setRuns); }, [supabase, patient.id]);
  useEffect(() => { reloadRuns(); }, [reloadRuns]);
  const [sessionFilter, setSessionFilter] = useState<"all" | "pending" | "completed">("pending");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  useEffect(() => { window.scrollTo?.({ top: 0 }); }, [patient.id]);

  const overview = patientOverview(patientSessions, runs ?? []);
  const filteredSessions = sessionFilter === "pending" ? pendingSessions : sessionFilter === "completed" ? completedSessions : patientSessions;
  const today = new Date().toISOString().slice(0, 10);
  const activePrecautions = (patient.precautions ?? []).filter((p) => isActive(p, today));
  const mobility = mobilitySummary(patient.mobility)?.replace(/^Mobility: /, "") ?? null;
  const communication = communicationSummary(patient.communication ?? {});
  const team = careTeamOf(clinicData.links, patient.id);

  const startAssign = () => { setEditingSession(null); setAssigning(true); setTab("protocols"); };
  const openRun = (r: RunItem) => { setViewingRunId(r.id); setViewingResultsId(r.sessionId ?? ""); setViewingResultsTitle(r.title); };

  // v0.28.4 (the owner's request): close assignments that are pending, in progress or paused, so they no longer
  // count as to do. The session is marked completed with pause_reason "closed_by_physio"; exercises not done stay
  // recorded as not done (no results are invented).
  const [closingIds, setClosingIds] = useState<string[]>([]);
  const handleMarkCompleted = async (list: PrescribedSession[]) => {
    if (!list.length) return;
    const what = list.length === 1 ? `"${list[0].title}"` : `these ${list.length} sessions`;
    if (!confirm(`Mark ${what} as completed?\n\nThey will no longer count as to do. Exercises the patient didn't do stay recorded as not done.`)) return;
    const ids = list.map((x) => x.id);
    setClosingIds(ids);
    const { error } = await supabase.from("sessions")
      .update({ status: "completed", pause_reason: "closed_by_physio", updated_at: new Date().toISOString() })
      .in("id", ids);
    setClosingIds([]);
    if (error) { alert("Couldn't mark them as completed: " + error.message); return; }
    onRefresh();
  };

  // v0.95.0: change whether the patient may do a finished session again, on any assignment.
  const setRepeatOf = async (s: PrescribedSession, value: string) => {
    const r: RepeatSetting = value === "no" ? { allowed: false, limit: s.repeat_limit ?? null } : cleanRepeat(true, value === "any" ? null : Number(value));
    const { error } = await supabase.from("sessions").update({ repeats_allowed: r.allowed, repeat_limit: r.limit }).eq("id", s.id);
    if (error) { alert("Couldn't change it: " + error.message); return; }
    onRefresh();
  };

  const handleDeleteSession = async (sessionId: string, title: string) => {
    if (!confirm(`Delete session "${title}"? This cannot be undone.`)) return;
    setDeletingId(sessionId);
    try {
      const { data: blocks } = await supabase.from("session_blocks").select("id").eq("session_id", sessionId);
      if (blocks && blocks.length > 0) {
        const blockIds = blocks.map((b: { id: string }) => b.id);
        await supabase.from("session_block_exercises").delete().in("session_block_id", blockIds);
        await supabase.from("session_blocks").delete().eq("session_id", sessionId);
      }
      const { error } = await supabase.from("sessions").delete().eq("id", sessionId);
      if (error) throw error;
      onRefresh();
    } catch (err: unknown) { alert(err instanceof Error ? err.message : "Delete failed"); }
    finally { setDeletingId(null); }
  };

  const smallBtn = (color: string, busy = false): React.CSSProperties => ({ padding: "5px 11px", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: busy ? "not-allowed" : "pointer", background: color + "12", color, border: `1px solid ${color}40`, opacity: busy ? 0.5 : 1, fontFamily: "inherit" });
  const label: React.CSSProperties = { fontSize: 11, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600, marginBottom: 4 };

  // One assigned session. `compact` (the overview) leaves out the details and the less used actions.
  const SessionCard = ({ s, compact }: { s: PrescribedSession; compact?: boolean }) => {
    const st = sessionStatus(s);
    const total = totalCount(s.progress, s.exercises.length);
    return (
      <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{s.title}</div>
            <div style={{ fontSize: 12, color: C.textDim, marginTop: 2 }}>
              {s.exercises.length} exercise{s.exercises.length !== 1 ? "s" : ""} · about {sessionMinutes(s.exercises.map(e => ({ reps: e.reps, holdMs: e.hold_ms })))} min · assigned {formatDate(s.created_at)}
              {" · "}<button title="Assignment ID — click to copy the full ID" onClick={() => { try { navigator.clipboard?.writeText(s.id); } catch {} }}
                style={{ fontSize: 11, fontFamily: "ui-monospace, monospace", fontWeight: 600, color: C.textMuted, background: "none", border: "none", padding: 0, cursor: "pointer" }}>{assignmentCode(s.id)} ⧉</button>
            </div>
          </div>
          <Badge label={st.label} color={st.color} />
        </div>
        {s.status === "completed" && s.pause_reason === "closed_by_physio" && (
          <div style={{ fontSize: 12, color: C.textMuted }}>Marked completed by the physio{s.progress ? ` · ${s.progress.done.length} of ${s.progress.total} exercise${s.progress.total !== 1 ? "s" : ""} done` : " · not started"}</div>
        )}
        {outcomeOf(s) === "closed_unfinished" && (
          <div style={{ fontSize: 12, color: C.textMuted }}>Closed by itself: not finished in time{s.progress ? ` · ${doneCount(s.progress)} of ${total} exercise${total !== 1 ? "s" : ""} done` : ""}{s.progress?.updated_at ? ` · last activity ${formatDateTime(s.progress.updated_at)}` : ""}</div>
        )}
        {outcomeOf(s) === "finished_early" && (
          <div style={{ fontSize: 12, color: C.textMuted }}>
            The patient chose Finish now · {doneCount(s.progress)} of {total} exercise{total !== 1 ? "s" : ""} done{s.progress?.updated_at ? ` · ${formatDateTime(s.progress.updated_at)}` : ""}{compact ? "" : " · they can continue it until it closes itself (Coach Lab, Patient portal), or start it again; Mark completed closes it now"}
          </div>
        )}
        {(s.status === "paused" || s.status === "in_progress") && s.progress && (
          <div style={{ fontSize: 12, color: C.textMuted }}>
            {s.progress.done.length} of {s.progress.total} exercise{s.progress.total !== 1 ? "s" : ""} done
            {s.status === "paused" && s.paused_at ? ` · paused ${formatDateTime(s.paused_at)}` : ` · last activity ${formatDateTime(s.progress.updated_at)}`}
            {s.pause_reason === "walked_away" ? " · patient walked away" : s.pause_reason === "ended" ? " · patient ended early" : s.pause_reason === "camera_lost" ? " · the camera stopped" : s.pause_reason === "stop_signal" ? " · patient asked to stop (crossed arms)" : ""}
          </div>
        )}
        {!compact && s.exercises.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 4 }}>
            {s.exercises.slice(0, 6).map((ex, i) => <span key={i} style={{ fontSize: 11, padding: "2px 8px", borderRadius: 12, background: C.surface, border: `1px solid ${C.border}`, color: C.textMuted }} title={ex.display_name}>{templateNames({ slug: ex.slug ?? "", display_name: ex.display_name }).title}</span>)}
            {s.exercises.length > 6 && <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 12, background: C.surface, border: `1px solid ${C.border}`, color: C.textMuted }}>+{s.exercises.length - 6} more</span>}
          </div>
        )}
        {!compact && (() => {
          const r = cleanRepeat(s.repeats_allowed ?? true, s.repeat_limit ?? null);
          return (
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: C.textMuted }} title={repeatWords(r)}>
              🔁 Once finished:
              <select value={!r.allowed ? "no" : r.limit === null ? "any" : String(r.limit)} onChange={e => setRepeatOf(s, e.target.value)}
                style={{ fontSize: 12, padding: "2px 4px", border: `1px solid ${C.border}`, borderRadius: 6, background: C.surface, color: C.text }}>
                <option value="no">no repeats</option>
                {LIMIT_CHOICES.map(n => <option key={n ?? "any"} value={n === null ? "any" : String(n)}>{n === null ? "may repeat as often as they like" : `up to ${n} extra round${n === 1 ? "" : "s"} a day`}</option>)}
              </select>
            </label>
          );
        })()}
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const }}>
          <Btn onClick={() => window.open(`/session?prescription=${s.id}`, "_blank")} small>{s.status === "completed" ? "↺ Re-run" : s.status === "paused" || s.status === "in_progress" ? "▶ Continue session" : "▶ Run session"}</Btn>
          {s.status === "completed" && <Btn onClick={() => { setViewingRunId(undefined); setViewingResultsId(s.id); setViewingResultsTitle(s.title); }} small variant="ghost">📊 Results</Btn>}
          {s.status === "pending" && !s.progress?.done?.length && <Btn onClick={() => { setAssigning(false); setEditingSession({ id: s.id, title: s.title, sourceProtocolId: s.source_protocol_id }); setTab("protocols"); }} small variant="ghost">✎ Edit</Btn>}
          {!compact && isToDo(s) && <button onClick={() => handleMarkCompleted([s])} disabled={closingIds.includes(s.id)} title="Close it: it no longer counts as to do" style={smallBtn(C.green, closingIds.includes(s.id))}>{closingIds.includes(s.id) ? "Marking…" : "✓ Mark completed"}</button>}
          {!compact && s.status === "pending" && <button onClick={() => handleDeleteSession(s.id, s.title)} disabled={deletingId === s.id} style={{ ...smallBtn(C.red, deletingId === s.id), marginLeft: "auto" }}>{deletingId === s.id ? "Deleting…" : "🗑 Delete"}</button>}
        </div>
      </div>
    );
  };

  const Stat = ({ value, caption, color, onClick }: { value: React.ReactNode; caption: string; color?: string; onClick?: () => void }) => (
    <button onClick={onClick} disabled={!onClick} style={{ textAlign: "left", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: "14px 16px", cursor: onClick ? "pointer" : "default", fontFamily: "inherit", minWidth: 0 }}>
      <div style={{ fontSize: 24, fontWeight: 800, color: color ?? C.text, lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: 12, color: C.textMuted, marginTop: 4 }}>{caption}</div>
    </button>
  );

  const healthBits = (full: boolean) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {(full ? (patient.precautions ?? []) : activePrecautions).length > 0 && (
        <div style={{ background: C.orangeDim, border: `1px solid ${C.orange}40`, borderRadius: 8, padding: "10px 14px" }}>
          <div style={{ ...label, color: C.orange }}>⚠ Precautions</div>
          {(full ? patient.precautions : activePrecautions).map((p, j) => {
            const on = isActive(p, today);
            return <div key={j} style={{ fontSize: 13, color: on ? C.text : C.textDim, lineHeight: 1.6 }}>{precautionLine(p)}{on ? "" : " (ended)"}</div>;
          })}
        </div>
      )}
      {patient.condition_notes && <div><div style={label}>Condition</div><div style={{ fontSize: 13, color: C.text, lineHeight: 1.6 }}>{patient.condition_notes}</div></div>}
      {patient.goals && <div><div style={label}>Their goals</div><div style={{ fontSize: 13, color: C.text, lineHeight: 1.6 }}>{patient.goals}</div></div>}
      {mobility && <div><div style={label}>Mobility</div><div style={{ fontSize: 13, color: C.text, lineHeight: 1.6 }}>{mobility}</div></div>}
      {communication && <div><div style={label}>Communication</div><div style={{ fontSize: 13, color: C.text, lineHeight: 1.6 }}>{communication}</div></div>}
      {!patient.condition_notes && !patient.goals && !mobility && !communication && !(patient.precautions ?? []).length && (
        <div style={{ fontSize: 13, color: C.textDim }}>Nothing recorded yet. <button onClick={onEdit} style={{ border: "none", background: "none", color: C.blue, fontWeight: 600, cursor: "pointer", padding: 0, fontFamily: "inherit", fontSize: 13 }}>Add their condition, mobility and precautions</button>: Leena uses them to coach safely.</div>
      )}
    </div>
  );

  const TABS: { id: PatientTab; label: string; count?: number; alert?: boolean }[] = [
    { id: "overview", label: "Overview" },
    { id: "protocols", label: "Protocols", count: pendingSessions.length },
    { id: "runs", label: "Session runs", count: overview.toReview, alert: overview.toReview > 0 },
    { id: "goals", label: "Goals" },
    { id: "health", label: "Health", alert: activePrecautions.length > 0 },
    { id: "portal", label: "Portal & consent" },
  ];

  const assignForm = editingSession ? (
    <AssignSessionPanel key={editingSession.id} patient={patient} templates={templates} editing={editingSession} onAssign={() => { setEditingSession(null); onRefresh(); }} onCancel={() => setEditingSession(null)} />
  ) : assigning ? (
    <AssignSessionPanel patient={patient} templates={templates} onAssign={() => { setAssigning(false); notifyPatient(patient.id); onRefresh(); }} onCancel={() => setAssigning(false)} />
  ) : null;

  const contact = [patient.email, patient.phone].filter(Boolean).join(" · ");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <button onClick={onClose} style={{ alignSelf: "flex-start", border: "none", background: "none", color: C.textMuted, fontSize: 13, fontWeight: 600, cursor: "pointer", padding: 0, fontFamily: "inherit" }}>← All patients</button>

      {/* Who they are, and the main action */}
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 14, padding: "20px 22px", display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" as const }}>
        <PatientPhoto photoUrl={patient.photo_url} name={patient.full_name} size={72} />
        <div style={{ flex: "1 1 260px", minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: C.text }}>{patient.full_name}</h2>
          <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" as const }}>
            <Badge label={PATIENT_TYPE_LABELS[patient.patient_type] ?? patient.patient_type} color={PATIENT_TYPE_COLORS[patient.patient_type] ?? C.blue} />
            {age !== null && <Badge label={`Age ${age}`} color={C.textMuted} />}
            {bmi && bmiInfo && <Badge label={`BMI ${bmi}`} color={bmiInfo.color} />}
            {activePrecautions.length > 0 && <Badge label={`⚠ ${activePrecautions.length} precaution${activePrecautions.length > 1 ? "s" : ""}`} color={C.orange} />}
          </div>
          <div style={{ fontSize: 12, color: C.textMuted, marginTop: 8, display: "flex", gap: 14, flexWrap: "wrap" as const }}>
            <span title="Care team">👥 {team.length ? careTeamLine(clinicData.links, patient.id, clinicData.names) : <button onClick={() => setTab("portal")} style={{ border: "none", background: "none", color: C.blue, fontWeight: 600, cursor: "pointer", padding: 0, fontFamily: "inherit", fontSize: 12 }}>Assign a physio</button>}</span>
            {contact && <span>✉ {contact}</span>}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const, position: "relative" }}>
          <button onClick={startAssign} style={{ padding: "11px 20px", borderRadius: 10, border: "none", background: C.blue, color: "#fff", fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", boxShadow: "0 4px 14px rgba(108,99,255,0.30)" }}>＋ Assign protocol</button>
          <Btn onClick={onEdit}>Edit profile</Btn>
          <button onClick={() => setMoreOpen((v) => !v)} aria-label="More" style={{ padding: "8px 12px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.surface, color: C.textMuted, fontSize: 16, cursor: "pointer", lineHeight: 1 }}>⋯</button>
          {moreOpen && (
            <div style={{ position: "absolute", right: 0, top: "100%", marginTop: 6, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, boxShadow: "0 10px 30px rgba(15,17,23,0.12)", padding: 6, zIndex: 20, minWidth: 200 }}>
              {pendingSessions.length > 1 && <button onClick={() => { setMoreOpen(false); handleMarkCompleted(pendingSessions); }} style={{ display: "block", width: "100%", textAlign: "left", border: "none", background: "none", padding: "8px 10px", fontSize: 13, color: C.text, cursor: "pointer", borderRadius: 6, fontFamily: "inherit" }}>✓ Mark all {pendingSessions.length} to-do sessions completed</button>}
              <button onClick={() => { setMoreOpen(false); onDelete(); }} style={{ display: "block", width: "100%", textAlign: "left", border: "none", background: "none", padding: "8px 10px", fontSize: 13, color: C.red, cursor: "pointer", borderRadius: 6, fontFamily: "inherit" }}>🗑 Delete patient</button>
            </div>
          )}
        </div>
      </div>

      {/* What needs attention */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        <Stat value={pendingSessions.length} caption={pendingSessions.length === 1 ? "session waiting" : "sessions waiting"} color={pendingSessions.length ? C.blue : C.textDim} onClick={() => { setSessionFilter("pending"); setTab("protocols"); }} />
        <Stat value={runs === null ? "…" : overview.toReview} caption={`runs to review${runs && flaggedWords(runs.filter((r) => !r.reviewed)) ? ` · ${flaggedWords(runs.filter((r) => !r.reviewed))}` : ""}`} color={overview.toReview ? C.orange : C.textDim} onClick={() => setTab("runs")} />
        <Stat value={runs === null ? "…" : sinceWords(overview.lastRunAt)} caption="last exercised" />
        <Stat value={overview.recentScore ?? "—"} caption="recent score" color={overview.recentScore === null ? C.textDim : overview.recentScore >= 80 ? C.green : overview.recentScore >= 60 ? C.orange : C.red} />
        <Stat value={`${completedSessions.length}/${patientSessions.length}`} caption={overview.rate === null ? "sessions completed" : `completed · ${overview.rate}%`} color={C.green} onClick={() => { setSessionFilter("completed"); setTab("protocols"); }} />
      </div>

      {/* Tabs */}
      <div role="tablist" style={{ display: "flex", gap: 2, borderBottom: `1px solid ${C.border}`, overflowX: "auto" }}>
        {TABS.map((t) => {
          const on = tab === t.id;
          return (
            <button key={t.id} role="tab" aria-selected={on} onClick={() => setTab(t.id)}
              style={{ border: "none", background: "none", padding: "10px 14px", fontSize: 14, fontWeight: on ? 700 : 500, color: on ? C.blue : C.textMuted, borderBottom: `2px solid ${on ? C.blue : "transparent"}`, marginBottom: -1, cursor: "pointer", whiteSpace: "nowrap" as const, fontFamily: "inherit", display: "flex", alignItems: "center", gap: 6 }}>
              {t.label}
              {!!t.count && <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 7px", borderRadius: 10, background: t.alert ? C.orangeDim : C.blueDim, color: t.alert ? C.orange : C.blue }}>{t.count}</span>}
              {!t.count && t.alert && <span style={{ width: 7, height: 7, borderRadius: 4, background: C.orange }} />}
            </button>
          );
        })}
      </div>

      {tab === "overview" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16, alignItems: "start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
            <PCard title="Up next for the patient" action={<Btn onClick={startAssign} small variant="primary">＋ Assign protocol</Btn>}>
              {waiting.length === 0 ? (
                <div style={{ textAlign: "center", padding: "18px 8px" }}>
                  <div style={{ fontSize: 28, marginBottom: 6 }}>📋</div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: C.text }}>Nothing waiting</div>
                  <div style={{ fontSize: 13, color: C.textMuted, margin: "4px 0 12px" }}>Assign a protocol and the patient can start it from their link or portal.</div>
                  <Btn onClick={startAssign} variant="primary">＋ Assign protocol</Btn>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {waiting.slice(0, 3).map((s) => <SessionCard key={s.id} s={s} compact />)}
                  {waiting.length > 3 && <button onClick={() => { setSessionFilter("pending"); setTab("protocols"); }} style={{ border: "none", background: "none", color: C.blue, fontWeight: 600, cursor: "pointer", fontSize: 13, padding: 0, textAlign: "left", fontFamily: "inherit" }}>See all {waiting.length} waiting →</button>}
                </div>
              )}
            </PCard>
            <PCard title="Latest runs" action={runs && runs.length > 0 ? <button onClick={() => setTab("runs")} style={{ border: "none", background: "none", color: C.blue, fontWeight: 600, cursor: "pointer", fontSize: 13, padding: 0, fontFamily: "inherit" }}>All {runs.length} →</button> : undefined}>
              {runs === null ? <div style={{ fontSize: 13, color: C.textDim }}>Loading…</div> : <RunsList runs={runs.slice(0, 3)} filter={false} empty="No sessions done yet." onOpen={openRun} />}
            </PCard>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
            <PCard title="Things to know" tone={activePrecautions.length ? C.orange : undefined} action={<button onClick={() => setTab("health")} style={{ border: "none", background: "none", color: C.blue, fontWeight: 600, cursor: "pointer", fontSize: 13, padding: 0, fontFamily: "inherit" }}>Health →</button>}>
              {healthBits(false)}
            </PCard>
            <PCard title="Goals" action={<button onClick={() => setTab("goals")} style={{ border: "none", background: "none", color: C.blue, fontWeight: 600, cursor: "pointer", fontSize: 13, padding: 0, fontFamily: "inherit" }}>Manage →</button>}>
              <GoalsPanel patientId={patient.id} />
            </PCard>
          </div>
        </div>
      )}

      {tab === "protocols" && (
        assignForm ? (
          <PCard>{assignForm}</PCard>
        ) : (
          <PCard title="Assigned protocols" action={
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const }}>
              <div style={{ display: "flex", gap: 2, background: C.bg, borderRadius: 20, padding: 3, border: `1px solid ${C.border}` }}>
                {(["pending", "completed", "all"] as const).map(f => {
                  const on = sessionFilter === f;
                  return <button key={f} onClick={() => setSessionFilter(f)} style={{ padding: "4px 12px", borderRadius: 16, fontSize: 12, fontWeight: 600, cursor: "pointer", border: "none", background: on ? C.surface : "transparent", color: on ? C.blue : C.textMuted, boxShadow: on ? "0 1px 3px rgba(15,17,23,0.10)" : "none", fontFamily: "inherit" }}>
                    {f === "all" ? `All · ${patientSessions.length}` : f === "pending" ? `To do · ${pendingSessions.length}` : `Completed · ${completedSessions.length}`}
                  </button>;
                })}
              </div>
              <Btn onClick={startAssign} variant="primary" small>＋ Assign protocol</Btn>
            </div>
          }>
            {filteredSessions.length === 0 ? (
              <div style={{ fontSize: 13, color: C.textDim, padding: "28px 0", textAlign: "center" }}>
                {patientSessions.length === 0 ? <>No protocols assigned yet. <button onClick={startAssign} style={{ border: "none", background: "none", color: C.blue, fontWeight: 600, cursor: "pointer", padding: 0, fontFamily: "inherit", fontSize: 13 }}>Assign the first one</button>.</> : sessionFilter === "pending" ? "Nothing waiting for the patient." : "No completed sessions yet."}
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(380px, 1fr))", gap: 12 }}>
                {(sessionFilter === "pending" ? waiting : filteredSessions).map(s => <SessionCard key={s.id} s={s} />)}
              </div>
            )}
          </PCard>
        )
      )}

      {tab === "runs" && (
        <PCard title="Session runs" action={overview.toReview > 0 ? <span style={{ fontSize: 12, color: C.orange, fontWeight: 700 }}>{overview.toReview} to review{runs && flaggedWords(runs.filter((r) => !r.reviewed)) ? ` · ${flaggedWords(runs.filter((r) => !r.reviewed))}` : ""}</span> : undefined}>
          {runs === null ? <div style={{ fontSize: 13, color: C.textDim }}>Loading…</div> : (
            <>
              <RunsList runs={runs} pageSize={10} empty="No sessions done yet." onOpen={openRun} />
            </>
          )}
        </PCard>
      )}

      {tab === "goals" && <PCard><GoalsPanel patientId={patient.id} /></PCard>}

      {tab === "health" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16, alignItems: "start" }}>
          <PCard title="Health and how to coach them" action={<Btn onClick={onEdit} small>Edit</Btn>}>{healthBits(true)}</PCard>
          <PCard title="Details">
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14 }}>
              <div><div style={label}>Date of birth</div><div style={{ fontSize: 13 }}>{patient.date_of_birth ? `${formatDate(patient.date_of_birth)}${age !== null ? ` (${age})` : ""}` : "—"}</div></div>
              <div><div style={label}>Type</div><div style={{ fontSize: 13 }}>{PATIENT_TYPE_LABELS[patient.patient_type] ?? patient.patient_type}</div></div>
              <div><div style={label}>Height</div><div style={{ fontSize: 13 }}>{patient.height_cm ? `${patient.height_cm} cm` : "—"}</div></div>
              <div><div style={label}>Weight</div><div style={{ fontSize: 13 }}>{patient.weight_kg ? `${patient.weight_kg} kg` : "—"}{bmi && bmiInfo ? ` · BMI ${bmi} (${bmiInfo.label})` : ""}</div></div>
              <div><div style={label}>Email</div><div style={{ fontSize: 13, wordBreak: "break-all" as const }}>{patient.email ?? "—"}</div></div>
              <div><div style={label}>Phone</div><div style={{ fontSize: 13 }}>{patient.phone ?? "—"}</div></div>
              <div><div style={label}>Registered</div><div style={{ fontSize: 13 }}>{formatDate(patient.created_at)}</div></div>
            </div>
          </PCard>
        </div>
      )}

      {tab === "portal" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16, alignItems: "start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 0, minWidth: 0 }}>
            <PortalPanel patientId={patient.id} patientName={patient.full_name} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 0, minWidth: 0 }}>
            <CareTeamPanel patientId={patient.id} />
            <VideoConsentPanel patientId={patient.id} />
          </div>
        </div>
      )}

      {viewingResultsId !== null && <SessionResultsPanel prescriptionId={viewingResultsId} resultId={viewingRunId} sessionTitle={viewingResultsTitle} patient={patient} onReviewed={reloadRuns} onClose={() => { setViewingResultsId(null); setViewingRunId(undefined); }} />}
    </div>
  );
}

// ─── Patients Tab ─────────────────────────────────────────────────────────────

function PatientsTab({ showToast, prescriptions, templates, onRefresh }: { showToast: (msg: string, ok?: boolean) => void; prescriptions: PrescribedSession[]; templates: SessionTemplate[]; onRefresh: () => void; }) {
  const supabase = getSupabaseClient();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"list" | "create" | "edit">("list");
  const [saving, setSaving] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [viewingPatient, setViewingPatient] = useState<Patient | null>(null);
  const [editForm, setEditForm] = useState<PatientForm>(emptyForm());
  const clinicData = useClinic();
  const [filter, setFilter] = useState<PatientFilter>("all");
  const [query, setQuery] = useState("");

  const loadPatients = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.from("patients").select("*").order("created_at", { ascending: false });
    const list: Patient[] = (data ?? []).map((p: Record<string, unknown>) => ({ id: p.id as string, first_name: (p.first_name as string) ?? "", last_name: (p.last_name as string) ?? "", full_name: (`${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || (p.full_name as string)) ?? "Unknown", patient_type: p.patient_type as string, condition_notes: p.condition_notes as string | null, goals: p.goals as string | null, date_of_birth: p.date_of_birth as string | null, height_cm: p.height_cm as number | null, weight_kg: p.weight_kg as number | null, photo_url: p.photo_url as string | null, created_at: p.created_at as string, email: (p.email as string | null) ?? null, phone: (p.phone as string | null) ?? null, mobility: cleanMobility(p.mobility), precautions: cleanPrecautions(p.precautions), communication: cleanCommunication(p.coaching_preferences) }));
    if (data) setPatients(list);
    setLoading(false);
    return list;
  }, [supabase]);

  useEffect(() => { loadPatients(); }, [loadPatients]);

  const handleSave = async (form: PatientForm, photoUrl: string | null) => {
    if (!form.first_name.trim()) { showToast("First name is required.", false); return; }
    if (form.email.trim() && !looksLikeEmail(form.email)) { showToast("That email address doesn't look right.", false); return; }
    setSaving(true);
    let savedId: string | null = null;
    try {
      const payload = { first_name: form.first_name.trim(), last_name: form.last_name.trim(), full_name: `${form.first_name.trim()} ${form.last_name.trim()}`.trim(), patient_type: form.patient_type, date_of_birth: form.date_of_birth || null, condition_notes: form.condition_notes || null, goals: form.goals || null, height_cm: parseFloat(form.height_cm) || null, weight_kg: parseFloat(form.weight_kg) || null, photo_url: photoUrl ?? (mode === "edit" ? selectedPatient?.photo_url : null), consent_given_at: new Date().toISOString(), email: form.email.trim().toLowerCase() || null, phone: form.phone.trim() || null, mobility: cleanMobility(form.mobility), precautions: cleanPrecautions(form.precautions), coaching_preferences: cleanCommunication(form.communication) };
      if (mode === "edit" && selectedPatient) {
        const { error } = await supabase.from("patients").update(payload).eq("id", selectedPatient.id);
        if (error) throw error; showToast("Patient updated.");
        savedId = selectedPatient.id;
      } else {
        const { data: made, error } = await supabase.from("patients").insert(payload).select("id").single();
        if (error) throw error; showToast(`Patient "${payload.full_name}" registered.`);
        savedId = (made as { id: string } | null)?.id ?? null;
      }
      setMode("list"); setSelectedPatient(null);
      const list = await loadPatients();
      await clinicData.reloadLinks(); // whoever registers a patient joins their care team (database trigger)
      // v0.62.0: with an email, open the profile, where their portal link is waiting to be copied or sent.
      // v0.70.0: after editing, back to their page.
      const saved = (payload.email || mode === "edit") && savedId ? list.find((x) => x.id === savedId) : null;
      if (saved) setViewingPatient(saved);
    } catch (err: unknown) { showToast(err instanceof Error ? err.message : "Failed.", false); }
    finally { setSaving(false); }
  };

  const startEdit = (p: Patient) => {
    const ftIn = p.height_cm ? cmToFtIn(p.height_cm) : { ft: 0, inches: 0 };
    setEditForm({ first_name: p.first_name, last_name: p.last_name, date_of_birth: p.date_of_birth ?? "", patient_type: p.patient_type, condition_notes: p.condition_notes ?? "", goals: p.goals ?? "", height_cm: p.height_cm ? String(p.height_cm) : "", weight_kg: p.weight_kg ? String(p.weight_kg) : "", height_ft: String(ftIn.ft), height_in: String(ftIn.inches), weight_lbs: p.weight_kg ? String(kgToLbs(p.weight_kg)) : "", height_unit: "cm", weight_unit: "kg", email: p.email ?? "", phone: p.phone ?? "", mobility: p.mobility ?? {}, precautions: p.precautions ?? [], communication: p.communication ?? {} });
    setSelectedPatient(p); setViewingPatient(null); setMode("edit");
  };

  const handleDelete = async (p: Patient) => {
    if (!confirm(`Delete patient "${p.full_name}"?`)) return;
    await supabase.from("patients").delete().eq("id", p.id);
    showToast("Patient deleted."); setViewingPatient(null); loadPatients();
  };

  return (
    <div>
      {mode === "list" && !viewingPatient && (
        <div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
            <div><h2 style={{ fontSize: 18, fontWeight: 700, margin: "0 0 4px" }}>Patients</h2><p style={{ fontSize: 13, color: C.textMuted, margin: 0 }}>{patients.length} registered</p></div>
            <Btn variant="primary" onClick={() => { setMode("create"); setEditForm(emptyForm()); }}>+ Register Patient</Btn>
          </div>
          {/* v0.68.0: whose patients */}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" as const, alignItems: "center", marginBottom: 16 }}>
            {([["all", "All"], ["mine", "My patients"], ["none", "Unassigned"]] as [PatientFilter, string][]).map(([k, label]) => {
              const on = filter === k;
              const n = filterPatients(patients, clinicData.links, k, clinicData.me?.id ?? null).length;
              return <button key={label} onClick={() => setFilter(k)} style={{ fontSize: 12, fontWeight: on ? 700 : 500, padding: "5px 12px", borderRadius: 16, border: `1px solid ${on ? C.blue : C.border}`, background: on ? C.blueDim : C.surface, color: on ? C.blue : C.textMuted, cursor: "pointer", fontFamily: "inherit" }}>{label} · {n}</button>;
            })}
            {clinicData.team.filter((t) => t.active).length > 1 && (
              <select value={typeof filter === "object" ? filter.physio : ""} onChange={(e) => setFilter(e.target.value ? { physio: e.target.value } : "all")}
                style={{ fontSize: 12, padding: "5px 10px", borderRadius: 16, border: `1px solid ${typeof filter === "object" ? C.blue : C.border}`, background: typeof filter === "object" ? C.blueDim : C.surface, color: C.text, fontFamily: "inherit", cursor: "pointer" }}>
                <option value="">By team member…</option>
                {clinicData.team.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{clinicData.names[t.id]}</option>)}
              </select>
            )}
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name…" style={{ marginLeft: "auto", minWidth: 180, fontSize: 13, padding: "6px 12px", border: `1px solid ${C.border}`, borderRadius: 6, background: C.surface, color: C.text, fontFamily: "inherit", outline: "none" }} />
          </div>
          {loading ? <div style={{ textAlign: "center", padding: "40px 0", color: C.textMuted }}>Loading…</div> : patients.length === 0 ? (
            <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: "48px 32px", textAlign: "center" }}><div style={{ fontSize: 32, marginBottom: 12 }}>👤</div><div style={{ fontSize: 15, fontWeight: 600, color: C.text, marginBottom: 6 }}>No patients yet</div></div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 14 }}>
              {filterPatients(patients, clinicData.links, filter, clinicData.me?.id ?? null).filter((p) => !query.trim() || p.full_name.toLowerCase().includes(query.trim().toLowerCase())).map(p => {
                const age = p.date_of_birth ? calcAge(p.date_of_birth) : null;
                const bmi = p.height_cm && p.weight_kg ? calcBMI(p.height_cm, p.weight_kg) : null;
                const bmiInfo = bmi ? bmiCategory(bmi) : null;
                const ps = prescriptions.filter(s => s.patient_id === p.id);
                return (
                  <div key={p.id} onClick={() => setViewingPatient(p)} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: "16px", cursor: "pointer", transition: "border-color 0.15s" }} onMouseEnter={e => (e.currentTarget.style.borderColor = C.borderFocus + "60")} onMouseLeave={e => (e.currentTarget.style.borderColor = C.border)}>
                    <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                      <PatientPhoto photoUrl={p.photo_url} name={p.full_name} size={52} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: C.text, marginBottom: 4 }}>{p.full_name}</div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" as const, marginBottom: 8 }}>
                          <Badge label={PATIENT_TYPE_LABELS[p.patient_type] ?? p.patient_type} color={PATIENT_TYPE_COLORS[p.patient_type] ?? C.blue} />
                          {age !== null && <Badge label={`Age ${age}`} color={C.textMuted} />}
                          {bmiInfo && <Badge label={`BMI ${bmi}`} color={bmiInfo.color} />}
                        </div>
                        {p.condition_notes && <div style={{ fontSize: 12, color: C.textDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }}>{p.condition_notes}</div>}
                        <div style={{ fontSize: 11, color: C.textMuted, marginTop: 6 }}>👥 {careTeamLine(clinicData.links, p.id, clinicData.names)}</div>
                        <div style={{ fontSize: 11, color: C.textDim, marginTop: 4 }}>{ps.length} session{ps.length !== 1 ? "s" : ""}{ps.length > 0 && ` · ${ps.filter(s => s.status === "completed" && !isToDo(s)).length} completed`}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {(mode === "create" || mode === "edit") && (
        <div style={{ maxWidth: 560 }}>
          <PatientFormPanel initial={editForm} onSave={handleSave} onCancel={() => { if (mode === "edit" && selectedPatient) setViewingPatient(selectedPatient); setMode("list"); setSelectedPatient(null); }} saving={saving} title={mode === "create" ? "Register New Patient" : `Edit — ${selectedPatient?.full_name}`} patientId={mode === "edit" ? selectedPatient?.id : undefined} patientName={selectedPatient?.full_name} />
        </div>
      )}
      {mode === "list" && viewingPatient && (
        <PatientProfilePanel key={viewingPatient.id} patient={viewingPatient} prescriptions={prescriptions} templates={templates} onClose={() => setViewingPatient(null)} onEdit={() => startEdit(viewingPatient)} onDelete={() => handleDelete(viewingPatient)} onRefresh={() => { onRefresh(); }} />
      )}
    </div>
  );
}

// ─── Sessions Tab → Template Builder ─────────────────────────────────────────

function SessionTemplatesTab({ showToast }: { showToast: (msg: string, ok?: boolean) => void; }) {
  const supabase = getSupabaseClient();
  const [exerciseTemplates, setExerciseTemplates] = useState<ExerciseTemplate[]>([]);
  const [savedTemplates, setSavedTemplates] = useState<SessionTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState("New Protocol");
  const [objective, setObjective] = useState("");
  const [estimatedMins, setEstimatedMins] = useState("10");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [exercises, setExercises] = useState<{ template_id: string; clinical_name: string; display_name: string; reps: number; hold_ms: number; }[]>([]);
  const [selectedExTemplateId, setSelectedExTemplateId] = useState("");
  const [search, setSearch] = useState("");
  const [editingProtocolId, setEditingProtocolId] = useState<string | null>(null);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [expandedProtocolId, setExpandedProtocolId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [{ data: et }, { data: st }] = await Promise.all([
      supabase.from("exercise_templates").select("*").order("display_name"),
      supabase.from("protocols").select("*, protocol_exercises(*, exercise_templates(id, slug, clinical_name, display_name, default_reps, default_hold_ms, rom_start_degrees, rom_norm_degrees, rom_max_degrees, rom_acceptable_min, clinical_objective, camera_position))").order("created_at", { ascending: false }),
    ]);
    // v0.167.2: exercises not ready to check properly can't be picked for a new protocol (lib/library/notReady.ts).
    if (et) { setExerciseTemplates(et.filter((t: { slug?: string }) => isReady(t.slug))); const first = groupTemplates((et as ExerciseTemplate[]).filter((t) => isReady(t.slug)))[0]?.items[0]; if (first) setSelectedExTemplateId(first.id); }
    if (st) setSavedTemplates(st.map((t: Record<string, unknown>) => ({
      id: t.id as string, title: t.title as string, objective: t.objective as string | null,
      session_coaching_context: (t.session_coaching_context as string | null) ?? null,
      estimated_duration_mins: t.estimated_duration_mins as number, tags: (t.tags as string[]) ?? [],
      created_at: t.created_at as string,
      exercises: ((t.protocol_exercises as Record<string, unknown>[]) ?? []).sort((a, b) => (a.sequence_order as number) - (b.sequence_order as number)).map(e => ({
        id: e.id as string, template_id: e.template_id as string, exercise_template_id: e.exercise_template_id as string,
        sequence_order: e.sequence_order as number, default_reps: e.default_reps as number | null, default_hold_ms: e.default_hold_ms as number | null,
        exercise_template: e.exercise_templates as SessionTemplateExercise["exercise_template"],
      })),
    })));
    setLoading(false);
  }, [supabase]);

  useEffect(() => { loadData(); }, [loadData]);

  const addExercise = () => {
    const et = exerciseTemplates.find(t => t.id === selectedExTemplateId);
    if (!et) return;
    setExercises(prev => [...prev, { template_id: et.id, clinical_name: et.clinical_name ?? et.display_name, display_name: et.display_name, reps: et.default_reps, hold_ms: et.default_hold_ms }]);
  };
  const removeExercise = (idx: number) => setExercises(prev => prev.filter((_, i) => i !== idx));
  const moveExercise = (idx: number, dir: -1 | 1) => {
    const arr = [...exercises]; const swap = idx + dir;
    if (swap < 0 || swap >= arr.length) return;
    [arr[idx], arr[swap]] = [arr[swap], arr[idx]];
    setExercises(arr);
  };
  const addTag = (tag: string) => { const t = tag.trim().toLowerCase(); if (t && !tags.includes(t)) setTags(prev => [...prev, t]); setTagInput(""); };
  const removeTag = (tag: string) => setTags(prev => prev.filter(t => t !== tag));

  const editProtocol = (t: SessionTemplate) => {
    setEditingProtocolId(t.id); setTitle(t.title); setObjective(t.objective ?? ""); setEstimatedMins(String(t.estimated_duration_mins)); setTags([...t.tags]);
    setExercises(t.exercises.map(ex => ({ template_id: ex.exercise_template_id, clinical_name: (ex.exercise_template as any)?.clinical_name ?? ex.exercise_template?.display_name ?? "Unknown", display_name: ex.exercise_template?.display_name ?? "Unknown", reps: ex.default_reps ?? ex.exercise_template?.default_reps ?? 6, hold_ms: ex.default_hold_ms ?? ex.exercise_template?.default_hold_ms ?? 2000 })));
    setBuilderOpen(true);
  };

  const openNewProtocol = () => { setEditingProtocolId(null); setTitle("New Protocol"); setObjective(""); setEstimatedMins("10"); setTags([]); setExercises([]); setBuilderOpen(true); };
  const cancelEdit = () => { setEditingProtocolId(null); setBuilderOpen(false); setTitle("New Protocol"); setObjective(""); setEstimatedMins("10"); setTags([]); setExercises([]); };

  const saveTemplate = async () => {
    if (!title.trim()) { showToast("Title is required.", false); return; }
    if (exercises.length === 0) { showToast("Add at least one exercise.", false); return; }
    setSaving(true);
    try {
      if (editingProtocolId) {
        const { error: tErr } = await supabase.from("protocols").update({ title: title.trim(), objective: objective || null, estimated_duration_mins: sessionMinutes(exercises.map(e => ({ reps: e.reps, holdMs: e.hold_ms }))) || 1, tags }).eq("id", editingProtocolId);
        if (tErr) throw tErr;
        await supabase.from("protocol_exercises").delete().eq("protocol_id", editingProtocolId);
        const { error: eErr } = await supabase.from("protocol_exercises").insert(exercises.map((e, i) => ({ protocol_id: editingProtocolId, exercise_template_id: e.template_id, sequence_order: i, default_reps: e.reps, default_hold_ms: e.hold_ms })));
        if (eErr) throw eErr;
        showToast("Protocol updated."); setEditingProtocolId(null); setBuilderOpen(false);
      } else {
        const { data: tmpl, error: tErr } = await supabase.from("protocols").insert({ title: title.trim(), objective: objective || null, estimated_duration_mins: sessionMinutes(exercises.map(e => ({ reps: e.reps, holdMs: e.hold_ms }))) || 1, tags }).select().single();
        if (tErr) throw tErr;
        const { error: eErr } = await supabase.from("protocol_exercises").insert(exercises.map((e, i) => ({ protocol_id: tmpl.id, exercise_template_id: e.template_id, sequence_order: i, default_reps: e.reps, default_hold_ms: e.hold_ms })));
        if (eErr) throw eErr;
        showToast("Protocol saved."); setBuilderOpen(false);
      }
      setTitle("New Protocol"); setObjective(""); setEstimatedMins("10"); setTags([]); setExercises([]);
      loadData();
    } catch (err: unknown) { showToast(err instanceof Error ? err.message : "Failed.", false); }
    finally { setSaving(false); }
  };

  const deleteTemplate = async (id: string) => {
    if (!confirm("Delete this protocol?")) return;
    await supabase.from("protocol_exercises").delete().eq("protocol_id", id);
    await supabase.from("protocols").delete().eq("id", id);
    showToast("Protocol deleted."); loadData();
  };

  const allTags = Array.from(new Set(savedTemplates.flatMap(t => t.tags))).sort();
  const [tagFilter, setTagFilter] = useState("");
  const filteredTemplates = savedTemplates.filter(t => {
    const ms = search === "" || t.title.toLowerCase().includes(search.toLowerCase());
    const mt = tagFilter === "" || t.tags.includes(tagFilter);
    return ms && mt;
  });

  if (loading) return <div style={{ textAlign: "center", padding: "60px 0", color: C.textMuted }}>Loading…</div>;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: "0 0 4px" }}>Protocol Library</h2>
          <p style={{ fontSize: 13, color: C.textMuted, margin: 0 }}>{savedTemplates.length} protocol{savedTemplates.length !== 1 ? "s" : ""} · Assign to patients from their profile</p>
        </div>
        <Btn variant="primary" onClick={openNewProtocol}>+ New Protocol</Btn>
      </div>
      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search protocols…" style={{ flex: 1, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "7px 12px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none" }} />
        <select value={tagFilter} onChange={e => setTagFilter(e.target.value)} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "7px 12px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none", cursor: "pointer" }}>
          <option value="">All tags</option>
          {allTags.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      {filteredTemplates.length === 0 ? (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: "64px 32px", textAlign: "center" }}>
          <div style={{ fontSize: 40, marginBottom: 16 }}>📋</div>
          <div style={{ fontSize: 16, fontWeight: 600, color: C.text, marginBottom: 6 }}>No protocols yet</div>
          <div style={{ fontSize: 13, color: C.textMuted, marginBottom: 20 }}>Build your first clinical protocol to assign to patients.</div>
          <Btn variant="primary" onClick={openNewProtocol}>+ Build First Protocol</Btn>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 16 }}>
          {filteredTemplates.map(t => {
            const isExpanded = expandedProtocolId === t.id;
            const visibleExercises = isExpanded ? t.exercises : t.exercises.slice(0, 3);
            const hiddenCount = t.exercises.length - 3;
            return (
              <div key={t.id} style={{ background: C.surface, border: `1px solid ${C.border}`, borderTop: `3px solid ${C.blue}`, borderRadius: 10, padding: "16px", display: "flex", flexDirection: "column", gap: 12 }} onMouseEnter={e => (e.currentTarget.style.boxShadow = `0 4px 20px ${C.blue}15`)} onMouseLeave={e => (e.currentTarget.style.boxShadow = "none")}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 700, color: C.text, marginBottom: 2 }}>{t.title}</div>
                    {t.objective && <div style={{ fontSize: 12, color: C.textMuted, lineHeight: 1.4 }}>{t.objective}</div>}
                    <div style={{ fontSize: 11, color: C.textDim, marginTop: 4 }} title="When this protocol was created">Created {formatDateTime(t.created_at)}</div>
                  </div>
                  <div style={{ fontSize: 11, color: C.textDim, whiteSpace: "nowrap" as const, marginTop: 2 }} title="Worked out from the exercises: set-up, reps and holds">About {protocolMinutes(t.exercises)} min</div>
                </div>
                {t.tags.length > 0 && <div style={{ display: "flex", gap: 4, flexWrap: "wrap" as const }}>{t.tags.map(tag => <span key={tag} style={{ fontSize: 10, padding: "2px 7px", borderRadius: 10, background: C.blueDim, color: C.blue, fontWeight: 600 }}>{tag}</span>)}</div>}
                <div style={{ background: C.bg, borderRadius: 8, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 5 }}>
                  <div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.06em", fontWeight: 700, marginBottom: 4 }}>{t.exercises.length} exercise{t.exercises.length !== 1 ? "s" : ""}</div>
                  {visibleExercises.map((ex, i) => (
                    <div key={ex.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                      <span style={{ color: C.textDim, minWidth: 14, fontSize: 11 }}>{i + 1}.</span>
                      <span style={{ flex: 1, color: C.text, fontWeight: 500 }}>{(ex.exercise_template as any)?.clinical_name ?? ex.exercise_template?.display_name}</span>
                      <span style={{ color: C.textDim, fontSize: 11 }}>{ex.default_reps ?? ex.exercise_template?.default_reps}× · {msToSeconds(ex.default_hold_ms ?? ex.exercise_template?.default_hold_ms ?? 0)}s</span>
                    </div>
                  ))}
                  {t.exercises.length > 3 && <button onClick={() => setExpandedProtocolId(isExpanded ? null : t.id)} style={{ marginTop: 4, background: "none", border: "none", color: C.blue, fontSize: 11, fontWeight: 600, cursor: "pointer", textAlign: "left" as const, padding: 0, fontFamily: "inherit" }}>{isExpanded ? "▲ Show less" : `▼ Show ${hiddenCount} more`}</button>}
                </div>
                <div style={{ display: "flex", gap: 8, paddingTop: 4, borderTop: `1px solid ${C.border}` }}>
                  <Btn onClick={() => editProtocol(t)} variant="ghost" small>✏️ Edit</Btn>
                  <Btn onClick={() => deleteTemplate(t.id)} variant="danger" small>Delete</Btn>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {builderOpen && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,17,23,0.40)", zIndex: 200, display: "flex", justifyContent: "flex-end" }} onClick={e => { if (e.target === e.currentTarget) cancelEdit(); }}>
          <div style={{ width: "min(640px, 100vw)", height: "100vh", background: C.surface, borderLeft: `1px solid ${C.border}`, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div style={{ padding: "20px 24px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: C.text }}>{editingProtocolId ? "Edit Protocol" : "New Protocol"}</div>
                <div style={{ fontSize: 12, color: C.textMuted, marginTop: 2 }}>{editingProtocolId ? "Update details and exercises, then save." : "Build a reusable clinical protocol."}</div>
              </div>
              <button onClick={cancelEdit} style={{ background: "none", border: "none", color: C.textMuted, fontSize: 20, cursor: "pointer", padding: 4 }}>✕</button>
            </div>
            <div style={{ flex: 1, overflowY: "auto", padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
              <SectionHeader title="Protocol Details" />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 120px", gap: 14 }}>
                <Field label="Protocol Title"><Input value={title} onChange={setTitle} placeholder="Shoulder Mobility A" /></Field>
                <Field label="Duration">
                  <div title="Worked out from the exercises: set-up, reps and holds" style={{ height: 40, display: "flex", alignItems: "center", padding: "0 12px", borderRadius: 8, background: C.bg, border: `1px solid ${C.border}`, color: C.text, fontSize: 14 }}>
                    {exercises.length ? `About ${sessionMinutes(exercises.map(e => ({ reps: e.reps, holdMs: e.hold_ms })))} min` : "Add exercises"}
                  </div>
                </Field>
              </div>
              <Field label="Objective"><Input value={objective} onChange={setObjective} placeholder="e.g. Build shoulder strength and range of motion" /></Field>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: C.textMuted, letterSpacing: "0.04em", textTransform: "uppercase" as const, display: "block", marginBottom: 8 }}>Tags</label>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" as const, marginBottom: 8 }}>
                  {tags.map(tag => <span key={tag} style={{ display: "flex", alignItems: "center", gap: 4, padding: "3px 8px", borderRadius: 20, background: C.blueDim, border: `1px solid ${C.blue}30`, fontSize: 12, color: C.blue }}>{tag}<button onClick={() => removeTag(tag)} style={{ background: "none", border: "none", color: C.blue, cursor: "pointer", fontSize: 12, padding: 0, lineHeight: 1 }}>×</button></span>)}
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <input value={tagInput} onChange={e => setTagInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(tagInput); } }} placeholder="Add tag (Enter to add)…" style={{ flex: 1, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "7px 12px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none" }} />
                  <Btn onClick={() => addTag(tagInput)} small variant="ghost">Add</Btn>
                </div>
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" as const, marginTop: 8 }}>
                  {SUGGESTED_TAGS.filter(t => !tags.includes(t)).slice(0, 10).map(t => <button key={t} onClick={() => addTag(t)} style={{ background: "transparent", border: `1px solid ${C.border}`, borderRadius: 12, padding: "2px 8px", fontSize: 11, color: C.textMuted, cursor: "pointer", fontFamily: "inherit" }}>{t}</button>)}
                </div>
              </div>
              <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 16 }}>
                <SectionHeader title="Exercises" />
                <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
                  <div style={{ flex: 1 }}><Select value={selectedExTemplateId} onChange={setSelectedExTemplateId}>{groupTemplates(exerciseTemplates).map(g => (
                    <optgroup key={g.type} label={getTypeMeta(g.type).label}>
                      {g.items.map(t => <option key={t.id} value={t.id}>{t.clinical_name ?? t.display_name}{!t.is_vanilla ? " (Custom)" : ""} · {t.default_reps} reps · {msToSeconds(t.default_hold_ms)}s hold</option>)}
                    </optgroup>
                  ))}</Select></div>
                  <Btn onClick={addExercise} variant="primary">+ Add</Btn>
                </div>
                {exercises.length === 0 ? <div style={{ textAlign: "center", padding: "20px 0", color: C.textDim, fontSize: 13, border: `1px dashed ${C.border}`, borderRadius: 8 }}>No exercises added yet.</div> : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {exercises.map((ex, idx) => (
                      <div key={idx} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "10px 14px", display: "flex", alignItems: "center", gap: 12 }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                          <button onClick={() => moveExercise(idx, -1)} disabled={idx === 0} style={{ background: "none", border: "none", color: idx === 0 ? C.textDim : C.textMuted, cursor: idx === 0 ? "default" : "pointer", fontSize: 12, padding: 2 }}>▲</button>
                          <span style={{ fontSize: 11, color: C.textDim, textAlign: "center" as const }}>{idx + 1}</span>
                          <button onClick={() => moveExercise(idx, 1)} disabled={idx === exercises.length - 1} style={{ background: "none", border: "none", color: idx === exercises.length - 1 ? C.textDim : C.textMuted, cursor: idx === exercises.length - 1 ? "default" : "pointer", fontSize: 12, padding: 2 }}>▼</button>
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 14, fontWeight: 600, color: C.text }}>{ex.clinical_name ?? ex.display_name}</div>
                          {ex.clinical_name !== ex.display_name && <div style={{ fontSize: 11, color: C.textMuted, marginBottom: 4 }}>Patient: {ex.display_name}</div>}
                          <div style={{ display: "flex", gap: 10 }}>
                            {[["Reps", "reps", ex.reps, 1, 30, 1], ["Hold (s)", "hold_ms", msToSeconds(ex.hold_ms), 0, 10, 0.5]].map(([label, key, val, min, max, step]) => (
                              <div key={String(key)} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <span style={{ fontSize: 11, color: C.textDim }}>{label}</span>
                                <input type="number" value={val} min={Number(min)} max={Number(max)} step={Number(step)} onChange={e => setExercises(prev => prev.map((ex2, i) => i === idx ? { ...ex2, [key as string]: key === "hold_ms" ? secondsToMs(e.target.value) : parseInt(e.target.value) || 1 } : ex2))} style={{ width: 52, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 4, padding: "3px 6px", color: C.text, fontSize: 12, fontFamily: "inherit", outline: "none" }} />
                              </div>
                            ))}
                          </div>
                        </div>
                        <button onClick={() => removeExercise(idx)} style={{ background: "none", border: "none", color: C.red, cursor: "pointer", fontSize: 16, padding: 4, opacity: 0.7 }}>✕</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div style={{ padding: "16px 24px", borderTop: `1px solid ${C.border}`, background: C.surface, display: "flex", gap: 10, flexShrink: 0 }}>
              <Btn onClick={cancelEdit} variant="ghost">Cancel</Btn>
              <Btn onClick={saveTemplate} variant="primary" disabled={saving} fullWidth>{saving ? "Saving…" : editingProtocolId ? "💾 Update Protocol" : "💾 Save Protocol"}</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
// v0.42.4 (the owner: more variety in Leena's voice samples): a few to pick from, and 🎲 for any line she can say.
const SAMPLE_LINES = [
  "Watch me first. Up to here. And slowly down. Your turn.", "A little higher.", "Hold… 3… 2… 1.",
  "That's your left arm. Rest it down and lift your right arm.", "That's your best yet! Brilliant.",
  "Lovely. And slowly down.", "I can't see you yet. Step in front of the camera.", "Yay! Set complete!",
  "Now a quick calibration, so I can learn how your arms move today and guide you properly.",
];
const ALL_SAMPLES = [...new Set([...SAMPLE_LINES, ...Object.values(LEENA_VARIANTS).flat(), ...allVariantLines()])];


// ─── Coach Lab Tab ────────────────────────────────────────────────────────────
// Play with the coach (the owner's request): a live guide figure that follows
// the settings, voice samples at the chosen speed, and every adjustable
// behaviour with a plain explanation. Save stores them for the clinic
// (public.coach_settings); every session link reads them when it opens.

function CoachLabTab({ showToast }: { showToast: (msg: string, ok?: boolean) => void; }) {
  const supabase = getSupabaseClient();
  const [settings, setSettings] = useState<CoachSettings>(COACH_DEFAULTS);
  const [saved, setSaved] = useState<CoachSettings>(COACH_DEFAULTS);
  const [hasRow, setHasRow] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  // Preview-only choices (not saved).
  const [seated, setSeated] = useState(true);
  const [side, setSide] = useState<"right" | "left">("right");
  const [target, setTarget] = useState(130);
  const [correcting, setCorrecting] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const live = useRef({ settings, seated, side, target, correcting });
  live.current = { settings, seated, side, target, correcting };

  useEffect(() => {
    (async () => {
      try {
        const { data, error } = await supabase.from("coach_settings").select("settings, updated_at").maybeSingle();
        if (error) showToast("Couldn't load the saved coach settings; showing the defaults.", false);
        if (data) {
          const s = resolveCoachSettings((data as { settings: unknown }).settings);
          setSettings(s); setSaved(s); setHasRow(true);
          setUpdatedAt((data as { updated_at?: string }).updated_at ?? null);
        }
      } catch {
        showToast("Couldn't load the saved coach settings; showing the defaults.", false);
      } finally {
        setLoading(false);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The preview: the session's guide figure, demonstrating on a loop.
  useEffect(() => {
    let raf = 0;
    let yaw = 90;
    const t0 = performance.now();
    const draw = () => {
      const c = canvasRef.current;
      const ctx = c?.getContext("2d");
      if (c && ctx) {
        const { settings: s, seated: st, side: sd, target: tg, correcting: cr } = live.current;
        const t = (performance.now() - t0) / 1000;
        const inCycle = t % DEMO_CYCLE_S;
        const lift = demoCycle(t);
        const goal = cr ? 25 : inCycle < 2 && t < DEMO_CYCLE_S ? 90 - (90 - orbitYaw(s, t)) * (inCycle / 2) : orbitYaw(s, t);
        yaw += (goal - yaw) * 0.05;
        const holdLeft = inCycle >= 2 && inCycle < 3.2 ? Math.ceil(3.2 - inCycle) : null;
        const caption = cr ? "Arm in front of you"
          : holdLeft !== null ? `Hold… ${holdLeft}`
          : inCycle >= 3.2 && inCycle < 5.2 ? "Lower slowly"
          : liftCaption(tg);
        ctx.clearRect(0, 0, c.width, c.height);
        drawExampleCard({ ctx, W: c.width, H: c.height, full: true, armDeg: lift * tg, targetDeg: tg, seated: st, side: sd, yawDeg: yaw, caption, rgb: { r: 96, g: 190, b: 250 }, showTargetLine: s.showGuideTargetLine, character: guideFigure(s), fromMoves: s.guideFromMoves });
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const set = <K extends keyof CoachSettings>(k: K, v: CoachSettings[K]) => setSettings((p) => resolveCoachSettings({ ...p, [k]: v }));
  const dirty = JSON.stringify(settings) !== JSON.stringify(saved);

  const sampleAudio = useRef<HTMLAudioElement | null>(null);
  const [lastSample, setLastSample] = useState<string | null>(null);
  const speakBrowser = (text: string) => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = settings.voiceRate;
    const pref = pickVoice(window.speechSynthesis.getVoices(), settings.coach === "shawn" ? "male" : "female");
    if (pref) u.voice = pref;
    window.speechSynthesis.speak(u);
  };
  // v0.20.0: the samples use the natural voice (Marin, /api/tts: signed-in staff may use it) when it is on.
  const speak = async (text: string) => {
    sampleAudio.current?.pause();
    if (!settings.naturalVoice) { speakBrowser(text); return; }
    try {
      const r = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, voice: settings.coach === "shawn" ? "male" : "female" }) });
      if (!r.ok) throw new Error(String(r.status));
      const a = new Audio(URL.createObjectURL(await r.blob()));
      a.playbackRate = Math.max(0.7, Math.min(1.3, settings.voiceRate / 0.95));
      sampleAudio.current = a;
      await a.play();
    } catch { speakBrowser(text); }
  };

  async function save(next: CoachSettings) {
    setSaving(true);
    const payload = { settings: changedFromDefaults(next), updated_at: new Date().toISOString() };
    const res = hasRow
      ? await supabase.from("coach_settings").update(payload).not("clinic_id", "is", null).select("updated_at")
      : await supabase.from("coach_settings").insert(payload).select("updated_at");
    setSaving(false);
    if (res.error) { showToast("Couldn't save: " + res.error.message, false); return; }
    setHasRow(true); setSaved(next); setSettings(next);
    setUpdatedAt(((res.data as { updated_at?: string }[] | null)?.[0]?.updated_at) ?? new Date().toISOString());
    showToast("Coach settings saved. Session links use them the next time they're opened.");
  }

  const groups = Array.from(new Set(COACH_SETTING_DEFS.map(d => d.group)));
  const card = { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: 18 } as const;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap" as const }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: "0 0 4px", color: C.text }}>Coach Lab</h2>
          <div style={{ fontSize: 13, color: C.textMuted }}>
            Try how the coach behaves. Saved settings apply to every session link in your clinic the next time it's opened.
            Settings marked "clinic default" can be changed for each patient when you assign a protocol.
            {updatedAt && <> Last saved {new Date(updatedAt).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.</>}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Btn onClick={() => setSettings(COACH_DEFAULTS)} disabled={loading}>Reset to defaults</Btn>
          <Btn onClick={() => setSettings(saved)} disabled={!dirty}>Undo changes</Btn>
          <Btn variant="primary" onClick={() => save(settings)} disabled={!dirty || saving || loading}>{saving ? "Saving…" : "Save"}</Btn>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16, alignItems: "start" }}>
        {/* Live preview */}
        <div style={{ ...card, position: "sticky", top: 72, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", color: C.textDim, textTransform: "uppercase" as const }}>Live preview</div>
          <div style={{ background: "#141A2E", borderRadius: 12, overflow: "hidden" }}>
            <canvas ref={canvasRef} width={600} height={660} aria-label="The guide figure demonstrating with these settings" style={{ width: "100%", display: "block" }} />
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" as const }}>
            {([["Seated", true], ["Standing", false]] as const).map(([l, v]) => (
              <Btn key={l} small variant={seated === v ? "primary" : "ghost"} onClick={() => setSeated(v)}>{l}</Btn>
            ))}
            {([["Right arm", "right"], ["Left arm", "left"]] as const).map(([l, v]) => (
              <Btn key={l} small variant={side === v ? "primary" : "ghost"} onClick={() => setSide(v)}>{l}</Btn>
            ))}
            <Btn small variant={correcting ? "primary" : "ghost"} onClick={() => setCorrecting(c => !c)}>Show "in front of you"</Btn>
          </div>
          <label style={{ fontSize: 12, color: C.textMuted, display: "flex", flexDirection: "column", gap: 4 }}>
            Target for the preview: {target}° (the patient sees "{targetPhrase("rightArmElevationDeg", target)}")
            <input type="range" min={60} max={180} step={5} value={target} onChange={e => setTarget(Number(e.target.value))} />
          </label>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", color: C.textDim, textTransform: "uppercase" as const, marginTop: 4 }}>Hear the voice</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" as const }}>
            {SAMPLE_LINES.map(line => (
              <Btn key={line} small onClick={() => speak(line)}>▶ {line.length > 26 ? line.slice(0, 24) + "…" : line}</Btn>
            ))}
            <Btn small variant="primary" onClick={() => { const l = ALL_SAMPLES[Math.floor(Math.random() * ALL_SAMPLES.length)]; setLastSample(l); speak(l); }}>🎲 Something else</Btn>
          </div>
          {lastSample && <div style={{ fontSize: 12, color: C.textMuted }}>“{lastSample}”</div>}
          {/* v0.132.0: what the unsaved changes would have done on recent recordings (step 3 of 3). */}
          <CoachPreview saved={saved} draft={settings} />
        </div>

        {/* Settings */}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {groups.map(g => (
            <div key={g} style={card}>
              <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10, color: C.text }}>{g}</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {COACH_SETTING_DEFS.filter(d => d.group === g).map(d => {
                  const v = settings[d.key];
                  const changed = v !== COACH_DEFAULTS[d.key];
                  return (
                    <div key={d.key} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <label htmlFor={`cs-${d.key}`} style={{ fontSize: 13, fontWeight: 600, color: C.text }}>
                          {d.label}
                          {changed && <span title="Changed from the default" style={{ marginLeft: 6, color: C.blue }}>●</span>}
                        </label>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          {d.kind === "number" && <span style={{ fontSize: 13, fontWeight: 700, color: C.text, fontVariantNumeric: "tabular-nums" as const }}>{v as number}{d.unit === "°" ? "°" : d.unit === "×" ? "×" : ` ${d.unit ?? ""}`}</span>}
                          {changed && <button onClick={() => set(d.key, COACH_DEFAULTS[d.key] as never)} style={{ background: "none", border: "none", color: C.textMuted, fontSize: 11, cursor: "pointer", padding: 0 }}>default</button>}
                        </div>
                      </div>
                      {d.kind === "choice" ? (
                        <select id={`cs-${d.key}`} value={v as string} onChange={e => set(d.key, e.target.value as never)}
                          style={{ fontSize: 13, padding: "6px 8px", borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontFamily: "inherit", cursor: "pointer" }}>
                          {d.options?.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      ) : d.kind === "text" ? (
                        <textarea id={`cs-${d.key}`} value={v as string} maxLength={d.maxLength} rows={3}
                          onChange={e => set(d.key, e.target.value as never)}
                          style={{ fontSize: 13, padding: "6px 8px", borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontFamily: "inherit", resize: "vertical" }} />
                      ) : d.kind === "boolean" ? (
                        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.textMuted, cursor: "pointer" }}>
                          <input id={`cs-${d.key}`} type="checkbox" checked={v as boolean} onChange={e => set(d.key, e.target.checked as never)} />
                          {(v as boolean) ? "On" : "Off"}
                        </label>
                      ) : (
                        <input id={`cs-${d.key}`} type="range" min={d.min} max={d.max} step={d.step} value={v as number}
                          onChange={e => set(d.key, Number(e.target.value) as never)} style={{ width: "100%" }} />
                      )}
                      <div style={{ fontSize: 12, color: C.textMuted, lineHeight: 1.4 }}>{d.help}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      {/* v0.161.0: the move lab (docs/LEENA_SKELETON.md, PR B). */}
      <MoveLab />
    </div>
  );
}

// ─── Exercise Library Tab ─────────────────────────────────────────────────────

function ExerciseLibraryTab({ showToast }: { showToast: (msg: string, ok?: boolean) => void; }) {
  const supabase = getSupabaseClient();
  const [vanillaTemplates, setVanillaTemplates] = useState<ExerciseTemplate[]>([]);
  const [myTemplates, setMyTemplates] = useState<ExerciseTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingTemplate, setEditingTemplate] = useState<ExerciseTemplate | null>(null);
  const [saving, setSaving] = useState(false);
  const [subTab, setSubTab] = useState<"vanilla" | "mine">("vanilla");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"name" | "type" | "reps">("type");
  const [groupByType, setGroupByType] = useState(true);
  // Each exercise's coaching spec (one per movement, shared by its sides): the card's status and the Coaching panel.
  const [specs, setSpecs] = useState<Map<string, SpecRow>>(new Map());
  const [coachingFor, setCoachingFor] = useState<ExerciseTemplate | null>(null);

  const loadSpecs = useCallback(async () => {
    const { data } = await supabase.from("coaching_specs").select("exercise_key, status, version, approved_at");
    setSpecs(specsByKey(data as SpecRow[] | null));
  }, [supabase]);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    const [{ data: v }, { data: m }] = await Promise.all([
      supabase.from("exercise_templates").select("*").eq("is_vanilla", true).order("exercise_type").order("display_name"),
      supabase.from("exercise_templates").select("*").eq("is_vanilla", false).order("display_name"),
      loadSpecs(),
    ]);
    setVanillaTemplates(v ?? []);
    setMyTemplates(m ?? []);
    setLoading(false);
  }, [supabase, loadSpecs]);

  useEffect(() => { loadTemplates(); }, [loadTemplates]);

  const handleSave = async (template: ExerciseTemplate) => {
    setSaving(true);
    try {
      if (template.id) {
        const { error } = await supabase.from("exercise_templates").update(template).eq("id", template.id);
        if (error) throw error;
        showToast("Exercise updated.");
      } else {
        const { id: _id, ...insertPayload } = { ...template, is_vanilla: false, created_by: null };
        const { error } = await supabase.from("exercise_templates").insert(insertPayload);
        if (error) throw error;
        showToast("Exercise saved to My Library.");
      }
      setEditingTemplate(null); loadTemplates();
    } catch (err: unknown) { showToast(err instanceof Error ? err.message : "Save failed.", false); }
    finally { setSaving(false); }
  };

  const handleCustomise = (template: ExerciseTemplate) => { setEditingTemplate({ ...template, id: "" }); };

  const handleMediaUpload = async (template: ExerciseTemplate, file: File) => {
    const ext = file.name.split(".").pop() ?? "jpg";
    const path = `${template.id || "new"}-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("exercise-media").upload(path, file, { upsert: true });
    if (upErr) { showToast("Upload failed: " + upErr.message, false); return; }
    const { data } = supabase.storage.from("exercise-media").getPublicUrl(path);
    setEditingTemplate(t => t ? { ...t, media_url: data.publicUrl } as any : t);
    showToast("Image uploaded.");
  };

  const raw = subTab === "vanilla" ? vanillaTemplates : myTemplates;

  // Filter
  const filtered = raw.filter(t => {
    const ms = search === "" || t.display_name.toLowerCase().includes(search.toLowerCase()) || (t.description ?? "").toLowerCase().includes(search.toLowerCase());
    const mt = typeFilter === "all" || t.exercise_type === typeFilter;
    return ms && mt;
  });

  // Sort
  const sorted = [...filtered].sort((a, b) => {
    if (sortBy === "name") return a.display_name.localeCompare(b.display_name);
    if (sortBy === "reps") return b.default_reps - a.default_reps;
    // "type" — sort by type label then name
    const ta = getTypeMeta(a.exercise_type).label;
    const tb = getTypeMeta(b.exercise_type).label;
    return ta !== tb ? ta.localeCompare(tb) : a.display_name.localeCompare(b.display_name);
  });

  // Group by type (only when sortBy = "type" and groupByType enabled)
  const showGroups = groupByType && sortBy === "type" && typeFilter === "all";
  // v0.158.1: types not in TYPE_ORDER are shown too, after it (the bicep curl's were hidden here).
  const typeOrder = [...TYPE_ORDER, ...Array.from(new Set(raw.map(t => t.exercise_type))).filter(t => !TYPE_ORDER.includes(t)).sort()];
  const groups: { type: string; label: string; accent: string; items: ExerciseTemplate[] }[] = showGroups
    ? typeOrder
        .map(type => ({
          type,
          label: getTypeMeta(type).label,
          accent: getTypeMeta(type).accent,
          items: sorted.filter(t => t.exercise_type === type),
        }))
        .filter(g => g.items.length > 0)
    : [{ type: "all", label: "", accent: C.blue, items: sorted }];

  const allExerciseTypes = Array.from(new Set(raw.map(t => t.exercise_type))).sort();

  const ExerciseCard = ({ t }: { t: ExerciseTemplate }) => {
    const meta = getTypeMeta(t.exercise_type);
    return (
      <div
        style={{ background: C.surface, border: `1px solid ${meta.accent}40`, borderTop: `3px solid ${meta.accent}`, borderRadius: 10, padding: "14px 14px 0 14px", display: "flex", flexDirection: "column", gap: 8, transition: "box-shadow 0.15s", overflow: "hidden" }}
        onMouseEnter={e => (e.currentTarget.style.boxShadow = `0 4px 20px ${meta.accent}20`)}
        onMouseLeave={e => (e.currentTarget.style.boxShadow = "none")}
      >
        {/* Header */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ width: 32, height: 32, borderRadius: 7, background: meta.accentDim, border: `1px solid ${meta.accent}30`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>{meta.icon}</div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: C.text, lineHeight: 1.3 }}>{(t as any).clinical_name ?? t.display_name}</div>
              {(t as any).clinical_name && (t as any).clinical_name !== t.display_name && (
                <div style={{ fontSize: 11, color: C.textMuted }}>Patient: {t.display_name}</div>
              )}
            </div>
          </div>
          {t.is_vanilla && <Badge label="System" color={meta.accent} />}
        </div>

        {/* Description */}
        {t.description && <div style={{ fontSize: 12, color: C.textMuted, lineHeight: 1.5 }}>{t.description}</div>}

        {/* Tags: position + camera + ROM */}
        <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 5 }}>
          {(t as any).patient_position && (
            <span style={{ fontSize: 11, padding: "2px 7px", borderRadius: 4, background: C.bg, border: `1px solid ${C.border}`, color: C.textMuted }}>
              {(t as any).patient_position === "standing" ? "Standing" : (t as any).patient_position === "seated" ? "Seated" : "Standing / Seated"}
            </span>
          )}
          {(t as any).camera_position && (
            <span style={{ fontSize: 11, padding: "2px 7px", borderRadius: 4, background: C.bg, border: `1px solid ${C.border}`, color: C.textMuted }}>
              Camera: {(t as any).camera_position === "front" ? "Front" : (t as any).camera_position === "side" ? "Side" : "Front or Side"}
            </span>
          )}
          {(t as any).rom_norm_degrees != null && (
            <span style={{ fontSize: 11, padding: "2px 7px", borderRadius: 4, background: C.bg, border: `1px solid ${C.border}`, color: meta.accent }}>
              ROM {(t as any).rom_start_degrees ?? 0}° → {(t as any).rom_norm_degrees}°{(t as any).rom_acceptable_min != null ? ` (min ${(t as any).rom_acceptable_min}°)` : ""}
            </span>
          )}
        </div>

        {/* Reps/hold pill */}
        <div style={{ padding: "5px 9px", background: meta.accentDim, borderRadius: 6, display: "inline-flex", alignSelf: "flex-start" }}>
          <span style={{ fontSize: 11, color: meta.accent, fontWeight: 600 }}>{t.default_reps} reps · {msToSeconds(t.default_hold_ms)}s hold</span>
        </div>

        {/* Media image — constrained height, no bleed on mobile */}
        {(t as any).media_url && (
          <div style={{ margin: "4px -14px 0 -14px", lineHeight: 0 }}>
            <img
              src={(t as any).media_url}
              alt={t.display_name}
              style={{ width: "100%", height: 110, objectFit: "contain", objectPosition: "bottom", display: "block", background: "#f5f5f7" }}
            />
          </div>
        )}

        {/* Coaching: the movement's coaching spec (shared by every side) */}
        {(() => {
          const st = specStatusOf(t.slug, specs);
          const tone = st.kind === "approved" ? C.green : st.kind === "draft" ? C.orange : C.textMuted;
          return (
            <div title={st.hint} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: tone, fontWeight: 600 }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: tone, flexShrink: 0 }} />
              <span>{st.label}</span>
              {st.kind !== "none" && <span style={{ color: C.textDim, fontWeight: 400 }}>· {st.hint}</span>}
            </div>
          );
        })()}

        {/* Actions */}
        <div style={{ display: "flex", gap: 6, padding: "8px 0", borderTop: `1px solid ${C.border}`, marginTop: (t as any).media_url ? 0 : 4 }}>
          {t.is_vanilla && <Btn onClick={() => handleCustomise(t)} small variant="ghost" fullWidth>Customise →</Btn>}
          <Btn onClick={() => setEditingTemplate({ ...t })} small variant="ghost" fullWidth>Edit</Btn>
          {specStatusOf(t.slug, specs).key && <Btn onClick={() => setCoachingFor(t)} small variant="ghost" fullWidth>Coaching</Btn>}
        </div>
      </div>
    );
  };

  return (
    <div>
      {/* ── Sub-tabs ── */}
      <div style={{ display: "flex", gap: 2, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 4, width: "fit-content", marginBottom: 16 }}>
        {[{ key: "vanilla", label: `System (${vanillaTemplates.length})` }, { key: "mine", label: `My Library (${myTemplates.length})` }].map(({ key, label }) => (
          <button key={key} onClick={() => setSubTab(key as "vanilla" | "mine")} style={{ background: subTab === key ? C.surfaceHover : "transparent", border: `1px solid ${subTab === key ? C.border : "transparent"}`, borderRadius: 6, padding: "6px 16px", color: subTab === key ? C.text : C.textMuted, fontSize: 13, fontWeight: subTab === key ? 600 : 400, fontFamily: "inherit", cursor: "pointer" }}>{label}</button>
        ))}
      </div>

      {/* ── Controls row ── */}
      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" as const }}>
        <input
          value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search exercises…"
          style={{ flex: "1 1 160px", minWidth: 120, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "7px 12px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none" }}
        />
        <select
          value={typeFilter} onChange={e => { setTypeFilter(e.target.value); if (e.target.value !== "all") setGroupByType(false); else setGroupByType(true); }}
          style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "7px 10px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none", cursor: "pointer" }}
        >
          <option value="all">All types</option>
          {allExerciseTypes.map(type => <option key={type} value={type}>{getTypeMeta(type).label}</option>)}
        </select>
        <select
          value={sortBy} onChange={e => setSortBy(e.target.value as "name" | "type" | "reps")}
          style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "7px 10px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none", cursor: "pointer" }}
        >
          <option value="type">Group by type</option>
          <option value="name">Sort A–Z</option>
          <option value="reps">Sort by reps</option>
        </select>
      </div>

      {loading ? (
        <div style={{ textAlign: "center", padding: "40px 0", color: C.textMuted }}>Loading…</div>
      ) : sorted.length === 0 ? (
        <div style={{ textAlign: "center", padding: "40px 0", color: C.textDim }}>No exercises match your filter.</div>
      ) : (
        <div>
          {groups.map(group => (
            <div key={group.type}>
              {/* Group header — only shown when grouping is active */}
              {showGroups && (
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, marginTop: group.type !== groups[0].type ? 28 : 0 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: group.accent, textTransform: "uppercase" as const, letterSpacing: "0.06em" }}>{group.label}</span>
                  <span style={{ fontSize: 11, color: C.textDim }}>({group.items.length})</span>
                  <div style={{ flex: 1, height: 1, background: group.accent + "30" }} />
                </div>
              )}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12, marginBottom: showGroups ? 4 : 0 }}>
                {group.items.map(t => <ExerciseCard key={t.id} t={t} />)}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Coaching panel: the same editor as Movement Library → Coaching ── */}
      {coachingFor && (() => {
        const st = specStatusOf(coachingFor.slug, specs);
        const close = () => { setCoachingFor(null); loadSpecs(); };
        return (
          <div style={{ position: "fixed", inset: 0, background: "rgba(15,17,23,0.40)", zIndex: 200, display: "flex", justifyContent: "flex-end" }} onClick={e => { if (e.target === e.currentTarget) close(); }}>
            <div style={{ width: "min(820px, 100vw)", height: "100vh", background: C.surface, borderLeft: `1px solid ${C.border}`, display: "flex", flexDirection: "column", overflow: "hidden", color: C.text }}>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, padding: "18px 24px", borderBottom: `1px solid ${C.border}` }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Coaching: {st.movement}</h3>
                  <div style={{ fontSize: 12, color: C.textMuted, marginTop: 4 }}>
                    One spec for every side of this movement. Only an approved spec reaches sessions; Leena plans and coaches with it.
                  </div>
                </div>
                <button onClick={close} aria-label="Close" style={{ background: "none", border: "none", color: C.textMuted, fontSize: 20, cursor: "pointer" }}>✕</button>
              </div>
              <div style={{ flex: 1, overflowY: "auto", padding: 24 }}>
                <CoachingSpecPanel
                  template={coachingFor as unknown as TemplateRow}
                  templates={[...vanillaTemplates, ...myTemplates] as unknown as TemplateRow[]}
                  showToast={showToast}
                />
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Edit / Customise panel ── */}
      {editingTemplate && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,17,23,0.40)", zIndex: 200, display: "flex", justifyContent: "flex-end" }} onClick={e => { if (e.target === e.currentTarget) setEditingTemplate(null); }}>
          <div style={{ width: "min(500px, 100vw)", height: "100vh", background: C.surface, borderLeft: `1px solid ${C.border}`, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div style={{ flex: 1, overflowY: "auto", padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{editingTemplate.id ? "Edit" : "Customise"}: {(editingTemplate as any).clinical_name ?? editingTemplate.display_name}</h3>
                  {!editingTemplate.id && <div style={{ fontSize: 11, color: C.textMuted, marginTop: 3 }}>Creating a clinic copy — system template will not be changed</div>}
                </div>
                <button onClick={() => setEditingTemplate(null)} style={{ background: "none", border: "none", color: C.textMuted, fontSize: 20, cursor: "pointer" }}>✕</button>
              </div>
              <Field label="Display Name"><Input value={editingTemplate.display_name} onChange={v => setEditingTemplate(t => t ? { ...t, display_name: v } : t)} /></Field>
              <Field label="Clinical Name"><Input value={(editingTemplate as any).clinical_name ?? ""} onChange={v => setEditingTemplate(t => t ? { ...t, clinical_name: v } as any : t)} /></Field>
              <Field label="Description"><Textarea value={editingTemplate.description ?? ""} onChange={v => setEditingTemplate(t => t ? { ...t, description: v } : t)} /></Field>
              <Field label="Reference Image / GIF">
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {(editingTemplate as any).media_url && (
                    <div style={{ position: "relative", borderRadius: 8, overflow: "hidden", border: `1px solid ${C.border}` }}>
                      <img src={(editingTemplate as any).media_url} alt="Exercise reference" style={{ width: "100%", maxHeight: 160, objectFit: "cover", display: "block" }} />
                      <button onClick={() => setEditingTemplate(t => t ? { ...t, media_url: null } as any : t)} style={{ position: "absolute", top: 6, right: 6, width: 24, height: 24, borderRadius: "50%", background: "rgba(15,17,23,0.40)", border: "none", color: "#fff", fontSize: 12, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>×</button>
                    </div>
                  )}
                  <label style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderRadius: 6, border: `1px dashed ${C.border}`, cursor: "pointer", color: C.textMuted, fontSize: 12 }}>
                    <span>{(editingTemplate as any).media_url ? "Replace image / GIF" : "Upload image / GIF"}</span>
                    <input type="file" accept="image/jpeg,image/png,image/gif,image/webp" style={{ display: "none" }} onChange={e => { const file = e.target.files?.[0]; if (file && editingTemplate) handleMediaUpload(editingTemplate, file); }} />
                  </label>
                  <div style={{ fontSize: 11, color: C.textDim }}>JPG, PNG, GIF or WebP — max 5MB.</div>
                </div>
              </Field>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
                <Field label="Default Reps"><Input type="number" value={editingTemplate.default_reps} onChange={v => setEditingTemplate(t => t ? { ...t, default_reps: parseInt(v) || 1 } : t)} min={1} max={30} /></Field>
                <Field label="Hold (s)"><Input type="number" value={msToSeconds(editingTemplate.default_hold_ms)} onChange={v => setEditingTemplate(t => t ? { ...t, default_hold_ms: secondsToMs(v) } : t)} min={0} max={10} step={0.5} /></Field>
                <Field label="Rest (s)"><Input type="number" value={msToSeconds(editingTemplate.default_rest_ms)} onChange={v => setEditingTemplate(t => t ? { ...t, default_rest_ms: secondsToMs(v) } : t)} min={0} max={30} step={0.5} /></Field>
              </div>
              <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 16 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", marginBottom: 12 }}>Clinical Setup</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <Field label="Patient Position" hint="Required starting position">
                    <select value={(editingTemplate as any).patient_position ?? "standing"} onChange={e => setEditingTemplate(t => t ? { ...t, patient_position: e.target.value } as any : t)} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 12px", color: C.text, fontSize: 14, fontFamily: "inherit", outline: "none", width: "100%" }}>
                      <option value="standing">Standing</option><option value="seated">Seated</option><option value="either">Either</option>
                    </select>
                  </Field>
                  <Field label="Camera Position" hint="Best angle for measurement">
                    <select value={(editingTemplate as any).camera_position ?? "front"} onChange={e => setEditingTemplate(t => t ? { ...t, camera_position: e.target.value } as any : t)} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 12px", color: C.text, fontSize: 14, fontFamily: "inherit", outline: "none", width: "100%" }}>
                      <option value="front">Front-facing</option><option value="side">Side-on</option><option value="either">Either</option>
                    </select>
                  </Field>
                </div>
              </div>
              <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 16 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", marginBottom: 4 }}>Range of Motion</div>
                <div style={{ fontSize: 11, color: C.textDim, marginBottom: 12 }}>Degrees — start → target → minimum acceptable for rep to count</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12 }}>
                  <Field label="Start"><Input type="number" value={(editingTemplate as any).rom_start_degrees ?? 0} onChange={v => setEditingTemplate(t => t ? { ...t, rom_start_degrees: parseInt(v) || 0 } as any : t)} min={0} max={180} /></Field>
                  <Field label="Target"><Input type="number" value={(editingTemplate as any).rom_norm_degrees ?? ""} onChange={v => setEditingTemplate(t => t ? { ...t, rom_norm_degrees: parseInt(v) || 0 } as any : t)} min={0} max={180} /></Field>
                  <Field label="Min"><Input type="number" value={(editingTemplate as any).rom_acceptable_min ?? ""} onChange={v => setEditingTemplate(t => t ? { ...t, rom_acceptable_min: parseInt(v) || 0 } as any : t)} min={0} max={180} /></Field>
                  <Field label="Max"><Input type="number" value={(editingTemplate as any).rom_max_degrees ?? ""} onChange={v => setEditingTemplate(t => t ? { ...t, rom_max_degrees: parseInt(v) || 0 } as any : t)} min={0} max={180} /></Field>
                </div>
              </div>
            </div>
            <div style={{ padding: "16px 24px", borderTop: `1px solid ${C.border}`, background: C.surface, display: "flex", gap: 10, flexShrink: 0 }}>
              <Btn onClick={() => setEditingTemplate(null)} variant="ghost">Cancel</Btn>
              <Btn onClick={() => handleSave(editingTemplate)} variant="primary" disabled={saving} fullWidth>{saving ? "Saving…" : editingTemplate.id ? "Update Exercise" : "Save to My Library"}</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

// ─── To review (v0.65.0, docs/SESSION_REVIEW.md step 2) ─────────────────────
// Every session run in the clinic that no physio has reviewed yet (any physio may review, the owner's decision),
// newest first; "Recent" shows the latest runs, reviewed or not.

const reviewFilterStyle = (active: boolean) => ({ padding: "5px 14px", borderRadius: 20, fontSize: 12, fontWeight: 600, cursor: "pointer" as const, border: "none", background: active ? C.blue + "22" : "transparent", color: active ? C.blue : C.textMuted, outline: active ? `1px solid ${C.blue}44` : "1px solid transparent" });

function ReviewTab() {
  const supabase = getSupabaseClient();
  const [mode, setMode] = useState<"todo" | "recent">("todo");
  const [runs, setRuns] = useState<RunItem[] | null>(null);
  const [open, setOpen] = useState<RunItem | null>(null);
  const [patient, setPatient] = useState<Pick<Patient, "date_of_birth" | "mobility"> | null>(null);
  const reload = useCallback(() => {
    loadRuns(supabase, mode === "todo" ? { unreviewed: true, limit: 200 } : { limit: 60 })
      // v0.90.0: to review, the most serious first (lib/review/alerts.ts); recent, newest first
      .then((list) => setRuns(mode === "todo" ? (byPriority(list.filter((r) => r.ended !== "none")) as RunItem[]) : list));
  }, [supabase, mode]);
  useEffect(() => { setRuns(null); reload(); }, [reload]);
  const openRun = async (r: RunItem) => {
    setOpen(r);
    setPatient(null);
    if (r.patientId) {
      const { data } = await supabase.from("patients").select("date_of_birth, mobility").eq("id", r.patientId).maybeSingle();
      if (data) setPatient({ date_of_birth: data.date_of_birth, mobility: cleanMobility(data.mobility) });
    }
  };
  return (
    <div style={{ maxWidth: 1040, margin: "0 auto", color: C.text }}>
      <SectionHeader title="Sessions to review" />
      <div style={{ fontSize: 13, color: C.textMuted, margin: "-6px 0 14px" }}>Sessions your patients have done that no physio has reviewed yet, the ones that need a look first. A high score can still hide a lowered target, a breather or a plan only partly met: the flags say what. Open one to review it.</div>
      <div style={{ display: "flex", gap: 4, marginBottom: 14, background: C.bg, borderRadius: 24, padding: 4, width: "fit-content", border: `1px solid ${C.border}` }}>
        {(["todo", "recent"] as const).map((m) => (
          <button key={m} onClick={() => setMode(m)} style={reviewFilterStyle(mode === m)}>{m === "todo" ? `To review${mode === "todo" && runs ? ` (${runs.length})` : ""}` : "Recent"}</button>
        ))}
      </div>
      {runs === null ? <div style={{ fontSize: 13, color: C.textDim }}>Loading…</div>
        : <RunsList runs={runs} showPatient onOpen={openRun} empty={mode === "todo" ? "All caught up: every session has been reviewed. 🎉" : "No sessions yet."} />}
      {open && <SessionResultsPanel prescriptionId={open.sessionId ?? ""} resultId={open.id} sessionTitle={`${open.patientName ? `${open.patientName} · ` : ""}${open.title}`} patient={patient} onReviewed={reload} onClose={() => setOpen(null)} />}
    </div>
  );
}

// ─── The clinic portal: a side menu (v0.68.0, the owner: "time we build the side panel burger menu for the clinic
// portal", with clinic settings, the team, my account and billing). The page's section is in the URL hash (#patients),
// so a reload or a shared link opens the same place. On a narrow screen the menu is a drawer opened with ☰; on a wide
// one it can be folded to icons (kept in this browser).

type Tab = "patients" | "review" | "sessions" | "library" | "coach" | "scoreboard" | "movement" | "clinic" | "team" | "account" | "billing";
const NAV: { group: string; items: { key: Tab; label: string; icon: string; admin?: boolean }[] }[] = [
  { group: "Patients", items: [
    { key: "patients", label: "Patients", icon: "👤" },
    { key: "review", label: "To review", icon: "📥" },
  ] },
  { group: "Programs", items: [
    { key: "sessions", label: "Protocols", icon: "📋" },
    { key: "library", label: "Exercise Library", icon: "🏋️" },
  ] },
  { group: "Tools", items: [
    { key: "coach", label: "Coach Lab", icon: "🧑‍⚕️" },
    { key: "scoreboard", label: "Coaching scoreboard", icon: "📊" },
    { key: "movement", label: "Movement Library", icon: "🎞️" },
  ] },
  { group: "Clinic", items: [
    { key: "clinic", label: "Clinic settings", icon: "🏥" },
    { key: "team", label: "Team", icon: "👥" },
  ] },
  { group: "Account", items: [
    { key: "account", label: "My account", icon: "⚙️" },
    { key: "billing", label: "Plan and billing", icon: "💳" },
  ] },
];
const TABS = NAV.flatMap((g) => g.items.map((i) => i.key));
const tabFromHash = (): Tab => {
  if (typeof window === "undefined") return "patients";
  const h = window.location.hash.replace("#", "") as Tab;
  return TABS.includes(h) ? h : "patients";
};

export default function AdminPage() {
  return <ClinicProvider><AdminShell /></ClinicProvider>;
}

function AdminShell() {
  const supabase = getSupabaseClient();
  const clinicData = useClinic();
  const [activeTab, setActiveTab] = useState<Tab>("patients");
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [allPrescriptions, setAllPrescriptions] = useState<PrescribedSession[]>([]);
  const [allTemplates, setAllTemplates] = useState<SessionTemplate[]>([]);
  const [drawer, setDrawer] = useState(false);
  const [folded, setFolded] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => { if (!session) window.location.href = "/login"; });
  }, [supabase]);
  useEffect(() => {
    setActiveTab(tabFromHash());
    try { setFolded(localStorage.getItem("rb-nav-folded") === "1"); } catch {}
    const on = () => setActiveTab(tabFromHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const handleLogout = async () => { await supabase.auth.signOut(); window.location.href = "/login"; };
  const showToast = useCallback((msg: string, ok = true) => { setToast({ msg, ok }); setTimeout(() => setToast(null), 3500); }, []);

  const loadShared = useCallback(async () => {
    const [{ data: sess }, { data: tmpl }, { data: csRow }] = await Promise.all([
      supabase.from("sessions").select(`*, session_blocks(sequence_order, session_block_exercises(sequence_order, reps_override, hold_ms_override, exercise_templates(display_name, slug, default_reps, default_hold_ms))), prescription_exercises(sequence_order, reps_override, hold_ms_override, exercise_templates(display_name, slug, default_reps, default_hold_ms))`).order("created_at", { ascending: false }),
      supabase.from("protocols").select("*, protocol_exercises(*, exercise_templates(id, slug, display_name, default_reps, default_hold_ms, rom_start_degrees, rom_norm_degrees, rom_max_degrees, rom_acceptable_min, clinical_objective, camera_position))").order("title"),
      supabase.from("coach_settings").select("settings").maybeSingle(),
    ]);
    // v0.137.0: protocols started but not finished within the clinic's days close themselves (lib/session/closeOverdue.ts).
    if (sess) await closeOverdue(supabase, sess as { id: string; status: string; pause_reason?: string | null }[],
      resolveCoachSettings((csRow as { settings?: unknown } | null)?.settings ?? null).closeUnfinishedDays);
    if (sess) setAllPrescriptions(sess.map((s: Record<string, unknown>) => {
      const blocks = (s.session_blocks as Record<string, unknown>[]) ?? [];
      const blockExercises = blocks.flatMap((b: Record<string, unknown>) => ((b.session_block_exercises as Record<string, unknown>[]) ?? [])).sort((a, b) => (a.sequence_order as number) - (b.sequence_order as number));
      const pe = blockExercises.length > 0 ? blockExercises : ((s.prescription_exercises as Record<string, unknown>[]) ?? []).sort((a, b) => (a.sequence_order as number) - (b.sequence_order as number));
      return { id: s.id as string, title: s.title as string, objective: s.objective as string | null, patient_id: s.patient_id as string | null, status: s.status as string, estimated_duration_mins: s.estimated_duration_mins as number, created_at: s.created_at as string, source_protocol_id: s.source_protocol_id as string | null, progress: (s.progress as PrescribedSession["progress"]) ?? null, paused_at: (s.paused_at as string | null) ?? null, pause_reason: (s.pause_reason as string | null) ?? null, exercises: pe.map(e => ({ display_name: (e.exercise_templates as { display_name: string } | null)?.display_name ?? "Unknown", slug: (e.exercise_templates as { slug?: string | null } | null)?.slug ?? null, reps: (e.reps_override as number) ?? 6, hold_ms: (e.hold_ms_override as number) ?? 2000, sequence_order: e.sequence_order as number })) };
    }));
    if (tmpl) setAllTemplates(tmpl.map((t: Record<string, unknown>) => ({
      id: t.id as string, title: t.title as string, objective: t.objective as string | null, estimated_duration_mins: t.estimated_duration_mins as number, tags: (t.tags as string[]) ?? [], created_at: t.created_at as string,
      exercises: ((t.protocol_exercises as Record<string, unknown>[]) ?? []).sort((a, b) => (a.sequence_order as number) - (b.sequence_order as number)).map(e => ({ id: e.id as string, template_id: e.template_id as string, exercise_template_id: e.exercise_template_id as string, sequence_order: e.sequence_order as number, default_reps: e.default_reps as number | null, default_hold_ms: e.default_hold_ms as number | null, exercise_template: e.exercise_templates as SessionTemplateExercise["exercise_template"] })),
    })));
  }, [supabase]);

  useEffect(() => { loadShared(); }, [loadShared]);

  const go = (key: Tab) => {
    setActiveTab(key); setDrawer(false);
    if (window.location.hash !== `#${key}`) history.replaceState(null, "", `#${key}`);
    if (key === "patients" || key === "sessions" || key === "review") loadShared();
    window.scrollTo({ top: 0 });
  };
  const fold = () => { const v = !folded; setFolded(v); try { localStorage.setItem("rb-nav-folded", v ? "1" : "0"); } catch {} };

  const me = clinicData.me;
  const myName = me?.full_name ?? me?.email ?? null;
  const current = NAV.flatMap((g) => g.items).find((i) => i.key === activeTab);
  const W = folded ? 68 : 240;

  const menu = (narrow: boolean) => {
    const small = folded && !narrow;
    return (
      <nav style={{ display: "flex", flexDirection: "column", height: "100%", background: C.surface }}>
        <div style={{ padding: small ? "14px 0" : "14px 16px", display: "flex", alignItems: "center", justifyContent: small ? "center" : "space-between", gap: 8, borderBottom: `1px solid ${C.border}`, minHeight: 60, boxSizing: "border-box" as const }}>
          {!small && <BrandLogo size={28} href="/admin#patients" />}
          {narrow
            ? <button onClick={() => setDrawer(false)} aria-label="Close menu" style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: C.textMuted }}>✕</button>
            : <button onClick={fold} aria-label={folded ? "Open the menu" : "Fold the menu"} title={folded ? "Open the menu" : "Fold the menu"} style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 6, width: 28, height: 28, cursor: "pointer", color: C.textMuted, fontSize: 13 }}>{folded ? "»" : "«"}</button>}
        </div>
        {!small && clinicData.clinic && (
          <button onClick={() => go("clinic")} style={{ textAlign: "left" as const, margin: "12px 12px 4px", padding: "10px 12px", borderRadius: 10, border: `1px solid ${C.border}`, background: C.bg, cursor: "pointer", fontFamily: "inherit" }}>
            <div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.06em" }}>Clinic</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }}>{clinicData.clinic.name}</div>
          </button>
        )}
        <div style={{ flex: 1, overflowY: "auto" as const, padding: small ? "8px 8px" : "8px 12px" }}>
          {NAV.map((g) => (
            <div key={g.group} style={{ marginBottom: 10 }}>
              {!small && <div style={{ fontSize: 10, fontWeight: 700, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.07em", padding: "8px 10px 4px" }}>{g.group}</div>}
              {small && <div style={{ height: 1, background: C.border, margin: "6px 4px" }} />}
              {g.items.map((it) => {
                const on = activeTab === it.key;
                return (
                  <button key={it.key} onClick={() => go(it.key)} title={small ? it.label : undefined}
                    style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: small ? "center" : "flex-start", gap: 10, padding: small ? "9px 0" : "8px 10px", marginBottom: 2, borderRadius: 8, border: "none", background: on ? C.blueDim : "transparent", color: on ? C.blue : C.text, fontWeight: on ? 700 : 500, fontSize: 13, fontFamily: "inherit", cursor: "pointer", textAlign: "left" as const }}
                    onMouseEnter={(e) => { if (!on) e.currentTarget.style.background = C.surfaceHover; }} onMouseLeave={(e) => { if (!on) e.currentTarget.style.background = "transparent"; }}>
                    <span style={{ fontSize: 16, width: 20, textAlign: "center" as const }}>{it.icon}</span>
                    {!small && <span>{it.label}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div style={{ borderTop: `1px solid ${C.border}`, padding: small ? "10px 0" : "12px 14px", display: "flex", flexDirection: small ? "column" as const : "row" as const, alignItems: "center", gap: 10 }}>
          <button onClick={() => go("account")} title={myName ?? "My account"} style={{ width: 34, height: 34, borderRadius: "50%", background: BRAND.grad, border: "none", color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}>{initialsOf(myName)}</button>
          {!small && (
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }}>{myName ?? "…"}</div>
              <div style={{ fontSize: 11, color: C.textMuted }}>{isAdminRole(me?.role) ? "Clinic admin" : (me?.title ?? "Clinician")}</div>
            </div>
          )}
          <button onClick={handleLogout} title="Sign out" style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 6, padding: small ? "4px 6px" : "5px 10px", color: C.textMuted, fontSize: 11, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" as const }}>{small ? "⎋" : "Sign out"}</button>
        </div>
        {!small && <div title={APP_BUILT_AT ? `Built ${new Date(APP_BUILT_AT).toLocaleString()}` : undefined} style={{ fontSize: 10, color: C.textDim, fontFamily: "ui-monospace, monospace", padding: "0 14px 10px" }}>{versionLabel()}</div>}
      </nav>
    );
  };

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.text, fontFamily: BRAND.fontBody }}>
      <style>{`
        .rb-side { position: fixed; top: 0; left: 0; bottom: 0; border-right: 1px solid ${C.border}; z-index: 60; transition: width 0.15s; }
        .rb-main { transition: margin-left 0.15s; }
        .rb-top { display: none; }
        @media (max-width: 900px) {
          .rb-side { display: none; }
          .rb-main { margin-left: 0 !important; }
          .rb-top { display: flex; }
        }
      `}</style>

      {/* Wide screens: the side menu */}
      <aside className="rb-side" style={{ width: W }}>{menu(false)}</aside>

      {/* Narrow screens: a top bar with ☰ and a drawer */}
      <div className="rb-top" style={{ position: "sticky", top: 0, zIndex: 50, height: 56, alignItems: "center", gap: 10, padding: "0 12px", borderBottom: `1px solid ${C.border}`, background: "rgba(255,255,255,0.95)", backdropFilter: "blur(16px)" }}>
        <button onClick={() => setDrawer(true)} aria-label="Open menu" style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 8, width: 38, height: 38, fontSize: 18, cursor: "pointer", color: C.text }}>☰</button>
        <BrandLogo size={26} href="/admin#patients" />
        <span style={{ fontSize: 14, fontWeight: 600, color: C.textMuted, marginLeft: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }}>{current?.label}</span>
      </div>
      {drawer && (
        <div onClick={() => setDrawer(false)} style={{ position: "fixed", inset: 0, background: "rgba(20,20,40,0.35)", zIndex: 90 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ position: "absolute", top: 0, left: 0, bottom: 0, width: "min(290px, 86vw)", boxShadow: "4px 0 24px rgba(0,0,0,0.18)" }}>{menu(true)}</div>
        </div>
      )}

      {/* ── Content ── */}
      <main className="rb-main" style={{ marginLeft: W }}>
        <div style={{ maxWidth: 1200, margin: "0 auto", padding: "24px 20px" }}>
          {activeTab === "library"  && <ExerciseLibraryTab showToast={showToast} />}
          {activeTab === "review"   && <ReviewTab />}
          {activeTab === "patients" && <PatientsTab showToast={showToast} prescriptions={allPrescriptions} templates={allTemplates} onRefresh={loadShared} />}
          {activeTab === "sessions" && <SessionTemplatesTab showToast={showToast} />}
          {activeTab === "coach"    && <CoachLabTab showToast={showToast} />}
          {activeTab === "movement" && <LibraryTab showToast={showToast} />}
          {activeTab === "scoreboard" && <CoachScoreboard />}
          {activeTab === "clinic"   && <ClinicSettings showToast={showToast} />}
          {activeTab === "team"     && <TeamTab showToast={showToast} />}
          {activeTab === "account"  && <AccountTab showToast={showToast} onSignOut={handleLogout} />}
          {activeTab === "billing"  && <BillingTab />}
        </div>
      </main>

      {toast && <Toast msg={toast.msg} ok={toast.ok} />}
    </div>
  );
}

// v0.92.0: the patient's answers to the after-session questions (lib/session/questionnaire.ts), as the patient gave them.
function PatientAnswers({ raw }: { raw: unknown }) {
  const q = cleanQuestionnaire(raw);
  if (!q) return null;
  const colorOf = (id: string, v: number | undefined) => {
    if (v === undefined) return C.textMuted;
    if (id === "pain") return v >= PAIN_SAFETY ? C.red : v >= PAIN_ATTENTION ? C.orange : C.green;
    if (id === "pain_change") return v === 1 ? C.red : v === -1 ? C.green : C.text;
    if (id === "effort") return v >= 4 ? C.orange : v === 1 ? C.blue : C.green;
    return v <= LOW_COACH ? C.orange : v >= 4 ? C.green : C.text;
  };
  const row = (about: "patient" | "coach", title: string) => (
    <div style={{ flex: "1 1 320px", minWidth: 0 }}>
      <div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", marginBottom: 6 }}>{title}</div>
      {QUESTIONS.filter((x) => x.about === about).map((x) => {
        const v = q.answers[x.id];
        return (
          <div key={x.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0", borderBottom: `1px solid ${C.border}`, fontSize: 13 }}>
            <span style={{ color: C.text }}>{x.physio}</span>
            <b style={{ color: colorOf(x.id, v), whiteSpace: "nowrap" as const }}>{answerWords(x.id, v) ?? (q.skipped.includes(x.id) ? "skipped" : "—")}</b>
          </div>
        );
      })}
    </div>
  );
  return (
    <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "14px 16px" }}>
      <div style={{ fontSize: 13, fontWeight: 750, color: C.text, marginBottom: 10 }}>📝 The patient&apos;s answers after the session</div>
      <div style={{ display: "flex", gap: 24, flexWrap: "wrap" as const }}>
        {row("patient", "Pain and effort")}
        {row("coach", "About Leena")}
      </div>
      {(q.overall || q.comment) && (
        <div style={{ display: "flex", gap: 14, alignItems: "flex-start", marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
          {q.overall && <span title={`Overall: thumbs ${q.overall}`} style={{ fontSize: 30, lineHeight: 1 }}>{q.overall === "up" ? "👍" : "👎"}</span>}
          <div style={{ fontSize: 13, color: C.text, lineHeight: 1.6, minWidth: 0 }}>
            <div style={{ fontWeight: 700, color: q.overall === "down" ? C.red : q.overall === "up" ? C.green : C.text }}>
              {q.overall === "down" ? "Thumbs down" : q.overall === "up" ? "Thumbs up" : "No overall rating"}
            </div>
            {q.comment ? <div style={{ whiteSpace: "pre-wrap" as const, fontStyle: "italic" }}>&ldquo;{q.comment}&rdquo;</div> : <div style={{ color: C.textMuted }}>No comment.</div>}
          </div>
        </div>
      )}
    </div>
  );
}

// v0.93.0: Claude's review after the patient's thumbs down (app/api/coach/feedback-review): what the patient seems unhappy
// about, what the log shows, an updated commentary, and Leena's self-review. The physio can ask for it on any run with
// answers or a comment, and again.
function FeedbackReviewCard({ resultId, questionnaire, raw, onSaved }: {
  resultId: string; questionnaire: unknown; raw: unknown; onSaved: (review: FeedbackReview) => void;
}) {
  const q = cleanQuestionnaire(questionnaire);
  const review = readFeedbackReview(raw);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!q && !review) return null;
  const run = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/coach/feedback-review", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resultId, force: true }) });
      const j = await r.json().catch(() => ({}));
      if (j?.review) onSaved(j.review); else setErr(j?.error ?? `Failed (${r.status})`);
    } catch { setErr("Couldn't reach the server"); }
    setBusy(false);
  };
  const down = q?.overall === "down";
  if (!review) {
    return (
      <div style={{ background: C.bg, border: `1px dashed ${C.border}`, borderRadius: 12, padding: "12px 16px", display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" as const }}>
        <span style={{ fontSize: 13, color: C.textMuted }}>
          {down ? "The patient gave a thumbs down. Leena's review of the session isn't here yet (it is written a minute after the session)." : "Want Leena to look back at this session in light of the patient's answers?"}
        </span>
        <Btn onClick={run} disabled={busy}>{busy ? "Analysing… (up to a minute)" : "🔍 Analyse with Claude"}</Btn>
        {err && <span style={{ fontSize: 12, color: C.red, width: "100%" }}>{err}</span>}
      </div>
    );
  }
  const box = { background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: "10px 14px" };
  return (
    <div style={{ background: C.orangeDim, border: `1px solid ${C.orange}40`, borderRadius: 12, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" as const, alignItems: "center" }}>
        <div style={{ fontSize: 14, fontWeight: 750, color: C.text }}>
          🔍 Leena looked back at this session{review.trigger === "thumbs_down" ? " after the patient's thumbs down" : ""}
        </div>
        <span style={{ fontSize: 12, color: C.textMuted }}>
          {review.at ? formatDate(review.at) : ""}{review.model ? ` · ${review.model}` : ""} ·{" "}
          <button type="button" onClick={run} disabled={busy} style={{ background: "none", border: "none", padding: 0, color: C.blue, cursor: "pointer", fontSize: 12 }}>
            {busy ? "Analysing…" : "Analyse again"}
          </button>
        </span>
      </div>
      {err && <span style={{ fontSize: 12, color: C.red }}>{err}</span>}
      {review.complaint && <div style={{ fontSize: 14, color: C.text }}><b>What the patient seems unhappy about:</b> {review.complaint}</div>}
      {review.findings.length > 0 && (
        <div>
          <div style={{ fontSize: 12, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", marginBottom: 6 }}>What the session log shows</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {review.findings.map((f, k) => (
              <div key={k} style={box}>
                <div style={{ fontSize: 13, color: C.text }}><Badge color={C.orange} label={AREA_WORDS[f.area]} /> {f.what}</div>
                {f.evidence && <div style={{ fontSize: 12, color: C.textMuted, marginTop: 4, fontFamily: "ui-monospace, monospace" }}>{f.evidence}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
      <div>
        <div style={{ fontSize: 12, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", marginBottom: 6 }}>Updated commentary for you</div>
        <div style={{ ...box, fontSize: 13, color: C.text, lineHeight: 1.7, whiteSpace: "pre-wrap" as const }}>{review.commentary}</div>
        <div style={{ fontSize: 11, color: C.textMuted, marginTop: 4 }}>Replaces the clinical summary written at the end of the session (kept below), which was written before the patient&apos;s view was known.</div>
      </div>
      {review.selfReview.length > 0 && (
        <div>
          <div style={{ fontSize: 12, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", marginBottom: 6 }}>Leena&apos;s self-review: what she&apos;ll change</div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: C.text, lineHeight: 1.7 }}>
            {review.selfReview.map((l, k) => (
              <li key={k}><b>{l.change}</b> <span style={{ color: C.textMuted }}>— {l.why} ({AREA_WORDS[l.area]}, {l.scope === "all_patients" ? "for every patient" : "for this patient"})</span></li>
            ))}
          </ul>
          {review.nextSession && <div style={{ fontSize: 12, color: C.textMuted, marginTop: 6 }}>Carried into this patient&apos;s next session: &ldquo;{review.nextSession}&rdquo;</div>}
        </div>
      )}
      {review.forPhysio && <div style={{ fontSize: 13, color: C.text }}><b>For you to check:</b> {review.forPhysio}</div>}
    </div>
  );
}
