// ============================================================
// lib/server/callerGate.ts
// ============================================================
// Who may call a paid route (speech, the coach's brain): a patient's session
// page (a real `sessions` id, checked with the service role and remembered
// for an hour) or a signed-in clinic user; and how often (per server
// instance, per hour: a guard against a runaway loop or a copied link, not a
// billing system). Shared by app/api/tts and app/api/coach/decide.
// ============================================================

import { getServiceClient } from "@/lib/supabase/serviceClient";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOUR = 60 * 60 * 1000;
const knownSessions = new Map<string, number>(); // id -> checked at
const calls = new Map<string, { hourStart: number; n: number }>(); // `${bucket}:${caller}`

async function sessionExists(id: string): Promise<boolean> {
  const at = knownSessions.get(id);
  if (at && Date.now() - at < HOUR) return true;
  const { data } = await getServiceClient().from("sessions").select("id").eq("id", id).maybeSingle();
  if (data) knownSessions.set(id, Date.now());
  return !!data;
}

/** "s:<session>" or "u:<user>", or null when the caller may not use the route. */
export async function callerOf(sessionId: unknown): Promise<string | null> {
  if (typeof sessionId === "string" && UUID.test(sessionId) && (await sessionExists(sessionId))) return `s:${sessionId}`;
  try {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    if (data.user) return `u:${data.user.id}`;
  } catch { /* not signed in */ }
  return null;
}

export function underLimit(bucket: string, caller: string, perHour: number): boolean {
  const key = `${bucket}:${caller}`;
  const now = Date.now();
  const c = calls.get(key);
  if (!c || now - c.hourStart > HOUR) { calls.set(key, { hourStart: now, n: 1 }); return true; }
  c.n += 1;
  return c.n <= perHour;
}
