/** `date` plus `days`, at noon so that a change of clocks doesn't move it to another day. */
export const plus = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);

/** Local date `YYYY-MM-DD`; never toISOString(), which is UTC. */
export const day = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
};

export const today = () => day(new Date());

/** The Monday of `date`'s week. */
export const monday = (date: Date) => plus(date, -((date.getDay() + 6) % 7));

/** Every day from `from` to `to`, both included. */
export function range(from: string, to: string) {
  const out: string[] = [];
  for (let d = parse(from); day(d) <= to; d = plus(d, 1)) out.push(day(d));
  return out;
}

/** Draws again at midnight: today moves on with no data changing. */
let midnight = 0;
export function drawAtMidnight(draw: () => unknown) {
  const now = new Date();
  clearTimeout(midnight);
  midnight = setTimeout(() => void draw(), new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 1000);
}
