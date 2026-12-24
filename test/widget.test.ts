import { test } from "node:test";
import assert from "node:assert/strict";
import { today } from "../src/date.ts";
import { shift } from "../src/schedule.ts";
import { backupZip, readBackup, snapshot, restore } from "../src/backup.ts";
import { increment, live, read, logOf, doneOf, record, conflicts, historyFor } from "../src/store.ts";
import { todayCard, refreshCard, widgetKey } from "../src/widget.ts";
import { pack, validStep } from "../src/records.ts";
import { quarter } from "../src/archive.ts";

const date = today();
async function setup(step = 1, target = 8) {
  const item = { name: "水 <&>", color: "chart-1", createdAt: Date.now(), order: 1 };
  const db = new Map<string, unknown>([
    ["item:h", { ...item, goal: { step, target, max: false, unit: "杯" } }],
    ["item:b", { ...item, name: "Run", order: 2 }], [widgetKey, ["h", "b"]],
  ]);
  let card: ReturnType<typeof todayCard> = null;
  const sounds: string[] = [];
  const storage = {
    keys: async () => [...db.keys()], get: async (key: string) => structuredClone(db.get(key)),
    set: async (key: string, value: unknown) => { db.set(key, structuredClone(value)); },
  };
  let serial = 0;
  Object.assign(globalThis, { nt: { context: { language: "zh" }, storage, id: async () => "new" + ++serial,
    ui: { sound: (name: string) => sounds.push(name) },
    cards: { list: async () => card ? [{ name: "today", card }] : [], set: async (_: string, data: typeof card) => { card = data; } },
  } });
  await read();
  return { db, item: live()[0], sounds, card: () => card };
}

test("rapid fractional increments preserve notes, cross the goal once and survive a full backup", async () => {
  const { item, sounds } = await setup(0.1, 0.8);
  await record(item, date, { note: "private" });
  await Promise.all(Array.from({ length: 7 }, () => increment(item, date)));
  assert.equal(logOf("h")[date].value, 0.7);
  assert.equal(historyFor(item).status(date), "pending");
  await increment(item, date);
  assert.equal(historyFor(item).status(date), "done");
  await increment(item, date);
  assert.deepEqual(sounds, ["done"]);
  const backup = await readBackup(await backupZip(await snapshot()));
  assert.equal(backup![0].item.goal?.step, 0.1);
  assert.deepEqual(backup![0].log[date], { value: 0.9, note: "private" });
  assert.ok(!JSON.stringify(todayCard(["h"])).includes("private"));
  await restore(backup!, "replace", JSON.stringify(await snapshot()), () => {});
  await read();
  assert.equal(live()[0].goal?.step, 0.1);
  assert.equal(logOf(live()[0].id)[date].value, 0.9);
  for (const n of [0, -1, 0.0001, NaN, Infinity]) assert.equal(validStep(n), false);
  backup![0].item.goal!.step = -1;
  await assert.rejects(backupZip(backup!));
});

test("widget actions respect selection, date and explicit intent, including an over-target increment", async () => {
  const { card, db } = await setup(1, 2);
  const tap = (action: string) => refreshCard({ card: "today", action });
  await refreshCard();
  assert.match(card()!.html!, /水 &lt;&amp;&gt;/);
  assert.equal(card()!.value, "0/2");
  await tap("check:" + date + ":b");
  await tap("check:" + date + ":b");
  assert.ok(doneOf("b").has(date));
  await tap("add:" + shift(date, -1) + ":h:1");
  assert.equal(logOf("h")[date], undefined);
  for (let i = 1; i <= 3; i++) {
    await tap("add:" + date + ":h:1");
    assert.equal(card()!.value, i < 2 ? "1/2" : "2/2");
    assert.equal(logOf("h")[date].value, i);
  }
  await tap("clear:" + date + ":b");
  assert.equal(card()!.value, "1/2");
  db.set(widgetKey, []);
  await tap("add:" + date + ":h:1");
  assert.equal(card(), null);
  assert.equal(logOf("h")[date].value, 3);
});

test("manual numeric habits, skips and conflicts cannot be changed by a stale widget", async () => {
  const { item, db } = await setup();
  delete item.goal!.step;
  assert.doesNotMatch(todayCard(["h"])!.html!, /data-action/);
  item.goal!.step = 1;
  await record(item, date, { flag: "skip" });
  assert.equal(todayCard(["h"])!.value, "0/0");
  db.set("e:h:" + date + ":other", { value: 2 });
  await read();
  assert.ok(conflicts.size);
  const before = db.size;
  await refreshCard({ card: "today", action: "add:" + date + ":h:1" });
  assert.equal(db.size, before);
});

test("long names keep SVG actions within the 1.6 HTML budget and refresh preserves language", async () => {
  const { db, item, card } = await setup();
  const ids = Array.from({ length: 30 }, (_, i) => "x".repeat(32) + i);
  for (const id of ids) db.set("item:" + id, { ...db.get("item:h") as object, name: '&'.repeat(32), goal: { ...item.goal, unit: '&'.repeat(32) } });
  db.set(widgetKey, ids);
  await refreshCard();
  const html = card()!.html!;
  for (let anchor = 0; anchor < ids.length; anchor++) {
    assert.ok(Buffer.byteLength(todayCard(ids, date, true, anchor)!.html!) <= 16384);
  }
  assert.equal(html.match(/data-action="add:/g)?.length, 7);
  assert.equal(html.match(/<svg/g)?.length, 7);
  Object.assign(nt.context, { language: "en" });
  await refreshCard();
  assert.equal(card()!.title, "今日习惯");
});

test("paging preserves totals and current page, clamps after removal and resets overnight", async () => {
  const { db, card } = await setup();
  const ids = Array.from({ length: 11 }, (_, i) => "row" + i);
  ids.forEach((id, order) => db.set("item:" + id, { name: id, order, color: "chart-1", createdAt: Date.now() }));
  db.set(widgetKey, ids);
  const tap = (action: string) => refreshCard({ card: "today", action });
  await refreshCard();
  assert.equal(card()!.value, "0/11");
  assert.doesNotMatch(card()!.text, /row5/);
  for (const size of [1, 2, 4, 5, 7]) {
    const suffix = size === 5 ? "" : ":" + size;
    await tap("page:" + date + ":2" + suffix);
    assert.equal(card()!.text.split(" · ")[2], "○ row" + size);
    await tap("page:" + date + ":1" + suffix);
  }
  await tap("page:" + date + ":2");
  await tap("check:" + date + ":row5");
  await refreshCard();
  assert.match(card()!.text, /2[/]3 · ✓ row5/);
  await tap("page:" + date + ":3");
  assert.match(card()!.text, /3[/]3 · ○ row10/);
  assert.equal(card()!.value, "1/11");
  await tap("page:" + date + ":2");
  assert.match(card()!.text, /2[/]3/);
  card()!.text = card()!.text.replace(date, shift(date, -1));
  await tap("page:" + shift(date, -1) + ":2");
  assert.match(card()!.text, /1[/]3/);
  await tap("page:" + date + ":2");
  db.set(widgetKey, ids.slice(0, 5));
  await refreshCard();
  assert.doesNotMatch(card()!.html!, /habit-nav habit-page s5/);
  assert.doesNotMatch(card()!.text, /1[/]1/);
  assert.equal(card()!.value, "0/5");
});

test("new day starts at zero and failed saves restore the previous total", async () => {
  const { item } = await setup();
  await increment(item, date);
  const next = todayCard(["h"], shift(date, 1));
  assert.ok(next!.text.includes("0/≥8杯"));
  nt.storage.set = async () => { throw Error("quota"); };
  await assert.rejects(increment(item, date));
  assert.equal(logOf("h")[date].value, 1);
});

test("at least and at most show the right rule and count one day at the threshold", async () => {
  for (const max of [false, true]) {
    const { item } = await setup();
    item.goal!.max = max;
    for (let cups = 1; cups <= 10; cups++) {
      await increment(item, date);
      const card = todayCard([item.id])!;
      assert.ok(card.text.includes(cups + (max ? "/≤8杯" : "/≥8杯")));
      const done = max ? cups <= 8 : cups >= 8;
      assert.equal(card.value, done ? "1/1" : "0/1");
      assert.equal(historyFor(item).strength > 0, done);
    }
  }
});

test("daily taps skip old edits and archives while preserving today's notes and history", async () => {
  const { db, card } = await setup();
  const past = shift(date, -365);
  const archive = "a:h:" + quarter(past) + ":batch";
  const old = "e:h:" + shift(date, -1) + ":old";
  db.set(archive, { base: pack({ entries: { [past + ":first"]: { value: 8 } } }) });
  db.set(old, { value: 2 });
  db.set("e:h:" + date + ":note", { value: 7, note: "keep" });
  const get = nt.storage.get;
  const reads: string[] = [];
  nt.storage.get = async key => { reads.push(key); return get(key); };
  for (const action of ["check:" + date + ":b", "add:" + date + ":h:1", "add:" + date + ":h:1"]) {
    await refreshCard({ card: "today", action });
  }
  assert.equal(card()!.value, "2/2");
  assert.ok(!reads.includes(archive) && !reads.includes(old));
  await read();
  assert.deepEqual(logOf("h")[date], { value: 9, note: "keep" });
  assert.equal(logOf("h")[past].value, 8);
  assert.equal(logOf("h")[shift(date, -1)].value, 2);
});

test("widget retains history for rolling schedules and excludes a covered day", async () => {
  const { db, card } = await setup();
  const from = shift(date, -3);
  db.set("item:b", { ...db.get("item:b") as object, rules: [{ from, plan: { type: "interval", rolling: true, every: 3 } }] });
  db.set("e:b:" + shift(date, -1) + ":hit", { flag: "yes" });
  await refreshCard({ card: "today", action: "check:" + date + ":b" });
  assert.equal(card()!.value, "0/1");
  assert.equal(logOf("b")[date], undefined);
});

test("free count, maximum goals and disabled steps keep their existing rules", async () => {
  const { item } = await setup(1, 1);
  item.goal!.max = true;
  await increment(item, date);
  assert.equal(todayCard(["h"])!.value, "1/1");
  await increment(item, date);
  assert.equal(todayCard(["h"])!.value, "0/1");
  item.rules = [{ from: date, plan: { type: "free" } }];
  await increment(item, date);
  assert.equal(todayCard(["h"])!.value, "1/1");
  delete item.goal!.step;
  await assert.rejects(increment(item, date));
});
