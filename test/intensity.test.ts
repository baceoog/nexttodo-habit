import { test } from "node:test";
import assert from "node:assert/strict";
import { day, parse, plus } from "../src/date.ts";
import { level, scoreSeries, scoresFor, streakAt } from "../src/intensity.ts";

const ones = (n: number) => Array<boolean>(n).fill(true);
const prev = (d: string) => day(plus(parse(d), -1));
const last = (a: number[]) => a[a.length - 1];

test("a day not checked in scores 0", () => {
  assert.deepEqual(scoreSeries([false, false, false]), [0, 0, 0]);
});

test("the first day of a streak is level 1", () => {
  const [s] = scoreSeries([true]);
  assert.ok(Math.abs(s - 0.6 * (1 - Math.exp(-1 / 7))) < 1e-9);
  assert.equal(level(s), 1);
});

test("scores rise along a streak and 7 days reach level 4", () => {
  const s = scoreSeries(ones(7));
  for (let i = 1; i < s.length; i++) assert.ok(s[i] > s[i - 1]);
  assert.equal(level(last(s)), 4);
});

test("30 days in a row come close to 1 and stay under it", () => {
  const s = last(scoreSeries(ones(30)));
  assert.ok(s > 0.98 && s < 1);
});

test("a break resets the streak but the density keeps the day above a fresh start", () => {
  const s = scoreSeries([...ones(10), false, true]);
  const fresh = scoreSeries([true])[0];
  assert.equal(s[10], 0);
  assert.ok(last(s) < s[9]);
  assert.ok(last(s) > fresh);
});

test("later days never change earlier scores", () => {
  const a = scoreSeries([true, true, false]);
  const b = scoreSeries([true, true, true]);
  assert.deepEqual(a.slice(0, 2), b.slice(0, 2));
});

test("levels split at 0.25, 0.5 and 0.75", () => {
  assert.deepEqual([0, 0.01, 0.249, 0.25, 0.5, 0.75, 1].map(level), [0, 1, 1, 2, 3, 4, 4]);
});

test("dates run across a month end", () => {
  const done = new Set(["2026-02-27", "2026-02-28", "2026-03-01"]);
  assert.equal(streakAt(done, "2026-03-01", prev), 3);
  assert.equal(streakAt(done, "2026-03-02", prev), 0);
  const m = scoresFor(done, "2026-02-26", "2026-03-02");
  assert.deepEqual([...m.keys()], ["2026-02-26", "2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  assert.equal(m.get("2026-02-26"), 0);
  assert.ok(m.get("2026-03-01")! > m.get("2026-02-27")!);
});
