#!/usr/bin/env node
// ============================================================
// scripts/move-recordings-to-storage.mjs
// ============================================================
// Copies recordings still held in public.session_recordings.data into Supabase Storage (bucket "recordings",
// <clinic_id>/<recording_id>.json.gz) and sets their storage_path, for the Movement Library
// (migration 20261203000000_movement_library.sql). Each file is read back and compared byte for byte before the row
// points at it. `data` is left in place; a later migration drops it once every row has a checked file.
//
//   NODE_USE_ENV_PROXY=1 node scripts/move-recordings-to-storage.mjs           (dry run: lists what it would move)
//   NODE_USE_ENV_PROXY=1 node scripts/move-recordings-to-storage.mjs --apply
//
// Needs a Supabase secret key for ai-physio-v2 in SUPABASE_SECRET_KEY, or, in a Claude cloud session, the
// environment's network secret for the project's host, which the proxy adds. Safe to run again: rows that already
// have a storage_path are skipped, and an existing identical file is accepted.
// ============================================================

const HOST = "https://vuigpzdykfzmcutyfcqx.supabase.co";
const key = process.env.SUPABASE_SECRET_KEY || "sb_secret_injected_by_proxy";
const apply = process.argv.includes("--apply");
const H = { apikey: key };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const rest = async (path, init = {}) => {
  const r = await fetch(`${HOST}/rest/v1/${path}`, { ...init, headers: { ...H, Accept: "application/json", ...(init.headers || {}) } });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
};
const objectUrl = (path) => `${HOST}/storage/v1/object/recordings/${path}`;

const rows = await rest("session_recordings?select=id,clinic_id,encoding,byte_size&storage_path=is.null&order=created_at");
console.log(`${rows.length} recording(s) to move${apply ? "" : " (dry run; add --apply to move them)"}`);
let moved = 0;
for (const r of rows) {
  if (!UUID.test(r.clinic_id || "")) { console.log(`skip ${r.id}: no clinic`); continue; }
  const path = `${r.clinic_id.toLowerCase()}/${r.id.toLowerCase()}.${r.encoding === "gzip" ? "json.gz" : "json"}`;
  if (!apply) { console.log(`would move ${r.id} (${r.byte_size} bytes) -> ${path}`); continue; }
  const [row] = await rest(`session_recordings?select=data&id=eq.${r.id}`);
  const buf = Buffer.from(String(row.data).replace(/^\\x/, ""), "hex");
  if (buf.length !== r.byte_size) throw new Error(`${r.id}: ${buf.length} bytes read, ${r.byte_size} expected`);
  const type = r.encoding === "gzip" ? "application/gzip" : "application/json";
  const up = await fetch(objectUrl(path), { method: "POST", headers: { ...H, "Content-Type": type }, body: buf });
  if (!up.ok && up.status !== 409 && !/exists/i.test(await up.clone().text())) throw new Error(`${r.id}: upload ${up.status} ${await up.text()}`);
  const back = await fetch(objectUrl(path), { headers: H });
  if (!back.ok) throw new Error(`${r.id}: read back ${back.status}`);
  const got = Buffer.from(await back.arrayBuffer());
  if (!got.equals(buf)) throw new Error(`${r.id}: the stored file differs from the row; row left as it was`);
  await rest(`session_recordings?id=eq.${r.id}`, {
    method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ storage_path: path }),
  });
  moved++;
  console.log(`moved ${r.id} -> ${path}`);
}
if (apply) console.log(`${moved} moved and checked`);
