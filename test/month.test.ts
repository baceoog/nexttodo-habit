import { test } from "node:test";
import assert from "node:assert/strict";
import { addMonths, calendarYear, daysIn, editorDays, monthDays, monthOf, monthStats, monthWeeks, pickerStart } from "../src/month.ts";

test("the picker follows the visible month and prefers a selected day", () => {
  const now = "2027-01-31";
  assert.equal(pickerStart("2026-02", "2026-02-18", now), "2026-02-18");
  assert.equal(pickerStart("2026-02", "2027-01-31", now), "2026-02-01");
  assert.equal(pickerStart("2027-01", undefined, now), now);
  assert.equal(pickerStart("2027-01", "2027-01-05", now), "2027-01-05");
});

test("manual year entry clamps complete years and cancels incomplete input", () => {
  const enter = (value: string) => calendarYear(value, "2020", "2026");
  assert.equal(enter("2015"), "2016");
  assert.equal(enter("2016"), "2016");
  assert.equal(enter("2023"), "2023");
  assert.equal(enter("2030"), "2026");
  for (const value of ["", "201", "abcd", "20155"]) assert.equal(enter(value), "2020");
});

const set = (...d: string[]) => new Set(d);

test("editor always displays six full weeks across short months and year boundaries", () => {
  for (const month of ["2021-02", "2026-08", "2026-09", "2026-12", "2028-02"]) {
    const days = editorDays(month);
    assert.equal(days.length, 42);
    assert.equal(days[0], monthWeeks(month)[0][0]);
    assert.deepEqual(days.filter(d => d.startsWith(month)), monthDays(month));
  }
  assert.equal(editorDays("2026-09").at(-1), "2026-10-11");
  assert.equal(editorDays("2026-12").at(-1), "2027-01-10");
});

test("a month is 28 to 31 days, December taken", () => {
  assert.equal(daysIn("2026-12"), 31);
  assert.equal(daysIn("2026-02"), 28);
  assert.equal(daysIn("2028-02"), 29);
  assert.equal(daysIn("2026-04"), 30);
  assert.equal(monthDays("2026-02").length, 28);
});

test("December 2026 starts on a Tuesday, so the first week shows 11/30", () => {
  const weeks = monthWeeks("2026-12");
  assert.equal(weeks[0][0], "2026-11-30");
  assert.equal(weeks[0][1], "2026-12-01");
  assert.equal(weeks.at(-1)!.at(-1), "2027-01-03");
  for (const w of weeks) assert.equal(w.length, 7);
});

test("a month starting on Monday has no leading blanks", () => {
  assert.equal(monthWeeks("2026-06")[0][0], "2026-06-01");
});

test("months move back and forth across a year end", () => {
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2026-01", -1), "2025-12");
  assert.equal(addMonths("2026-03", -14), "2025-01");
  assert.equal(monthOf(new Date(2026, 11, 12, 12)), "2026-12");
});

test("a finished month counts every day; the month running counts up to today", () => {
  const done = set("2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-11");
  // By the strength rule only the 4th reaches level 3: 0.6*(1-e^-4/7) + 0.4*(18/28) is over 0.5.
  const running = monthStats(done, "2026-12", "2026-12-01", "2026-12-11");
  assert.deepEqual(running, { done: 5, total: 11, longest: 4, dense: 1 });
  const past = monthStats(done, "2026-11", "2026-11-01", "2026-12-11");
  assert.deepEqual(past, { done: 0, total: 30, longest: 0, dense: 0 });
});

test("a run broken by a gap starts over", () => {
  const done = set("2026-12-01", "2026-12-02", "2026-12-04", "2026-12-05", "2026-12-06");
  const s = monthStats(done, "2026-12", "2026-12-01", "2026-12-31");
  assert.equal(s.longest, 3);
  assert.equal(s.done, 5);
  assert.equal(s.total, 31);
});
