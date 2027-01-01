import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, revise, rulesFor, summary, shift, type Plan } from "../src/schedule.ts";

const start = "2026-12-07";
const date = (n: number) => shift(start, n - 1);
const hits = (...days: number[]) => new Set(days.map(date));
const gym: Plan = { type: "weekdays", days: [1, 3, 5, 7] };
const weekly: Plan = { type: "weekly", target: 4 };
const run = (plan: Plan, checks: Set<string>, n = 8) => evaluate([{ from: start, plan }], checks, date(n));
test("streak milestones retain the first qualifying date and follow corrections", () => {
  const checks = hits(1,2,3,4,5,6,7,9,10,11,12,13,14,15);
  const daily: Plan = { type: "daily" };
  assert.equal(run(daily, checks, 15).streakDates.get(7), date(7));
  checks.delete(date(3));
  assert.equal(run(daily, checks, 15).streakDates.get(7), date(15));
  assert.equal(run({ type: "free" }, checks, 15).streakDates.size, 0);
  const weeks = run({ type: "weekly", target: 1 }, hits(1,8,15,22,29,36,43), 43);
  assert.equal(weeks.streakDates.get(7), date(43));
});
test("Mon Wed Fri Sun: three rest days preserve a perfect streak and score", () => {
  const checks = hits(1, 3, 5, 7);
  const h = run(gym, checks);
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 8].map((n) => h.status(date(n))),
    ["done", "rest", "done", "rest", "done", "rest", "done", "pending"],
  );
  assert.deepEqual(summary(h, "2026-12", checks), { actual: 4, hits: 4, total: 4, rate: "100%" });
  assert.equal(h.streak, 4);
  const daily = run({ type: "daily" }, hits(1, 2, 3, 4), 5);
  assert.equal(h.strength, daily.strength);
  assert.equal(h.heat.get(date(7)), daily.heat.get(date(4)));
});
test("only the latest scheduled workout covers days off", () => {
  const checks = hits(1);
  const h = run(gym, checks, 6);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(n => h.status(date(n))),
    ["done", "rest", "missed", "off", "missed", "off"]);
  assert.equal(h.results.size, 3);
  checks.add(date(3));
  assert.equal(run(gym, checks).status(date(4)), "rest");
  assert.equal(run(gym, checks).status(date(6)), "off");
  checks.delete(date(3));
  assert.equal(evaluate([{ from: start, plan: gym }], checks, date(4), hits(), hits(4)).status(date(4)), "off");
});
test("weekday coverage crosses weeks and stops at skipped dates", () => {
  const plan: Plan = { type: "weekdays", days: [3, 5] };
  const h = evaluate([{ from: start, plan }], hits(5), date(11), hits(10));
  assert.equal(h.status(date(2)), "off");
  assert.equal(h.status(date(9)), "rest");
  assert.equal(h.status(date(11)), "off");
});
test("extra rest-day workout never repairs a missed Wednesday", () => {
  const checks = hits(1, 4, 5, 7);
  const h = run(gym, checks);
  assert.equal(h.status(date(4)), "extra");
  assert.equal(h.status(date(3)), "missed");
  assert.equal(h.streak, 2);
  assert.equal(summary(h, "2026-12", checks).rate, "75%");
  checks.add(date(3));
  assert.equal(run(gym, checks).streak, 4);
  checks.delete(date(3));
  assert.equal(run(gym, checks).streak, 2);
});
test("only close a pending day after midnight", () => {
  const h = run(gym, hits(1), 3);
  assert.equal(h.status(date(0)), "inactive");
  assert.equal(h.status(date(4)), "future");
  assert.equal(h.streak, 1);
  assert.equal(run(gym, hits(1), 4).streak, 0);
  assert.equal(summary(run(gym, hits(), 1), "2026-12", hits()).rate, "—");
});
test("a rolling ten-day check covers nine dates without settling or unlocking future dates", () => {
  const plan: Plan = { type: "interval", every: 10, rolling: true };
  const h = run(plan, hits(1), 1);
  assert.equal(h.nextDue, date(11));
  for (let n = 2; n <= 10; n++) {
    assert.equal(h.covered(date(n)), true);
    assert.equal(h.status(date(n)), "future");
    assert.equal(run(plan, hits(1), n).status(date(n)), "rest");
  }
  assert.equal(h.covered(date(11)), false);
  assert.equal(run(plan, hits(1), 11).status(date(11)), "pending");
  assert.equal(run(plan, hits(1), 10).results.size, 1);
  assert.equal(run(plan, hits(1, 6), 6).nextDue, date(16));
  assert.equal(run(plan, hits(), 1).nextDue, undefined);
  assert.equal(run(plan, hits(25), 25).nextDue, "2027-01-10");
});
test("fixed and rolling diverge after late completion", () => {
  const checks = hits(1, 5);
  const fixed = run({ type: "interval", every: 3, rolling: false }, checks);
  const rolling = run({ type: "interval", every: 3, rolling: true }, checks);
  assert.equal(fixed.status(date(5)), "extra");
  assert.equal(fixed.status(date(7)), "missed");
  assert.equal(rolling.status(date(5)), "done");
  assert.equal(rolling.status(date(7)), "rest");
  assert.equal(rolling.status(date(8)), "pending");
});
test("a weekly target edit preserves a completed week and applies next Monday", () => {
  const rules = revise([{ from: start, plan: weekly }], { type: "weekly", target: 1 }, date(5));
  const checks = hits(1, 2, 3, 4, 5, 8);
  const h = evaluate(rules, checks, date(8));
  assert.deepEqual([...h.results], [[date(4), true], [date(8), true]]);
  assert.equal(h.status(date(5)), "extra");
  assert.equal(h.streak, 2);
  assert.equal(h.best, 2);
  assert.equal(h.progress, "1/1");
});

test("weekly edits count earlier hits, preserve success and recompute on undo", () => {
  const lower = revise([{ from: start, plan: weekly }], { type: "weekly", target: 2 }, date(4));
  const rules = revise(lower, { type: "weekly", target: 3 }, date(5));
  const h = evaluate(rules, hits(1, 2), date(7));
  assert.equal(h.progress, "2/2");
  assert.deepEqual([...h.results], [[date(2), true]]);
  assert.equal(evaluate(rules, hits(1), date(7)).progress, "1/3");
  assert.deepEqual([...evaluate(rules, hits(1), date(8)).results], [[date(7), false]]);
});

test("a target change across a month boundary keeps one settlement on the original hit date", () => {
  const rules = revise([{ from: "2026-09-28", plan: { type: "weekly", target: 2 } }],
    { type: "weekly", target: 1 }, "2026-10-02");
  const checks = new Set(["2026-09-29", "2026-10-01", "2026-10-02"]);
  const h = evaluate(rules, checks, "2026-10-04");
  assert.deepEqual([...h.results], [["2026-10-01", true]]);
  assert.equal(h.streak, 1);
  assert.equal(summary(h, "2026-09", checks).total, 0);
  assert.equal(summary(h, "2026-10", checks).total, 1);
});

test("backfilling and undoing a cross-month week only move the actual achievement date", () => {
  const rules = [{ from: "2026-09-28", plan: { type: "weekly", target: 2 } as const }];
  const checks = new Set(["2026-09-29", "2026-10-01"]);
  for (const backfilled of [false, true, false]) {
    if (backfilled) checks.add("2026-09-30");
    else checks.delete("2026-09-30");
    const h = evaluate(rules, checks, "2026-10-01");
    assert.deepEqual([...h.results], [[backfilled ? "2026-09-30" : "2026-10-01", true]]);
    assert.deepEqual(summary(h, "2026-09", checks), { actual: backfilled ? 2 : 1, hits: 0, total: 0, rate: "—" });
    assert.deepEqual(summary(h, "2026-10", checks), { actual: 1, hits: 1, total: 1, rate: "100%" });
  }
});

test("cross-year successes and misses belong to Sunday, other plans keep their own dates", () => {
  const from = "2026-12-28";
  const checks = new Set([from, "2026-12-29"]);
  const week = { from, plan: { type: "weekly", target: 2 } as const };
  const h = evaluate([week], checks, "2027-01-11");
  assert.equal(summary(h, "2026-12", checks).rate, "—");
  assert.deepEqual(summary(h, "2027-01", checks), { actual: 0, hits: 1, total: 2, rate: "50%" });
  const missed = evaluate([week], new Set(), "2027-01-04");
  assert.equal(summary(missed, "2027-01", new Set()).rate, "0%");
  for (const plan of [{ type: "daily" }, { ...week.plan, period: 14 }] as const) {
    const other = evaluate([{ from, plan }], checks, "2026-12-29");
    assert.equal(summary(other, "2026-12", checks).rate, "100%");
  }
});

test("custom periods are not weeks and changing period length starts a separate streak", () => {
  const plan: Plan = { type: "weekly", period: 14, target: 2 };
  const history = run(plan, hits(1, 2, 15, 16), 28);
  assert.equal(history.weekly, false);
  assert.equal(history.period, 14);
  assert.equal(history.streak, 2);
  const changed = evaluate([{ from: start, plan }, { from: date(15), plan: weekly }], hits(1, 2, 15, 16, 17, 18), date(18));
  assert.equal(changed.weekly, true);
  assert.equal(changed.streak, 1);
  assert.equal(changed.best, 1);
  assert.equal(changed.results.size, 2);
});

test("weekly goal is pending until reached, then one success per week", () => {
  const checks = hits(1, 3, 5);
  assert.equal(run(weekly, checks, 7).results.size, 0);
  const failed = run(weekly, checks, 8);
  assert.equal(failed.results.get(date(7)), false);
  assert.equal(failed.status(date(7)), "missed");
  checks.add(date(6));
  const h = run(weekly, checks);
  assert.equal(h.status(date(2)), "rest");
  assert.equal(h.status(date(7)), "rest");
  assert.equal(h.streak, 1);
  assert.equal(h.progress, "0/4");
  checks.add(date(7));
  assert.equal(run(weekly, checks).status(date(7)), "extra");
  assert.equal(run(weekly, checks).results.size, 1);
});
test("a shortened first week cannot demand more check-ins than days available", () => {
  const h = evaluate([{ from: date(6), plan: weekly }], hits(6, 7), date(7));
  assert.equal(h.progress, "2/2");
  assert.equal(h.streak, 1);
});
test("editing or reverting a schedule does not rewrite prior weekdays", () => {
  const rules = [{ from: start, plan: gym }];
  const changed = revise(rules, { type: "daily" }, date(5));
  assert.equal(evaluate(changed, hits(), date(8)).status(date(4)), "off");
  assert.equal(evaluate(changed, hits(), date(8)).status(date(6)), "missed");
  assert.equal(revise(changed, { type: "daily" }, date(7)).length, 2);
  assert.equal(revise(changed, gym, date(5)).length, 2);
});
test("legacy check-ins before creation and future starts", () => {
  const old = rulesFor({ createdAt: new Date(2026, 11, 10).getTime() }, hits(1));
  assert.equal(old[0].from, start);
  assert.equal(old[0].plan.type, "daily");
  assert.equal(run(gym, hits(), 0).status(date(0)), "inactive");
});
test("intervals cross leap days and calendar years", () => {
  const plan: Plan = { type: "interval", every: 2, rolling: false };
  assert.equal(evaluate([{ from: "2028-02-28", plan }], new Set(), "2028-03-01").status("2028-03-01"), "pending");
  assert.equal(evaluate([{ from: "2026-12-31", plan }], new Set(), "2027-01-02").status("2027-01-01"), "rest");
});
test("best runs count planned successes, ignore leave and break on misses", () => {
  const h = evaluate([{ from: start, plan: gym }], hits(1, 5, 8, 10, 12), date(13), hits(3));
  assert.deepEqual(h.bestRuns, [
    { from: date(8), to: date(12), count: 3 },
    { from: date(1), to: date(5), count: 2 },
  ]);
  assert.equal(h.bestRuns[0], h.currentRun);
  const w = run(weekly, hits(1, 2, 3, 4, 8, 9, 10, 11), 14);
  assert.equal(w.weekly, true);
  assert.deepEqual(w.bestRuns, [{ from: date(4), to: date(11), count: 2 }]);
});
