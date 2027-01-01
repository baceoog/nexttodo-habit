import { day, parse, plus, range } from "./date.ts";
import { scoreSeries } from "./intensity.ts";

export type Plan =
  | { type: "free" }
  | { type: "daily" }
  | { type: "weekdays"; days: number[] }
  | { type: "interval"; every: number; rolling: boolean }
  | { type: "weekly"; target: number; period?: number };
export type Rule = { from: string; plan: Plan; anchor?: string };
export type Status = "done" | "off" | "rest" | "missed" | "pending" | "extra" | "future" | "inactive" | "skip";
export type History = ReturnType<typeof evaluate>;
export const shift = (d: string, n: number) => day(plus(parse(d), n));
export const weekday = (d: string) => parse(d).getDay() || 7;
const periodDays = (plan?: Plan) => plan?.type === "weekly" ? plan.period ?? 7 : undefined;

export function rulesFor(item: { rules?: Rule[]; createdAt: number }, checks: Set<string>): Rule[] {
  if (item.rules?.length) return item.rules;
  // Older heatmap entries can predate creation because backfilling was allowed.
  return [{ from: [day(new Date(item.createdAt)), ...checks].sort()[0], plan: { type: "daily" } }];
}

export function revise(rules: Rule[], plan: Plan, now: string) {
  const current = rules.at(-1)!.plan;
  if (current.type === plan.type) {
    if (plan.type === "daily" || plan.type === "free") return rules;
    if (plan.type === "weekdays" && current.type === "weekdays" && plan.days.join() === current.days.join())
      return rules;
    if (
      plan.type === "interval" &&
      current.type === "interval" &&
      plan.every === current.every &&
      plan.rolling === current.rolling
    )
      return rules;
    if (
      plan.type === "weekly" &&
      current.type === "weekly" &&
      plan.target === current.target &&
      (current.period ?? 7) === (plan.period ?? 7)
    )
      return rules;
  }
  const from = rules[0].from > now ? rules[0].from : now;
  return [...rules.filter((r) => r.from < from), { from, plan }];
}

// Only settled opportunities affect strength. Rest and pending days never become stored check-ins.
export function evaluate(
  rules: Rule[],
  checks: Set<string>,
  now: string,
  skips = new Set<string>(),
  auto = new Set<string>(),
  negative = new Set<string>(),
  manual = new Set<string>(),
  archived = new Map<string, string>(),
) {
  const skipped = (d: string) => skips.has(d) || (archived.has(d) && !checks.has(d));
  const trend = new Map<string, number>();
  const states = new Map<string, Status>();
  const results = new Map<string, boolean>();
  const monthOverrides = new Map<string, string>();
  const streakDates = new Map<number, string>();
  let streak = 0,
    best = 0,
    strength = 0;
  const runs: { from: string; to: string; count: number }[] = [];
  let progress = "";
  let nextDue: string | undefined;
  function settle(date: string, success: boolean) {
    results.set(date, success);
    strength += 0.05 * (Number(success) - strength);
    trend.set(date, Math.round(strength * 100));
    streak = success ? streak + 1 : 0;
    if ([7, 30, 100, 365].includes(streak) && !streakDates.has(streak)) streakDates.set(streak, date);
    if (streak === 1) runs.push({ from: date, to: date, count: 1 });
    else if (streak > 1) Object.assign(runs.at(-1)!, { to: date, count: streak });
    best = Math.max(best, streak);
  }

  let openWeek: { from: string; earnedTarget?: number } | undefined;
  for (const [i, { from, plan }] of rules.entries()) {
    const next = rules[i + 1]?.from;
    const end = next && next <= now ? shift(next, -1) : now;
    const dates = range(openWeek?.from ?? from, end);
    if (i && periodDays(plan) !== periodDays(rules[i - 1].plan)) {
      // Streaks measured in different units cannot be added.
      streak = best = 0;
      runs.length = 0;
      streakDates.clear();
    }
    if (plan.type === "free") {
      streak = best = strength = 0;
      runs.length = 0;
      streakDates.clear();
      for (const d of dates) states.set(d, checks.has(d) ? "done" : skipped(d) ? "skip" : "off");
      continue;
    }
    if (plan.type === "weekly") {
      const nextPlan = rules[i + 1]?.plan;
      const period = plan.period ?? 7;
      for (let j = 0; j < dates.length; ) {
        const capacity = period === 7 ? 8 - weekday(dates[j]) : period;
        const week = dates.slice(j, j + capacity);
        j += week.length;
        const available = week.filter((d) => !skipped(d));
        const last = week.at(-1)!;
        const suspended = archived.get(last);
        // Freeze the target at archive time, including leave already in effect that day.
        const excused = suspended
          ? week.filter(d => d < suspended ? skipped(d) : d === suspended && skips.has(d)).length
          : week.length - available.length;
        const target = openWeek?.earnedTarget ?? Math.min(capacity - excused, plan.target);
        openWeek = undefined;
        const hits = week.filter((d) => checks.has(d));
        const reached = hits.length >= target;
        // A target edit doesn't end the calendar week. Carry its dates forward
        // and keep any target already earned before the edit.
        if (period === 7 && week.length < capacity && last < now &&
            nextPlan?.type === "weekly" && (nextPlan.period ?? 7) === 7) {
          openWeek = { from: week[0], earnedTarget: reached ? target : undefined };
          continue;
        }
        const finished = !suspended && last < now && week.length === capacity;
        for (const d of week) if (skipped(d)) states.set(d, "skip");
        if (!target) continue;
        if (last === now && !suspended) progress = hits.length + "/" + target;
        for (const d of available) {
          if (checks.has(d)) states.set(d, hits.indexOf(d) < target ? "done" : "extra");
          else states.set(d, reached ? "rest" : "pending");
        }
        if (reached) {
          const achieved = hits[target - 1];
          settle(achieved, true);
          // Only monthly rates use Sunday. Streaks and heatmaps keep the actual hit date.
          if (period === 7) {
            const month = shift(week[0], capacity - 1).slice(0, 7);
            if (!achieved.startsWith(month)) monthOverrides.set(achieved, month);
          }
        } else if (suspended || (last < now && !finished)) {
          for (const d of available) if (!checks.has(d)) states.set(d, "rest");
        } else if (finished) {
          // A failed flexible week has one deadline, not seven missed workouts.
          const missing = available.filter((d) => !checks.has(d));
          for (const d of missing) states.set(d, "rest");
          for (const d of missing.slice(hits.length - target)) states.set(d, "missed");
          settle(last, false);
        }
      }
      continue;
    }
    const anchor = rules[i].anchor ?? from;
    const phase =
      plan.type === "interval" ? Math.round((parse(from).getTime() - parse(anchor).getTime()) / 86400000) : 0;
    let due = from;
    let weekdayCovered = false;
    for (const [index, d] of dates.entries()) {
      const scheduled = plan.type === "weekdays" && plan.days.includes(weekday(d));
      // A new scheduled day ends the previous coverage, even when skipped.
      if (scheduled) weekdayCovered = checks.has(d) && !skipped(d);
      if (skipped(d)) {
        states.set(d, "skip");
        continue;
      }
      const hit = checks.has(d);
      if (plan.type !== "weekdays" && !hit && auto.has(d)) {
        states.set(d, "rest");
        continue;
      }
      let required = true;
      if (plan.type === "weekdays") {
        required = scheduled;
        if (!scheduled && !hit && !weekdayCovered && !negative.has(d)) {
          states.set(d, "off");
          continue;
        }
      }
      if (plan.type === "interval") {
        required = plan.rolling ? d >= due : (index + phase) % plan.every === 0;
        if (hit && plan.rolling) due = shift(d, plan.every);
      }
      if ((negative.has(d) && !hit) || (manual.has(d) && hit)) required = true;
      states.set(
        d,
        required ? (hit ? "done" : d === now && !negative.has(d) ? "pending" : "missed") : hit ? "extra" : "rest",
      );
      if (required && (hit || d < now || negative.has(d))) settle(d, hit);
    }
    if (end === now && from <= now && due > now && !archived.has(now)) nextDue = due;
  }
  const scores = scoreSeries([...results.values()]);
  const heat = new Map([...results.keys()].map((d, i) => [d, scores[i]]));
  let lastHeat = 0;
  for (const [d, state] of states) {
    lastHeat = heat.get(d) ?? lastHeat;
    if (state === "done" || state === "extra") heat.set(d, results.has(d) || state === "extra" ? lastHeat || 0.1 : 1);
  }
  const status = (date: string): Status => (date > now ? "future" : (states.get(date) ?? (rules[0]?.plan.type === "free" ? "off" : "inactive")));
  // Preview covered days without making future dates editable or settling them.
  const covered = (date: string) => !!nextDue && date > now && date < nextDue;
  const currentRun = streak && !archived.has(now) ? runs.at(-1) : undefined;
  const bestRuns = runs.sort((a, b) => b.count - a.count || b.to.localeCompare(a.to)).slice(0, 5);
  const period = periodDays(rules.at(-1)?.plan);
  return {
    status,
    bestRuns,
    streakDates,
    currentRun,
    free: rules.at(-1)?.plan.type === "free",
    period,
    weekly: period === 7,
    trend,
    results,
    monthOverrides,
    heat,
    streak,
    best,
    strength: Math.round(strength * 100),
    progress,
    nextDue,
    covered,
  };
}

export function summary(history: History, month: string, checks: Set<string>) {
  const settled = [...history.results].filter(([d]) => (history.monthOverrides.get(d) ?? d).startsWith(month));
  const hits = settled.filter(([, ok]) => ok).length;
  const actual = [...checks].filter((d) => d.startsWith(month)).length;
  return {
    actual,
    hits,
    total: settled.length,
    rate: settled.length ? Math.round((100 * hits) / settled.length) + "%" : "—",
  };
}
