import { test } from "node:test";
import assert from "node:assert/strict";
import { eventStats, eventSummary, history, type Item } from "../src/records.ts";
import { revise } from "../src/schedule.ts";

const item: Item = { id: "a", name: "Trips", color: "chart-1", order: 1, createdAt: 1,
  rules: [{ from: "2026-12-01", plan: { type: "free" } }] };

test("free days never settle or become pending, including backfills", () => {
  const h = history(item, { "2026-12-02": { flag: "yes" } }, "2026-12-15");
  assert.equal(h.status("2026-11-01"), "off");
  assert.equal(h.status("2026-12-02"), "done");
  assert.equal(h.status("2026-12-15"), "off");
  assert.equal(h.results.size, 0);
  assert.equal(h.bestRuns.length, 0);
  assert.equal(h.strength, 0);
});
test("summary groups totals by the recorded unit without converting past values", () => {
  const water = { ...item, goal: { target: 500, unit: "ml", max: false,
    history: [{ before: "2026-12-10", target: 8, unit: "杯", max: false }] } };
  const stats = eventSummary(water, { "2026-12-09": { value: 2 }, "2026-12-10": { value: 500 },
    "2026-11-11": { value: 0.5 }, "2026-12-15": { value: 700 } }, "2026-12", "2026-12-10");
  assert.deepEqual(stats, { monthly: "2杯 · 500ml", annual: "2.5杯 · 500ml", total: "2.5杯 · 500ml", days: 0 });
});
test("sum daily totals across months and years, excluding notes and future dates", () => {
  assert.deepEqual(eventStats({
    "2025-01-01": {flag:"yes"}, "2026-11-01": {value:2}, "2026-12-01": {value:0.1},
    "2026-12-13": {value:0.2}, "2026-12-14": {note:"note"}, "2026-12-16": {value:1}
  }, "2026-12", "2026-12-15"), {monthly:0.3, annual:2.3, total:3.3, days:2});
  assert.equal(eventStats({}, "2026-12").days, null);
});
test("switching schedules respects numeric targets on scheduled dates only", () => {
  const rules = revise([{from:"2026-12-01", plan:{type:"daily"}}], {type:"free"}, "2026-12-02");
  const h = history({...item, rules:revise(rules,{type:"daily"},"2026-12-03"),
    goal:{max:false,target:5,unit:""}}, {"2026-12-01":{value:2},"2026-12-02":{value:2}}, "2026-12-03");
  assert.equal(h.status("2026-12-01"), "missed");
  assert.equal(h.status("2026-12-02"), "done");
  assert.equal(h.status("2026-12-03"), "pending");
});

test("free mode hides old misses and automatic checks without changing past rules", () => {
  const rules = revise([{from:"2026-12-01", plan:{type:"daily"}}], {type:"free"}, "2026-12-15");
  const h = history({...item, rules}, {"2026-12-02":{flag:"yes"}, "2026-12-03":{flag:"auto"}}, "2026-12-15");
  assert.equal(h.status("2026-12-01"), "off");
  assert.equal(h.status("2026-12-02"), "done");
  assert.equal(h.heat.get("2026-12-02"), 1);
  assert.equal(h.status("2026-12-03"), "off");
  assert.equal(h.status("2026-12-16"), "future");
  assert.equal(rules[0].plan.type, "daily");
});
