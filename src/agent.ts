import { today } from "./date.ts";
import { validStep, type Goal } from "./records.ts";
import { addItem, live, PALETTE, read } from "./store.ts";

export async function addHabit(args: Record<string, unknown>) {
  const zh = nt.context.language === "zh";
  const name = typeof args.name === "string" ? args.name.trim() : "";
  const { weeklyDays, target, unit = "", step = 1 } = args;
  if (!name || Array.from(name).length > 100) throw Error(zh ? "习惯名称无效" : "Invalid habit name");
  if (weeklyDays !== undefined && (typeof weeklyDays !== "number" || !Number.isInteger(weeklyDays) ||
      weeklyDays < 1 || weeklyDays > 7 || target !== undefined))
    throw Error(zh ? "每周目标须为 1 至 7 天，不能同时设置每日数值" : "Use 1–7 days a week without a daily amount");
  let goal: Goal | undefined;
  if (target !== undefined) {
    if (typeof target !== "number" || !Number.isFinite(target) || target <= 0 ||
        typeof unit !== "string" || Array.from(unit).length > 32 || typeof step !== "number" || !validStep(step))
      throw Error(zh ? "每日目标、单位或步长无效" : "Invalid daily amount, unit or increment");
    goal = { target, unit: unit.trim(), step, max: false };
  } else if (args.unit !== undefined || args.step !== undefined) {
    throw Error(zh ? "请指定每日目标数值" : "Specify the daily amount");
  }
  if (!await read()) throw Error(zh ? "数据已变化，请重试" : "Data changed, try again");
  const items = live();
  if (items.some(item => item.name === name)) throw Error(zh ? "名称已存在" : "Name already exists");
  const from = today();
  await addItem(name, PALETTE[items.length % PALETTE.length], [{
    from, plan: weeklyDays ? { type: "weekly", target: weeklyDays } : { type: "daily" },
  }], { goal });
  return { name, from };
}
