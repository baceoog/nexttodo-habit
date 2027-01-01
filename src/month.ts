import { day, parse, plus, today } from "./date.ts";
import { level, scoresFor } from "./intensity.ts";

export const firstYear = "2016";
export const firstMonth = firstYear + "-01";
export const firstDay = firstMonth + "-01";

export function pickerStart(month: string, selected?: string, now = today()) {
  if (selected?.startsWith(month + "-")) return selected;
  return now.startsWith(month + "-") ? now : month + "-01";
}

export function calendarYear(value: string, previous: string, current: string) {
  if (!/^\d{4}$/.test(value)) return previous;
  return value < firstYear ? firstYear : value > current ? current : value;
}

/** One month of a calendar: `YYYY-MM`, Monday first. */
export const monthOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1, 12);
  return monthOf(d);
};

/** The days shown for `month`: whole weeks from the Monday on or before the 1st, past the last day to Sunday. */
export function monthWeeks(month: string) {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(y, m - 1, 1, 12);
  const last = new Date(y, m, 0, 12);
  const start = plus(first, -((first.getDay() + 6) % 7));
  const end = plus(last, (7 - ((last.getDay() + 6) % 7) - 1));
  const weeks: string[][] = [];
  for (let d = start; day(d) <= day(end); ) {
    const week: string[] = [];
    for (let i = 0; i < 7; i++, d = plus(d, 1)) week.push(day(d));
    weeks.push(week);
  }
  return weeks;
}

export const daysIn = (month: string) =>
  Number(month.split("-")[1]) === 12 ? 31 : new Date(Number(month.split("-")[0]), Number(month.split("-")[1]), 0).getDate();

export function editorDays(month: string) {
  const start = parse(monthWeeks(month)[0][0]);
  return Array.from({ length: 42 }, (_, i) => day(plus(start, i)));
}

/** The month's own days, the 1st to the last, no neighbouring ones. */
export const monthDays = (month: string) => {
  const n = daysIn(month);
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
};

export type MonthStats = {
  /** Days checked in, of the days that have come so far in a month still running. */
  done: number;
  /** Days counted: the whole month, or up to today in the month running. */
  total: number;
  longest: number;
  /** Days at level 3 or 4 by the strength rule. */
  dense: number;
};

/** Counts a month: check-ins, the longest run in it, and how many days the shade rates 3 or above. */
export function monthStats(done: Set<string>, month: string, from: string, current: string): MonthStats {
  const inMonth = monthDays(month);
  const seen = inMonth.filter((d) => !current.startsWith(month) || d <= current);
  const scores = scoresFor(done, [from, inMonth[0]].sort()[0], inMonth[inMonth.length - 1]);
  let run = 0;
  let longest = 0;
  let dense = 0;
  for (const d of inMonth) {
    if (!done.has(d)) {
      run = 0;
      continue;
    }
    run++;
    longest = Math.max(longest, run);
    if (level(scores.get(d) ?? 0) >= 3) dense++;
  }
  return { done: seen.filter((d) => done.has(d)).length, total: seen.length, longest, dense };
}

export const monthLabel = (month: string, zh: boolean) => {
  const [y, m] = month.split("-").map(Number);
  return zh ? `${y}年${m}月` : new Date(y, m - 1, 1).toLocaleDateString("en", { month: "long", year: "numeric" });
};

export const isThisMonth = (month: string) => month === monthOf(new Date());

/** A month still to come has nothing to check in. */
export const ahead = (month: string) => month > monthOf(parse(today()));
