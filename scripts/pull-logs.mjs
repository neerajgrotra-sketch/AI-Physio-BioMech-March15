#!/usr/bin/env node
// ============================================================
// scripts/pull-logs.mjs
// ============================================================
// Saves a session's debug logs (public.session_debug_logs), one file per run, into lib/testing/logs/, where
// sessionCheck.test.ts checks each run's timeline (docs/OPENING.md). Never committed: Leena's lines name the patient.
//
//   NODE_USE_ENV_PROXY=1 node scripts/pull-logs.mjs A-84145236
//
// Same key as pull-recordings.mjs (SUPABASE_SECRET_KEY, or the cloud environment's network secret).
// ============================================================

import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "https://vuigpzdykfzmcutyfcqx.supabase.co";
const key = process.env.SUPABASE_SECRET_KEY || "sb_secret_injected_by_proxy";
const arg = (process.argv[2] || "").trim();
if (!arg) { console.error("usage: pull-logs.mjs <A-XXXXXXXX | session uuid>"); process.exit(2); }
const get = async (path) => {
  const r = await fetch(`${HOST}/rest/v1/${path}`, { headers: { apikey: key, Accept: "application/json" } });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
};

const prefix = arg.replace(/^A-/i, "").replace(/-/g, "").toLowerCase();
const sessions = await get("sessions?select=id&limit=5000");
const s = sessions.find((x) => x.id.replace(/-/g, "").startsWith(prefix));
if (!s) { console.error(`No session ${arg}`); process.exit(1); }
// One copy at a time: a long run saves ~50 growing copies, and asking for them all at once hits the statement timeout.
const ids = await get(`session_debug_logs?select=id&session_id=eq.${s.id}&order=captured_at`);
const rows = [];
for (const { id } of ids) rows.push(...(await get(`session_debug_logs?select=captured_at,log_entries&id=eq.${id}`)));
// A run's log is saved again and again as it grows: keep the fullest copy of each run (keyed by its first entry).
const runs = new Map();
for (const r of rows) {
  const entries = (r.log_entries ?? []).filter((e) => e && e.id);
  if (!entries.length) continue;
  const first = entries.map((e) => e.id).sort()[0];
  const begin = entries.find((e) => /^Beginning/.test(e.message ?? ""))?.id ?? first;
  const k = begin.split("-")[0];
  const have = runs.get(k);
  if (!have || entries.length >= have.length) runs.set(k, entries);
}
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "testing", "logs");
mkdirSync(out, { recursive: true });
const code = `A-${s.id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
let n = 0;
for (const [k, entries] of [...runs.entries()].sort()) {
  const app = entries.find((e) => e.category === "APP")?.message ?? "";
  const file = join(out, `${code}-${k}.json`);
  writeFileSync(file, JSON.stringify({ code, app, entries }));
  console.log(`${file}: ${entries.length} entries ${app}`);
  n++;
}
if (!n) console.error("No logs");
