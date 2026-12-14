// ============================================================
// components/session/SessionLoading.tsx
// ============================================================
// What a patient sees while their session loads (v0.28.2, the owner: "a blank screen for a few seconds
// looks weird"). Shown at once by app/session/loading.tsx while the server fetches the session, and by
// SessionPageClient's Suspense. Pure CSS animation (no JavaScript needed, so it shows before the page's
// scripts arrive): the Rehably bolt breathing inside glowing rings with a scan light passing over it (like
// the camera's body scan), lines that change ("Getting your session ready…", "Warming up the camera coach…",
// "Your coach is on the way…") and a moving progress bar. v0.28.5: the first line and the rings are already showing on the
// first frame (they used to fade in from nothing, so a fast load showed an almost empty screen). Calmer for anyone who prefers reduced motion.
// ============================================================

import { BRAND } from "@/components/brand/brand";

const LINES = [
  "Getting your session ready…",
  "Loading your exercises…",
  "Warming up the camera coach…",
  "Your coach is on the way…",
];

const CSS = `
.rl-root{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;
  background:radial-gradient(ellipse at 50% 35%,#1B2547 0%,#0E1428 55%,#0A0F1F 100%);padding:24px;box-sizing:border-box;
  font-family:${BRAND.fontBody};color:#E6ECFF;overflow:hidden}
.rl-stage{position:relative;width:220px;height:220px;display:flex;align-items:center;justify-content:center}
.rl-ring{position:absolute;inset:0;border-radius:50%;border:2px solid rgba(108,99,255,.35);animation:rl-ripple 2.4s ease-out infinite}
.rl-ring{animation-delay:-1.2s}.rl-ring.r2{animation-delay:-.4s}.rl-ring.r3{animation-delay:.4s}
.rl-orbit{position:absolute;inset:14px;border-radius:50%;border:2px dashed rgba(0,194,199,.35);animation:rl-spin 9s linear infinite}
.rl-orbit::before,.rl-orbit::after{content:"";position:absolute;width:10px;height:10px;border-radius:50%;background:#00C2C7;
  box-shadow:0 0 12px #00C2C7;top:-6px;left:calc(50% - 5px)}
.rl-orbit::after{top:auto;bottom:-6px;background:#6C63FF;box-shadow:0 0 12px #6C63FF}
.rl-mark{position:relative;width:96px;height:96px;border-radius:26px;background:${BRAND.grad};display:flex;align-items:center;justify-content:center;
  box-shadow:0 0 40px rgba(108,99,255,.55),0 0 80px rgba(0,194,199,.25);animation:rl-breathe 2.4s ease-in-out infinite;overflow:hidden}
.rl-mark svg{width:50px;height:50px;filter:drop-shadow(0 2px 6px rgba(0,0,0,.25))}
.rl-mark::after{content:"";position:absolute;left:0;right:0;height:30%;top:-30%;
  background:linear-gradient(180deg,transparent,rgba(255,255,255,.45),transparent);animation:rl-scan 2.4s ease-in-out infinite}
.rl-word{font-family:${BRAND.fontHead};font-size:34px;font-weight:800;letter-spacing:-.4px;color:#fff}
.rl-word span{background:${BRAND.grad};-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}
.rl-lines{position:relative;height:30px;width:min(520px,90vw);text-align:center}
.rl-line{position:absolute;inset:0;font-size:21px;font-weight:600;color:#C9D2EE;opacity:0;animation:rl-cycle ${LINES.length * 2.5}s infinite}
.rl-bar{width:min(360px,80vw);height:6px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden}
.rl-bar i{display:block;width:40%;height:100%;border-radius:99px;background:${BRAND.grad};animation:rl-slide 1.6s ease-in-out infinite}
@keyframes rl-ripple{0%{transform:scale(.55);opacity:.9}100%{transform:scale(1.15);opacity:0}}
@keyframes rl-spin{to{transform:rotate(360deg)}}
@keyframes rl-breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}
@keyframes rl-scan{0%{top:-30%}60%,100%{top:110%}}
@keyframes rl-slide{0%{transform:translateX(-110%)}100%{transform:translateX(260%)}}
@keyframes rl-cycle{0%{opacity:0;transform:translateY(8px)}4%,21%{opacity:1;transform:none}25%,100%{opacity:0;transform:translateY(-8px)}}
@media (prefers-reduced-motion: reduce){
  .rl-ring,.rl-orbit,.rl-mark,.rl-mark::after,.rl-bar i{animation-duration:6s}
  .rl-orbit{animation:none}
}
`;

export default function SessionLoading({ message }: { message?: string }) {
  return (
    <div className="rl-root" role="status" aria-live="polite" aria-label={message ?? LINES[0]}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="rl-stage" aria-hidden="true">
        <div className="rl-ring" /><div className="rl-ring r2" /><div className="rl-ring r3" />
        <div className="rl-orbit" />
        <div className="rl-mark">
          <svg viewBox="0 0 24 24" fill="white"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
        </div>
      </div>
      <div className="rl-word">Reha<span>bly</span></div>
      <div className="rl-lines">
        {(message ? [message] : LINES).map((l, i) => (
          <div key={i} className="rl-line" style={message ? { opacity: 1, animation: "none" } : { animationDelay: `${i * 2.5 - 0.45}s` }}>{l}</div>
        ))}
      </div>
      <div className="rl-bar" aria-hidden="true"><i /></div>
    </div>
  );
}
