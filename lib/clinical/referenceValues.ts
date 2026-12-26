// ============================================================
// lib/clinical/referenceValues.ts
// ============================================================
// Published reference values (norms) for the movements Rehably measures, by age and sex, each with where it came from
// and how it was measured (v0.42.0, the owner's request: "refer to studies like these and set up baseline data for key
// exercises"). The physio's result screen places a patient's comfortable range against people of their age and sex.
//
// Every number here is copied from an openly licensed paper (sources below, docs/clinical/reference-values.md). They
// were measured with an inclinometer, standing; Rehably measures with a webcam, often seated, and reads lower near
// overhead. So every comparison is APPROXIMATE until the camera is checked against an inclinometer (BACKLOG.md).
// Patients never see these comparisons.
// Pure. Tested by referenceValues.test.ts.
// ============================================================

import { ruleFor } from "@/lib/exercises/rulebook";

export type Sex = "female" | "male";
export type Side = "left" | "right";

export type Source = {
  id: string;
  citation: string;
  doi: string;
  url: string;
  licence: string;
  method: string;
  posture: string;
  population: string;
  limitations: string;
};

export const SOURCES = {
  gill2020: {
    id: "gill2020",
    citation: "Gill TK, Shanahan EM, Tucker GR, Buchbinder R, Hill CL. Shoulder range of movement in the general population: age and gender stratified normative data using a community-based cohort. BMC Musculoskelet Disord. 2020;21:676.",
    doi: "10.1186/s12891-020-03665-9",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC7549223/",
    licence: "CC BY 4.0",
    method: "Active range, one measurement per movement, digital inclinometer on the upper arm.",
    posture: "Standing",
    population: "2,404 adults aged 20-91 (51.5% men), North West Adelaide Health Study, Australia, 2004-06; people with shoulder pain or stiffness, or rheumatoid arthritis, left out.",
    limitations: "One measurement each; the staff's reliability was not tested; one city.",
  },
  cs5china2021: {
    id: "cs5china2021",
    citation: "Gao SY, Xia Y, Wu QJ, Chang Q, Zhao YH. Reference values for five-repetition chair stand test among middle-aged and elderly community-dwelling Chinese adults. Front Med (Lausanne). 2021;8:659107.",
    doi: "10.3389/fmed.2021.659107",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8096929/",
    licence: "CC BY",
    method: "Time to stand up five times from a chair, arms folded, as fast as possible.",
    posture: "Seated to standing",
    population: "12,605 community-dwelling adults aged 40 and over (5,964 men, 6,641 women), China Health and Retirement Longitudinal Study, 2011-12.",
    limitations: "One country; the test is timed, which Rehably's sit to stand is not yet (BACKLOG.md).",
  },
} satisfies Record<string, Source>;

/** One age band's value: mean (SD) and median with its interquartile range. */
export type Norm = { mean: number; sd: number; median: number; q1: number; q3: number };
type Row = [from: number, left: Norm, right: Norm];
const n = (mean: number, sd: number, median: number, q1: number, q3: number): Norm => ({ mean, sd, median, q1, q3 });

/** The age bands of the shoulder tables: 20-24 … 80-84, then 85 and over. */
export const SHOULDER_BANDS = [20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85];

// Gill 2020, Table 1: flexion, degrees, from the arm at the side (0) to overhead (180).
const FLEXION: Record<Sex, Row[]> = {
  male: [
    [20, n(168.6, 13.1, 174, 160, 178), n(170.8, 18.2, 179, 170, 180)],
    [25, n(165.0, 10.1, 162, 158, 175), n(165.2, 9.8, 164, 160, 174)],
    [30, n(166.2, 12.9, 170, 160, 176), n(167.9, 11.5, 170, 160, 177)],
    [35, n(162.3, 21.7, 166, 160, 176), n(162.8, 24.3, 168, 160, 176)],
    [40, n(160.9, 14.2, 160, 152, 170), n(165.5, 13.1, 166, 156, 174)],
    [45, n(162.9, 12.4, 162, 155, 174), n(164.9, 13.1, 168, 160, 176)],
    [50, n(163.6, 16.7, 167.1, 154, 178), n(165.0, 18.6, 170, 160, 176)],
    [55, n(157.3, 15.1, 160, 149, 170), n(159.4, 15.6, 160, 150, 171)],
    [60, n(155.9, 15.2, 159.5, 144, 169), n(157.4, 16.5, 160, 150, 170)],
    [65, n(149.9, 20.1, 151.8, 140, 162), n(152.3, 20.1, 156.1, 144, 162)],
    [70, n(143.3, 27.2, 150, 130, 160), n(146.8, 19.3, 147.5, 130, 161)],
    [75, n(143.0, 18.7, 142, 133, 158), n(143.4, 26.1, 145.1, 130, 160)],
    [80, n(137.1, 24.1, 140, 123, 151), n(140.2, 22.0, 142.4, 125, 156)],
    [85, n(129.6, 23.2, 136.1, 112, 150), n(127.8, 24.4, 123.7, 111, 151)],
  ],
  female: [
    [20, n(166.4, 10.1, 169, 160, 174), n(164.7, 11.1, 165.8, 160, 174)],
    [25, n(164.8, 12.8, 166, 152, 180), n(166.0, 13.1, 170, 155, 180)],
    [30, n(162.9, 12.2, 162, 156, 172), n(164.4, 13.1, 166.3, 156, 173)],
    [35, n(165.2, 13.3, 168, 158, 180), n(166.2, 12.5, 168, 158, 180)],
    [40, n(160.2, 13.7, 160, 150, 170), n(163.7, 14.0, 164, 156, 176)],
    [45, n(158.0, 13.3, 160, 150, 166), n(159.9, 14.0, 160, 150, 170)],
    [50, n(158.0, 14.5, 160, 150, 168), n(160.1, 14.5, 160, 150, 170)],
    [55, n(154.7, 15.5, 154, 144, 168), n(157.1, 14.6, 160, 149, 170)],
    [60, n(146.0, 26.1, 150, 134, 160), n(146.5, 27.1, 150, 140, 163)],
    [65, n(151.6, 18.0, 153.9, 143, 160), n(152.1, 15.7, 152, 144, 162)],
    [70, n(145.9, 17.9, 150, 136, 160), n(144.8, 29.7, 150.8, 131, 162)],
    [75, n(138.1, 21.0, 141.8, 130, 153), n(141.9, 21.5, 145, 136, 152)],
    [80, n(132.1, 25.2, 132, 119, 149), n(133.7, 24.3, 140, 120, 150)],
    [85, n(129.9, 30.9, 138, 100, 154), n(124.1, 39.6, 130, 80, 160)],
  ],
};

// Gill 2020, Table 2: abduction, degrees, same scale.
const ABDUCTION: Record<Sex, Row[]> = {
  male: [
    [20, n(158.8, 21.7, 162.3, 154, 172), n(158.4, 25.0, 164, 160, 172)],
    [25, n(153.4, 14.0, 153.4, 142, 164), n(154.1, 13.6, 160, 143, 164)],
    [30, n(156.1, 14.2, 160, 150, 164), n(157.0, 15.7, 160, 152, 166)],
    [35, n(153.4, 20.7, 158, 148, 165), n(155.1, 21.3, 160, 150, 166)],
    [40, n(151.6, 16.2, 154, 144, 160), n(154.9, 14.3, 158, 146, 166)],
    [45, n(152.4, 14.1, 154, 148, 161), n(154.5, 14.0, 156, 148, 164)],
    [50, n(154.6, 16.2, 160, 150, 164), n(158.1, 15.9, 160, 154, 166)],
    [55, n(146.5, 19.2, 150, 138, 160), n(148.6, 18.8, 150, 140, 160)],
    [60, n(145.0, 18.9, 148, 140, 154), n(145.9, 18.1, 148, 139, 159)],
    [65, n(135.7, 28.4, 140, 130, 154), n(137.5, 28.9, 142, 130, 153)],
    [70, n(134.8, 27.4, 141.6, 130, 152), n(137.2, 21.7, 141.3, 127, 153)],
    [75, n(134.2, 17.3, 138, 123, 147), n(136.4, 18.1, 140, 128, 150)],
    [80, n(125.0, 27.1, 129, 118, 144), n(130.5, 22.8, 132, 120, 150)],
    [85, n(119.7, 22.2, 121.7, 100, 139), n(118.9, 23.4, 111.9, 100, 144)],
  ],
  female: [
    [20, n(156.0, 13.8, 158, 140, 168), n(156.4, 12.1, 160, 150, 166)],
    [25, n(155.2, 13.3, 150, 146, 164), n(157.3, 15.3, 158.4, 150, 169)],
    [30, n(155.9, 12.9, 158, 150, 160), n(156.0, 12.7, 156, 150, 165)],
    [35, n(156.4, 13.0, 158, 150, 166), n(158.8, 12.3, 160, 150, 168)],
    [40, n(152.5, 15.1, 154, 142, 163), n(154.9, 15.4, 158, 148, 164)],
    [45, n(148.5, 14.5, 150, 140, 160), n(151.1, 14.9, 152, 140, 160)],
    [50, n(149.3, 15.0, 150, 142, 158), n(151.4, 16.9, 154, 141, 161)],
    [55, n(146.2, 14.7, 148, 138, 157), n(149.6, 13.7, 150, 140, 160)],
    [60, n(138.2, 23.5, 142, 130, 154), n(138.8, 26.5, 142, 130, 155)],
    [65, n(140.5, 19.3, 142, 132, 151), n(142.6, 17.7, 144, 135, 155)],
    [70, n(131.8, 22.9, 138, 120, 150), n(132.7, 30.9, 141.8, 120, 152)],
    [75, n(127.8, 23.5, 130, 120, 142), n(133.3, 26.2, 140, 128, 150)],
    [80, n(115.0, 28.7, 121.2, 90, 135), n(120.9, 26.5, 124.5, 100, 140)],
    [85, n(118.9, 28.8, 112, 100, 152), n(119.5, 35.3, 120, 105, 158)],
  ],
};

export type ShoulderMovement = "flexion" | "abduction";

/** The movement a template measures, if there are norms for it. */
export function movementOf(slug: string | null | undefined): ShoulderMovement | null {
  // Streamlining step 2e: from the movement's file (`measure.norms`).
  return ruleFor(slug)?.measure.norms ?? null;
}

/** The side a template works: right, left, or both (null). */
export function sideOf(slug: string): Side | null {
  return /_right$/.test(slug) ? "right" : /_left$/.test(slug) ? "left" : null;
}

/** Age in whole years on a date. */
export function ageOn(dob: string, on: Date = new Date()): number | null {
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  let age = on.getFullYear() - d.getFullYear();
  const m = on.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && on.getDate() < d.getDate())) age--;
  return age >= 0 && age < 130 ? age : null;
}

/** "70-74", or "85+". */
export function bandLabel(from: number, last: number, step = 5): string {
  return from >= last ? `${from}+` : `${from}-${from + step - 1}`;
}

export type ShoulderNorm = Norm & { band: string; sex: Sex; side: Side | "both"; movement: ShoulderMovement; source: Source };

/**
 * The norm for a movement, side, sex and age, or null under 20 (the table starts at 20). For both arms the two sides
 * are averaged (the tables differ by 1-5° between sides).
 */
export function shoulderNorm(movement: ShoulderMovement, side: Side | null, sex: Sex, age: number): ShoulderNorm | null {
  if (!(age >= 20)) return null;
  const rows = (movement === "flexion" ? FLEXION : ABDUCTION)[sex];
  const row = [...rows].reverse().find((r) => age >= r[0])!;
  const pick = side === "left" ? row[1] : side === "right" ? row[2] : avg(row[1], row[2]);
  return { ...pick, band: bandLabel(row[0], 85), sex, side: side ?? "both", movement, source: SOURCES.gill2020 };
}

function avg(a: Norm, b: Norm): Norm {
  const m = (x: number, y: number) => Math.round(((x + y) / 2) * 10) / 10;
  return { mean: m(a.mean, b.mean), sd: m(a.sd, b.sd), median: m(a.median, b.median), q1: m(a.q1, b.q1), q3: m(a.q3, b.q3) };
}

export type Quarter = "lower quarter" | "below the middle" | "above the middle" | "upper quarter";

/** Where a value falls among the norm's quartiles (bigger is better for range). */
export function quarterOf(value: number, norm: Pick<Norm, "q1" | "median" | "q3">): Quarter {
  if (value < norm.q1) return "lower quarter";
  if (value < norm.median) return "below the middle";
  if (value <= norm.q3) return "above the middle";
  return "upper quarter";
}

/** The comparison line for the physio: "lower quarter for women 70-74 (typical 150°, middle half 136-160°)". */
export function shoulderLine(value: number, norm: ShoulderNorm): string {
  const who = `${norm.sex === "female" ? "women" : "men"} ${norm.band}`;
  return `${quarterOf(value, norm)} for ${who} (typical ${Math.round(norm.median)}°, middle half ${Math.round(norm.q1)}-${Math.round(norm.q3)}°)`;
}

// ---- Five-repetition chair stand (CS-5), seconds: lower is better ----

export type Cs5Row = { from: number; n: number; mean: number; sd: number; p5: number; p25: number; p50: number; p75: number; p95: number };
const c = (from: number, count: number, mean: number, sd: number, p5: number, p25: number, p50: number, p75: number, p95: number): Cs5Row =>
  ({ from, n: count, mean, sd, p5, p25, p50, p75, p95 });

// CS-5 China 2021, Table 1.
export const CS5: Record<Sex, Cs5Row[]> = {
  male: [
    c(40, 37, 8.76, 3.40, 5.12, 7.19, 7.93, 9.19, 18.94),
    c(45, 1070, 8.91, 2.77, 5.25, 6.97, 8.40, 10.30, 14.25),
    c(50, 911, 9.36, 2.79, 5.57, 7.21, 8.94, 11.12, 14.58),
    c(55, 1228, 9.86, 3.14, 5.62, 7.66, 9.34, 11.64, 15.66),
    c(60, 1092, 10.23, 3.13, 6.12, 8.04, 9.73, 11.73, 16.44),
    c(65, 725, 10.61, 3.19, 6.25, 8.35, 10.07, 12.34, 16.78),
    c(70, 504, 11.75, 3.58, 7.03, 9.17, 11.00, 13.83, 18.51),
    c(75, 281, 12.52, 4.05, 6.84, 9.62, 11.75, 14.93, 19.94),
    c(80, 116, 14.06, 4.08, 7.68, 11.19, 13.54, 16.59, 22.66),
  ],
  female: [
    c(40, 241, 9.43, 2.95, 5.62, 7.51, 8.94, 11.06, 14.91),
    c(45, 1473, 9.84, 2.88, 5.90, 7.75, 9.38, 11.44, 15.29),
    c(50, 1031, 10.46, 3.17, 6.06, 8.15, 10.03, 12.30, 16.35),
    c(55, 1391, 10.91, 3.33, 6.28, 8.53, 10.35, 12.72, 17.12),
    c(60, 1053, 11.36, 3.44, 6.67, 8.88, 10.78, 13.22, 18.28),
    c(65, 674, 12.11, 3.67, 6.97, 9.50, 11.66, 14.13, 19.31),
    c(70, 390, 12.82, 4.04, 7.44, 9.78, 12.23, 15.31, 20.54),
    c(75, 259, 13.46, 3.96, 7.62, 10.50, 13.00, 15.97, 20.93),
    c(80, 129, 14.89, 4.60, 7.07, 11.38, 14.60, 18.22, 22.75),
  ],
};

/** The CS-5 row for a sex and age, or null under 40. */
export function cs5Norm(sex: Sex, age: number): (Cs5Row & { band: string; source: Source }) | null {
  if (!(age >= 40)) return null;
  const row = [...CS5[sex]].reverse().find((r) => age >= r.from)!;
  return { ...row, band: bandLabel(row.from, 80), source: SOURCES.cs5china2021 };
}

/**
 * The share of people of that age and sex who were FASTER than `seconds` (0-100), read off the published percentiles
 * by straight lines between them (5 and 95 at the ends, so a value outside them reads under 5 or over 95).
 */
export function cs5Percentile(seconds: number, row: Cs5Row): number {
  const pts: [number, number][] = [[row.p5, 5], [row.p25, 25], [row.p50, 50], [row.p75, 75], [row.p95, 95]];
  if (seconds <= pts[0][0]) return Math.max(0, Math.round(5 * (seconds / pts[0][0])));
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    if (seconds <= x1) return Math.round(y0 + ((seconds - x0) / (x1 - x0)) * (y1 - y0));
  }
  return 96;
}
