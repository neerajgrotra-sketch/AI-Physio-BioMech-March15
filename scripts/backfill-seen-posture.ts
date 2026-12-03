// ============================================================
// scripts/backfill-seen-posture.ts
// ============================================================
// Adds the posture the camera saw (lib/library/seenPosture.ts, v0.41.0) to the context of recordings made before it
// was worked out on upload. Dry run by default; --apply writes `seenPosture` and `seen` into each row's context,
// leaving everything else in it as it was.
//
//   NODE_USE_ENV_PROXY=1 npx vite-node --config vitest.config.ts scripts/backfill-seen-posture.ts
//   NODE_USE_ENV_PROXY=1 npx vite-node --config vitest.config.ts scripts/backfill-seen-posture.ts --apply
//
// Needs a Supabase secret key, like scripts/pull-recordings.mjs (SUPABASE_SECRET_KEY, or the cloud environment's
// network secret for the project host). Prints recording ids and postures only, nothing about the person.
// ============================================================

import { gunzipSync } from "node:zlib";
import { postureSeen } from "@/lib/library/seenPosture";

const HOST = "https://vuigpzdykfzmcutyfcqx.supabase.co";
const key = process.env.SUPABASE_SECRET_KEY || "sb_secret_injected_by_proxy";
const apply = process.argv.includes("--apply");
const headers = { apikey: key, Accept: "application/json" };

type Row = { id: string; storage_path: string | null; encoding: string | null; context: Record<string, unknown> | null };

async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${HOST}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}

async function file(row: Row): Promise<Buffer> {
  if (row.storage_path) {
    const r = await fetch(`${HOST}/storage/v1/object/recordings/${row.storage_path}`, { headers: { apikey: key } });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    return Buffer.from(await r.arrayBuffer());
  }
  const [d] = (await rest(`session_recordings?select=data&id=eq.${row.id}`)) as { data: string }[];
  return Buffer.from(String(d.data).replace(/^\\x/, ""), "hex");
}

const rows = (await rest("session_recordings?select=id,storage_path,encoding,context&order=created_at")) as Row[];
let done = 0, skipped = 0;
for (const row of rows) {
  if (row.context && "seenPosture" in row.context) { skipped++; continue; }
  const buf = await file(row);
  const gz = buf[0] === 0x1f && buf[1] === 0x8b;
  const rec = JSON.parse((gz ? gunzipSync(buf) : buf).toString("utf8"));
  const s = postureSeen(rec);
  const context = { ...(row.context ?? {}), seenPosture: s.posture,
    seen: { seated: s.seated, standing: s.standing, unknown: s.unknown, read: s.read } };
  console.log(`${row.id}  asked ${row.context?.posture ?? "-"}  seen ${s.posture ?? "unknown"}  (seated ${s.seated}, standing ${s.standing}, unknown ${s.unknown})`);
  if (apply) {
    await rest(`session_recordings?id=eq.${row.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify({ context }),
    });
  }
  done++;
}
console.log(`${apply ? "Updated" : "Would update"} ${done}; ${skipped} already had it.${apply ? "" : " Run with --apply to write."}`);
