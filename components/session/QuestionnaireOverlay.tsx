"use client";

// ============================================================
// components/session/QuestionnaireOverlay.tsx — the after-session questions (v0.92.0, the owner: "after the session
// ends, a 3-5 questionnaire with a simple scale to select from … and include a question about the coach")
// ============================================================
// One question at a time over the whole screen, big buttons to tap (lib/session/questionnaire.ts QUESTIONS), Leena
// reading each one aloud (`onAsk`, once `ready`). Skip and Back on every question. v0.93.0 (the owner): a last screen
// with an overall thumbs up or down and a box for the patient's own words, then Send. Nothing touched for `IDLE_MS`
// ends it with what was given. It replaces v0.35.0's raised-hand "felt good / felt hard".
// ============================================================

import { COACH_NAME } from "@/lib/coach/leena";
import { useEffect, useRef, useState } from "react";
import { QUESTIONS, OVERALL_SPOKEN, MAX_COMMENT, type Answers, type Overall, type Questionnaire, type QuestionId } from "@/lib/session/questionnaire";

export const IDLE_MS = 120_000;
const PAIN_COLORS = ["#2EA043", "#4DAA3F", "#73B33A", "#9ABB35", "#C2C230", "#E3B82B", "#E9A027", "#EC8723", "#EE6E20", "#F0541D", "#F2381A"];
const LAST = QUESTIONS.length; // the overall screen

export default function QuestionnaireOverlay({ ready, onAsk, onDone }: {
  ready: boolean;
  onAsk: (spoken: string, index: number) => void;
  onDone: (q: Questionnaire, how: "finished" | "timed_out") => void;
}) {
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<Answers>({});
  const [picked, setPicked] = useState<number | null>(null);
  const [overall, setOverall] = useState<Overall | null>(null);
  const [comment, setComment] = useState("");
  const skippedRef = useRef<Set<QuestionId>>(new Set());
  const doneRef = useRef(false);
  const askedRef = useRef(-1);
  const activeRef = useRef(Date.now());
  const stateRef = useRef({ answers, overall, comment });
  stateRef.current = { answers, overall, comment };
  const touch = () => { activeRef.current = Date.now(); };

  const finish = (how: "finished" | "timed_out") => {
    if (doneRef.current) return;
    doneRef.current = true;
    const { answers: a, overall: o, comment: c } = stateRef.current;
    const text = c.trim();
    onDone({ v: 1, answers: a, skipped: Array.from(skippedRef.current).filter((id) => a[id] === undefined), at: new Date().toISOString(),
      ...(o ? { overall: o } : {}), ...(text ? { comment: text.slice(0, MAX_COMMENT) } : {}) }, how);
  };

  // Leena reads each question once it is shown (and once the closing words have been said).
  useEffect(() => {
    if (!ready || askedRef.current === i) return;
    askedRef.current = i;
    onAsk(i === LAST ? OVERALL_SPOKEN : QUESTIONS[i].spoken, i);
  }, [ready, i, onAsk]);

  // Nobody touching it: stop with what we have (typing counts as touching).
  useEffect(() => {
    const t = window.setInterval(() => { if (Date.now() - activeRef.current > IDLE_MS) finish("timed_out"); }, 5000);
    return () => window.clearInterval(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = (to: number) => { touch(); setPicked(null); setI(to); };
  const choose = (v: number) => {
    if (picked !== null || doneRef.current) return;
    touch();
    const q = QUESTIONS[i];
    skippedRef.current.delete(q.id);
    setAnswers((a) => ({ ...a, [q.id]: v }));
    setPicked(v);
    window.setTimeout(() => go(i + 1), 450); // a moment to see the choice light up
  };
  const skip = () => { if (picked !== null) return; skippedRef.current.add(QUESTIONS[i].id); go(i + 1); };
  const back = () => { if (picked !== null || i === 0) return; askedRef.current = i - 1; go(i - 1); };

  const header = (about: string) => (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
      <span style={{ fontSize: "clamp(15px, 1.5vw, 19px)", color: "#9DB8FF", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase" }}>
        {about} · {i === LAST ? "Last one" : `Question ${i + 1} of ${LAST + 1}`}
      </span>
      <span aria-hidden="true" style={{ display: "flex", gap: 8 }}>
        {Array.from({ length: LAST + 1 }, (_, k) => (
          <span key={k} style={{ width: 30, height: 8, borderRadius: 4, background: k < i ? "#3FB950" : k === i ? "#9DB8FF" : "rgba(157,184,255,0.25)" }} />
        ))}
      </span>
    </div>
  );
  const frame = (children: React.ReactNode) => (
    <div role="dialog" aria-modal="true" aria-label="A few questions about today's session" style={{
      position: "fixed", inset: 0, zIndex: 60, background: "rgba(8,12,24,0.96)", color: "#fff", overflowY: "auto",
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "24px 16px",
      fontFamily: "'Plus Jakarta Sans', Inter, system-ui, sans-serif",
    }}>
      <div style={{ width: "100%", maxWidth: 1100, display: "flex", flexDirection: "column", gap: "clamp(18px, 3.4vh, 36px)" }}>{children}</div>
    </div>
  );

  // ── The last screen: thumbs up or down, and their own words ──
  if (i === LAST) {
    const thumb = (o: Overall, emoji: string, label: string, color: string) => {
      const on = overall === o;
      return (
        <button type="button" onClick={() => { touch(); setOverall(on ? null : o); }} aria-pressed={on} style={{
          flex: "1 1 220px", minHeight: "clamp(110px, 18vh, 190px)", borderRadius: 22, cursor: "pointer", fontFamily: "inherit", color: "#fff",
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8,
          border: `3px solid ${on ? "#fff" : color}`, background: on ? color : `${color}26`, transform: on ? "scale(1.04)" : "none",
          opacity: overall && !on ? 0.5 : 1, transition: "transform 0.15s, background 0.15s, opacity 0.15s",
        }}>
          <span style={{ fontSize: "clamp(48px, 6vw, 80px)", lineHeight: 1 }}>{emoji}</span>
          <span style={{ fontSize: "clamp(20px, 2.2vw, 28px)", fontWeight: 800 }}>{label}</span>
        </button>
      );
    };
    return frame(<>
      {header("Overall")}
      <h2 style={{ margin: 0, fontSize: "clamp(28px, 4vw, 50px)", lineHeight: 1.15, fontWeight: 800, textAlign: "center" }}>Overall, how was today&apos;s session?</h2>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        {thumb("up", "👍", "Thumbs up", "#2EA043")}
        {thumb("down", "👎", "Thumbs down", "#E5534B")}
      </div>
      <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={{ fontSize: "clamp(17px, 1.8vw, 22px)", fontWeight: 700, color: "#C9D2EE" }}>
          {overall === "down" ? "What didn't go well? (optional)" : "Anything you'd like to tell your physio? (optional)"}
        </span>
        <textarea value={comment} maxLength={MAX_COMMENT} rows={3} onChange={(e) => { touch(); setComment(e.target.value); }}
          placeholder="Type here…" style={{
            width: "100%", boxSizing: "border-box", borderRadius: 16, border: "2px solid rgba(157,184,255,0.55)", background: "rgba(30,41,72,0.9)",
            color: "#fff", padding: "14px 16px", fontSize: "clamp(18px, 1.8vw, 22px)", fontFamily: "inherit", resize: "vertical",
          }} />
        <span style={{ fontSize: 14, color: "#8B96B8" }}>Your physio will read this. {COACH_NAME} uses it to learn how to coach you better.</span>
      </label>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <button type="button" onClick={back} style={linkBtn}>← Back</button>
        <button type="button" onClick={() => finish("finished")} style={{ ...linkBtn, background: "#3B82F6", border: "2px solid #3B82F6", color: "#fff", padding: "14px 34px" }}>
          {overall || comment.trim() ? "Send ✓" : "Finish"}
        </button>
      </div>
    </>);
  }

  const q = QUESTIONS[i];
  const current = picked ?? answers[q.id];
  const isPain = q.id === "pain";

  const btn = (v: number, label: string, emoji: string | undefined, color: string | null) => {
    const on = current === v;
    return (
      <button key={v} type="button" onClick={() => choose(v)} aria-pressed={on} aria-label={isPain ? `${v}${label ? `, ${label}` : ""}` : label} style={{
        flex: isPain ? "1 0 52px" : "1 1 140px", minWidth: isPain ? 52 : 120, minHeight: isPain ? "clamp(64px, 10vh, 110px)" : "clamp(96px, 16vh, 170px)",
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, cursor: "pointer",
        borderRadius: 18, padding: "10px 6px", fontFamily: "inherit",
        border: `3px solid ${on ? "#FFFFFF" : color ?? "rgba(157,184,255,0.55)"}`,
        background: on ? (color ?? "#3B82F6") : color ? `${color}33` : "rgba(30,41,72,0.9)",
        color: "#fff", transform: on ? "scale(1.06)" : "none", transition: "transform 0.15s, background 0.15s",
        boxShadow: on ? "0 0 0 4px rgba(255,255,255,0.25)" : "none",
      }}>
        {isPain
          ? <span style={{ fontSize: "clamp(24px, 3.4vw, 44px)", fontWeight: 800 }}>{v}</span>
          : <>
              {emoji && <span style={{ fontSize: "clamp(34px, 4.4vw, 58px)", lineHeight: 1 }}>{emoji}</span>}
              <span style={{ fontSize: "clamp(18px, 2vw, 26px)", fontWeight: 800, textAlign: "center" }}>{label}</span>
              {q.about === "coach" && <span style={{ fontSize: 15, color: on ? "#fff" : "#9DB8FF", fontWeight: 700 }}>{"★".repeat(v)}</span>}
            </>}
      </button>
    );
  };

  return frame(<>
    {header(q.about === "coach" ? `About ${COACH_NAME}, your coach` : "Before you go")}
    <h2 style={{ margin: 0, fontSize: "clamp(28px, 4vw, 52px)", lineHeight: 1.15, fontWeight: 800, textAlign: "center" }}>{q.text}</h2>
    <div style={{ display: "flex", gap: isPain ? "clamp(4px, 0.8vw, 10px)" : 14, flexWrap: "wrap", justifyContent: "center" }}>
      {q.choices.map((c) => btn(c.value, c.label, c.emoji, isPain ? PAIN_COLORS[c.value] : null))}
    </div>
    {isPain && (
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "clamp(15px, 1.6vw, 21px)", fontWeight: 700, color: "#C9D2EE", marginTop: -12 }}>
        <span>😀 No pain</span><span>Moderate</span><span>Worst pain 😫</span>
      </div>
    )}
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
      <button type="button" onClick={back} disabled={i === 0} style={{ ...linkBtn, visibility: i === 0 ? "hidden" : "visible" }}>← Back</button>
      <button type="button" onClick={skip} style={linkBtn}>Skip this question →</button>
    </div>
  </>);
}

const linkBtn: React.CSSProperties = {
  background: "transparent", border: "2px solid rgba(157,184,255,0.45)", color: "#C9D2EE", borderRadius: 14,
  padding: "12px 20px", fontSize: "clamp(16px, 1.6vw, 20px)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
};
