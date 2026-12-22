import { test } from "node:test";
import assert from "node:assert/strict";
import {
  moveItem,
  addItem,
  doneOf,
  live,
  read,
  record,
  removeItem,
  restoreItem,
  toggle,
  trashed,
  updateItem,
} from "../src/store.ts";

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
