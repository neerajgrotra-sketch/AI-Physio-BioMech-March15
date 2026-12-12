// ============================================================
// app/api/library/spec/draft/route.ts
// ============================================================
// "Draft with Claude" in the Library's Coaching tab (docs/COACH_PLAN.md C1). A signed-in, active staff member asks for
// a draft of one exercise's coaching spec; the server reads the exercise's templates (service role: names, objective,
// position, targets), asks Claude for one write_spec tool call (lib/coach/specPrompt.ts) and returns it through
// cleanSpec with its problems. Nothing is saved here: the physio's editor saves it as a draft and a physio approves it.
// Tokens and cost go to ai_usage (route "spec"). At most RATE_LIMIT drafts an hour per user.
//
// POST { key } -> { spec, problems, model, ms } | { error }
// ============================================================

import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { staffCaller } from "@/lib/server/portalAuth";
import { underLimit } from "@/lib/server/callerGate";
import { logUsage } from "@/lib/server/usageLog";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { cleanSpec, specKeyOf, SPEC_KEY_NAME } from "@/lib/coach/coachingSpec";
import { SPEC_SYSTEM, SPEC_TOOL, specRequestText } from "@/lib/coach/specPrompt";

export const maxDuration = 60;

const MODEL = process.env.COACH_SPEC_MODEL || process.env.COACH_MODEL || "claude-opus-5-5";
const TIME_LIMIT_MS = 55000;
const RATE_LIMIT = 20;

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

export async function POST(req: Request) {
  const started = Date.now();
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "The AI isn't set up on this server." }, { status: 503 });
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const key = typeof body?.key === "string" ? body.key : "";
  if (!SPEC_KEY_NAME[key]) return NextResponse.json({ error: "Unknown exercise" }, { status: 400 });

  const staff = await staffCaller();
  if (!staff) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const caller = `u:${staff.userId}`;
  if (!underLimit("spec", caller, RATE_LIMIT)) return NextResponse.json({ error: "Too many drafts this hour" }, { status: 429 });

  const { data: rows } = await getServiceClient()
    .from("exercise_templates")
    .select("slug, display_name, clinical_name, description, clinical_objective, patient_position, camera_position, default_reps, default_hold_ms, target_metric_degrees, clinic_id, is_vanilla")
    .or(`clinic_id.is.null,clinic_id.eq.${staff.clinicId}`);
  const templates = (rows ?? []).filter((r: any) => specKeyOf(r.slug) === key).map((r: any) => ({
    slug: r.slug, name: r.display_name, clinicalName: r.clinical_name, description: r.description, objective: r.clinical_objective,
    position: r.patient_position, camera: r.camera_position, reps: r.default_reps, holdMs: r.default_hold_ms, target: r.target_metric_degrees,
  }));
  if (!templates.length) return NextResponse.json({ error: "No templates for this exercise" }, { status: 404 });

  try {
    const response = await getClient().beta.messages.create(
      {
        model: MODEL,
        max_tokens: 4000,
        output_config: { effort: "medium" },
        system: SPEC_SYSTEM,
        tools: [SPEC_TOOL as unknown as Anthropic.Beta.BetaTool],
        tool_choice: { type: "auto", disable_parallel_tool_use: true },
        messages: [{ role: "user", content: specRequestText(SPEC_KEY_NAME[key], templates) }],
      } as any,
      { timeout: TIME_LIMIT_MS, maxRetries: 0 },
    );
    await logUsage({ caller, route: "spec", model: response.model, usage: response.usage as any, ms: Date.now() - started });
    const use = (response.content as any[]).find((b) => b.type === "tool_use");
    if (!use) return NextResponse.json({ error: "Claude didn't write a spec; try again." }, { status: 502 });
    const { spec, problems } = cleanSpec(use.input);
    return NextResponse.json({ spec, problems, model: response.model, ms: Date.now() - started });
  } catch (error) {
    const timedOut = error instanceof Anthropic.APIConnectionTimeoutError;
    return NextResponse.json(
      { error: timedOut ? "Claude took too long; try again." : error instanceof Error ? error.message.slice(0, 200) : String(error) },
      { status: timedOut ? 504 : 502 },
    );
  }
}
