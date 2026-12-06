import * as poseDetection from "@tensorflow-models/pose-detection";
import "@tensorflow/tfjs-backend-webgl";
import { createMultiPoseDetector, type PoseSource } from "@/lib/pose/multiPoseDetector";

let detectorPromise: Promise<poseDetection.PoseDetector> | null = null;

export async function createPoseDetector(): Promise<poseDetection.PoseDetector> {
  if (!detectorPromise) {
    detectorPromise = poseDetection.createDetector(
      poseDetection.SupportedModels.BlazePose,
      {
        runtime: "mediapipe",
        modelType: "full",
        solutionPath: "https://cdn.jsdelivr.net/npm/@mediapipe/pose"
      }
    );
  }

  return detectorPromise;
}

/**
 * v0.59.0 (the person lock): where the inference loop gets its poses. `multi` tries MediaPipe's Pose Landmarker,
 * which sees several people (lib/pose/multiPoseDetector.ts); if it can't load, or `multi` is off (Coach Lab), the
 * single-person detector above. Either way the loop gets a list of poses.
 */
export async function createPoseSource(multi: boolean, onFallback?: (why: string) => void, onNote?: (note: string) => void): Promise<PoseSource> {
  if (multi) {
    try { return await createMultiPoseDetector(undefined, undefined, onNote); }
    catch (e) { onFallback?.(e instanceof Error ? e.message.slice(0, 160) : String(e).slice(0, 160)); }
  }
  const single = await createPoseDetector();
  return { kind: "single", estimatePoses: (video) => single.estimatePoses(video) };
}
