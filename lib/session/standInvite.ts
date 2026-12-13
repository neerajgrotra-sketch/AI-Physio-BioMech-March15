// ============================================================
// lib/session/standInvite.ts
// ============================================================
// Asking the patient to stand for the arm exercises (v0.22.0, the owner's
// decisions): once a session, when the physio set "standing" (firm) or
// "standing when able" (soft). The patient's comfort and safety come first:
// standing up is praised and the session moves on; choosing to sit (the
// raised hand (v0.35.0; the "I'll sit" button before), or simply staying seated
// for a while) is accepted kindly. After that nothing is enforced: standing
// up mid-exercise is acknowledged; sitting down after choosing to stand makes the choice seated
// (v0.53.6), said once.
// Pure. Tested by standInvite.test.ts.
// ============================================================

export type StandMode = "firm" | "soft";
export type Posture = "seated" | "standing";

export const STAND_STEADY_MS = 1500;   // standing this long counts as standing up
export const SWITCH_STEADY_MS = 3000;  // a change of posture after the choice
// Still seated this long after the ask: they chose to sit. v0.25.2 (run A-72FF7C2C): 20 s ran out while the patient
// was still moving back into place, so it felt like the button had fired by itself.
export const SIT_ACCEPT_MS: Record<StandMode, number> = { soft: 35000, firm: 45000 };
/** v0.25.2: the ask waits until the camera has settled (it was garbled while tracking started) and knows the posture. */
export const ASK_AFTER_MS = 2500;
export const ACK_GAP_MS = 45000;       // "you're standing now" at most this often
export const HIP_SHIFT = 0.45;         // hips rising / dropping this many torso lengths = standing up / sitting down

/** One frame's reading: the legs' posture (often unknown when the knees are out of the picture), the hips' height. */
export type PostureFrame = {
  legs: "seated" | "standing" | "unknown";
  hipY: number | null;    // 0 top .. 1 bottom of the frame
  torso: number | null;   // torso length, frame heights
};

/**
 * A steady seated / standing. From the legs when they are seen; otherwise from
 * the hips moving up or down by HIP_SHIFT torso lengths from where they were
 * in the last steady posture (leaning toward the camera doesn't lift the hips).
 */
export class PostureWatch {
  private value: Posture | null = null;
  private refHip: number | null = null;
  private otherSince: number | null = null;
  private firstSeen: number | null = null;
  /** `legsOnly` (v0.42.3): a posture only from the legs, never assumed from the hips (Leena's first look: the owner's
   *  run A-36EC4E55, framed to the hips, was taken for seated without a leg in view). */
  /** `assume` (v0.93.1, run A-635414C9): with no leg reading, take the hips seen for a second as seated. The stand
   *  question no longer does (it took a patient who had already stood up, legs below the picture, for seated, and the
   *  hips never rose after that); once the posture is known, from the legs or Leena's look (`set`), the hips moving up
   *  or down still change it. */
  constructor(private steadyMs: number, private legsOnly = false, private assume = !legsOnly) {}

  get(): Posture | null { return this.value; }
  /** v0.93.1: a posture known from elsewhere (Leena's look at a still picture), from these hips. */
  set(p: Posture, f?: PostureFrame) {
    this.value = p;
    this.refHip = f?.hipY ?? this.lastHip ?? this.refHip;
    this.otherSince = null;
  }
  private lastHip: number | null = null;
  setSteady(ms: number) { this.steadyMs = ms; }

  private raw(f: PostureFrame): Posture | null {
    if (f.legs !== "unknown") return f.legs;
    if (this.legsOnly) return this.value;
    if (this.value === null || f.hipY === null || this.refHip === null || !f.torso || f.torso < 1e-3) return this.value;
    const up = (this.refHip - f.hipY) / f.torso;
    if (this.value === "seated" && up > HIP_SHIFT) return "standing";
    if (this.value === "standing" && up < -HIP_SHIFT) return "seated";
    return this.value;
  }

  /** Feed a frame; returns the posture it just switched to, if any. */
  update(nowMs: number, f: PostureFrame): Posture | null {
    if (f.hipY !== null) this.lastHip = f.hipY;
    if (this.value === null) {
      // Start from the legs, or assume seated once the hips have been seen for a second with no leg reading.
      if (f.legs !== "unknown") { this.value = f.legs; this.refHip = f.hipY; return null; }
      if (f.hipY === null || this.legsOnly || !this.assume) return null;
      this.firstSeen ??= nowMs;
      if (nowMs - this.firstSeen >= 1000) { this.value = "seated"; this.refHip = f.hipY; }
      return null;
    }
    const r = this.raw(f);
    if (r === this.value) {
      this.otherSince = null;
      if (f.hipY !== null) this.refHip = this.refHip === null ? f.hipY : this.refHip * 0.95 + f.hipY * 0.05;
      return null;
    }
    this.otherSince ??= nowMs;
    if (nowMs - this.otherSince >= this.steadyMs) {
      this.value = r;
      this.refHip = f.hipY ?? this.refHip;
      this.otherSince = null;
      return r;
    }
    return null;
  }
}

/** v0.53.5: the knees this far below the hips (vertically, in torso lengths) is a standing thigh. */
export const STANDING_KNEE_DROP = 0.6;
/** Knees below this (picture heights) are guesses past the edge, not seen. */
export const KNEE_IN_FRAME = 0.985;

type Lm = { x: number; y: number; score?: number } | undefined;

/**
 * Standing, read from knees just inside the bottom of the picture (v0.53.5, run A-D6252B9C: standing 1.5 m from a
 * laptop, the hips at 0.73 of the picture and the knees at 0.94-0.98, the features' thigh drop read 0.57-0.62 (between
 * seated and standing, "unknown"), so Leena kept asking him to stand up). Measured straight down against the
 * shoulders-to-hips height, a standing thigh hangs 0.64-0.69 torsos below the hips; a seated one comes forward (knees
 * level with the hips or above, under 0.45). Knees guessed past the edge don't count: BlazePose places them there for
 * seated people too (hips at 0.85-0.9, knees "at 1.1" with a high score in three seated runs).
 */
export function standingFromKnees(frame: { landmarks: Record<string, Lm> } | null | undefined): boolean {
  if (!frame) return false;
  const L = frame.landmarks;
  const ok = (p: Lm, s: number) => !!p && (p.score ?? 1) >= s;
  const sh = [L.left_shoulder, L.right_shoulder], hp = [L.left_hip, L.right_hip], kn = [L.left_knee, L.right_knee];
  if (!sh.every((p) => ok(p, 0.5)) || !hp.every((p) => ok(p, 0.7)) || !kn.every((p) => ok(p, 0.7) && p!.y <= KNEE_IN_FRAME)) return false;
  const y = (ps: Lm[]) => (ps[0]!.y + ps[1]!.y) / 2;
  const shY = y(sh), hipY = y(hp), kneeY = y(kn);
  const torso = hipY - shY;
  if (torso < 0.08) return false;
  return (kneeY - hipY) / torso > STANDING_KNEE_DROP;
}

/** The legs' reading for the first look and the stand question: the features' posture, else standing from the knees. */
export function legsOf(posture: "seated" | "standing" | "unknown", frame: Parameters<typeof standingFromKnees>[0]): "seated" | "standing" | "unknown" {
  return posture === "unknown" && standingFromKnees(frame) ? "standing" : posture;
}

export type InviteLine = { text: string; key: string };
export type InviteStep = {
  /** Still waiting for the patient to stand or choose to sit: the exercise holds. */
  pending: boolean;
  /** Something to say now (praise or acceptance). The ask itself is `ask`. */
  say?: InviteLine;
  /** Why the step ended or what changed, for the log. */
  event?: string;
  /** v0.93.1: she can't tell from the legs whether they sit or stand: a look at one still picture is wanted. */
  wantLook?: boolean;
  /** v0.96.0: the posture changed after the set-up: place them again, in the new posture's outline. */
  replace?: boolean;
};

export function askLines(mode: StandMode, support: string | null, seenSitting = true): { ask: string; retry: string } {
  const pre = support ? `${support} ` : "";
  // v0.25.1 (the owner's words): say why (the profile) and what the camera sees, then both choices. "I can see you're
  // sitting" only when the camera has seen it (v0.25.2: it was said with the posture still unknown).
  const seen = seenSitting ? ", and I can see you're sitting" : "";
  // v0.32.0: Leena has just seen the patient (lib/session/firstLook.ts), so the ask starts by greeting what she sees.
  const there = "There you are. ";
  return mode === "firm"
    ? { ask: `${there}${pre}Your physio has set these exercises standing${seen}. If it's safe, please stand up. Or, to stay seated, just raise a hand.`,
        retry: "Stand up if it's safe, or raise a hand to stay seated." }
    : { ask: `${there}${pre}Your profile says you can do these exercises standing${seen}. If it's safe, please stand up. Or, to stay seated, just raise a hand.`,
        retry: "Stand up if you can, or raise a hand to stay seated." };
}

export const LINES = {
  stood: "Great job standing up!",
  sit: "That's fine, we'll do them seated. I'll grab a chair and sit with you.",
  alreadyStanding: "There you are, and you're already standing. Perfect.",
  stoodLater: "You're standing now. Great. Let me fit the outline to you.",
  /** v0.53.6: they chose to stand, then sat down: she goes along with it (the seated outline, she sits too). */
  satLater: "You've sat down. That's fine, we'll carry on seated. Let me fit the outline to you.",
  /** v0.93.1: her look at a still picture shows them standing (the legs are out of the picture). */
  seenStanding: "I can see you're standing. Perfect, we'll do them standing.",
  /** v0.53.4: asked to stand, they are too close for her to see how they sit or stand. */
  close: "I can't see you properly from here. Please step back from the camera, so I can see you from head to toe.",
};
/** Too close this long while asking: she asks them to step back. */
export const CLOSE_SAY_MS = 1500;
export const CLOSE_RETRY = "Please step back, so I can see you from head to toe.";
/** v0.63.1 (run A-C6F01AAD, resumed): once too close, she must see them properly this long before going back to the
 *  stand question. "Too close" flickered on and off for 45 s, and she said "step back" and "please stand up" in turn. */
export const CLOSE_CLEAR_MS = 2500;
/** v0.93.1 (run A-635414C9): a raised hand with the posture unknown waits this long for her look before it is taken as
 *  "stay seated" (the patient stood, legs below the picture, and the hand sat them down). */
export const HAND_LOOK_MS = 12000;

export class StandInvite {
  state: "waiting" | "asking" | "done" = "waiting";
  choice: Posture | null = null;
  // v0.93.1: never assumed from the hips (run A-635414C9): from the legs, or from Leena's look (`hint`).
  readonly watch = new PostureWatch(STAND_STEADY_MS, false, false);
  /** v0.93.1: a look has been asked for / answered; the hand raised while the posture was unknown; seen standing by the look. */
  private lookAsked = false;
  private lookAnswered = false;
  private handAt: number | null = null;
  private fromLook = false;
  private lastFrame: PostureFrame | null = null;
  private seenSince: number | null = null;
  private lastAck = -Infinity;
  private lastSitAck = -Infinity;
  private settledEarly = false;
  /** Time counted towards SIT_ACCEPT_MS: only while she can see them properly (in view, not too close). */
  private sitClock = 0;
  private lastT: number | null = null;
  private farSince: number | null = null;
  /** Too close to be seen properly right now, while asking (the panel says "step back"). */
  close = false;
  private closeSince: number | null = null;
  private loggedClose = false;
  ask: string;
  retry: string;

  constructor(readonly mode: StandMode, readonly support: string | null = null) {
    const l = askLines(mode, support);
    this.ask = l.ask;
    this.retry = l.retry;
  }

  /** v0.96.0: the set-up goal (lib/conductor/goals/setup.ts) has settled sitting or standing with the patient, from
   *  their body: the invite is done, and from here watches for a change of posture (re-placing them, below). */
  decide(choice: Posture, nowMs: number) {
    this.state = "done";
    this.choice = choice;
    this.close = false;
    if (this.watch.get() !== choice) this.watch.set(choice, this.lastFrame ?? undefined);
    this.watch.setSteady(SWITCH_STEADY_MS);
    if (choice === "standing") this.lastAck = nowMs;
  }

  /** v0.32.0: the first look has already watched the patient settle, so the ask needn't wait again. */
  settled() { this.settledEarly = true; }

  /** v0.93.1: what Leena's look at a still picture saw (null: no answer, or it couldn't tell). Only while the posture
   *  is still unknown from the legs; the legs, once seen, win. */
  hint(p: Posture | null) {
    this.lookAnswered = true;
    if (!p || this.state === "done" || this.watch.get() !== null) return;
    this.watch.set(p, this.lastFrame ?? undefined);
    this.fromLook = p === "standing";
  }
  /** Asks for a look once (the screen takes it from the step's `wantLook`). */
  private wantLook(): boolean {
    if (this.lookAsked) return false;
    this.lookAsked = true;
    return true;
  }

  /**
   * Every frame of an arm exercise. `ready`: the patient is placed well enough
   * to be asked (in view, the right way round). `tap`: the I'll sit button was
   * touched. Only the first `ready` frame starts the ask (once a session). `tooClose` (v0.53.4, run A-D68334D1: she
   * concluded "we'll do them seated" while the patient stood with the head out of the top of the picture): while
   * asking, the time to accept sitting stops, and she asks them to step back instead.
   */
  update(nowMs: number, f: PostureFrame, ready: boolean, tap = false, tooClose = false): InviteStep {
    const switched = this.watch.update(nowMs, f);
    const now = this.watch.get();
    this.lastFrame = f;

    if (this.state === "waiting") {
      if (!ready) { this.seenSince = null; return { pending: false }; }
      this.seenSince ??= nowMs;
      // Wait for the camera to settle and the posture to be known (or ASK_AFTER_MS more with no reading).
      if (!this.settledEarly && (nowMs - this.seenSince < ASK_AFTER_MS || (now === null && nowMs - this.seenSince < 2 * ASK_AFTER_MS))) return { pending: true };
      if (now === "standing") return this.finish("standing", nowMs, "already standing", LINES.alreadyStanding);
      const l = askLines(this.mode, this.support, now === "seated");
      this.ask = l.ask;
      this.retry = l.retry;
      this.state = "asking";
      this.sitClock = 0;
      this.lastT = nowMs;
      // v0.93.1: the legs don't say how they sit or stand: she looks at one still picture meanwhile.
      if (now === null && this.wantLook()) return { pending: true, event: "asked (posture unknown: Leena looks)", wantLook: true };
      return { pending: true, event: "asked" };
    }

    if (this.state === "asking") {
      if (now === "standing") {
        return this.fromLook
          ? this.finish("standing", nowMs, `seen standing (Leena's look)${this.handAt !== null ? ", the raised hand not taken as seated" : ""}`, LINES.seenStanding)
          : this.finish("standing", nowMs, "stood up");
      }
      // v0.93.1 (run A-635414C9): a raised hand means "stay seated" only when she has seen them seated. With the
      // posture unknown she waits for her look (up to HAND_LOOK_MS); standing, it is no answer at all (above).
      if (tap && this.handAt === null) {
        this.handAt = nowMs;
        if (now === null && !this.lookAnswered) {
          const want = this.wantLook();
          return { pending: true, event: "hand raised, posture unknown: waiting for Leena's look", wantLook: want || undefined };
        }
      }
      if (this.handAt !== null && (now === "seated" || this.lookAnswered || nowMs - this.handAt >= HAND_LOOK_MS)) {
        return this.finish("seated", nowMs, `chose to stay seated (hand raised${now === "seated" ? "" : this.lookAnswered ? ", the look couldn't tell" : ", no look in time"})`);
      }
      if (this.handAt !== null) return { pending: true };
      const dt = Math.min(500, Math.max(0, nowMs - (this.lastT ?? nowMs)));
      this.lastT = nowMs;
      if (ready && tooClose) {
        this.farSince = null;
        this.closeSince ??= nowMs;
        this.close = this.close || nowMs - this.closeSince >= CLOSE_SAY_MS;
        // The words are the placement ladder's (issue "stand_close", LINES.close then its retry), one voice for placement.
        if (this.close && !this.loggedClose) { this.loggedClose = true; return { pending: true, event: "too close to see the posture" }; }
        return { pending: true };
      }
      this.closeSince = null;
      // v0.63.1: still "step back" until they have been seen properly CLOSE_CLEAR_MS (no flip-flopping).
      if (this.close) {
        this.farSince ??= nowMs;
        if (ready && nowMs - this.farSince < CLOSE_CLEAR_MS) return { pending: true };
      }
      this.farSince = null;
      this.close = false;
      this.loggedClose = false;
      if (ready) this.sitClock += dt;
      if (this.sitClock >= SIT_ACCEPT_MS[this.mode]) return this.finish("seated", nowMs, "stayed seated");
      return { pending: true };
    }

    // Done: nothing is enforced. v0.96.0 (run A-F7435B4F: standing up kept the seated placement, the head out of the
    // picture): standing up after choosing to sit is a new choice too, and the patient is placed again in the standing
    // outline (`replace`), as sitting down already was.
    if (switched === "standing") {
      const was = this.choice;
      this.choice = "standing";
      if (nowMs - this.lastAck >= ACK_GAP_MS) {
        this.lastAck = nowMs;
        return { pending: false, say: { text: LINES.stoodLater, key: "stood_later" }, event: "stood up mid-session", replace: was !== "standing" };
      }
      return { pending: false, event: "stood up mid-session (praised recently)", replace: was !== "standing" };
    }
    // v0.53.6 (run A-E3B09505: the patient stood, then sat down; Leena kept asking for their feet in the standing
    // outline): sitting down after choosing to stand is a new choice. She says so once and carries on seated (the
    // seated outline, upper body enough, she sits too). Standing up later is praised but changes nothing (the whole
    // body would then be needed, and placement would stop the exercise to find the feet).
    if (switched === "seated") {
      if (this.choice === "standing") {
        this.choice = "seated";
        if (nowMs - this.lastSitAck >= ACK_GAP_MS) {
          this.lastSitAck = nowMs;
          return { pending: false, say: { text: LINES.satLater, key: "sat_later" }, event: "sat down: carrying on seated", replace: true };
        }
        return { pending: false, event: "sat down: carrying on seated (said recently)", replace: true };
      }
      return { pending: false, event: "sat down mid-session" };
    }
    return { pending: false };
  }

  private finish(choice: Posture, nowMs: number, why: string, line?: string): InviteStep {
    this.state = "done";
    this.choice = choice;
    this.close = false;
    this.watch.setSteady(SWITCH_STEADY_MS);
    if (choice === "standing") this.lastAck = nowMs;
    return { pending: false, say: line ? { text: line, key: "already_standing" } : choice === "standing" ? { text: LINES.stood, key: "stood" } : { text: LINES.sit, key: "sit_ok" }, event: why };
  }
}
