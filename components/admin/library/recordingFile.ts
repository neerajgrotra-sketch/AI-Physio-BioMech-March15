// components/admin/library/recordingFile.ts
// A recording's body-point file, downloaded from Storage with the physio's own client (RLS: their clinic's folder).
// Gzip is found by the first two bytes; older files may be plain JSON.

import type { getSupabaseClient } from "@/lib/supabase/client";
import { RECORDINGS_BUCKET } from "@/lib/library/recordingContext";
import type { Recording } from "@/lib/testing/recording";

export async function readRecordingFile(blob: Blob): Promise<Recording> {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const gz = head[0] === 0x1f && head[1] === 0x8b;
  const text = gz ? await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).text() : await blob.text();
  return JSON.parse(text) as Recording;
}

export async function downloadRecording(supabase: ReturnType<typeof getSupabaseClient>, storagePath: string): Promise<Recording> {
  const { data, error } = await supabase.storage.from(RECORDINGS_BUCKET).download(storagePath);
  if (error || !data) throw error ?? new Error("Couldn't download the recording.");
  return readRecordingFile(data);
}
