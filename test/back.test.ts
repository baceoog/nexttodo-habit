import { test } from "node:test";
import assert from "node:assert/strict";
import { backLayer, guardChanges } from "../src/back.ts";

function mock() {
  const stack = new Set<() => void>();
  const ui = {
    onBack(fn: () => void) {
      stack.add(fn);
      return () => stack.delete(fn);
    },
    confirm: async () => false,
  };
  Object.assign(globalThis, { nt: { ui, context: { language: "zh" } } });
  return {
    ui,
    stack,
    back() {
      const fn = [...stack].at(-1)!;
      stack.delete(fn);
      fn();
    },
  };
}

test("native back consumes one layer and manual release leaves no handler", () => {
  const { stack, back } = mock();
  const detail = backLayer("Detail", () => assert.fail("unexpected pop"));
  const edit = backLayer("Edit", () => edit());
  back();
  assert.equal(stack.size, 1);
  detail();
  assert.equal(stack.size, 0);
});

test("cancelled discard keeps the layer; confirming releases it", async () => {
  const { ui, stack, back } = mock();
  const dismiss = guardChanges(
    () => release(),
    () => true,
    () => false,
  );
  const release = backLayer("Draft", dismiss);
  back();
  await Promise.resolve();
  assert.equal(stack.size, 1);
  ui.confirm = async () => true;
  back();
  await Promise.resolve();
  assert.equal(stack.size, 0);
});

test("old host, busy save and unchanged draft", async () => {
  Object.assign(globalThis, { nt: { ui: {} } });
  let closed = 0;
  const release = backLayer("Old", () => closed++);
  release();
  let busy = true;
  const cancel = guardChanges(
    () => closed++,
    () => false,
    () => busy,
  );
  await cancel();
  assert.equal(closed, 0);
  busy = false;
  await cancel();
  assert.equal(closed, 1);
});
