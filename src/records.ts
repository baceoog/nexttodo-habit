import { strFromU8, strToU8, zlibSync, unzlibSync } from "fflate";
import { day, range, today } from "./date.ts";
import { evaluate, rulesFor, shift, type Rule } from "./schedule.ts";

export type Entry = { value?: number; flag?: "yes" | "no" | "auto" | "skip"; note?: string };
export type Log = Record<string, Entry>;
type Threshold = { unit: string; target: number; max: boolean };
export type Goal = Threshold & { step?: number; history?: (Threshold & { before: string })[] };

export function goalOn(item: Item, date: string): Threshold | undefined {
  return item.goal?.history?.find(rule => date < rule.before) ?? item.goal;
}

export function reviseGoal(previous: Goal, next: Goal, date: string): Goal {
  const { unit, target, max } = previous;
  const history = previous.history?.slice() ?? [];
  if (unit !== next.unit || target !== next.target || max !== next.max) {
    if (!history.some(rule => rule.before >= date)) history.push({ before: date, unit, target, max });
  }
  return history.length ? { ...next, history } : next;
}
export function validStep(step: number) {
  return step > 0 && Number.isSafeInteger(Math.round(step * 1000)) && Math.round(step * 1000) / 1000 === step;
}
export const homeStats = ["monthly", "annual", "total", "days"] as const;
export type HomeStat = typeof homeStats[number];
export const freeIcons = ["ripple", "star", "rings", "moon", "heart", "flower"] as const;
export type FreeIcon = typeof freeIcons[number];
export type Archive = { entries: Log; scores?: Record<string, number>; question?: string; description?: string };
export type Item = {
  id: string;
  name: string;
  description?: string;
  question?: string;
  color: string;
  order: number;
  rules?: Rule[];
  createdAt: number;
  deletedAt?: number;
  group?: string;
  homeStat?: HomeStat;
  freeIcon?: FreeIcon;
  archived?: boolean;
  goal?: Goal;
  reminder?: string;
  pauses?: { from: string; to?: string; archive?: boolean }[];
  origin?: string;
  base?: string;
  automatic?: boolean;
};

export function pack(data: Archive) {
  const bytes = zlibSync(strToU8(JSON.stringify(data)));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
const archives = new WeakMap<Pick<Item, "base">, Archive>();
export function unpack(item: Pick<Item, "base">): Archive {
  if (!item.base) return { entries: {} };
  const cached = archives.get(item);
  if (cached) return cached;
  const archive: Archive = JSON.parse(strFromU8(unzlibSync(Uint8Array.from(atob(item.base), (c) => c.charCodeAt(0)))));
  archives.set(item, archive);
  return archive;
}
export function habitDescription(item: Item) {
  const source = unpack(item);
  const question = item.question ?? source.question ?? "";
  const description = item.description ?? source.description ?? "";
  const normalize = (text: string) => text.trim().replace(/\r\n?/g, "\n");
  if (!normalize(question) || normalize(question) === normalize(description)) return description;
  if (!normalize(description)) return question;
  return question + "\n" + description;
}

// Leave both Loop fields intact unless the combined text was actually edited.
export function descriptionChanges(item: Item | undefined, value: string) {
  if (!item) return { description: value };
  if (habitDescription(item).replace(/\r\n?/g, "\n") === value) return {};
  return item.question || unpack(item).question ? { question: "", description: value } : { description: value };
}

// Only these plans can determine today's card without looking at earlier check-ins.
export function independentToday(item: Item, date: string) {
  const rule = item.rules?.at(-1);
  if (!rule) return day(new Date(item.createdAt)) <= date;
  return rule.from <= date && (rule.plan.type === "daily" || rule.plan.type === "free");
}

export function planOn(item: Item, date: string) {
  const rules = item.rules;
  return (rules?.filter(rule => rule.from <= date).at(-1) ?? rules?.[0])?.plan;
}

export function isFree(item: Item, date: string) {
  return planOn(item, date)?.type === "free";
}

export function eventStats(log: Log, month: string, now = today()) {
  let monthly = 0, annual = 0, total = 0, last = "";
  for (const [d, entry] of Object.entries(log)) {
    if (d > now) continue;
    const amount = Math.round((entry.value ?? (entry.flag === "yes" ? 1 : 0)) * 1000);
    if (!(amount > 0)) continue;
    total += amount;
    if (d.startsWith(month)) monthly += amount;
    if (d.startsWith(month.slice(0, 4))) annual += amount;
    if (d > last) last = d;
  }
  return { monthly: monthly / 1000, annual: annual / 1000, total: total / 1000,
    days: last ? (Date.parse(now) - Date.parse(last)) / 86400000 : null };
}

export function eventSummary(item: Item, log: Log, month: string, now = today(), fallback = "") {
  const groups = new Map<string, Log>();
  for (const [date, entry] of Object.entries(log)) {
    const unit = goalOn(item, date)?.unit || fallback;
    if (!groups.has(unit)) groups.set(unit, {});
    groups.get(unit)![date] = entry;
  }
  const stats = [...groups].map(([unit, entries]) => ({ unit, ...eventStats(entries, month, now) }));
  const totals = (key: "monthly" | "annual" | "total") =>
    stats.filter(group => group[key]).map(group => group[key] + group.unit).join(" · ") || "0" + (goalOn(item, now)?.unit || fallback);
  const days = stats.flatMap(group => group.days === null ? [] : [group.days]);
  return { monthly: totals("monthly"), annual: totals("annual"), total: totals("total"), days: days.length ? Math.min(...days) : null };
}

export function achieved(item: Item, e: Entry, date?: string) {
  if (item.goal && date && isFree(item, date)) return (e.value ?? 0) > 0;
  const goal = date ? goalOn(item, date) : item.goal;
  if (goal)
    return e.value !== undefined && (goal.max ? e.value <= goal.target : e.value >= goal.target);
  return e.flag === "yes";
}
export function effective(item: Item, log: Log, now = today()) {
  const dates = Object.keys(log)
    .filter((d) => log[d].flag !== "auto" && d <= now)
    .sort();
  const rules = rulesFor(item, new Set(dates));
  const [initial, ...rest] = rules;
  const first = item.automatic && !rest.length ? (dates[0] ?? now) : initial.from;
  const from = dates[0] && dates[0] < first ? dates[0] : first;
  const anchor = item.automatic && !rest.length ? (dates[0] ?? now) : (initial.anchor ?? initial.from);
  return [{ ...initial, from, anchor }, ...rest];
}
export function manuallyPaused(item: Item) {
  return item.pauses?.some(p => !p.archive && !p.to) ?? false;
}

// Older versions and Loop only stored a flag. Preserve explicit history, including missed days.
function legacyArchiveStart(item: Item, log: Log, now: string) {
  const last = Object.keys(log).filter(d => d <= now && log[d].flag !== "auto").sort().at(-1);
  return last ? shift(last, 1) : item.rules?.[0]?.from ?? day(new Date(item.createdAt));
}

export function archivePauses(item: Item, log: Log, archived: boolean, now: string) {
  const pauses = (item.pauses ?? []).filter(p => !p.archive || p.to);
  if (archived) pauses.unshift({ from: now, archive: true });
  else {
    const from = item.pauses?.find(p => p.archive && !p.to)?.from ?? legacyArchiveStart(item, log, now);
    if (from < now) pauses.unshift({ from, to: shift(now, -1), archive: true });
  }
  return pauses;
}

export function history(item: Item, log: Log, now = today()) {
  const skips = new Set<string>(),
    auto = new Set<string>(),
    no = new Set<string>(),
    checks = new Set<string>();
  const archived = new Map<string, string>();
  const pauses = item.pauses ?? [];
  if (item.archived && !pauses.some(p => p.archive && !p.to)) {
    const from = legacyArchiveStart(item, log, now);
    for (const d of range(from, now)) archived.set(d, from);
  }
  for (const pause of pauses) {
    for (const d of range(pause.from, pause.to ?? now)) {
      if (pause.archive) archived.set(d, pause.from);
      else skips.add(d);
    }
  }
  for (const [d, e] of Object.entries(log)) {
    if (achieved(item, e, d)) {
      checks.add(d);
      skips.delete(d);
    } else if (e.flag === "skip") skips.add(d);
    else if (e.flag === "auto") auto.add(d);
    else if (e.flag === "no") no.add(d);
  }
  const imported = item.origin === "Loop" ? unpack(item).entries : undefined;
  const manual = new Set(Object.keys(imported ?? {}).filter((date) => imported![date].flag === "yes"));
  // Loop stores the generated checks too. Undoing their source must release those days.
  for (const d of manual) {
    if (checks.has(d) || !auto.size) continue;
    const plan = item.rules?.filter((r) => r.from <= d).at(-1)?.plan;
    if (plan?.type !== "interval" || !plan.rolling) continue;
    for (let n = 1; n < plan.every; n++) {
      const date = shift(d, n);
      if (manual.has(date)) break;
      auto.delete(date);
    }
  }
  const h = evaluate(effective(item, log, now), checks, now, skips, auto, no, manual, archived);
  // Free mode displays recorded events across the entire calendar without rewriting past rules.
  if (h.free) {
    const heat = new Map<string, number>();
    for (const [date, entry] of Object.entries(log)) {
      if (date <= now && (entry.flag === "yes" || (entry.value ?? 0) > 0)) heat.set(date, 1);
    }
    return {
      ...h, auto, heat,
      status: (date: string): ReturnType<typeof h.status> =>
        date > now ? "future" : heat.has(date) ? "done" : skips.has(date) || archived.has(date) ? "skip" : "off",
    };
  }
  return {
    ...h,
    auto,
    status: (date: string) =>
      date <= now && auto.has(date) && h.status(date) === "inactive" ? ("rest" as const) : h.status(date),
  };
}
export function inferredStart(log: Log) {
  return Object.keys(log)
    .filter((d) => log[d].flag !== "auto" || log[d].note)
    .sort()[0];
}
export const validDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && s >= "1000-01-01" && day(new Date(s + "T12:00:00")) === s;
