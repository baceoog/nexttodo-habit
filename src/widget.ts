import { checkPath, pendingPath } from "./marks.ts";
import type { Card } from "@nexttodo/plugin";
import { today } from "./date.ts";
import { independentToday, isFree } from "./records.ts";
import { afterWrite, conflicts, doneOf, historyFor, increment, live, logOf, read, toggle, type Item } from "./store.ts";

export const widgetKey = "today-widget";

const cardName = "today";
export function watchCardEdits() {
  if (!nt.cards) return;
  let updates = Promise.resolve();
  afterWrite.add(id => {
    updates = updates.then(async () => {
      const ids = await selectedIds();
      if (ids.includes(id)) await publish(ids);
    }).catch(() => {});
  });
}
const escape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export async function selectedIds(): Promise<string[]> {
  const ids = await nt.storage.get(widgetKey);
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

function row(item: Item, date: string) {
  const { id, goal } = item;
  const entry = logOf(id)[date];
  const free = isFree(item, date);
  const conflict = conflicts.has("d:" + id + ":" + date);
  const done = !conflict && doneOf(id).has(date);
  const paused = item.pauses?.some(p => p.from <= date && (!p.to || p.to >= date));
  if (paused) return;
  const status = independentToday(item, date)
    ? entry?.flag === "auto" && !free ? "rest" : entry?.flag
    : historyFor(item, date).status(date);
  if (status === "inactive" || status === "skip" || (status === "rest" && !done && entry?.value === undefined)) return;
  const verb = goal ? (goal.step ? "add" : "") : done ? "clear" : "check";
  // Explicit intent and date make an old button harmless after midnight or a second tap.
  const action = !conflict && verb ? [verb, date, id, ...(goal?.step ? [goal.step] : [])].join(":") : "";
  const amount = entry?.value ?? 0;
  const progress = goal ? amount + (free ? "" : (goal.max ? "/≤" : "/≥") + goal.target) + goal.unit : "";
  return { item, action, done, progress, conflict };
}

function rows(ids: string[], date: string) {
  const chosen = new Set(ids);
  return live().filter(item => !item.archived && chosen.has(item.id)).flatMap(item => {
    const data = row(item, date);
    return data ? [data] : [];
  });
}

const sizes = [1, 2, 4, 5, 7];

function glyph(add: boolean, done: boolean) {
  const path = add ? "M10.5 3h3v7.5H21v3h-7.5V21h-3v-7.5H3v-3h7.5Z" : done ? checkPath : pendingPath;
  const ink = add || done ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.6"';
  return '<svg width="21" height="21" viewBox="0 0 24 24"><path ' + ink + ' d="' + path + '"/></svg>';
}

export function todayCard(ids: string[], date = today(), zh = nt.context.language === "zh", anchor = 0, activeSize = 5): Card | null {
  if (!ids.length) return null;
  const entries = rows(ids, date);
  const title = zh ? "今日习惯" : "Today's habits";
  const total = entries.length;
  const count = entries.filter(r => r.done).length;
  const value = count + "/" + total;
  const progress = total ? count / total : 0;
  const empty = zh ? "今天暂无可打卡习惯" : "No habits scheduled today";
  // The host reports button actions but no viewport size. Share overlapping rows across layouts.
  const visible = new Map<number, string[]>();
  const lines: string[] = [];
  let prefix = date;
  const nav = sizes.map(size => {
    const pages = Math.max(1, Math.ceil(total / size));
    const page = Math.min(pages, Math.floor(anchor / size) + 1);
    const start = (page - 1) * size;
    for (let i = start; i < Math.min(total, start + size); i++) {
      if (!visible.has(i)) visible.set(i, []);
      visible.get(i)!.push("s" + size);
    }
    if (size === activeSize && pages > 1) prefix += " · " + page + "/" + pages + (size === 5 ? "" : " ×" + size);
    if (pages === 1) return "";
    function arrow(to: number, label: string, icon: string) {
      if (to < 1 || to > pages) return '<span class="habit-arrow"></span>';
      const action = "page:" + date + ":" + to + (size === 5 ? "" : ":" + size);
      return '<span class="habit-arrow" data-action="' + action + '" aria-label="' + label + '">' + icon + '</span>';
    }
    return '<span class="habit-nav habit-page s' + size + '">' + arrow(page - 1, zh ? "上一页" : "Previous", "‹") +
      page + '/' + pages + arrow(page + 1, zh ? "下一页" : "Next", "›") + '</span>';
  }).join("");
  const body = [...visible.keys()].sort((a, b) => a - b).map(i => {
    const { item, action, done, progress, conflict } = entries[i];
    const classes = visible.get(i)!;
    const name = Array.from(item.name).slice(0, 32).join("");
    const detail = conflict ? (zh ? "有冲突" : "Conflict") : Array.from(progress).slice(0, 32).join("");
    const symbol = conflict ? "!" : action ? glyph(!!item.goal?.step, done) : "›";
    const label = item.goal?.step ? (zh ? "增加 " : "Add ") + item.goal.step : done ? (zh ? "撤销" : "Undo") : (zh ? "打卡" : "Check in");
    const attrs = action ? ' data-action="' + escape(action) + '" aria-label="' + escape(label) + '"' : "";
    const color = /^#[a-f0-9]{6}$/i.test(item.color) ? item.color : /^chart-[1-5]$/.test(item.color) ? "var(--nt-" + item.color + ")" : "var(--nt-primary)";
    if (classes.includes("s" + activeSize)) lines.push((done ? "✓ " : "○ ") + name + (detail ? " " + detail : ""));
    return '<div class="habit-row habit-page ' + classes.join(' ') + '"><span class="habit-dot" style="color:' + color + '">●</span>' +
      '<span class="habit-info"><b class="habit-name">' + escape(name) + '</b>' +
      (detail ? '<span class="habit-amount">' + escape(detail) + '</span>' : '') + '</span>' +
      '<span class="habit-act' + (done ? ' habit-done' : '') + '"' + attrs + '>' + symbol + '</span></div>';
  }).join("");
  const html = '<div class="habit-card"><div class="habit-head"><b class="habit-title">' + escape(title) + '</b>' + nav + '<b>' + value +
    '</b></div><div class="habit-track"><div class="habit-fill" style="width:' + progress * 100 + '%"></div></div>' +
    '<div class="habit-list">' + (body || empty) + '</div></div>';
  const text = Array.from(prefix + " · " + (lines.join(" · ") || empty)).slice(0, 190).join("");
  return { title, value, progress, text, html };
}

export async function publish(ids: string[], action?: string) {
  const previous = (await nt.cards.list()).find(c => c.name === cardName)?.card;
  // A shared card must not flip languages on every refresh from a second device.
  const date = today();
  // The published page is shared by all views and expires at midnight.
  const saved = previous?.text.split(" · ");
  const info = saved?.[0] === date ? /^([0-9]+)[/][0-9]+(?: ×([0-9]+))?$/.exec(saved[1]) : null;
  let size = Number(info?.[2] ?? 5);
  let anchor = (Number(info?.[1] ?? 1) - 1) * size;
  if (action && /^page:[0-9-]+:[0-9]+(:[1247])?$/.test(action) && previous?.html?.includes('data-action="' + action + '"')) {
    const [, day, page, step] = action.split(":");
    if (day === date) {
      size = Number(step ?? 5);
      anchor = (Number(page) - 1) * size;
    }
  }
  const next = todayCard(ids, date, previous ? previous.title === "今日习惯" : undefined, anchor, size);
  if (!next && !previous) return;
  if (next && previous && (previous.text.slice(0, 10) > today() ||
      (previous.text === next.text && previous.html === next.html && previous.value === next.value))) return;
  await nt.cards.set(cardName, next);
}

export async function refreshCard(event?: { card: string; action: string }) {
  if (!nt.cards || (event && event.card !== cardName)) return;
  const ids = await selectedIds();
  const date = today();
  if (ids.length && !await read(ids, date)) return;
  if (today() !== date) return refreshCard();
  if (event?.action.startsWith("page:")) return publish(ids, event.action);
  if (event) {
    const id = event.action.split(":")[2];
    const match = ids.includes(id) && rows([id], date).find(r => r.action && r.action === event.action);
    if (match) {
      if (match.item.goal) await increment(match.item, date);
      else await toggle(match.item.id, date);
    }
  }
  await publish(ids);
}
