"use client";
// v0.164.0: every celebration sound with a play button, to listen to them (lib/coach/celebrations.ts lists them).
import { CELEBRATION_DIR, CELEBRATIONS } from "@/lib/coach/celebrations";

const FOR = { set: "A finished set (they take turns)", perfect: "A set with no missed reps", final: "The last exercise of the session" } as const;

export default function Celebrations() {
  return (
    <main style={{ background: "#0f1420", color: "#fff", fontFamily: "sans-serif", padding: 20, minHeight: "100vh" }}>
      <h1 style={{ fontSize: 20 }}>Leena&apos;s celebration sounds</h1>
      <p style={{ fontSize: 14, color: "#9aa6c4", maxWidth: 560 }}>
        Made by the app (scripts/make-celebrations.mjs): no AI, no cost. Each starts with four claps as Leena&apos;s hands meet,
        then a flourish as her arms go up.
      </p>
      {(["set", "perfect", "final"] as const).map((k) => (
        <section key={k} style={{ marginTop: 18 }}>
          <h2 style={{ fontSize: 15, color: "#3DDC97" }}>{FOR[k]}</h2>
          {CELEBRATIONS.filter((c) => c.for === k).map((c) => (
            <div key={c.file} style={{ display: "flex", alignItems: "center", gap: 12, margin: "8px 0" }}>
              <audio controls preload="none" src={CELEBRATION_DIR + c.file} />
              <span style={{ fontSize: 14 }}>{c.label}</span>
            </div>
          ))}
        </section>
      ))}
    </main>
  );
}
