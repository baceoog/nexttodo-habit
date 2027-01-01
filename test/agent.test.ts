import { test } from "node:test";
import assert from "node:assert/strict";
import { addHabit } from "../src/agent.ts";
import { today } from "../src/date.ts";
import { live, logOf } from "../src/store.ts";
import { refreshCard, widgetKey } from "../src/widget.ts";

test("agent creates daily and weekly habits and a numeric habit usable from the widget", async () => {
  const db = new Map<string, unknown>();
  let serial = 0;
  Object.assign(globalThis, { nt: {
    context: { language: "en" }, id: async () => ++serial,
    storage: {
      keys: async () => [...db.keys()], get: async (key: string) => structuredClone(db.get(key)),
      set: async (key: string, value: unknown) => { db.set(key, structuredClone(value)); },
    },
    cards: { list: async () => [], set: async () => {} },
  } });
  await addHabit({ name: " Read " });
  await addHabit({ name: "Run", weeklyDays: 3 });
  for (const args of [{ name: "Read" }, { name: " " }, { weeklyDays: 8 }, { weeklyDays: 2, target: 1 },
    { step: 1 }, { target: 0 }, { target: 2, step: 0.0001 }]) {
    await assert.rejects(addHabit({ name: "Water", ...args }));
  }
  assert.equal(db.size, 2);
  await addHabit({ name: "Water", target: 8, unit: "cups" });
  assert.deepEqual(live().map(item => item.rules?.[0].plan), [
    { type: "daily" }, { type: "weekly", target: 3 }, { type: "daily" },
  ]);
  db.set(widgetKey, ["3"]);
  await refreshCard({ card: "today", action: "add:" + today() + ":3:1" });
  assert.equal(logOf("3")[today()].value, 1);
});
