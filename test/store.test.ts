import { test } from "node:test";
import assert from "node:assert/strict";
import {
  moveItem,
  addItem,
  doneOf,
  conflicts,
  increment,
  live,
  logOf,
  read,
  record,
  removeItem,
  restoreItem,
  toggle,
  tidy,
  trashed,
  updateItem,
} from "../src/store.ts";
import { compact } from "../src/archive.ts";
import { snapshot } from "../src/backup.ts";

function memoryStore() {
  const data = new Map<string, unknown>();
  const storage = {
    keys: async () => [...data.keys()],
    get: async (key: string) => structuredClone(data.get(key)),
    set: async (key: string, value: unknown) => { data.set(key, structuredClone(value)); },
    remove: async (key: string) => { data.delete(key); },
  };
  Object.assign(globalThis, { nt: { storage } });
  return data;
}

async function reloadDuring(save: () => Promise<void>) {
  const keys = nt.storage.keys;
  const gate = Promise.withResolvers<void>();
  nt.storage.keys = async () => {
    const snapshot = await keys();
    await gate.promise;
    return snapshot;
  };
  const loading = read();
  try {
    await save();
  } finally {
    nt.storage.keys = keys;
    gate.resolve();
  }
  assert.equal(await loading, true);
}

test("an in-flight item read cannot undo an archive after it is saved", async () => {
  const data = memoryStore();
  data.set("item:h", { name: "Run", color: "chart-1", order: 1, createdAt: 1 });
  await read();
  const get = nt.storage.get;
  const started = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  nt.storage.get = async key => {
    const value = await get(key);
    started.resolve();
    await gate.promise;
    return value;
  };
  const loading = read();
  await started.promise;
  await updateItem(live()[0], { archived: true });
  gate.resolve();
  await loading;
  assert.equal(live()[0].archived, true);
  assert.equal(live()[0].pauses?.[0].archive, true);
});

test("a stale reload cannot undo a saved check-in or resurrect a cleared one", async () => {
  const data = memoryStore();
  const date = "2026-09-29";
  data.set("item:h", { name: "Run", color: "chart-1", order: 1, createdAt: 1 });
  await read();
  await reloadDuring(() => toggle("h", date));
  assert.ok(doneOf("h").has(date));
  await reloadDuring(() => toggle("h", date));
  assert.equal(logOf("h")[date], undefined);
  await read();
  assert.equal(logOf("h")[date], undefined);
  assert.equal(conflicts.size, 0);
});

test("a stale reload preserves increment ancestry and picks up remote edits", async () => {
  const data = memoryStore();
  const date = "2026-09-29";
  data.set("item:h", { name: "Water", color: "chart-1", order: 1, createdAt: 1,
    goal: { target: 2, max: false, unit: "cup", step: 1 } });
  await read();
  data.set("e:h:2026-09-28:remote", { value: 3 });
  await reloadDuring(() => increment(live()[0], date));
  assert.equal(logOf("h")[date]?.value, 1);
  assert.equal(logOf("h")["2026-09-28"].value, 3);
  await increment(live()[0], date);
  assert.equal(logOf("h")[date].value, 2);
  await read();
  assert.equal(logOf("h")[date].value, 2);
  assert.ok(doneOf("h").has(date));
  assert.equal(conflicts.size, 0);
});

test("concurrent taps merge once, even with common ancestry, rapid taps, late sync and compaction", async () => {
  const data = memoryStore();
  const date = "2026-01-01";
  data.set("item:h", { name: "Water", color: "chart-1", order: 1, createdAt: 1,
    goal: { target: 8, max: false, unit: "cup", step: 1 } });
  data.set("e:h:" + date + ":base", { value: 4, note: "keep" });
  const fork = async (taps: number) => {
    const original = new Map(data);
    await read();
    await Promise.all(Array.from({ length: taps }, () => increment(live()[0], date)));
    const edits = [...data].filter(([key]) => !original.has(key));
    for (const [key] of edits) data.delete(key);
    return edits;
  };
  const join = (...branches: [string, unknown][][]) => {
    for (const [key, value] of branches.flat()) data.set(key, value);
  };
  const first = await fork(1);
  const second = await fork(1);
  join(first, second);
  await read();
  assert.deepEqual(logOf("h")[date], { value: 6, note: "keep" });
  assert.equal(conflicts.size, 0);
  await increment(live()[0], date);
  const third = await fork(3);
  const fourth = await fork(1);
  const late = await fork(2);
  join(third, fourth);
  await read();
  assert.equal(logOf("h")[date].value, 11);
  await increment(live()[0], date);
  await compact("2026-06-30", true);
  join(late);
  await read();
  assert.deepEqual(logOf("h")[date], { value: 14, note: "keep" });
  assert.equal(conflicts.size, 0);
  assert.deepEqual((await snapshot())[0].log[date], { value: 14, note: "keep" });
  const concurrent = await fork(1);
  await read();
  await record(live()[0], date, { value: 3, note: "manual" });
  join(concurrent);
  await read();
  assert.equal(conflicts.size, 1);
  await assert.rejects(snapshot(), /conflicting/);
});

test("expired trash cannot be restored mid-cleanup and stale cleanup skips recovered items", async () => {
  const data = memoryStore();
  const old = { name: "Walk", color: "chart-1", order: 1, createdAt: 1, deletedAt: Date.now() - 8 * 86400000 };
  data.set("item:expired", old);
  for (let day = 10; day < 25; day++) data.set("c:expired:2026-01-" + day, true);
  data.set("item:recent", { ...old, deletedAt: Date.now() - 86400000 });
  data.set("c:recent:2026-01-01", true);
  await read();
  await tidy(10);
  await read();
  const expired = trashed().find(item => item.id === "expired")!;
  assert.equal(doneOf("expired").size, 5);
  await assert.rejects(restoreItem(expired));
  await restoreItem(trashed().find(item => item.id === "recent")!);
  await read();
  assert.equal(doneOf("recent").size, 1);
  data.set("item:expired", { ...old, deletedAt: undefined });
  await tidy(10);
  await read();
  assert.equal(doneOf("expired").size, 5);
  assert.equal(live().length, 2);
});

test("schedule survives persistence, synchronization, rename, trash and restore", async () => {
  const db = new Map<string, unknown>();
  const rules = [{ from: "2026-12-07", plan: { type: "weekdays" as const, days: [1, 3, 5, 7] } }];
  let failed = false;
  Object.assign(globalThis, {
    nt: {
      id: async () => "id",
      storage: {
        keys: async () => [...db.keys()],
        get: async (k: string) => structuredClone(db.get(k)),
        set: async (k: string, v: unknown) => {
          if (failed) throw Error("offline");
          db.set(k, structuredClone(v));
        },
        remove: async (k: string) => {
          if (failed) throw Error("offline");
          db.delete(k);
        },
      },
    },
  });
  await addItem("gym", "chart-1", rules);
  await toggle("id", "2026-12-07");
  await read();
  assert.equal(db.size, 2);
  assert.deepEqual(live()[0].rules, rules);
  await updateItem(live()[0], { name: "Workout" });
  await removeItem(live()[0]);
  await read();
  assert.equal(live().length, 0);
  await restoreItem(trashed()[0]);
  await read();
  assert.deepEqual(live()[0].rules, rules);
  assert.equal(live()[0].name, "Workout");
  assert.equal(doneOf("id").has("2026-12-07"), true);
  db.set("c:id:2026-12-09", true);
  await read();
  assert.equal(doneOf("id").has("2026-12-09"), true);
  failed = true;
  await assert.rejects(toggle("id", "2026-12-09"));
  assert.equal(doneOf("id").has("2026-12-09"), true);
  await assert.rejects(toggle("id", "2026-12-11"));
  assert.equal(doneOf("id").has("2026-12-11"), false);
});
test("completion sound follows committed transitions, not taps, notes or failed writes", async () => {
  const sounds: string[] = [];
  let enabled: boolean | undefined;
  let fail = false;
  const ui = { sound: async (name: string) => { sounds.push(name); } };
  Object.assign(globalThis, { nt: {
    ui, id: async () => "sound-test",
    device: { storage: { get: async (key: string) => key === "checkin-sound" ? enabled : undefined } },
    storage: {
      keys: async () => [],
      set: async () => { if (fail) throw Error("offline"); },
    },
  } });
  await read();
  const date = "2026-12-07";
  await addItem("Reading", "chart-1", [{ from: date, plan: { type: "daily" } }]);
  const item = live()[0];
  const tap = () => toggle(item.id, date);
  await Promise.all([tap(), tap()]);
  assert.deepEqual(sounds, []);
  await Promise.all([tap(), tap(), tap()]);
  await record(item, date, { flag: "yes", note: "one\n- [ ] two" });
  await tap();
  await record(item, date, { flag: "skip" });
  fail = true;
  await assert.rejects(tap());
  assert.deepEqual(sounds, ["done"]);
  fail = false;
  item.goal = { unit: "pages", target: 5, max: false };
  await record(item, date, { value: 4 });
  await record(item, date, { value: 5 });
  await record(item, date, { value: 6 });
  assert.deepEqual(sounds, ["done", "done"]);
  enabled = false;
  await record(item, date, { value: 0 });
  await record(item, date, { value: 7 });
  assert.ok(doneOf(item.id).has(date));
  assert.deepEqual(sounds, ["done", "done"]);
  enabled = true;
  await record(item, date, { value: 0 });
  await record(item, date, { value: 7 });
  assert.deepEqual(sounds, ["done", "done", "done"]);
  ui.sound = async () => { throw Error("unavailable"); };
  await record(item, date, { value: 0 });
  await record(item, date, { value: 7 });
  assert.ok(doneOf(item.id).has(date));
});
test("dragging between equal ranks survives reload and keeps metadata intact", async () => {
  const db = new Map<string, unknown>();
  for (let i = 0; i < 4; i++) db.set("item:" + i, { createdAt: i, name: String(i), order: 1, color: "chart-1" });
  const before = structuredClone([...db.values()]);
  Object.assign(globalThis, {
    nt: {
      storage: {
        keys: async () => [...db.keys()],
        get: async (k: string) => db.get(k),
        set: async (k: string, v: unknown) => db.set(k, v),
      },
    },
  });
  await read();
  await moveItem(live()[3], live()[1], false);
  await read();
  assert.deepEqual(
    live().map((i) => i.name),
    ["0", "3", "1", "2"],
  );
  assert.deepEqual([...db.values()].slice(0, 4), before);
});
