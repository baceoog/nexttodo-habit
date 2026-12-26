import type { Notification } from "@nexttodo/plugin";
import { day, plus } from "./date.ts";
import { independentToday, isFree } from "./records.ts";
import { conflicts, doneOf, historyFor, live, logOf, type Item } from "./store.ts";

const prefix = "habit:";
const limit = 20;
export const canRemind = () => !!nt.context.can?.notify && !!nt.notify;

function due(item: Item, date: string) {
  if (doneOf(item.id).has(date) || conflicts.has("d:" + item.id + ":" + date)) return false;
  if (item.pauses?.some(pause => pause.from <= date && (!pause.to || date <= pause.to))) return false;
  const flag = logOf(item.id)[date]?.flag;
  if (flag === "skip" || flag === "no") return false;
  if (independentToday(item, date)) return flag !== "auto" || isFree(item, date);
  const status = historyFor(item, date).status(date);
  return status === "pending" || (status === "off" && isFree(item, date));
}

export function upcoming(items: Item[], now: Date, capacity: number): Notification[] {
  const enabled = items.filter(item => item.reminder && !item.archived && !item.deletedAt);
  const result: Notification[] = [];
  const zh = nt.context.language === "zh";
  for (let offset = 0; enabled.length && offset < 7 && result.length < capacity; offset++) {
    const date = day(plus(now, offset));
    for (const item of enabled) {
      const at = new Date(date + "T" + item.reminder + ":00").getTime();
      if (!(at > now.getTime()) || !due(item, date)) continue;
      result.push({
        id: prefix + item.id + ":" + date, at,
        title: zh ? "习惯提醒" : "Habit reminder",
        body: Array.from(item.name).slice(0, 400).join(""),
      });
    }
  }
  return result.sort((left, right) => left.at - right.at).slice(0, capacity);
}

let queue = Promise.resolve();
export function syncReminders(onlyId?: string, now = new Date()) {
  if (!canRemind()) return Promise.resolve();
  const run = queue.then(async () => {
    const pending = await nt.notify.list();
    const scope = onlyId ? prefix + onlyId + ":" : prefix;
    const existing = new Map(pending.filter(entry => entry.id.startsWith(scope)).map(entry => [entry.id, entry]));
    const items = live().filter(item => !onlyId || item.id === onlyId);
    const planned = upcoming(items, now, Math.max(0, limit - pending.length + existing.size));
    for (const id of existing.keys()) {
      if (!planned.some(entry => entry.id === id)) await nt.notify.cancel(id);
    }
    for (const entry of planned) {
      const previous = existing.get(entry.id);
      if (previous?.at === entry.at && previous.title === entry.title && previous.body === entry.body) continue;
      if (entry.at > Date.now()) await nt.notify.schedule(entry);
    }
  });
  queue = run.catch(() => {});
  return run;
}

export function updateReminders() {
  return syncReminders().catch(() => {
    void nt.ui.toast(nt.context.language === "zh" ? "提醒更新失败，请检查通知权限" : "Check notification permissions. Reminders could not be updated.");
  });
}
