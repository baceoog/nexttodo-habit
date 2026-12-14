import { strFromU8, strToU8, zlibSync, unzlibSync } from "fflate";
import { day, range, today } from "./date.ts";
import { evaluate, rulesFor, shift, type Rule } from "./schedule.ts";

export type Entry = { value?: number; flag?: "yes" | "no" | "auto" | "skip"; note?: string };
export type Log = Record<string, Entry>;
export type Goal = { unit: string; target: number; max: boolean };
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
  archived?: boolean;
  goal?: Goal;
  pauses?: { from: string; to?: string }[];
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
export function achieved(item: Item, e: Entry) {
  if (item.goal)
    return e.value !== undefined && (item.goal.max ? e.value <= item.goal.target : e.value >= item.goal.target);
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
export function history(item: Item, log: Log, now = today()) {
  const skips = new Set<string>(),
    auto = new Set<string>(),
    no = new Set<string>(),
    checks = new Set<string>();
  for (const pause of item.pauses ?? []) for (const d of range(pause.from, pause.to ?? now)) skips.add(d);
  for (const [d, e] of Object.entries(log)) {
    if (achieved(item, e)) {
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
  const h = evaluate(effective(item, log, now), checks, now, skips, auto, no, manual);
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
