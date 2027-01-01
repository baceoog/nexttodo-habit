import { strToU8, unzipSync, zipSync } from "fflate";
import { bytes, digest, revision } from "./archive.ts";
import { today } from "./date.ts";
import { canonical } from "./loop.ts";
import { freeIcons, homeStats, pack, unpack, validDate, validStep, type Archive, type Item, type Log } from "./records.ts";
import { cleared, conflicts, live, logOf, read, state } from "./store.ts";

type Habit = { item: Omit<Item, "id" | "base">; source: Archive; log: Log; cleared: string[] };
export type Mode = "new" | "merge" | "replace";
const file = "habit-tracker.json";
const limit = 32 * 1024 * 1024;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("备份损坏或格式不兼容 / Invalid or incompatible backup");
}
const obj = (v: unknown) => v && typeof v === "object" && !Array.isArray(v);
const date = (v: string) => typeof v === "string" && validDate(v) && v < "9999-01-01";
const str = (v: unknown) => v === undefined || typeof v === "string";
const bool = (v: unknown) => v === undefined || typeof v === "boolean";
const count = (n: number) => Number.isInteger(n) && n > 0 && n <= 36500;
function validate(habits: Habit[]) {
  check(Array.isArray(habits) && habits.length && habits.length <= 5000);
  for (const { item: i, source, log, cleared } of habits) {
    check(
      obj(i) &&
        typeof i.name === "string" &&
        i.name.trim() &&
        typeof i.color === "string" &&
        /^(chart-[1-5]|#[a-f0-9]{6})$/i.test(i.color) &&
        Number.isFinite(i.createdAt) &&
        Number.isFinite(i.order),
    );
    check(
      Object.keys(i).every((k) =>
        [
          "name",
          "color",
          "order",
          "createdAt",
          "description",
          "question",
          "rules",
          "goal",
          "reminder",
          "group",
          "archived",
          "pauses",
          "origin",
          "automatic",
          "homeStat",
          "freeIcon",
        ].includes(k),
      ),
    );
    check(
      obj(source) &&
        [i.description, i.question, i.group, i.origin, source.question, source.description].every(str) &&
        bool(i.archived) &&
        (i.homeStat === undefined || homeStats.includes(i.homeStat)) &&
        (i.freeIcon === undefined || freeIcons.includes(i.freeIcon)) && bool(i.automatic),
    );
    if (i.reminder !== undefined) check(typeof i.reminder === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(i.reminder));
    if (i.goal !== undefined) {
      check(
        obj(i.goal) &&
          typeof i.goal.unit === "string" &&
          typeof i.goal.max === "boolean" &&
          (i.goal.step === undefined || validStep(i.goal.step)) && Number.isFinite(i.goal.target),
      );
      const history = i.goal.history;
      if (history !== undefined) {
        check(Array.isArray(history));
        let previous = "";
        for (const rule of history) {
          check(obj(rule) && date(rule.before) && rule.before > previous && typeof rule.unit === "string" &&
            typeof rule.max === "boolean" && Number.isFinite(rule.target));
          previous = rule.before;
        }
      }
    }
    if (i.pauses !== undefined)
      check(
        Array.isArray(i.pauses) &&
          i.pauses.every((p) => bool(p.archive) && date(p.from) && (p.to === undefined || (date(p.to) && p.to >= p.from))),
      );
    if (i.rules !== undefined) {
      check(Array.isArray(i.rules) && i.rules.length);
      for (const { from, anchor, plan: p } of i.rules) {
        check(date(from) && (anchor === undefined || date(anchor)));
        check(
          p.type === "daily" ||
            p.type === "free" ||
            (p.type === "weekdays" &&
              Array.isArray(p.days) &&
              p.days.length &&
              p.days.every((n) => count(n) && n <= 7)) ||
            (p.type === "interval" && count(p.every) && typeof p.rolling === "boolean") ||
            (p.type === "weekly" && count(p.target) && count(p.period ?? 7) && p.target <= (p.period ?? 7)),
        );
      }
    }
    check(Array.isArray(cleared) && cleared.every((d) => date(d) && !log[d]));
    for (const entries of [source.entries, log]) {
      check(obj(entries));
      for (const [d, e] of Object.entries(entries))
        check(
          date(d) &&
            obj(e) &&
            str(e.note) &&
            Object.keys(e).every((k) => ["flag", "value", "note"].includes(k)) &&
            (e.value === undefined || Number.isFinite(e.value)) &&
            (e.flag === undefined || ["yes", "no", "auto", "skip"].includes(e.flag)),
        );
    }
    if (source.scores !== undefined)
      check(obj(source.scores) && Object.entries(source.scores).every(([d, n]) => date(d) && Number.isFinite(n)));
  }
}

export async function snapshot() {
  if (!(await read())) throw Error(changed);
  if (live().some((i) => [...conflicts.keys()].some((k) => k.startsWith("d:" + i.id + ":"))))
    throw Error("请先处理多端打卡冲突 / Resolve conflicting check-ins first");
  return live().map(({ id, base, ...item }) => ({
    item,
    source: unpack({ base }),
    log: logOf(id),
    cleared: [...cleared]
      .filter((k) => k.startsWith("d:" + id + ":"))
      .map((k) => k.split(":")[2])
      .sort(),
  }));
}
export async function backupZip(habits: Habit[]) {
  validate(habits);
  const payload = JSON.stringify({ format: "nexttodo-habit", version: 1, habits });
  const json = strToU8(payload);
  check(json.length <= limit);
  return zipSync({ [file]: json, "checksum.txt": strToU8(await digest(payload)) });
}
export async function readBackup(data: Uint8Array) {
  check(data.length <= limit);
  const seen = new Set<string>();
  const files = unzipSync(data, {
    filter: (f) => {
      if (f.name !== file && f.name !== "checksum.txt") return false;
      check(!seen.has(f.name) && f.originalSize <= (f.name === file ? limit : 32));
      seen.add(f.name);
      return true;
    },
  });
  if (!seen.size) return;
  check(seen.size === 2);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const payload = decoder.decode(files[file]);
  check((await digest(payload)) === decoder.decode(files["checksum.txt"]));
  const { format, version, habits } = JSON.parse(payload);
  check(format === "nexttodo-habit" && version === 1);
  validate(habits);
  return habits as Habit[];
}

function tasks(habits: Habit[], mode: Mode) {
  const seen = new Set<string>();
  return habits.flatMap((h) => {
    const name = canonical(h.item.name);
    const matches = state.items.filter((i) => canonical(i.name) === name);
    const current = matches.filter((i) => !i.deletedAt);
    if (mode !== "replace" && (seen.has(name) || matches.length)) {
      if (mode !== "merge" || seen.has(name) || current.length !== 1) return [];
      const target = current[0];
      if (target.goal?.unit !== h.item.goal?.unit) return [];
      seen.add(name);
      const log = Object.fromEntries(
        Object.entries(h.log).filter(([d]) => !logOf(target.id)[d] && !cleared.has("d:" + target.id + ":" + d)),
      );
      return Object.keys(log).length ? [{ h, log, target }] : [];
    }
    seen.add(name);
    return [{ h, log: h.log, target: undefined as Item | undefined }];
  });
}
export function preview(habits: Habit[], mode: Mode) {
  return tasks(habits, mode).map(({ h, log, target }) => ({
    name: h.item.name,
    days: Object.keys(log).length,
    merge: !!target,
  }));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const changed = "数据已变化，请重新预览 / Data changed, preview again";
export async function restore(habits: Habit[], mode: Mode, expected: string, progress: (n: number) => void) {
  validate(habits);
  if (JSON.stringify(await snapshot()) !== expected) throw Error(changed);
  const old = live();
  const db = nt.storage;
  const planned = tasks(habits, mode);
  if (!planned.length) return;
  const writes = new Map<string, object>();
  let order = Math.max(0, ...state.items.map((i) => i.order));
  for (const { h, log, target } of planned) {
    const id = target?.id ?? String(await nt.id());
    const overrides: Log = {};
    // Preserve Loop's original flags separately from later corrections and undo operations.
    const source = target ? {} : h.source.entries;
    for (const [d, e] of Object.entries(log)) if (!same(e, source[d])) overrides[d + ":" + revision()] = e;
    if (!target)
      for (const d of new Set([...h.cleared, ...Object.keys(source)]))
        if (!log[d]) overrides[d + ":" + revision()] = {};
    if (Object.keys(overrides).length) {
      const base = pack({ entries: overrides });
      writes.set("a:" + id + ":restore:" + (await digest(base)), { base, at: today(), saved: 0 });
    }
    if (!target) {
      check(!writes.has("item:" + id));
      writes.set("item:" + id, { ...h.item, order: mode === "replace" ? h.item.order : ++order, base: pack(h.source) });
    }
  }
  const before = new Map<string, Awaited<ReturnType<typeof db.get>>>();
  let size = 2;
  for (const k of await db.keys()) {
    const value = await db.get(k);
    before.set(k, value);
    size += bytes({ [k]: value }) - 1;
  }
  for (const [k, v] of writes) {
    check(!before.has(k));
    size += bytes({ [k]: v }) - 1;
  }
  if (mode === "replace")
    for (const i of old) {
      const k = "item:" + i.id;
      const value = before.get(k);
      if (!obj(value)) throw Error(changed);
      writes.set(k, { ...(value as object), deletedAt: Date.now() });
      size += 40;
    }
  if (size > 1000000) throw Error("空间不足，未写入 / Not enough space");
  if (JSON.stringify(await snapshot()) !== expected) throw Error(changed);
  const retired: string[] = [];
  const staged: string[] = [];
  const originalIds = new Set(old.map((i) => i.id));
  const originalKeys = (keys: string[]) => keys.filter((k) => originalIds.has(k.split(":")[1])).sort();
  let n = 0;
  try {
    for (const [key, value] of writes) {
      if (n && n % 45 === 0) await new Promise((resolve) => setTimeout(resolve, 61000));
      const current = await db.get(key);
      if (before.has(key) ? !same(current, before.get(key)) : current != null) throw Error(changed);
      if (before.has(key)) {
        // An edit on another device during staging must not disappear into the trash.
        const keys = originalKeys(await db.keys());
        if (!same(keys, originalKeys([...before.keys()]))) throw Error(changed);
        for (const k of keys.filter((k) => k.split(":")[1] === key.slice(5)))
          if (!same(await db.get(k), before.get(k))) throw Error(changed);
        retired.push(key);
      }
      if (mode === "replace" && !before.has(key)) staged.push(key);
      await db.set(key, JSON.parse(JSON.stringify(value)));
      if (!equivalent(await db.get(key), value)) throw Error(changed);
      progress(++n);
    }
  } catch {
    let intact = true;
    for (const key of retired.reverse()) {
      try {
        const original = before.get(key);
        const current = await db.get(key);
        if (original != null && equivalent(current, writes.get(key))) await db.set(key, original);
        if (!equivalent(await db.get(key), original)) intact = false;
      } catch {
        intact = false;
      }
    }
    // Only discard staged copies after verifying the originals. Keep any copy edited elsewhere.
    if (mode === "replace" && intact) {
      const keep = new Set<string>();
      const attempted = new Set(staged);
      for (const key of await db.keys()) {
        if (!attempted.has(key)) keep.add(key.split(":")[1]);
      }
      for (const key of staged.reverse()) {
        const id = key.split(":")[1];
        if (keep.has(id)) {
          intact = false;
          continue;
        }
        try {
          const current = await db.get(key);
          if (current == null) continue;
          if (!equivalent(current, writes.get(key))) throw Error(changed);
          await db.remove(key);
        } catch {
          keep.add(id);
          intact = false;
        }
      }
      if (intact) throw Error("恢复中断，已回滚 / Interrupted. Changes rolled back.");
    }
    throw Error("恢复中断，可能已写入部分数据，请检查列表和最近删除 / Interrupted. Check habits and recently deleted.");
  }
}
function equivalent(a: unknown, b: unknown): boolean {
  if (same(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equivalent(v, b[i]));
  if (!obj(a) || !obj(b)) return false;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  return (
    Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every((k) => Object.hasOwn(right, k) && equivalent(left[k], right[k]))
  );
}
