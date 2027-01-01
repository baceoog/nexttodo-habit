import { test } from "node:test";
import assert from "node:assert/strict";
import { today } from "../src/date.ts";
import { shift, weekday } from "../src/schedule.ts";
import { backupZip, readBackup, snapshot, restore } from "../src/backup.ts";
import { increment, live, read, logOf, doneOf, record, conflicts, historyFor, updateItem } from "../src/store.ts";
import { todayCard, refreshCard, widgetKey, singleKey, selectedSingle, assignSlots } from "../src/widget.ts";
import { countWithUndo, allowHistory } from "../src/interactions.ts";
import { syncReminders, upcoming } from "../src/reminders.ts";
import { goalOn, pack, validStep } from "../src/records.ts";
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
  assert.equal(html.match(/<svg width="21"/g)?.length, 7);
  assert.equal(html.match(/<svg width="24"/g)?.length, 5);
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

test("free habits stay tappable without changing the scheduled completion rate", async () => {
  const { db, card } = await setup();
  db.set("item:h", { ...db.get("item:h") as object, rules: [{ from: date, plan: { type: "free" } }] });
  await refreshCard({ card: "today", action: "check:" + date + ":b" });
  assert.equal(card()!.value, "1/1");
  assert.equal(card()!.progress, 1);
  await refreshCard({ card: "today", action: "add:" + date + ":h:1" });
  assert.equal(logOf("h")[date].value, 1);
  assert.equal(card()!.value, "1/1");
});

test("queued widget additions keep fractional steps and write only once", async () => {
  const { db, card } = await setup(0.1, 0.3);
  await refreshCard({ card: "today", action: "add:" + date + ":h:0.1" }, 3);
  assert.equal(logOf("h")[date].value, 0.3);
  assert.equal([...db.keys()].filter(key => key.startsWith("e:h:")).length, 1);
  assert.equal(card()!.value, "1/2");
  await read();
  assert.equal(logOf("h")[date].value, 0.3);
});

test("single card and today share a write, reject stale taps and can be removed independently", async () => {
  const { db } = await setup();
  const cards = new Map();
  let writes = 0;
  nt.cards.list = async () => [...cards].map(([name, card]) => ({ name, card }));
  nt.cards.set = async (name, value) => {
    writes++;
    const changes = typeof name === "string" ? { [name]: value } : name;
    for (const [key, card] of Object.entries(changes)) card ? cards.set(key, card) : cards.delete(key);
  };
  db.set(singleKey, "h");
  await refreshCard();
  await refreshCard();
  assert.equal(writes, 1);
  const add = { card: "single", action: "add:" + date + ":h:1" };
  await refreshCard(add);
  assert.equal(writes, 2);
  for (const card of cards.values()) assert.match(card.text, /1\/≥8杯/);
  db.set(singleKey, "b");
  await refreshCard(add);
  assert.equal(logOf("h")[date].value, 1);
  db.set(widgetKey, []);
  await refreshCard({ card: "single", action: "check:" + date + ":b" });
  assert.ok(doneOf("b").has(date));
  assert.equal(cards.size, 1);
  assert.equal(cards.get("single").value, "已完成");
  db.set(singleKey, "");
  await refreshCard();
  assert.equal(cards.size, 0);
});

test("seven independent slots preserve the legacy binding and reject stale or cross-card actions", async () => {
  const { db } = await setup();
  db.set(singleKey, "h");
  const previous = await selectedSingle();
  assert.equal(previous[0], "h");
  const ids = ["h", "b", "c", "d", "e", "f", "g", "z"];
  for (const id of ids.slice(2)) db.set("item:" + id, { ...db.get("item:b") as object, name: id });
  assert.throws(() => assignSlots(previous, new Set(ids)));
  db.set(singleKey, assignSlots(previous, new Set(ids.slice(0, 7))));
  const cards = new Map();
  nt.cards.list = async () => [...cards].map(([name, card]) => ({ name, card }));
  nt.cards.set = async (name, value) => {
    const updates = typeof name === "string" ? { [name]: value } : name;
    for (const [key, card] of Object.entries(updates)) card ? cards.set(key, card) : cards.delete(key);
  };
  await refreshCard();
  assert.equal(cards.size, 8);
  assert.equal(cards.get("single7").title, "g");
  db.set(singleKey, assignSlots(await selectedSingle(), new Set(ids.filter(id => id !== "b"))));
  await refreshCard({ card: "single2", action: "check:" + date + ":b" });
  assert.equal(cards.get("single2").title, "z");
  assert.equal(cards.get("single7").title, "g");
  assert.ok(!doneOf("b").has(date));
  await refreshCard({ card: "single7", action: "check:" + date + ":g" });
  assert.ok(doneOf("g").has(date));
  db.set(singleKey, assignSlots(await selectedSingle(), new Set(["g"])));
  await refreshCard();
  assert.deepEqual([...cards.keys()].sort(), ["single7", "today"]);
});

test("quick undo restores only the last increment, keeps notes and refuses a newer edit", async () => {
  const { item } = await setup();
  await record(item, date, { value: 7, note: "private" });
  const operations = await Promise.all([countWithUndo(item, date), countWithUndo(item, date)]);
  assert.equal(logOf("h")[date].value, 9);
  assert.ok(await operations[1]!());
  assert.deepEqual(logOf("h")[date], { value: 8, note: "private" });
  const undo = await countWithUndo(item, date);
  await record(item, date, { value: 10, note: "changed" });
  assert.equal(await undo!(), false);
  assert.equal(logOf("h")[date].value, 10);
});

test("history confirmation applies only to past days and only when enabled", async () => {
  await setup();
  const past = shift(date, -1);
  assert.ok(await allowHistory(past));
  Object.assign(nt, { device: { storage: { get: async () => true } } });
  let calls = 0;
  nt.ui.confirm = async () => { calls++; return false; };
  assert.equal(await allowHistory(past), false);
  assert.equal(await allowHistory(date), true);
  assert.equal(calls, 1);
});

test("local reminder scheduling, cancellation, rescheduling, backup and device limits", async () => {
  const { item } = await setup();
  const clock = new Date(2040, 5, 10, 8);
  const day = "2040-06-10";
  const queue = new Map();
  let writes = 0;
  Object.assign(nt.context, { can: { notify: true } });
  nt.notify = {
    list: async () => [...queue.values()],
    schedule: async entry => { queue.set(entry.id, entry); writes++; },
    cancel: async id => { queue.delete(id); writes++; },
  };
  await updateItem(item, { reminder: "09:30" });
  const sync = () => syncReminders(undefined, clock);
  await sync();
  await sync();
  assert.equal(writes, 7);
  const id = "habit:h:" + day;
  assert.equal(queue.get(id).at, new Date(2040, 5, 10, 9, 30).getTime());
  await record(item, day, { value: 8, note: "private" });
  await sync();
  assert.ok(!queue.has(id));
  await record(item, day, { value: 7, note: "private" });
  await sync();
  assert.ok(queue.has(id));
  assert.ok(!JSON.stringify([...queue.values()]).includes("private"));
  const backup = await readBackup(await backupZip(await snapshot()));
  assert.equal(backup![0].item.reminder, "09:30");
  backup![0].item.reminder = "25:90";
  await assert.rejects(backupZip(backup!));
  assert.equal(upcoming(Array.from({ length: 25 }, (_, index) => ({ ...item, id: String(index) })), clock, 20).length, 20);
  assert.equal(upcoming([{ ...item, pauses: [{ from: day }] }], clock, 20).length, 0);
  assert.equal(upcoming([{ ...item, archived: true }], clock, 20).length, 0);
  await updateItem(live()[0], { reminder: undefined });
  await sync();
  assert.equal(queue.size, 0);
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

test("widget adds to restored totals in every import mode without losing notes or creating conflicts", async () => {
  for (const mode of ["new", "merge", "replace"] as const) {
    const { db, item, card } = await setup();
    await record(item, date, { value: 7, note: "keep" });
    const past = shift(date, -365);
    await record(item, past, { value: 4 });
    const backup = await readBackup(await backupZip(await snapshot()));
    if (mode === "new") db.clear();
    if (mode === "merge") for (const key of db.keys()) if (key.startsWith("e:")) db.delete(key);
    await restore(backup!, mode, JSON.stringify(await snapshot()), () => {});
    await read();
    const id = live()[0].id;
    db.set(widgetKey, [id]);
    await refreshCard();
    assert.match(card()!.text, /7\/≥8杯/);
    assert.equal(logOf(id)[past], undefined);
    await refreshCard({ card: "today", action: "add:" + date + ":" + id + ":1" });
    assert.equal(card()!.value, "1/1");
    await read();
    assert.equal(conflicts.size, 0);
    assert.deepEqual(logOf(id)[date], { value: 8, note: "keep" });
    assert.deepEqual(logOf(id)[past], { value: 4 });
  }
});

test("off-schedule weekdays reject stale buttons while free days stay available", async () => {
  const { db, card } = await setup();
  const from = shift(date, -7);
  db.set("item:b", { ...db.get("item:b") as object, rules: [{ from, plan: { type: "weekdays", days: [weekday(shift(date, 1))] } }] });
  db.set("item:h", { ...db.get("item:h") as object, rules: [{ from, plan: { type: "free" } }] });
  await refreshCard({ card: "today", action: "check:" + date + ":b" });
  assert.equal(logOf("b")[date], undefined);
  assert.equal(card()!.value, "自由");
  assert.match(card()!.html!, /data-action="add:/);
  db.set("e:b:" + date + ":extra", { flag: "yes" });
  await refreshCard();
  assert.equal(card()!.value, "自由");
  assert.ok(doneOf("b").has(date));
});

test("future card is replaced after clock correction without applying tomorrow's tap", async () => {
  const { card } = await setup();
  await refreshCard();
  const tomorrow = shift(date, 1);
  card()!.text = card()!.text.replace(date, tomorrow);
  await refreshCard({ card: "today", action: "add:" + tomorrow + ":h:1" });
  assert.ok(card()!.text.startsWith(date));
  assert.deepEqual(logOf("h"), {});
  await refreshCard({ card: "today", action: "add:" + date + ":h:1" });
  assert.equal(logOf("h")[date].value, 1);
});

test("target edits preserve prior days across subsequent edits and backup restore", async () => {
  const { item } = await setup();
  const yesterday = shift(date, -1);
  await record(item, yesterday, { value: 8, note: "old" });
  await record(item, date, { value: 8 });
  await updateItem(item, { goal: { ...item.goal!, target: 10 } });
  assert.ok(doneOf("h").has(yesterday));
  assert.ok(!doneOf("h").has(date));
  await updateItem(item, { goal: { unit: "ml", target: 6, max: true, step: 2 } });
  assert.equal(item.goal!.history!.length, 1);
  const backup = await readBackup(await backupZip(await snapshot()));
  await restore(backup!, "replace", JSON.stringify(await snapshot()), () => {});
  await read();
  const restored = live()[0];
  assert.equal(goalOn(restored, yesterday)?.target, 8);
  assert.equal(goalOn(restored, yesterday)?.unit, "杯");
  assert.equal(historyFor(restored).status(yesterday), "done");
  assert.equal(historyFor(restored).status(date), "pending");
  assert.equal(logOf(restored.id)[yesterday].note, "old");
  backup![0].item.goal!.history![0].before = "invalid";
  await assert.rejects(backupZip(backup!));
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
  assert.equal(todayCard(["h"])!.value, "自由");
  assert.equal(todayCard(["h"])!.progress, undefined);
  assert.ok(doneOf("h").has(date));
  delete item.goal!.step;
  await assert.rejects(increment(item, date));
});

test("retrying a failed card publish does not replay the increment", async () => {
  const { card } = await setup();
  await refreshCard();
  const set = nt.cards.set;
  let attempts = 0;
  nt.cards.set = async (...args) => {
    if (++attempts === 1) throw Error("offline");
    return set(...args);
  };
  const action = card()!.html!.match(/data-action="(add:[^"]+)"/)![1];
  await refreshCard({ card: "today", action });
  assert.equal(attempts, 2);
  assert.equal(logOf("h")[date].value, 1);
  assert.ok(card()!.text.includes("1/≥8"));
  await refreshCard({ card: "today", action }, 2);
  assert.equal(logOf("h")[date].value, 3);
});

for (const name of ["today", "single"]) {
  test(name + " refreshes an outdated amount after persistent publication failure", async () => {
    const { db, card } = await setup();
    if (name === "single") {
      db.set(widgetKey, []);
      db.set(singleKey, "h");
      nt.cards.list = async () => card() ? [{ name, card: card()! }] : [];
    }
    await refreshCard();
    const tap = () => refreshCard({ card: name, action: card()!.html!.match(/data-action="(add:[^"]+)"/)![1] });
    const set = nt.cards.set;
    nt.cards.set = async () => { throw Error("offline"); };
    await assert.rejects(tap(), /offline/);
    nt.cards.set = set;
    await tap();
    assert.equal(logOf("h")[date].value, 1);
    assert.ok(card()!.text.includes("1/≥8"));
    await tap();
    assert.equal(logOf("h")[date].value, 2);
  });
}

test("archiving unbinds both layouts without moving other slots or rebinding on restore", async () => {
  const { db, item } = await setup();
  db.set(singleKey, ["h", "", "b"]);
  db.set(widgetKey, ["h"]);
  const cards = new Map();
  nt.cards.list = async () => [...cards].map(([name, card]) => ({ name, card }));
  nt.cards.set = async (name, value) => {
    const changes = typeof name === "string" ? { [name]: value } : name;
    for (const [key, card] of Object.entries(changes)) card ? cards.set(key, card) : cards.delete(key);
  };
  await refreshCard();
  assert.equal(cards.size, 3);
  await updateItem(item, { archived: true });
  await refreshCard();
  assert.deepEqual(db.get(widgetKey), []);
  assert.deepEqual((await selectedSingle()).slice(0, 3), ["", "", "b"]);
  assert.deepEqual([...cards.keys()], ["single3"]);
  await updateItem(item, { archived: false });
  await refreshCard();
  assert.deepEqual([...cards.keys()], ["single3"]);
});
