// ============================================================
// scripts/voice-lines.ts — the lines the recorded voice records (v0.173.0, lib/voice/library.ts)
// ============================================================
// Run: NODE_USE_ENV_PROXY=1 npx vite-node --config vitest.config.ts scripts/voice-lines.ts
// Writes scripts/voice/lines.json: every line to record, with its hash (the audio file's name). Then
// scripts/make-voice.py records the ones not yet in public/voice/. Sources:
//   1. every exported `..._LINE` / `..._LINES` in lib/ (strings, lists, and their values), and the line builders the
//      session preloads (wrong arm / leg / way, the stand question, Leena's variants);
//   2. the exercise library's coaching strings (the database's templates, and each movement file's);
//   3. the announcement in pieces (where we are, the names, how, the dose) and the physio's watch line, for every
//      exercise, place in the session (up to 15) and dose;
//   4. the countdown's beat words;
//   5. what was said in the saved logs (lib/testing/logs, when present): the lines the app really says. Lines the AI
//      wrote, greetings and intros are left out, and any line with a patient's name.
// ============================================================

import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { hashOf, lineKey, piecesOf, BEAT_WORDS } from "@/lib/voice/library";
import { forSpeech } from "@/lib/voice/forSpeech";
import { announceLine } from "@/lib/coaching/announce";
import { WATCH, watchFor, watchLine } from "@/lib/brief/watchFor";
import { REGISTRY } from "@/lib/exercises/movements";
import { VARIANTS } from "@/lib/coach/leena";
import { wrongArmLines, wrongArmMirrorLine, wrongCurlLine, wrongKneeLine, pathAgainLine, wrongLegLines, wrongWayLines } from "@/lib/coaching/repCoach";
import { armUpLine } from "@/lib/exercises/bendArm";
import { askLines } from "@/lib/session/standInvite";
import { openerWords } from "@/lib/coach/opening";

const ROOT = process.cwd();
const lines = new Map<string, string>();           // hash -> text
const from = new Map<string, string>();            // hash -> source (for the report)
const MAX = 400;
const add = (t: unknown, src: string) => {
  if (typeof t !== "string") return;
  const s = t.trim().replace(/\s+/g, " ");
  if (s.length < 1 || s.length > MAX || /\$\{|\{\w+\}/.test(s)) return;  // templates with holes are built elsewhere
  const h = hashOf(s);
  if (!lines.has(h)) { lines.set(h, s); from.set(h, src); }
};
const addAll = (v: unknown, src: string) => {
  if (typeof v === "string") add(v, src);
  else if (Array.isArray(v)) v.forEach((x) => addAll(x, src));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => addAll(x, src));
};

// 1. Exported line constants.
const files: string[] = [];
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) { if (f !== "testing" && f !== "node_modules") walk(p); continue; }
    if (/\.ts$/.test(f) && !/\.test\.ts$/.test(f) && /export const [A-Z_]*LINES?\b/.test(readFileSync(p, "utf8"))) files.push(p);
  }
};
walk(join(ROOT, "lib"));
for (const f of files) {
  try {
    const m = await import(f);
    for (const [k, v] of Object.entries(m)) if (/LINES?$/.test(k)) addAll(v, `const ${k}`);
  } catch (e) { console.warn(`skipped ${f}: ${(e as Error).message}`); }
}
addAll(VARIANTS, "VARIANTS");
for (const s of ["right", "left"] as const) {
  addAll([...wrongArmLines(s), wrongArmMirrorLine(s), wrongCurlLine(s), wrongKneeLine(s), ...wrongLegLines(s), ...wrongWayLines(s), armUpLine(s)], "repCoach");
  addAll([pathAgainLine("forward", s), pathAgainLine("side", s)], "repCoach");
}
addAll(pathAgainLine("side", "both"), "repCoach");
for (const mode of ["firm", "soft"] as const) for (const seen of [true, false]) for (const sup of [null, "Hold on to something steady if you need to."]) {
  const l = askLines(mode, sup, seen); add(l.ask, "stand"); add(l.retry, "stand");
}

// 2. The exercise library's coaching strings.
type Tpl = { slug: string; display_name: string; coaching_strings?: Record<string, unknown> };
let tpls: Tpl[] = [];
try {
  const r = await fetch("https://vuigpzdykfzmcutyfcqx.supabase.co/rest/v1/exercise_templates?select=slug,display_name,coaching_strings", { headers: { apikey: "x" } });
  if (r.ok) tpls = await r.json();
} catch { console.warn("exercise_templates not reached: the movement files' own rows only"); }
for (const mv of REGISTRY) for (const side of ["right", "left", "both", "alternating"] as const) {
  const row = mv.templates?.(side as never);
  if (row && !tpls.some((t) => t.slug === row.slug)) tpls.push({ slug: row.slug, display_name: row.display_name, coaching_strings: row.coaching_strings as Record<string, unknown> });
}
for (const t of tpls) addAll(t.coaching_strings ?? {}, `coaching ${t.slug}`);

// 3. The announcement, in pieces, and the watch line.
const sideOf = (slug: string) => /_right$/.test(slug) ? "right" : /_left$/.test(slug) ? "left" : /bilateral/.test(slug) ? "both" : /alternat/.test(slug) ? "alternating" : null;
const pieces = (line: string, src: string) => piecesOf(line).forEach((p) => add(p, src));
for (const t of tpls) {
  const name = t.display_name.trim();
  for (const total of Array.from({ length: 15 }, (_, i) => i + 1)) for (let index = 0; index < total; index++) for (const firstTime of [true, false])
    pieces(announceLine({ slug: t.slug, name, side: sideOf(t.slug), index, total, repTarget: 5, holdMs: 3000, firstTime }), "announce");
  pieces(announceLine({ slug: t.slug, name, side: sideOf(t.slug), index: 9, total: 9, repTarget: 5, holdMs: 3000, retry: true }), "announce");
  const w = watchFor(t.slug);
  for (const a of w) { add(watchLine([a.id]), "watch"); for (const b of w) if (b.id !== a.id) add(watchLine([a.id, b.id]), "watch"); }
}
for (let reps = 1; reps <= 20; reps++) for (let hold = 0; hold <= 10; hold++)
  pieces(announceLine({ slug: "sit_to_stand", name: "Sit to Stand", index: 0, total: 1, repTarget: reps, holdMs: hold * 1000 }), "announce");
void WATCH;

// The opener at Begin, without a name (a greeting with the patient's name goes to the other voice, whole).
for (const h of [9, 14, 19]) for (const first of [true, false]) for (const name of ["", "Leena"]) piecesOf(openerWords(name, "Leena", h, first)).forEach((p) => { if (!/^Good \w+, /.test(p)) add(p, "opener"); });

// 4. The countdown's words.
BEAT_WORDS.forEach((w) => add(w, "countdown"));

// 5. What the saved logs say was said.
const logs = join(ROOT, "lib", "testing", "logs");
let mined = 0;
if (existsSync(logs)) {
  let names: string[] = [];
  try {
    const r = await fetch("https://vuigpzdykfzmcutyfcqx.supabase.co/rest/v1/patients?select=full_name", { headers: { apikey: "x" } });
    if (r.ok) names = (await r.json()).flatMap((p: { full_name?: string }) => (p.full_name ?? "").toLowerCase().split(/\s+/)).filter((w: string) => w.length > 2);
  } catch { /* no names: lines with a capitalised word after the first are left out below */ }
  names.push("leena");  // the coach's name: a line using it speaks to someone by name
  for (const f of readdirSync(logs).filter((f) => f.endsWith(".json"))) {
    let d: { entries?: { message?: string }[] } | { message?: string }[];
    try { d = JSON.parse(readFileSync(join(logs, f), "utf8")); } catch { continue; }
    const E = Array.isArray(d) ? d : d.entries ?? [];
    for (const e of E) {
      const m = (e.message ?? "").match(/^Said \[(\w+)\]: "(.*)"$/);
      if (!m || ["ai", "greeting", "intro", "test"].includes(m[1]) || m[2].length >= 140) continue;  // the log cuts lines at 140
      const words = new Set(m[2].toLowerCase().match(/[a-z]+/g) ?? []);
      if (names.some((n) => words.has(n))) continue;
      const before = lines.size; add(m[2], `log ${m[1]}`); if (lines.size > before) mined++;
    }
  }
}

const out = [...lines.entries()].map(([hash, text]) => ({ hash, text, speak: forSpeech(text), from: from.get(hash) })).sort((a, b) => lineKey(a.text) < lineKey(b.text) ? -1 : 1);
writeFileSync(join(ROOT, "scripts", "voice", "lines.json"), JSON.stringify(out, null, 1) + "\n");
const by = new Map<string, number>();
for (const o of out) { const k = o.from!.split(" ")[0]; by.set(k, (by.get(k) ?? 0) + 1); }
console.log(`${out.length} lines (${mined} more from the logs); by source: ${[...by.entries()].map(([k, n]) => `${k} ${n}`).join(", ")}`);
