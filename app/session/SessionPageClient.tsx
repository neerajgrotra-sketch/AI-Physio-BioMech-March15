"use client";

// app/session/SessionPageClient.tsx
// Client shell for the session runner. Receives pre-fetched prescription data
// as props from the server component (page.tsx). Never calls Supabase directly.
// Unauthenticated patients can run sessions — RLS is handled server-side.

import { Suspense } from "react";
import SessionRunner from "@/components/session/SessionRunner";
import SessionLoading from "@/components/session/SessionLoading";
import LoadingHold from "@/components/session/LoadingHold";
import type { ExercisePrescription } from "@/lib/types/exercise";
import type { PatientProfile } from "@/lib/patient/patientTypes";
import type { SessionProgress } from "@/lib/session/resume";

// ─── Props ────────────────────────────────────────────────────────────────────

export interface SessionPageClientProps {
  prescriptionId: string | null;
  prescriptions: ExercisePrescription[];
  restBoundaries: { afterIndex: number; restMs: number }[];
  sessionTitle: string;
  patientProfile?: PatientProfile;
  patientName?: string;
  patientId?: string;
  portalActive?: boolean;
  /** v0.69.0: film the exercises (the clinic's setting and the patient's consent). */
  sessionVideo?: { quality: '480' | '360' | '240' };
  previousSession?: { mobilityScore: number; sessionTitle: string; claudeSummary: string };
  pastSessions?: import("@/lib/patient/history").PastSession[];
  lastSetup?: import("@/lib/setup/setupMemory").SetupMemory | null;
  error?: string;
  /** Saved status and progress, to offer resuming (lib/session/resume.ts). */
  savedStatus?: string | null;
  savedPauseReason?: string | null;
  /** v0.95.0: opening a finished session: an extra round (`round`), or not allowed now (`blocked`, the words why). */
  repeat?: { round: number | null; leftAfter: number | null; blocked: string | null };
  savedProgress?: SessionProgress | null;
  /** The clinic's saved coach settings (resolved in SessionRunner). */
  coachSettings?: unknown;
  /** "Record new": a Movement Library capture (lib/library/captureScripts.ts). */
  capture?: import("@/lib/library/captureScripts").CaptureInfo;
  /** v0.47.0: the Session Brief (lib/brief/brief.ts). */
  brief?: import("@/lib/brief/brief").SessionBrief;
  /** v0.54.0: the session plan in words (lib/plan/sessionPlan.ts), for the log. */
  planLines?: string[];
}

// ─── Screens ──────────────────────────────────────────────────────────────────

/** v0.95.0: a finished session the patient may not do again now (lib/session/repeats.ts). */
function RepeatDone({ message, portalActive, title }: { message: string; portalActive?: boolean; title: string }) {
  return (
    <div style={{ minHeight: "100vh", background: "#0d1117", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 18, fontFamily: "'SF Pro Text', -apple-system, BlinkMacSystemFont, sans-serif", padding: 32 }}>
      <div style={{ fontSize: 48 }}>✅</div>
      <div style={{ fontSize: 26, fontWeight: 700, color: "#e6edf3", textAlign: "center" }}>{title || "Session"} is done</div>
      <div style={{ fontSize: 20, color: "#c9d1d9", maxWidth: 560, textAlign: "center", lineHeight: 1.6 }}>{message}</div>
      <a href={portalActive ? "/portal" : "/"} style={{ marginTop: 8, padding: "14px 28px", background: "#388bfd", color: "#fff", borderRadius: 10, textDecoration: "none", fontSize: 18, fontWeight: 600 }}>
        {portalActive ? "Back to my portal" : "Done"}
      </a>
    </div>
  );
}

function ErrorScreen({ message, prescriptionId }: { message: string; prescriptionId: string | null }) {
  return (
    <div style={{
      minHeight: "100vh",
      background: "#0d1117",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: 16,
      fontFamily: "'SF Pro Text', -apple-system, BlinkMacSystemFont, sans-serif",
      padding: 32,
    }}>
      <div style={{ fontSize: 32 }}>⚠️</div>
      <div style={{ fontSize: 16, fontWeight: 600, color: "#e6edf3" }}>Session Not Found</div>
      <div style={{ fontSize: 14, color: "#7d8590", maxWidth: 400, textAlign: "center", lineHeight: 1.6 }}>
        {message}
      </div>
      {prescriptionId && (
        <div style={{ fontSize: 11, color: "#484f58", fontFamily: "monospace" }}>
          Prescription ID: {prescriptionId}
        </div>
      )}
      <a href="/admin" style={{
        marginTop: 8, padding: "8px 20px",
        background: "#388bfd", color: "#fff", borderRadius: 6,
        textDecoration: "none", fontSize: 13, fontWeight: 500,
      }}>
        ← Back to Admin
      </a>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function SessionPageClient({
  prescriptionId,
  prescriptions,
  restBoundaries,
  sessionTitle,
  patientProfile,
  patientName,
  patientId,
  portalActive,
  sessionVideo,
  previousSession,
  pastSessions,
  lastSetup,
  error,
  savedStatus,
  savedPauseReason,
  savedProgress,
  repeat,
  coachSettings,
  capture,
  brief,
  planLines,
}: SessionPageClientProps) {
  // No prescription param — render SessionRunner in default library mode
  if (!prescriptionId) {
    return (
      <Suspense fallback={<SessionLoading />}>
        <SessionRunner />
      </Suspense>
    );
  }

  if (error) {
    return <ErrorScreen message={error} prescriptionId={prescriptionId} />;
  }

  if (prescriptions.length === 0) {
    return (
      <ErrorScreen
        message={
          "None of the exercises in this session could be loaded. " +
          "Make sure exercise names match: right-arm-raise, left-arm-raise, both-arm-raise, sit-to-stand."
        }
        prescriptionId={prescriptionId}
      />
    );
  }

  if (repeat?.blocked) return <RepeatDone message={repeat.blocked} portalActive={portalActive} title={sessionTitle} />;

  return (
    <>
    <Suspense fallback={<SessionLoading />}>
      <SessionRunner
        prescriptionQueue={prescriptions}
        restBoundaries={restBoundaries}
        sessionTitle={sessionTitle}
        initialPatientProfile={patientProfile}
        patientName={patientName}
        prescriptionId={prescriptionId}
        patientId={patientId}
        portalActive={portalActive}
        sessionVideo={sessionVideo}
        previousSession={previousSession}
        pastSessions={pastSessions}
        lastSetup={lastSetup}
        savedStatus={savedStatus}
        savedPauseReason={savedPauseReason}
        savedProgress={savedProgress}
        repeatRound={repeat?.round ?? null}
        repeatsLeft={repeat?.leftAfter ?? null}
        coachSettings={coachSettings}
        capture={capture}
        brief={brief}
        planLines={planLines}
      />
    </Suspense>
    {/* v0.28.5: the Rehably loading screen stays a moment longer on a fast load, then fades away. */}
    <LoadingHold />
    </>
  );
}
