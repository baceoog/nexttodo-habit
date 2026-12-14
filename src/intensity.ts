import { range } from "./date.ts";

/** Streak half-life-ish constant: S = 1 - exp(-streak / TAU). */
export const TAU = 7;
/** How many past days the density looks at. */
export const K = 7;
/** Check-ins can be changed on this many most recent days, today included. */
export const EDIT_DAYS = 7;

/**
 * Scores for consecutive days, 0..1. A day not checked in is 0.
 * score = 0.6 * (1 - exp(-streak/tau)) + 0.4 * weighted share of the past k days checked in,
 * nearer days weighing more. Only past days count, so later check-ins never change an old cell.
 */
export function scoreSeries(days: boolean[], tau = TAU, k = K): number[] {
  const w = Array.from({ length: k }, (_, j) => k - j);
  const wsum = w.reduce((a, b) => a + b, 0);
  let streak = 0;
  return days.map((x, d) => {
    streak = x ? streak + 1 : 0;
    if (!x) return 0;
    let dens = 0;
    for (let j = 1; j <= k && d - j >= 0; j++) if (days[d - j]) dens += w[j - 1];
    return 0.6 * (1 - Math.exp(-streak / tau)) + 0.4 * (dens / wsum);
  });
}

/** Scores by date from `from` to `to`; `from` should reach back to the first check-in for streaks to be right. */
export function scoresFor(done: Set<string>, from: string, to: string) {
  const dates = range(from, to);
  const s = scoreSeries(dates.map((d) => done.has(d)));
  return new Map(dates.map((d, i) => [d, s[i]]));
}

export const level = (s: number) => (s <= 0 ? 0 : s < 0.25 ? 1 : s < 0.5 ? 2 : s < 0.75 ? 3 : 4);

/** Days in a row checked in, ending on `date`. */
export function streakAt(done: Set<string>, date: string, prev: (d: string) => string) {
  let n = 0;
  for (let d = date; done.has(d); d = prev(d)) n++;
  return n;
}
