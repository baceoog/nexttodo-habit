import { pack, unpack, type Entry, type Log } from "./records.ts";
import { today } from "./date.ts";
import { shift } from "./schedule.ts";

export type Batch = { base: string; at: string; saved: number };
export type Schedule = { next?: string; retry?: string };
export const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const firstRun = "2027-01-31";
export function nextRun(now: string) {
  const year = Number(now.slice(0, 4));
  return ["01-31", "05-01", "07-31", "10-31"].map((d) => year + "-" + d).find((d) => d > now) ?? year + 1 + "-01-31";
}
export function due(s: Schedule) {
  return s.retry ?? s.next ?? firstRun;
}
export function quarter(date: string) {
  return date.slice(0, 4) + "Q" + Math.ceil(Number(date.slice(5, 7)) / 3);
}
export function decode(batch: Batch) {
  return unpack(batch).entries;
}

// Record the versions actually observed, so a longer offline edit chain
// cannot silently erase an unrelated concurrent change.
export type Edit = Entry & { parents?: string[]; deltaUnits?: number };
export function revision() {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...nonce));
}

export async function digest(base: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(base));
  return Array.from(new Uint8Array(hash).slice(0, 16), (n) => n.toString(16).padStart(2, "0")).join("");
}
const cost = (key: string, value: unknown) => bytes({ [key]: value }) - 1;
export async function compact(now: string, manual = false, budget = 32) {
  const db = nt.storage;
  const all = await db.keys();
  const cutoff = shift(now, -30);
  const groups = new Map<string, Log>();
  const archived = new Map<string, string>();
  const events = new Map<string, Entry>();
  for (const key of all.sort()) {
    const [prefix, id, date, rev] = key.split(":");
    if (prefix === "a") {
      const batch = (await db.get(key)) as Batch;
      if (!batch) continue;
      if ((await digest(batch.base)) !== rev) throw Error("Archive checksum mismatch");
      for (const [suffix, e] of Object.entries(decode(batch)))
        archived.set("e:" + id + ":" + suffix, JSON.stringify(e));
    }
    if (prefix !== "e" || date > cutoff || (!manual && quarter(date) >= quarter(cutoff))) continue;
    const entry = (await db.get(key)) as Entry;
    if (entry) events.set(key, entry);
  }
  const remove: string[] = [];
  for (const [key, entry] of events) {
    if (archived.get(key) === JSON.stringify(entry)) {
      remove.push(key);
      continue;
    }
    const [, id, date, rev] = key.split(":");
    const group = "a:" + id + ":" + quarter(date);
    if (!groups.has(group)) groups.set(group, {});
    groups.get(group)![date + ":" + rev] = entry;
  }
  async function cleanup() {
    while (remove.length && budget > 0) {
      const key = remove.pop()!;
      if (JSON.stringify(await db.get(key)) !== JSON.stringify(events.get(key))) continue;
      await db.remove(key);
      budget--;
    }
  }
  await cleanup();
  for (const [group, entries] of groups) {
    if (budget < 2) return false;
    const base = pack({ entries });
    const key = group + ":" + (await digest(base));
    const keys = Object.keys(entries).map((s) => "e:" + group.split(":")[1] + ":" + s);
    const batch = { base, at: now, saved: 0 };
    const before = keys.reduce((n, k) => n + cost(k, events.get(k)), 0);
    batch.saved = before - cost(key, batch);
    if (batch.saved <= 0 || bytes(batch) > 30000) continue;
    await db.set(key, batch);
    budget--;
    const stored = (await db.get(key)) as Batch;
    if (stored?.base !== base || JSON.stringify(decode(stored)) !== JSON.stringify(entries))
      throw Error("Archive verification failed");
    remove.push(...keys);
    await cleanup();
  }
  return !remove.length;
}

let running = false;
let pending = false;
export async function maintain(manual = false) {
  if (running || pending) return "busy";
  running = true;
  const now = today();
  try {
    const s = ((await nt.storage.get("archive-clock")) ?? {}) as Schedule;
    if (!manual && (due(s) > now || (await nt.storage.get("archive-off")) === true)) return "idle";
    const done = await compact(now, manual);
    if (!manual || !done) await nt.storage.set("archive-clock", done ? { next: nextRun(now) } : { ...s, retry: now });
    if (!done) {
      pending = true;
      setTimeout(() => {
        pending = false;
        void maintain(manual);
      }, 65000);
    }
    return done ? "done" : "more";
  } catch {
    await nt.storage.set("archive-clock", { retry: shift(now, 1) }).catch(() => {});
    return "failed";
  } finally {
    running = false;
  }
}
