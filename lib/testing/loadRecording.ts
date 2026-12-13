// Reads a pulled recording file (gzip JSON) in Node, for the tests. Kept apart from openingReplay.ts so that stays
// browser-safe.
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import type { Recording } from "./recording";

export function loadRecording(path: string): Recording {
  return JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
}
