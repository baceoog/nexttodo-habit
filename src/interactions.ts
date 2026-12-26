import { today } from "./date.ts";
import { goalOn } from "./records.ts";
import { conflicts, increment, live, logOf, observed, read, record, type Item } from "./store.ts";
import { button, el, tr } from "./ui.ts";

export const protectionKey = "protect-history";

export async function allowHistory(date: string) {
  if (date >= today()) return date === today();
  try {
    if (!await nt.device?.storage?.get(protectionKey)) return true;
    return await nt.ui.confirm(tr("确认修改 " + date + " 的打卡记录？", "Change the check-in for " + date + "?"));
  } catch {
    nt.ui.toast(tr("无法确认历史记录设置，未修改", "Could not verify history protection. No changes made."));
    return false;
  }
}

export async function countWithUndo(item: Item, date: string) {
  const id = item.id;
  const prior = logOf(id)[date] ?? {};
  const saving = increment(item, date);
  const expected = logOf(id)[date];
  await saving;
  const versions = observed(id, date);
  const unchanged = () => !conflicts.has("d:" + id + ":" + date) &&
    JSON.stringify(logOf(id)[date]) === JSON.stringify(expected) &&
    JSON.stringify(observed(id, date)) === JSON.stringify(versions);
  if (!unchanged() || versions.length !== 1) return;
  return async () => {
    if (!await read()) return false;
    const current = live().find(habit => habit.id === id);
    if (!current || !unchanged() || JSON.stringify(current.goal) !== JSON.stringify(item.goal)) return false;
    await record(current, date, prior, observed(id, date));
    return true;
  };
}

let generation = 0;
let bar: HTMLElement | undefined;
export async function quickCount(item: Item, date: string, refresh: () => void, panel?: HTMLElement) {
  const request = ++generation;
  bar?.remove();
  const undo = await countWithUndo(item, date);
  if (!undo || request !== generation || document.hidden) return;
  const message = el("div", "count-undo");
  bar = message;
  message.setAttribute("role", "status");
  const label = item.name + " · " + logOf(item.id)[date]?.value + (goalOn(item, date)?.unit ?? "");
  const action = button(tr("撤销", "Undo"), async () => {
    message.remove();
    try {
      if (date !== today() && !await allowHistory(date)) return;
      if (!await undo()) nt.ui.toast(tr("记录已变化，未撤销", "Record changed. Undo skipped."));
    } catch {
      nt.ui.toast(tr("撤销失败", "Could not undo"));
    } finally {
      refresh();
    }
  });
  message.append(el("span", "", label), action);
  (panel ?? document.body).append(message);
  setTimeout(() => message.remove(), 5000);
}
