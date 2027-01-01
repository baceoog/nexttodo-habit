import { test } from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { readLoop, loopZip, unique } from "../src/loop.ts";
import { archivePauses, descriptionChanges, habitDescription, pack, effective, history, unpack, achieved, type Item, type Log } from "../src/records.ts";
import { read, record, logOf, doneOf, toggle } from "../src/store.ts";

const now = "2026-12-14";
const fixture = zipSync({
  "Habits.csv": strToU8(
    'Position,Name,Type,Question,Description,FrequencyNumerator,FrequencyDenominator,Color,Unit,Target Type,Target Value,Archived?\n001,签到,YES_NO,"第一行\n第二行",,1,3,#D32F2F,,,,false\n002,水,NUMERICAL,,,1,1,#aaaaaa,ml,AT_LEAST,300,true',
  ),
  "001/Checkmarks.csv": strToU8(
    'Date,Value,Notes\n2025-02-02,YES_AUTO,\n2025-02-03,YES_MANUAL,"a,""b""\nc"\n2025-02-04,SKIP,\n2025-02-05,NO,\n2026-12-15,YES_AUTO,',
  ),
  "001/Scores.csv": strToU8("Date,Score\n2025-02-03,0.8250"),
  "002 Water/Checkmarks.csv": strToU8("Date,Value,Notes\n2026-12-13,300125,\n2026-12-14,NO,zero"),
  "Checkmarks.csv": strToU8("Date,签到,水,\n2025-02-03,YES_MANUAL,UNKNOWN,"),
});
const items: Item[] = readLoop(fixture, now).map((item, index) => ({ ...item, id: String(index) }));
const habit = items[0];
const original = unpack(habit);
test("Loop reads per-habit notes and original scores, preserves flags but ignores automatic dates for the start", () => {
  assert.equal(habit.rules![0].from, "2025-02-03");
  assert.equal(original.entries["2025-02-03"].note, 'a,"b"\nc');
  assert.equal(original.scores?.["2025-02-03"], 0.825);
  assert.equal(original.question, "第一行\n第二行");
  const result = history(habit, original.entries, now);
  assert.equal(result.status("2025-02-02"), "rest");
  assert.equal(result.status("2025-02-04"), "skip");
  assert.equal(result.status("2025-02-05"), "missed");
  assert.equal(result.status("2026-12-15"), "future");
});
test("repeat imports skip normalized duplicates without matching longer names", () => {
  assert.equal(unique(items, items).length, 0);
  assert.equal(unique([...items, ...items], [{ name: "签到示例" }]).length, 2);
  assert.equal(unique(items, [{ name: " 签到 " }]).length, 1);
});
test("numeric values retain thousandths and explicit zero in a ZIP round trip", () => {
  assert.equal(items[1].archived, true);
  const logs = new Map(items.map((item) => [item.id, unpack(item).entries]));
  const copy = readLoop(loopZip(items, logs, now), now);
  assert.equal(logs.get("1")![now].value, 0);
  assert.equal(logs.get("1")!["2026-12-13"].value, 300.125);
  assert.deepEqual(unpack({ ...copy[1], id: "1" }).entries, logs.get("1"));
  assert.deepEqual(unpack({ ...copy[0], id: "0" }).entries, original.entries);
  assert.equal(achieved({ ...items[1], goal: { max: true, target: 1, unit: "ml" } }, { value: 0 }), true);
});
test("Loop export keeps edited multiline descriptions, cleared questions and imported scores", () => {
  const edited = { ...habit, question: "", description: '目标, "每天"\n第二行' };
  const [copy] = readLoop(loopZip([edited], new Map([[habit.id, original.entries]]), now), now);
  const saved = unpack({ ...copy, id: habit.id });
  assert.equal(saved.description, edited.description);
  assert.equal(saved.question, "");
  assert.equal(saved.scores?.["2025-02-03"], 0.825);
});
test("rolling ZIP exports future automatic marks and releases them after undo", () => {
  const item: Item = { ...habit, base: undefined, rules: [{ from: now, plan: { type: "interval", every: 10, rolling: true } }] };
  const log: Log = { [now]: { flag: "yes" } };
  const [copy] = readLoop(loopZip([item], new Map([[item.id, log]]), now), now);
  const imported = { ...copy, id: item.id };
  const entries = { ...unpack(imported).entries };
  assert.equal(Object.keys(entries).length, 10);
  assert.equal(entries["2026-12-23"].flag, "auto");
  delete entries[now];
  const undone = history(imported, entries, "2026-12-15");
  assert.equal(undone.nextDue, undefined);
  assert.equal(undone.status("2026-12-15"), "pending");
  const [again] = readLoop(loopZip([imported], new Map([[item.id, entries]]), now), now);
  assert.deepEqual(unpack({ ...again, id: item.id }).entries, {});
});
test("backfill extends statistics without shifting a fixed interval", () => {
  const fixed: Item = {
    ...habit,
    origin: undefined,
    base: undefined,
    rules: [{ from: "2025-02-05", plan: { type: "interval", every: 3, rolling: false } }],
  };
  const entries: Log = { "2025-02-01": { flag: "yes" } };
  assert.equal(effective(fixed, entries, now)[0].from, "2025-02-01");
  assert.equal(history(fixed, entries, now).status("2025-02-05"), "missed");
  assert.equal(history(fixed, entries, now).status("2025-02-06"), "rest");
});
test("archiving midweek does not award a partial week or break a streak, and resumes on the selected date", () => {
  const item: Item = { ...habit, base: undefined, rules: [{ from: "2026-12-07", plan: { type: "weekly", target: 3 } }] };
  const log: Log = {};
  for (const day of ["07", "08", "09", "14", "15"]) log["2026-12-" + day] = { flag: "yes" };
  const before = history(item, log, "2026-12-16");
  item.pauses = archivePauses(item, log, true, "2026-12-16");
  item.archived = true;
  const frozen = history(item, log, "2027-01-03");
  assert.deepEqual([...frozen.results], [["2026-12-09", true]]);
  assert.equal(frozen.strength, before.strength);
  assert.equal(frozen.streak, 1);
  item.pauses = archivePauses(item, log, false, "2027-01-04");
  item.archived = false;
  assert.equal(history(item, log, "2027-01-04").status("2027-01-04"), "pending");
  for (const day of ["04", "05", "06"]) log["2027-01-" + day] = { flag: "yes" };
  assert.equal(history(item, log, "2027-01-06").streak, 2);
  assert.equal(history(item, log, "2027-01-18").streak, 0);
});

test("archiving on Sunday preserves a weekly success already earned during a manual pause", () => {
  const item: Item = { ...habit, base: undefined, rules: [{ from: "2026-12-07", plan: { type: "weekly", target: 3 } }],
    pauses: [{ from: "2026-12-08" }] };
  const log: Log = { "2026-12-07": { flag: "yes" } };
  const before = history(item, log, "2026-12-13");
  assert.equal(before.streak, 1);
  item.pauses = archivePauses(item, log, true, "2026-12-13");
  item.archived = true;
  const frozen = history(item, log, "2027-01-01");
  assert.deepEqual([...frozen.results], [...before.results]);
  assert.equal(frozen.currentRun, undefined);
});

test("Loop export preserves a recorded amount even when the day is excused", () => {
  for (const archive of [true, false]) {
    const item = { ...items[1], base: undefined, archived: archive, pauses: [{ from: now, archive }] };
    const entry = { value: 123.45, note: "partial" };
    const [copy] = readLoop(loopZip([item], new Map([[item.id, { [now]: entry }]]), now), now);
    assert.deepEqual(unpack(copy).entries[now], entry);
  }
});

test("legacy archived habits keep past misses and stop after the last manual record", () => {
  const item: Item = { ...habit, archived: true, rules: [{ from: "2026-12-11", plan: { type: "daily" } }] };
  const h = history(item, { "2026-12-12": { flag: "yes" }, "2026-12-20": { flag: "auto" } }, "2027-01-05");
  assert.deepEqual([...h.results], [["2026-12-11", false], ["2026-12-12", true]]);
  assert.equal(h.streak, 1);
});

test("automatic start, pause and leave exclude untracked dates and preserve streaks", () => {
  const daily: Item = {
    ...habit,
    automatic: true,
    origin: undefined,
    base: undefined,
    rules: [{ from: "2025-01-01", plan: { type: "daily" } }],
    pauses: [{ from: "2026-12-12", to: "2026-12-13" }],
  };
  assert.equal(history(daily, {}, now).results.size, 0);
  const result = history(
    daily,
    { "2026-12-10": { flag: "yes" }, "2026-12-11": { flag: "skip" }, [now]: { flag: "yes" } },
    now,
  );
  assert.equal(result.streak, 2);
  assert.equal(result.trend.size, 2);
  assert.equal(result.status("2026-12-13"), "skip");
});
test("imported edits and undo survive reload without changing the original archive", async () => {
  const data: Record<string, unknown> = { "item:0": habit };
  Object.assign(globalThis, {
    nt: {
      storage: {
        keys: async () => Object.keys(data),
        get: async (key: string) => data[key],
        set: async (key: string, value: unknown) => (data[key] = value),
      },
    },
  });
  await read();
  await toggle("0", "2025-02-02");
  await read();
  await toggle("0", "2025-02-02");
  await read();
  assert.equal(logOf("0")["2025-02-02"].flag, "auto");
  await record(habit, "2025-02-03", {});
  await read();
  assert.equal(doneOf("0").has("2025-02-03"), false);
  await record(habit, "2025-02-03", { flag: "yes", note: "changed" });
  await read();
  assert.equal(logOf("0")["2025-02-03"].note, "changed");
  assert.deepEqual(unpack(habit), original);
});

test("combined description preserves Loop fields until edited, including explicit clears", () => {
  const original = { question: "Prompt", description: "First\nSecond", entries: {} };
  const item = { id: "1", name: "Sample", createdAt: 1, color: "chart-1", order: 1, base: pack(original) };
  assert.equal(habitDescription(item), "Prompt\nFirst\nSecond");
  assert.equal(habitDescription({ ...item, question: "" }), original.description);
  assert.equal(habitDescription({ ...item, description: "" }), original.question);
  assert.equal(habitDescription({ ...item, question: " First\r\nSecond " }), original.description);
  assert.deepEqual(descriptionChanges(item, habitDescription(item)), {});
  for (const value of ["New text", ""]) {
    const edited = { ...item, ...descriptionChanges(item, value) };
    assert.equal(habitDescription(edited), value);
    assert.deepEqual(unpack(edited), original);
    const exported = unpack(readLoop(loopZip([edited], new Map(), now), now)[0]);
    assert.equal(exported.description, value);
    assert.equal(exported.question, "");
  }
});
