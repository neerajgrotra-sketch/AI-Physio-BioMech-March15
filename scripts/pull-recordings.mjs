#!/usr/bin/env node
// ============================================================
// scripts/pull-recordings.mjs
// ============================================================
// Saves a session's recordings (public.session_recordings, see
// lib/testing/recording.ts) into lib/testing/recordings/, where
// recordings.test.ts replays them.
//
//   NODE_USE_ENV_PROXY=1 node scripts/pull-recordings.mjs A-30156354
//   NODE_USE_ENV_PROXY=1 node scripts/pull-recordings.mjs <session uuid>
//
// Needs a Supabase secret key for ai-physio-v2 in SUPABASE_SECRET_KEY, or, in
// a Claude cloud session, as the environment's network secret for the
// project's host (header `apikey`), which the proxy adds; then no key is
// needed here. Skips recordings under 60 frames with no reps.
// Reads each file from Storage (bucket "recordings", since the Movement Library migration) or, for rows not yet
// moved there, from the row's `data`.
// ============================================================

import { gunzipSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "https://vuigpzdykfzmcutyfcqx.supabase.co";
const key = process.env.SUPABASE_SECRET_KEY || "sb_secret_injected_by_proxy";
const arg = (process.argv[2] || "").trim();
if (!arg) { console.error("usage: pull-recordings.mjs <A-XXXXXXXX | session uuid>"); process.exit(2); }

const get = async (path) => {
  const r = await fetch(`${HOST}/rest/v1/${path}`, { headers: { apikey: key, Accept: "application/json" } });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
};

const fromStorage = async (path) => {
  const r = await fetch(`${HOST}/storage/v1/object/recordings/${path}`, { headers: { apikey: key } });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return Buffer.from(await r.arrayBuffer());
};
const rowData = async (id) => {
  const [row] = await get(`session_recordings?select=data&id=eq.${id}`);
  return Buffer.from(String(row.data).replace(/^\\x/, ""), "hex");
};

const prefix = arg.replace(/^A-/i, "").replace(/-/g, "").toLowerCase();
const list = await get("session_recordings?select=id,session_id,exercise_index,slug,frame_count,encoding,storage_path,created_at&order=created_at");
const mine = list.filter((r) => r.session_id.replace(/-/g, "").startsWith(prefix));
if (!mine.length) { console.error(`No recordings for ${arg}`); process.exit(1); }

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "testing", "recordings");
mkdirSync(out, { recursive: true });
const code = `A-${mine[0].session_id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
const written = new Set();
for (const r of mine) {
  const buf = r.storage_path ? await fromStorage(r.storage_path) : await rowData(r.id);
  const json = r.encoding === "gzip" ? gunzipSync(buf).toString("utf8") : buf.toString("utf8");
  const rec = JSON.parse(json);
  if (rec.frames.length < 60 && !rec.live.events.length) { console.log(`skip ${r.slug} #${r.exercise_index} (${rec.frames.length} frames)`); continue; }
  // A second recording with the same index and slug (a sliver left at the switch to the next
  // exercise) must not overwrite the first: it gets a letter.
  let name = `${code}-${r.exercise_index}-${r.slug}`;
  for (let k = 0; written.has(name); k++) name = `${code}-${r.exercise_index}${"bcdefgh"[k]}-${r.slug}`;
  written.add(name);
  const file = join(out, `${name}.json.gz`);
  writeFileSync(file, r.encoding === "gzip" ? buf : Buffer.from(json));
  const reps = rec.live.events.filter((e) => e.kind === "rep").length;
  const fails = rec.live.events.filter((e) => e.kind === "fail").map((e) => e.reason);
  console.log(`${file}: ${rec.frames.length} frames, ${reps} reps, misses: ${fails.join(", ") || "none"}`);
}
