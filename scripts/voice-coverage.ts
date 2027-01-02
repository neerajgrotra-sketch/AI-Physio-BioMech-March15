// scripts/voice-coverage.ts — how much of what Leena said in the saved logs the recorded voice can say (v0.173.0).
// Run: npx vite-node --config vitest.config.ts scripts/voice-coverage.ts [more log files...]
// Reads lib/testing/logs/*.json (gitignored; scripts/pull-logs.mjs fetches a run) and public/voice/manifest.json.
// Lines cut short in the log (140 characters) and the countdowns' whole lines are judged as the engine would.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { planLine, hashOf, BEAT_WORDS } from "@/lib/voice/library";
import { countdownBeats } from "@/lib/voice/countdown";

const man = JSON.parse(readFileSync(join(process.cwd(), "public", "voice", "manifest.json"), "utf8")) as { files: string[] };
const has = new Set(man.files);
const can = (t: string) => {
  const b = countdownBeats(t);
  if (b) return b.every((w) => has.has(hashOf(w)));
  return planLine(t, (h) => has.has(h)) !== null;
};
void BEAT_WORDS;
const dir = join(process.cwd(), "lib", "testing", "logs");
const files = [...(existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => join(dir, f)) : []), ...process.argv.slice(2)];
const byKind = new Map<string, { n: number; ok: number }>();
const misses = new Map<string, number>();
for (const f of files) {
  const d = JSON.parse(readFileSync(f, "utf8"));
  for (const e of (Array.isArray(d) ? d : d.entries ?? []) as { message?: string }[]) {
    const m = (e.message ?? "").match(/^Said \[(\w+)\]: "(.*)"$/);
    if (!m || m[2].length >= 140) continue;
    const k = byKind.get(m[1]) ?? { n: 0, ok: 0 };
    k.n++;
    if (can(m[2])) k.ok++; else misses.set(`[${m[1]}] ${m[2]}`, (misses.get(`[${m[1]}] ${m[2]}`) ?? 0) + 1);
    byKind.set(m[1], k);
  }
}
let n = 0, ok = 0;
for (const [kind, k] of [...byKind.entries()].sort((a, b) => b[1].n - a[1].n)) { n += k.n; ok += k.ok; console.log(`${kind.padEnd(11)} ${String(k.ok).padStart(5)} / ${String(k.n).padEnd(5)} ${Math.round((100 * k.ok) / k.n)}%`); }
console.log(`all         ${ok} / ${n} lines said: ${Math.round((100 * ok) / n)}% in the recorded voice (${files.length} logs)`);
console.log("most said, not recorded:");
for (const [t, c] of [...misses.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${c}x ${t.slice(0, 120)}`);
