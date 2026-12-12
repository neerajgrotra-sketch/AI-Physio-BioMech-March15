// ============================================================
// lib/pose/multiPoseDetector.ts
// ============================================================
// The person lock (v0.61.0, docs/LEENA.md S5, the owner's decision 3): MediaPipe's Pose Landmarker, which finds up to
// `NUM_POSES` people in a frame, so the patient can be told apart from a caregiver or someone walking past
// (lib/people/personLock.ts chooses). It is the same BlazePose body model as the single-person detector it replaces
// (lib/pose/createPoseDetector.ts), and its results are turned into the same shape (`Pose`: keypoints in pixels with
// a score, keypoints3D in metres), so nothing downstream changes. If it can't be loaded, the old detector is used.
// ============================================================

import type { Pose } from "@tensorflow-models/pose-detection";

export const TASKS_VERSION = "1.2.3"; // keep equal to package.json's @mediapipe/tasks-vision
export const WASM_PATH = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VERSION}/wasm`;
export const MODEL_PATH =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
export const NUM_POSES = 3; // the patient and two others (v0.79.0: was 2; a third person could push the patient out)

/** What the inference loop calls: every person seen in the frame, best first. */
export type PoseSource = {
  kind: "multi" | "single";
  estimatePoses(video: HTMLVideoElement): Promise<Pose[]>;
};

type Lm = { x: number; y: number; z: number; visibility?: number };

/**
 * One person from the Landmarker in the old detector's shape. `score` is the landmark's visibility, as the old
 * detector's was; if a build reports no visibility at all for a person (every value missing or 0), the scores are
 * taken as 0.9 rather than throwing the whole person away.
 */
export function toPose(lm: Lm[], world: Lm[] | undefined, width: number, height: number): Pose {
  const noVis = lm.every((p) => !(typeof p.visibility === "number" && p.visibility > 0));
  const score = (p: Lm) => (noVis ? 0.9 : typeof p.visibility === "number" ? p.visibility : 0);
  const keypoints = lm.map((p) => ({ x: p.x * width, y: p.y * height, z: p.z, score: score(p) }));
  const pose: Pose & { keypoints3D?: unknown } = {
    keypoints,
    score: keypoints.reduce((s, k) => s + (k.score ?? 0), 0) / Math.max(1, keypoints.length),
  };
  if (world?.length) pose.keypoints3D = world.map((p, i) => ({ x: p.x, y: p.y, z: p.z, score: score(lm[i] ?? p) }));
  return pose;
}

/**
 * GPU flicker watch: on some graphics (seen in headless Chromium's software GPU) the GPU delegate drops the person on
 * every other frame. Over the first `FLICKER_FRAMES` frames, a frame with nobody between two with someone is a
 * flicker; more than `FLICKER_SHARE` of them and the source switches to the CPU.
 */
export const FLICKER_FRAMES = 90;
export const FLICKER_SHARE = 0.15;
export class FlickerWatch {
  private seen: boolean[] = [];
  private decided = false;
  /** Feed whether anyone was found; true once (when the GPU should be dropped). */
  push(found: boolean): boolean {
    if (this.decided) return false;
    this.seen.push(found);
    if (this.seen.length < FLICKER_FRAMES) return false;
    this.decided = true;
    let flicker = 0;
    for (let i = 1; i < this.seen.length - 1; i++) if (!this.seen[i] && this.seen[i - 1] && this.seen[i + 1]) flicker++;
    return flicker / this.seen.length > FLICKER_SHARE;
  }
}

let landmarkerPromise: Promise<PoseSource> | null = null;

/** The multi-person source, or a rejected promise if MediaPipe can't load (the caller falls back). */
export function createMultiPoseDetector(wasmPath = WASM_PATH, modelPath = MODEL_PATH, onNote?: (note: string) => void): Promise<PoseSource> {
  landmarkerPromise ??= (async () => {
    const vision = await import("@mediapipe/tasks-vision");
    const fileset = await vision.FilesetResolver.forVisionTasks(wasmPath);
    const make = (delegate: "GPU" | "CPU") => vision.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelPath, delegate },
      runningMode: "VIDEO",
      numPoses: NUM_POSES,
    });
    let landmarker: Awaited<ReturnType<typeof make>>, onGpu = true;
    try { landmarker = await make("GPU"); } catch { landmarker = await make("CPU"); onGpu = false; onNote?.("pose tracking on the CPU (no GPU)"); }
    let lastTs = 0;
    const flicker = new FlickerWatch();
    let switching = false;
    return {
      kind: "multi" as const,
      async estimatePoses(video: HTMLVideoElement) {
        const ts = Math.max(lastTs + 1, Math.round(performance.now()));
        lastTs = ts;
        const r = landmarker.detectForVideo(video, ts);
        if (onGpu && flicker.push((r.landmarks?.length ?? 0) > 0) && !switching) {
          switching = true;
          make("CPU").then((cpu) => { const old = landmarker; landmarker = cpu; onGpu = false; old.close(); onNote?.("pose tracking moved to the CPU (the GPU kept dropping the person)"); })
            .catch(() => { switching = false; });
        }
        const w = video.videoWidth || 1, h = video.videoHeight || 1;
        return (r.landmarks ?? []).map((lm, i) => toPose(lm as Lm[], r.worldLandmarks?.[i] as Lm[] | undefined, w, h));
      },
    };
  })();
  landmarkerPromise.catch(() => { landmarkerPromise = null; });
  return landmarkerPromise;
}
