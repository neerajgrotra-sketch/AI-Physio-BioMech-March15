// ============================================================
// lib/session/recordingUpload.ts
// ============================================================
// Sends finished exercise recordings (lib/testing/recording.ts) to
// app/api/session/recording, gzipped in the browser. Fire and forget: a
// failed upload never affects the session, it is only logged.
// ============================================================

import type { Recording } from "@/lib/testing/recording";

async function gzip(text: string): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function uploadRecording(
  sessionId: string,
  rec: Recording,
  log: (ok: boolean, msg: string) => void
): Promise<void> {
  try {
    const json = JSON.stringify(rec);
    const gz = await gzip(json);
    const body = gz ?? new TextEncoder().encode(json);
    const q = new URLSearchParams({
      session: sessionId, index: String(rec.index), slug: rec.slug, frames: String(rec.frames.length), app: rec.app,
    });
    const r = await fetch(`/api/session/recording?${q}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", "x-recording-encoding": gz ? "gzip" : "json" },
      body,
      keepalive: body.length < 60000, // keepalive bodies are limited to 64 KB
    });
    if (r.ok) log(true, `Recording saved: ${rec.slug} #${rec.index}, ${rec.frames.length} frames, ${Math.round(body.length / 1024)} KB`);
    else log(false, `Recording not saved: ${rec.slug} (${r.status} ${(await r.text()).slice(0, 120)})`);
  } catch (e) {
    log(false, `Recording not saved: ${rec.slug} (${e instanceof Error ? e.message : String(e)})`);
  }
}
