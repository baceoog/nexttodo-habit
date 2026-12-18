import { decode, revision, type Edit, type Batch } from "./archive.ts";
import { type Rule } from "./schedule.ts";
import { achieved, unpack, history, type Log, type Item, type Entry } from "./records.ts";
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
export const historyFor = (item: Item) => history(item, logOf(item.id));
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
export async function read() {
  const request = ++sequence;
  const all = await nt.storage.keys();
  const items: Item[] = [];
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
  for (const item of items) state.logs.set(item.id, { ...unpack(item).entries, ...logs.get(item.id) });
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
  for (const i of items) index(i, logOf(i.id));
  return true;
}
const busy = new Set<string>();
// Imported history stays immutable. A cleared date uses an empty override to mask the original.
export const observed = (id: string, date: string) => versions.get("d:" + id + ":" + date) ?? [];
export async function record(item: Item, d: string, entry: Entry, parents = observed(item.id, d)) {
  const key = "d:" + item.id + ":" + d;
  if (busy.has(key)) return;
  busy.add(key);
  const log = logOf(item.id),
    old = log[d];
  const rev = revision();
  if (Object.keys(entry).length) log[d] = entry;
  else delete log[d];
  index(item, log);
  try {
    await nt.storage.set("e:" + item.id + ":" + d + ":" + rev, parents.length ? { ...entry, parents } : entry);
    if (versions.get(key) === parents || (!versions.has(key) && !parents.length)) {
      versions.set(key, [rev]);
      conflicts.delete(key);
    } else await read();
  } catch (e) {
    if (old) log[d] = old;
    else delete log[d];
    index(item, log);
    throw e;
  } finally {
    busy.delete(key);
  }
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
