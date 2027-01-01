import { test } from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync, unzipSync } from "fflate";
import { backupZip, readBackup, snapshot, preview, restore } from "../src/backup.ts";
import { digest, compact } from "../src/archive.ts";
import { pack } from "../src/records.ts";
import { loopZip, readLoop } from "../src/loop.ts";
import { historyFor, live, state, trashed, logOf, record, read, updateItem } from "../src/store.ts";
import { today } from "../src/date.ts";
import { shift } from "../src/schedule.ts";

const day = "2025-10-01";
function setup() {
  const db = new Map<string, unknown>();
  let id = 0;
  const storage = {
    keys: async () => [...db.keys()],
    get: async (k: string) => structuredClone(db.get(k)),
    set: async (k: string, v: unknown) => {
      db.set(k, structuredClone(v));
    },
    remove: async (k: string) => {
      db.delete(k);
    },
  };
  Object.assign(globalThis, { nt: { storage, id: async () => "fresh" + ++id } });
  const item = {
    color: "chart-2",
    name: "A",
    group: "sample",
    homeStat: "days",
    freeIcon: "moon",
    createdAt: 1,
    order: 2,
    description: "记录",
    rules: [
      { from: day, plan: { type: "weekdays", days: [1, 3, 5, 7] } },
      { from: "2026-01-01", plan: { type: "free" } },
    ],
    pauses: [{ from: "2025-11-01", to: "2025-11-04" }],
    origin: "Loop",
    base: pack({ entries: { [day]: { flag: "yes" }, "2025-10-02": { flag: "auto" } }, scores: { [day]: 0.7 } }),
  };
  db.set("item:a", item);
  db.set("item:b", { ...item, name: "B", archived: true, order: 1, goal: { unit: "km", max: false, target: 1 } });
  db.set("item:c", { ...item, name: "C", deletedAt: Date.now() });
  db.set("e:a:" + day + ":rev", {});
  db.set("d:b:" + day, { value: 1.235, note: "ü,🌱" });
  db.set("c:a:2025-10-03", true);
  db.set("o:a", 0);
  return { db, storage, item };
}
const noop = () => {};
test("archive survives reload and full restore, without closing a manual pause", async () => {
  const { db } = setup();
  db.clear();
  const now = today();
  const before = shift(now, -1);
  db.set("item:a", { name: "Walk", createdAt: 1, order: 1, color: "chart-1",
    rules: [{ from: before, plan: { type: "daily" } }] });
  db.set("c:a:" + before, true);
  await read();
  await updateItem(live()[0], { archived: true });
  await read();
  assert.equal(historyFor(live()[0], shift(now, 30)).streak, 1);
  const data = (await readBackup(await backupZip(await snapshot())))!;
  db.clear();
  await restore(data, "replace", "[]", noop);
  await read();
  const item = live()[0];
  assert.equal(historyFor(item, shift(now, 30)).results.size, 1);
  await updateItem(item, { archived: false });
  assert.equal(historyFor(item).status(now), "pending");
  await updateItem(item, { pauses: [{ from: now }] });
  await updateItem(item, { archived: true });
  await updateItem(item, { archived: false });
  assert.deepEqual(item.pauses, [{ from: now }]);
});
test("full backup round trip preserves Loop flags, cleared days, archives, pauses, free, order and numbers", async () => {
  const { db } = setup();
  await compact("2026-12-01", true);
  const orig = await snapshot();
  const data = (await readBackup(await backupZip(orig)))!;
  assert.equal(data.length, 2);
  db.clear();
  await restore(data, "replace", "[]", noop);
  assert.deepEqual(await snapshot(), orig);
  await record(live()[0], day, { flag: "yes" });
  await read();
  assert.equal(logOf(live()[0].id)[day].flag, "yes");
  await compact("2026-12-01", true);
});
test("default skips normalized duplicates, merge retains edits and explicitly cleared dates", async () => {
  const { db } = setup();
  const data = await snapshot();
  data[0].item.name = " Ａ ";
  data[0].log[day] = { flag: "yes" };
  data[0].cleared = [];
  data[0].log["2025-10-02"] = { note: "foreign" };
  data[0].log["2025-10-09"] = { note: "new" };
  db.delete("item:b");
  const expected = JSON.stringify(await snapshot());
  assert.equal(preview(data, "new").length, 1);
  await restore(data, "merge", expected, noop);
  await read();
  assert.equal(live().length, 2);
  assert.equal(logOf("a")[day], undefined);
  assert.equal(logOf("a")["2025-10-02"].flag, "auto");
  assert.equal(logOf("a")["2025-10-09"].note, "new");
  assert.deepEqual(preview(data, "merge"), []);
});
test("Loop is auto detected and malformed, tampered or future backups fail closed", async () => {
  setup();
  const data = await snapshot();
  const loop = loopZip(live(), state.logs);
  assert.equal(await readBackup(loop), undefined);
  assert.equal(readLoop(loop).length, 2);
  const f = unzipSync(await backupZip(data));
  f["checksum.txt"][0] ^= 1;
  await assert.rejects(readBackup(zipSync(f)));
  const payload = JSON.stringify({ format: "nexttodo-habit", version: 2, habits: data });
  await assert.rejects(
    readBackup(zipSync({ "habit-tracker.json": strToU8(payload), "checksum.txt": strToU8(await digest(payload)) })),
  );
  data[0].item.rules![0].from = "2026-02-30";
  await assert.rejects(backupZip(data));
  await assert.rejects(backupZip([]));
});
test("replace keeps old habits recoverable and verifies new ones", async () => {
  setup();
  const data = await snapshot();
  await restore(data, "replace", JSON.stringify(data), noop);
  assert.deepEqual(await snapshot(), data);
  assert.equal(trashed().length, 3);
});
test("stale preview, quota and unresolved edits block writes", async () => {
  const { db } = setup();
  const data = await snapshot(),
    expected = JSON.stringify(data);
  db.set("o:a", 25);
  await assert.rejects(restore(data, "replace", expected, noop), /Data changed/);
  db.set("o:a", 0);
  db.set("padding", "x".repeat(1000000));
  await assert.rejects(restore(data, "replace", expected, noop), /space/);
  db.set("e:a:" + day + ":peer", { flag: "yes" });
  await assert.rejects(snapshot(), /conflicting/);
  assert.equal(live().length, 2);
});
test("failure retiring originals restores previous items", async () => {
  const { db, storage } = setup();
  const data = await snapshot(),
    old = new Map(db);
  const set = storage.set;
  storage.set = async (k, v) => {
    if (k === "item:b") throw Error("offline");
    await set(k, v);
  };
  await assert.rejects(restore(data, "replace", JSON.stringify(data), noop), /Interrupted/);
  assert.deepEqual(db, old);
  await read();
  assert.equal(live().length, 2);
});
test("concurrent edits during staging prevent retiring existing habits", async () => {
  const { db } = setup();
  const data = await snapshot();
  await assert.rejects(
    restore(data, "replace", JSON.stringify(data), () => db.set("e:a:2025-12-31:new", { flag: "yes" })),
  );
  await read();
  assert.ok(live().some((i) => i.id === "a"));
});

test("rapid taps survive refresh, coalesce, and roll back only the failed write", async () => {
  const { db, storage } = setup();
  const { toggle, doneOf, conflicts } = await import("../src/store.ts");
  await read();
  const d = "2026-12-13";
  const set = storage.set;
  let fail = false;
  let release!: () => void;
  storage.set = async (key, value) => {
    await new Promise<void>(resolve => { release = resolve; });
    if (fail) throw Error("offline");
    await set(key, value);
  };
  const first = toggle("a", d);
  const second = toggle("a", d);
  await read();
  assert.equal(doneOf("a").has(d), false);
  const third = toggle("a", d);
  release();
  await Promise.all([first, second, third]);
  await read();
  assert.equal(doneOf("a").has(d), true);
  assert.equal([...db.keys()].filter(k => k.startsWith("e:a:" + d)).length, 1);
  for (fail of [false, true]) {
    const task = toggle("a", d);
    toggle("a", d);
    const firstRelease = release;
    const shouldFail = fail;
    fail = false;
    firstRelease();
    await new Promise(resolve => setTimeout(resolve, 0));
    fail = shouldFail;
    release();
    if (fail) await assert.rejects(task, /offline/);
    else await task;
    assert.equal(doneOf("a").has(d), !fail);
    await read();
    assert.equal(doneOf("a").has(d), !fail);
    assert.equal(conflicts.size, 0);
  }
});

test("rollback keeps a new copy touched by another device", async () => {
  const { db, storage } = setup();
  const data = await snapshot();
  const set = storage.set;
  storage.set = async (key, value) => {
    if (key === "item:b") throw Error("offline");
    await set(key, value);
    if (key === "item:fresh1") db.set("c:fresh1:2026-12-12", true);
  };
  await assert.rejects(restore(data, "replace", JSON.stringify(data), noop), /Interrupted/);
  assert.ok(db.has("item:fresh1"));
  assert.ok(db.has("c:fresh1:2026-12-12"));
  assert.ok(!db.has("item:fresh2"));
});
