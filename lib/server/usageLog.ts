// ============================================================
// lib/server/usageLog.ts
// ============================================================
// One `ai_usage` row per paid AI call (v0.44.3): tokens or characters, the
// model, the time and the cost (lib/ai/pricing.ts). The caller comes from
// lib/server/callerGate.ts ("s:<session>" or "u:<user>"); the clinic is looked
// up from the session or the user's physio profile (remembered for an hour).
// Never throws: logging must not break a coaching line.
// ============================================================

import { getServiceClient } from "@/lib/supabase/serviceClient";
import { costOf, TTS_USD_PER_MINUTE_DEFAULT } from "@/lib/ai/pricing";

const HOUR = 60 * 60 * 1000;
const clinics = new Map<string, { clinic: string | null; at: number }>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ClaudeUsage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
} | null | undefined;

export type UsageEntry = {
  caller: string | null;
  route: "coach" | "decide" | "tts" | "look" | "spec" | "plan" | "plan_review" | "feedback_review";
  model?: string | null;
  usage?: ClaudeUsage;
  chars?: number;
  ms?: number;
  ok?: boolean;
};

const ttsRate = () => {
  const v = Number(process.env.TTS_USD_PER_MINUTE);
  return Number.isFinite(v) && v > 0 ? v : TTS_USD_PER_MINUTE_DEFAULT;
};

async function clinicOf(caller: string): Promise<string | null> {
  const hit = clinics.get(caller);
  if (hit && Date.now() - hit.at < HOUR) return hit.clinic;
  const [kind, id] = [caller.slice(0, 1), caller.slice(2)];
  const db = getServiceClient();
  const { data } = kind === "s"
    ? await db.from("sessions").select("clinic_id").eq("id", id).maybeSingle()
    : await db.from("physio_profiles").select("clinic_id").eq("id", id).maybeSingle();
  const clinic = (data as { clinic_id?: string | null } | null)?.clinic_id ?? null;
  clinics.set(caller, { clinic, at: Date.now() });
  return clinic;
}

async function write(e: UsageEntry): Promise<void> {
  if (!e.caller || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  const id = e.caller.slice(2);
  if (!UUID.test(id)) return;
  const u = e.usage ?? {};
  const row = {
    session_id: e.caller.startsWith("s:") ? id : null,
    user_id: e.caller.startsWith("u:") ? id : null,
    clinic_id: await clinicOf(e.caller),
    route: e.route,
    model: e.model ?? null,
    input_tokens: u.input_tokens ?? 0,
    output_tokens: u.output_tokens ?? 0,
    cache_read_tokens: u.cache_read_input_tokens ?? 0,
    cache_write_tokens: u.cache_creation_input_tokens ?? 0,
    chars: e.chars ?? 0,
    ms: e.ms ?? null,
    ok: e.ok ?? true,
    cost_usd: 0,
  };
  row.cost_usd = Number(
    costOf(
      { model: row.model, input: row.input_tokens, output: row.output_tokens, cacheRead: row.cache_read_tokens, cacheWrite: row.cache_write_tokens, chars: row.chars },
      ttsRate(),
    ).toFixed(6),
  );
  const { error } = await getServiceClient().from("ai_usage").insert(row);
  if (error) console.warn("ai_usage insert failed:", error.message);
}

/** Never rejects. Routes await it before answering (a serverless function may be frozen once it has answered, and
 *  a promise left running would be lost); it is one small insert, and the speech route starts it alongside the
 *  speech request, so it adds no wait there. */
export function logUsage(e: UsageEntry): Promise<void> {
  return write(e).catch((err) => console.warn("ai_usage:", err instanceof Error ? err.message : String(err)));
}
