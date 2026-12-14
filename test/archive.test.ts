import { test } from "node:test";
import assert from "node:assert/strict";
import { compact, nextRun, maintain, bytes } from "../src/archive.ts";
import { read, logOf, conflicts, record, live } from "../src/store.ts";
import { shift } from "../src/schedule.ts";

type DB = Record<string, unknown>;
const first = "2026-10-01";
const now = "2027-01-31";
function sample() {
  const data: DB = { "item:h": { name: "Habit", color: "chart-1", createdAt: 1, order: 0 } };
  for (let i = 0; i < 70; i++) data["e:h:" + shift(first, i) + ":0000000001-x" + i] = { flag: "yes" };
  return data;
}
function connect(data: DB) {
  const storage = {
    keys: async () => Object.keys(data),
    get: async (k: string) => structuredClone(data[k]),
    set: async (k: string, v: unknown) => {
      data[k] = structuredClone(v);
    },
    remove: async (k: string) => {
      delete data[k];
    },
  };
  Object.assign(globalThis, { nt: { storage } });
  return storage;
}
test("quarter boundaries, no early scan, and disabled maintenance", async () => {
  assert.deepEqual([now, "2027-05-01", "2027-07-31", "2027-10-31"].map(nextRun), [
    "2027-05-01",
    "2027-07-31",
    "2027-10-31",
    "2028-01-31",
  ]);
  const data: DB = { "archive-clock": { next: "2999-01-01" } };
  const storage = connect(data);
  storage.keys = async () => {
    throw Error("unexpected scan");
  };
  assert.equal(await maintain(), "idle");
  data["archive-clock"] = { next: "2001-01-01" };
  data["archive-off"] = true;
  assert.equal(await maintain(), "idle");
});
test("interrupted cleanup resumes, recent edits, old keys and tombstones survive", async () => {
  const data = sample();
  connect(data);
  data["c:h:2026-09-01"] = true;
  await read();
  const h = live()[0];
  await record(h, first, {});
  await record(h, "2027-01-03", { value: 0, note: "test" });
  await record(h, "2026-10-03", { flag: "skip", note: "备注" });
  const log = structuredClone(logOf("h"));
  const before = bytes(data);
  assert.equal(await compact("2027-01-30"), true);
  assert.equal(bytes(data), before);
  assert.equal(await compact(now), false);
  await read();
  assert.deepEqual(logOf("h"), log);
  assert.equal(await compact(now), false);
  assert.equal(await compact(now), true);
  assert.ok(bytes(data) < before);
  assert.equal(Object.keys(data).filter((k) => k.startsWith("e:")).length, 1);
  assert.equal(data["c:h:2026-09-01"], true);
  await read();
  assert.deepEqual(logOf("h"), log);
  await record(live()[0], first, { flag: "yes" });
  await read();
  assert.equal(logOf("h")[first].flag, "yes");
});
test("two offline snapshots merge, conflict survives until resolution, late deletion cannot undo it", async () => {
  const a = sample(),
    b = sample();
  for (const [db, note] of [
    [a, "A"],
    [b, "B"],
  ] as const) {
    connect(db);
    await read();
    await record(live()[0], first, { flag: "yes", note });
    if (note === "A") await record(live()[0], first, { flag: "yes", note: "A2" });
    await compact(now, false, 100);
  }
  const joined = { ...a, ...b };
  connect(joined);
  await read();
  assert.equal(conflicts.get("d:h:" + first)?.length, 2);
  assert.equal(Object.keys(logOf("h")).length, 70);
  await record(live()[0], first, {});
  Object.assign(joined, sample());
  await read();
  assert.equal(conflicts.size, 0);
  assert.equal(logOf("h")[first], undefined);
});
test("failed verification never removes input; identical snapshots share a batch key", async () => {
  const a = sample(),
    b = sample();
  const storage = connect(a);
  storage.set = async () => {};
  await assert.rejects(compact(now));
  assert.deepEqual(a, b);
  connect(a);
  await compact(now, false, 100);
  connect(b);
  await compact(now, false, 100);
  assert.deepEqual(a, b);
});
