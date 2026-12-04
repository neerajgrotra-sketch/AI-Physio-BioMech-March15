// ============================================================
// app/api/library/videos/sweep/route.ts (v0.43.0)
// ============================================================
// Called when a physio opens the Movement Library: deletes their clinic's capture videos that are past the retention
// date (lib/library/videoSweep.ts). Signed-in staff only; the clinic comes from their own account (my_clinic_id).
// ============================================================

import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { sweepExpiredVideos } from "@/lib/library/videoSweep";

export async function POST() {
  const supabase = await createSupabaseServerClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { data: clinic } = await supabase.rpc("my_clinic_id");
  if (!clinic) return NextResponse.json({ error: "No clinic" }, { status: 403 });
  const swept = await sweepExpiredVideos(getServiceClient(), clinic as string).catch(() => 0);
  return NextResponse.json({ ok: true, swept });
}
