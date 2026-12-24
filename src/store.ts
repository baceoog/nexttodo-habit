import { decode, quarter, revision, type Edit, type Batch } from "./archive.ts";
import { type Rule } from "./schedule.ts";
import { achieved, independentToday, unpack, history, validStep, type Log, type Item, type Entry } from "./records.ts";
export type { Item } from "./records.ts";
export const PALETTE = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"];
export const colorVar = (c: string) => (c.startsWith("#") ? c : "var(--nt-" + c + ")");
export const KEEP_DAYS = 7;
const DAY_MS = 86400000;
export const state = { items: [] as Item[], checks: new Map<string, Set<string>>(), logs: new Map<string, Log>() };
export const live = () => state.items.filter((i) => !i.deletedAt);
export const trashed = () => state.items.filter((i) => i.deletedAt).sort((a, b) => b.deletedAt! - a.deletedAt!);
export const doneOf = (id: string) => state.checks.get(id) ?? new Set<string>();
export const logOf = (id: string) => state.logs.get(id) ?? {};
export const historyFor = (item: Item, date?: string) => history(item, logOf(item.id), date);
const itemKey = (id: string) => "item:" + id;
let sequence = 0;
export const cleared = new Set<string>();
const versions = new Map<string, string[]>();
export const conflicts = new Map<string, Entry[]>();
let keys: string[] = [];
function index(item: Item, log: Log) {
  state.logs.set(item.id, log);
  state.checks.set(item.id, new Set(Object.keys(log).filter((d) => achieved(item, log[d], d))));
}
export async function read(onlyIds?: readonly string[], cardDate?: string) {
  const request = ++sequence;
  const storedKeys = await nt.storage.keys();
  const items: Item[] = [];
  let all = storedKeys;
  const todayOnly = new Set<string>();
  if (onlyIds) {
    const chosen = new Set(onlyIds);
    await Promise.all([...chosen].map(async id => {
      const value = await nt.storage.get(itemKey(id)) as Omit<Item, "id"> | undefined;
      if (!value) return;
      const item = { ...value, id };
      items.push(item);
      if (cardDate && independentToday(item, cardDate)) todayOnly.add(id);
    }));
    const currentQuarter = cardDate && quarter(cardDate);
    all = storedKeys.filter(key => {
      const [kind, id, period] = key.split(":", 3);
      if (kind === "item" || !chosen.has(id)) return false;
      if (!todayOnly.has(id) || kind === "o") return true;
      // Manual compaction can already have archived part of the current quarter.
      return kind === "a" ? period === currentQuarter : period === cardDate;
    });
  }
  const logs = new Map<string, Log>();
  for (const key of all)
    if (key.startsWith("c:")) {
      const [, id, d] = key.split(":");
      if (!logs.has(id)) logs.set(id, {});
      logs.get(id)![d] = { flag: "yes" };
    }
  const revisions = new Map<string, Map<string, Edit>>();
  function merge(id: string, suffix: string, entry: Entry) {
    const [date, rev] = suffix.split(":");
    const key = "d:" + id + ":" + date;
    if (!revisions.has(key)) revisions.set(key, new Map());
    revisions.get(key)!.set(rev, entry);
  }
  const positions = new Map<string, number>();
  const changes = new Map<string, Entry>();
  await Promise.all(
    all
      .filter((k) => k.startsWith("item:") || /^[adeo]:/.test(k))
      .map(async (k) => {
        const v = await nt.storage.get(k);
        if (k.startsWith("o:") && typeof v === "number") {
          positions.set(k.slice(2), v);
          return;
        }
        if (!v) return;
        if (k.startsWith("item:")) items.push({ ...(v as Omit<Item, "id">), id: k.slice(5) });
        else if (k.startsWith("a:")) {
          for (const [suffix, entry] of Object.entries(decode(v as Batch))) merge(k.split(":")[1], suffix, entry);
        } else if (k.startsWith("e:")) {
          const [, id, date, rev] = k.split(":");
          merge(id, date + ":" + rev, v as Entry);
        } else changes.set(k, v as Entry);
      }),
  );
  if (request !== sequence) return false;
  keys = all;
  versions.clear();
  cleared.clear();
  conflicts.clear();
  for (const [key, edits] of revisions) {
    const replaced = new Set([...edits.values()].flatMap((e) => e.parents ?? []));
    const heads = [...edits.keys()].filter((r) => !replaced.has(r)).sort();
    versions.set(key, heads);
    const peers = heads.map((r) => {
      const { parents: _, ...entry } = edits.get(r)!;
      return entry;
    });
    changes.set(key, peers[0]);
    if (new Set(peers.map((e) => JSON.stringify([e.flag, e.note, e.value]))).size > 1) conflicts.set(key, peers);
  }
  for (const item of items) item.order = positions.get(item.id) ?? item.order;
  state.items = items.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  state.checks.clear();
  state.logs.clear();
  for (const item of items) {
    const base = unpack(item).entries;
    const log = logs.get(item.id);
    if (cardDate && todayOnly.has(item.id)) {
      const entry = log?.[cardDate] ?? base[cardDate];
      state.logs.set(item.id, entry ? { [cardDate]: entry } : {});
    } else state.logs.set(item.id, { ...base, ...log });
  }
  for (const [key, e] of changes) {
    const [, id, d] = key.split(":");
    const log = state.logs.get(id);
    if (!log) continue;
    if (Object.keys(e).length) log[d] = e;
    else {
      cleared.add(key);
      delete log[d];
    }
  }
  for (const { item, date, entry } of pending.values()) {
    const log = state.logs.get(item.id);
    if (log) put(log, date, entry);
  }
  for (const i of items) index(i, logOf(i.id));
  return true;
}
type Pending = { item: Item; date: string; entry: Entry; saved?: Entry; task: Promise<void> };
const pending = new Map<string, Pending>();
export const afterWrite = new Set<(id: string) => void>();
function put(log: Log, date: string, entry?: Entry) {
  if (entry && Object.keys(entry).length) log[date] = entry;
  else delete log[date];
}
export const observed = (id: string, date: string) => versions.get("d:" + id + ":" + date) ?? [];
export function record(item: Item, d: string, entry: Entry, parents = observed(item.id, d)) {
  const key = "d:" + item.id + ":" + d;
  const log = logOf(item.id);
  const old = log[d];
  put(log, d, entry);
  index(item, log);
  const active = pending.get(key);
  if (active) {
    active.entry = entry;
    return active.task;
  }
  const job: Pending = { item, date: d, entry, saved: old, task: Promise.resolve() };
  pending.set(key, job);
  job.task = flush().then(() => {
    for (const notify of afterWrite) notify(item.id);
    // One sound for the final persisted state, even if several taps shared this write.
    if ((!old || !achieved(item, old, d)) && doneOf(item.id).has(d)) {
      void playDone();
    }
  });
  return job.task;

  async function flush() {
    try {
      for (;;) {
        const current = job.entry;
        const rev = revision();
        await nt.storage.set("e:" + item.id + ":" + d + ":" + rev, parents.length ? { ...current, parents } : current);
        job.saved = current;
        const heads = observed(item.id, d);
        if (heads === parents || (!heads.length && !parents.length)) {
          versions.set(key, [rev]);
          conflicts.delete(key);
        } else {
          if (JSON.stringify(current) === JSON.stringify(job.entry)) {
            pending.delete(key);
            await read();
            return;
          }
          await read();
        }
        if (JSON.stringify(current) === JSON.stringify(job.entry)) break;
        // Follow our own edit chain without superseding concurrent edits from another device.
        parents = observed(item.id, d);
        if (parents.length !== 1 || parents[0] !== rev) parents = [rev];
      }
    } catch (error) {
      const latest = logOf(item.id);
      put(latest, d, job.saved);
      index(item, latest);
      throw error;
    } finally {
      if (pending.get(key) === job) pending.delete(key);
    }
  }
}
export const soundKey = "checkin-sound";

async function playDone() {
  try {
    if (nt.device?.storage && await nt.device.storage.get(soundKey) === false) return;
    await nt.ui?.sound?.("done");
  } catch {
    // Optional feedback must never turn a successful save into an error.
  }
}
export async function increment(item: Item, date: string) {
  const step = item.goal?.step;
  const entry = logOf(item.id)[date];
  if (!step || !validStep(step) || entry?.flag === "skip" || conflicts.has("d:" + item.id + ":" + date)) throw Error("Cannot increment");
  // Match the editor's precision without accumulating floating point errors.
  const units = Math.round((entry?.value ?? 0) * 1000) + Math.round(step * 1000);
  if (!Number.isSafeInteger(units)) throw Error("Invalid total");
  return record(item, date, { value: units / 1000, ...(entry?.note ? { note: entry.note } : {}) });
}
export function toggle(id: string, date: string) {
  const item = state.items.find((i) => i.id === id)!;
  const note = logOf(id)[date]?.note;
  const entry: Entry = note ? { note } : {};
  if (!doneOf(id).has(date)) entry.flag = "yes";
  else if (item.base) {
    const prior = unpack(item).entries[date]?.flag;
    if (prior && prior !== "yes") entry.flag = prior;
  }
  return record(item, date, entry);
}
export async function insert(item: Item) {
  const { id, ...saved } = item;
  await nt.storage.set(itemKey(id), JSON.parse(JSON.stringify(saved)));
  if (!state.items.some((i) => i.id === id)) {
    state.items.push(item);
    index(item, unpack(item).entries);
  }
}
export async function addItem(name: string, color: string, rules: Rule[], extra: Partial<Item> = {}) {
  const item: Item = {
    ...extra,
    id: String(await nt.id()),
    name,
    color,
    rules,
    order: Math.max(0, ...state.items.map((i) => i.order)) + 1,
    createdAt: Date.now(),
  };
  await insert(item);
}
// Store positions separately so dragging never replaces a synced habit or its Loop archive.
export async function moveItem(item: Item, target: Item, after: boolean) {
  if (item.id === target.id) return;
  const others = live().filter((i) => i.id !== item.id);
  const index = others.findIndex((i) => i.id === target.id);
  if (index < 0) return;
  const at = index + Number(after);
  const left = others[at - 1]?.order;
  const right = others[at]?.order;
  let order = left === undefined ? right - 1 : right === undefined ? left + 1 : (left + right) / 2;
  if (order === left || order === right) {
    // Existing manual ranks may be tied. Open a gap by shifting only the colliding neighbours.
    let end = at;
    while (end < others.length && others[end].order <= left + 1 + end - at) end++;
    for (let i = end - 1; i >= at; i--) await nt.storage.set("o:" + others[i].id, left + 2 + i - at);
    order = left + 1;
  }
  await nt.storage.set("o:" + item.id, order);
}
export async function updateItem(item: Item, change: Partial<Omit<Item, "id" | "order">>) {
  await insert({ ...item, ...change });
  Object.assign(item, change);
  index(item, logOf(item.id));
  for (const notify of afterWrite) notify(item.id);
}
export const removeItem = (i: Item) => updateItem(i, { deletedAt: Date.now() });
export const restoreItem = (i: Item) => updateItem(i, { deletedAt: undefined });
export const daysLeft = (item: Item, now = Date.now()) =>
  Math.max(0, Math.ceil(((item.deletedAt ?? now) + KEEP_DAYS * DAY_MS - now) / DAY_MS));
export async function tidy(most: number) {
  const expired = trashed().filter((i) => daysLeft(i) === 0);
  const old = keys.filter((k) => /^[cdaeo]:/.test(k) && expired.some((i) => k.split(":")[1] === i.id));
  old.push(...expired.map((i) => itemKey(i.id)));
  for (const key of old.slice(0, most)) await nt.storage.remove(key);
}
