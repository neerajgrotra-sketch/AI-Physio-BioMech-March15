// ============================================================
// lib/ai/pricing.ts
// ============================================================
// What each AI call costs (v0.44.3, the owner: "how many tokens used and cost
// per session"). Pure: a price table and `costOf`. Claude's prices are per
// million tokens (Anthropic's list prices, 2026-11); cache writes cost 1.25 x
// input. The speech model (OpenAI gpt-4o-mini-tts) reports no usage, so its
// cost is an ESTIMATE from the characters spoken: about 15 characters a second
// at about $0.015 a minute (TTS_USD_PER_MINUTE overrides). These numbers are
// for the owner's dashboard, not a bill; the providers' consoles have that.
// ============================================================

export type Price = { input: number; output: number; cacheRead: number; cacheWrite: number }; // USD per 1M tokens

const per = (input: number, output: number, cacheRead: number): Price => ({ input, output, cacheRead, cacheWrite: input * 1.25 });

/** By model id prefix; the first match wins. */
export const PRICES: Array<[prefix: string, price: Price]> = [
  ["claude-opus-5", per(4, 20, 0.2)],
  ["claude-haiku-5", per(0.1, 0.5, 0.01)],
];
/** Unknown model: priced as Opus, so a cost is never under-reported. */
export const FALLBACK_PRICE: Price = per(4, 20, 0.2);

export const TTS_CHARS_PER_SECOND = 15;
export const TTS_USD_PER_MINUTE_DEFAULT = 0.015;

export function priceOf(model: string | null | undefined): Price {
  const m = (model ?? "").toLowerCase();
  for (const [prefix, price] of PRICES) if (m.startsWith(prefix)) return price;
  return FALLBACK_PRICE;
}

export type Usage = {
  model?: string | null;
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  /** Characters sent to the speech model. */
  chars?: number;
};

export function ttsCost(chars: number, usdPerMinute = TTS_USD_PER_MINUTE_DEFAULT): number {
  return (Math.max(0, chars) / TTS_CHARS_PER_SECOND / 60) * usdPerMinute;
}

/** USD, unrounded. Tokens priced by the model; characters as speech. */
export function costOf(u: Usage, ttsUsdPerMinute = TTS_USD_PER_MINUTE_DEFAULT): number {
  if (u.chars) return ttsCost(u.chars, ttsUsdPerMinute);
  const p = priceOf(u.model);
  return ((u.input ?? 0) * p.input + (u.output ?? 0) * p.output + (u.cacheRead ?? 0) * p.cacheRead + (u.cacheWrite ?? 0) * p.cacheWrite) / 1e6;
}

export type UsageRow = {
  route: string;
  model?: string | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_tokens?: number | null;
  cache_write_tokens?: number | null;
  chars?: number | null;
  cost_usd?: number | string | null;
};

export type UsageTotals = { calls: number; input: number; output: number; cacheRead: number; cacheWrite: number; chars: number; cost: number };
const zero = (): UsageTotals => ({ calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, chars: 0, cost: 0 });

/** Totals for a session, overall and by route. */
export function sumUsage(rows: UsageRow[]): { total: UsageTotals; byRoute: Record<string, UsageTotals> } {
  const total = zero();
  const byRoute: Record<string, UsageTotals> = {};
  for (const r of rows) {
    const t = (byRoute[r.route] ??= zero());
    for (const x of [total, t]) {
      x.calls += 1;
      x.input += r.input_tokens ?? 0;
      x.output += r.output_tokens ?? 0;
      x.cacheRead += r.cache_read_tokens ?? 0;
      x.cacheWrite += r.cache_write_tokens ?? 0;
      x.chars += r.chars ?? 0;
      x.cost += Number(r.cost_usd ?? 0);
    }
  }
  return { total, byRoute };
}

export const ROUTE_NAMES: Record<string, string> = {
  coach: "Coaching lines (Claude)",
  decide: "Leena's decisions (Claude)",
  tts: "Voice (speech, estimated)",
  look: "Leena's look at the set-up (Claude, photo)",
  spec: "Coaching specs drafted (Claude)",
  plan: "Exercise plans before a session (Claude)",
  plan_review: "Review of the plans after a session (Claude)",
  feedback_review: "Review after a thumbs down (Claude)",
};

export function money(usd: number): string {
  if (usd === 0) return "$0";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(usd < 1 ? 3 : 2)}`;
}

export function tokenCount(n: number): string {
  return n >= 10000 ? `${(n / 1000).toFixed(1)}k` : n.toLocaleString("en-US");
}
