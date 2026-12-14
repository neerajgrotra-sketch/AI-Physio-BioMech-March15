// ============================================================
// lib/voice/pickVoice.ts
// ============================================================
// v0.109.0 (the owner: "Leena is a girl and we are using a man's voice … use the system voice for now"): the browser's
// own voice took the first English voice whose name matched a short list, which on the owner's computer was a man's.
// Browsers don't say a voice's gender, so it is read from the name: the voices macOS, Windows, Edge, Chrome and
// Android ship, by name. The coach's gender first, the better kinds (Natural / Neural / Premium / Enhanced) before
// the plain ones, then any English voice not known to be the other gender, then any English voice. Pure; tested.
// ============================================================

export type VoiceLike = { name: string; lang: string; localService?: boolean };
export type Gender = "female" | "male";

const FEMALE = /\b(female|woman|samantha|karen|moira|tessa|victoria|fiona|serena|allison|ava|susan|zira|hazel|aria|jenny|emma|michelle|ana|libby|sonia|natasha|clara|catherine|kate|kathy|veena|isha|nicky|shelley|sandy|flo|grandma|zoe|joanna|salli|kimberly|ivy|kendra|amy|olivia|ruth|heera|neerja|ellie|maisie|molly|sara|elizabeth|nancy|jane|leah|emily|aditi|raveena|google us english|google uk english female)\b/i;
const MALE = /\b(male|man|daniel|alex|fred|tom|aaron|arthur|rishi|oliver|gordon|lee|george|david|mark|guy|ryan|christopher|eric|roger|steffan|andrew|brian|william|liam|thomas|james|mitchell|connor|prabhat|ravi|reed|eddy|rocko|ralph|grandpa|albert|bruce|junior|matthew|joey|justin|kevin|brandon|davis|jason|tony|google uk english male)\b/i;
const BETTER = /natural|neural|premium|enhanced|online/i;

/** A voice's gender from its name, or null when it can't be told. "Female" is checked first ("male" is inside it). */
export function genderOf(name: string): Gender | null {
  if (/\bfemale\b/i.test(name)) return "female";
  if (/\bmale\b/i.test(name)) return "male";
  const f = FEMALE.test(name), m = MALE.test(name);
  if (f && !m) return "female";
  if (m && !f) return "male";
  return null;
}

/** The voice for a coach of this gender, or null when there is no English voice. */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], gender: Gender, lang = "en"): V | null {
  const en = voices.filter((v) => v.lang.toLowerCase().startsWith(lang));
  if (!en.length) return null;
  const rank = (v: V) => {
    const g = genderOf(v.name);
    const fit = g === gender ? 0 : g === null ? 1 : 2;
    const better = BETTER.test(v.name) ? 0 : 1;
    const local = /en[-_](us|gb|ca|au)/i.test(v.lang) ? 0 : 1;
    return fit * 4 + better * 2 + local;
  };
  return [...en].sort((a, b) => rank(a) - rank(b))[0];
}
