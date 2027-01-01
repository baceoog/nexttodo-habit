import { test } from "node:test";
import assert from "node:assert/strict";
import { pickGroup, safePick } from "../src/ui.ts";

const at = { isConnected: true } as HTMLElement;
function host(...choices: (string | null)[]) {
  const menus: { options: { value: string; label: string }[]; value?: string }[] = [];
  const ui = {
    choose: async (options: { value: string; label: string }[], how: { value?: string }) => {
      menus.push({ options, value: how.value });
      return choices.shift() ?? null;
    },
    toast: () => {},
  };
  Object.assign(globalThis, { nt: { context: { language: "zh" }, ui } });
  return menus;
}

test("group names cannot collide with All or menu commands, and cancellation keeps the filter", async () => {
  const groups = ["all", "next", "所有分组"];
  const menus = host("0", "all", null);
  assert.equal(await pickGroup(at, groups, ""), "all");
  assert.equal(await pickGroup(at, groups, "all"), "");
  assert.equal(await pickGroup(at, groups, "next"), null);
  assert.deepEqual(menus.map(m => m.value), ["all", "0", "1"]);
  assert.deepEqual(menus[0].options.map(o => o.value), ["all", "0", "1", "2"]);
});

test("large menus keep full group names within host limits", async () => {
  const groups = Array.from({ length: 201 }, (_, i) => String(i) + "🌱".repeat(120));
  const menus = host("next", "next", "200", "prev", "99");
  assert.equal(await pickGroup(at, groups, ""), groups[200]);
  assert.equal(await pickGroup(at, groups, groups[200]), groups[99]);
  for (const { options } of menus) {
    assert.ok(options.length <= 100);
    assert.equal(new Set(options.map(o => o.value)).size, options.length);
    assert.ok(options.every(o => o.value && o.label && [...o.label].length <= 100));
  }
});

test("picker failures are caught and clearing a reminder still returns an empty string", async () => {
  host();
  assert.equal(await safePick(async () => { throw Error("refused"); }), null);
  assert.equal(await safePick(async () => ""), "");
});
