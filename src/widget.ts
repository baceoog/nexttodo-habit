import { checkPath, pendingPath } from "./marks.ts";
import type { Card } from "@nexttodo/plugin";
import { today } from "./date.ts";
import { weekday } from "./schedule.ts";
import { independentToday, planOn } from "./records.ts";
import { syncReminders, updateReminders } from "./reminders.ts";
import { afterWrite, conflicts, doneOf, historyFor, increment, live, logOf, read, toggle, type Item } from "./store.ts";

export const widgetKey = "today-widget";
export const singleKey = "single-widget";
export const singleNames = ["single", "single2", "single3", "single4", "single5", "single6", "single7"];

const cardName = "today";
export function watchCardEdits() {
  let updates = Promise.resolve();
  afterWrite.add((id, reminder) => {
    if (reminder) void updateReminders();
    if (!nt.cards) return;
    updates = updates.then(async () => {
      const [ids, single] = await Promise.all([selectedIds(), selectedSingle()]);
      if (ids.includes(id) || single.includes(id)) await publish(ids, single);
    }).catch(() => {});
  });
}
const escape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export async function selectedIds(): Promise<string[]> {
  const ids = await nt.storage.get(widgetKey);
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

export async function selectedSingle(): Promise<string[]> {
  const value = await nt.storage.get(singleKey);
  const slots = Array.isArray(value) ? value : [value];
  return singleNames.map((_, index) => {
    const id = slots[index];
    return typeof id === "string" && slots.indexOf(id) === index ? id : "";
  });
}

export function assignSlots(previous: string[], selected: Set<string>) {
  if (selected.size > singleNames.length) throw Error("Too many widgets");
  const slots = singleNames.map((_, index) => selected.has(previous[index]) ? previous[index] : "");
  for (const id of selected) if (!slots.includes(id)) slots[slots.indexOf("")] = id;
  return slots;
}

function row(item: Item, date: string) {
  const { id, goal } = item;
  const plan = planOn(item, date);
  if (plan?.type === "weekdays" && !plan.days.includes(weekday(date))) return;
  const entry = logOf(id)[date];
  const free = plan?.type === "free";
  const conflict = conflicts.has("d:" + id + ":" + date);
  const done = !conflict && doneOf(id).has(date);
  const paused = item.pauses?.some(p => p.from <= date && (!p.to || p.to >= date));
  if (paused) return;
  const status = independentToday(item, date)
    ? entry?.flag === "auto" && !free ? "rest" : entry?.flag
    : historyFor(item, date).status(date);
  if (status === "inactive" || status === "skip" || (status === "off" && !free) ||
      (status === "rest" && !done && entry?.value === undefined)) return;
  const verb = goal ? (goal.step ? "add" : "") : done ? "clear" : "check";
  // Explicit intent and date make an old button harmless after midnight or a second tap.
  const intent = !conflict && verb ? [verb, date, id, ...(goal?.step ? [goal.step] : [])].join(":") : "";
  const amount = entry?.value ?? 0;
  const progress = goal ? amount + (free ? "" : (goal.max ? "/≤" : "/≥") + goal.target) + goal.unit : "";
  const action = intent && goal ? intent + ":" + amount : intent;
  return { item, action, intent, done, progress, conflict, free };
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
  const scheduled = entries.filter(entry => !entry.free);
  const count = scheduled.filter(entry => entry.done).length;
  const flexible = total > 0 && !scheduled.length;
  const value = flexible ? (zh ? "自由" : "Free") : count + "/" + scheduled.length;
  const progress = scheduled.length ? count / scheduled.length : 0;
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
    function arrow(to: number, label: string) {
      if (to < 1 || to > pages) return '<span class="habit-arrow"></span>';
      const action = "page:" + date + ":" + to + (size === 5 ? "" : ":" + size);
      const path = to < page ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7";
      const icon = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="' + path +
        '" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      return '<span class="habit-arrow" data-action="' + action + '" aria-label="' + label + '">' + icon + '</span>';
    }
    return '<span class="habit-nav habit-page s' + size + '">' + arrow(page - 1, zh ? "上一页" : "Previous") +
      page + '/' + pages + arrow(page + 1, zh ? "下一页" : "Next") + '</span>';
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
    '</b></div><div class="habit-track' + (flexible ? ' habit-free' : '') + '"><div class="habit-fill" style="width:' + progress * 100 + '%"></div></div>' +
    '<div class="habit-list">' + (body || empty) + '</div></div>';
  const text = Array.from(prefix + " · " + (lines.join(" · ") || empty)).slice(0, 190).join("");
  return { title, value, ...(flexible ? {} : { progress }), text, html };
}

export function singleCard(id: string, date = today(), zh = nt.context.language === "zh"): Card | null {
  const item = live().find(habit => habit.id === id && !habit.archived);
  if (!item) return null;
  const data = row(item, date);
  const name = Array.from(item.name).slice(0, 32).join("");
  const title = name.replace(/[\r\n]+/g, " ").slice(0, 20).replace(/[\uD800-\uDBFF]$/, "");
  const status = !data ? (zh ? "今日休息" : "Rest day") : data.conflict ? (zh ? "有冲突" : "Conflict") :
    data.done ? (zh ? "已完成" : "Done") : data.free ? (zh ? "自由打卡" : "Free") : (zh ? "待打卡" : "Pending");
  const detail = data?.progress && !data.conflict ? Array.from(data.progress).slice(0, 40).join("") : status;
  const action = data?.action ? '<span class="habit-act' + (data.done ? " habit-done" : "") +
    '" data-action="' + escape(data.action) + '" aria-label="' + (item.goal ? (zh ? "增加" : "Add") :
      data.done ? (zh ? "撤销" : "Undo") : (zh ? "打卡" : "Check in")) + '">' + glyph(!!item.goal, data.done) + '</span>' : "";
  const html = '<div class="habit-card habit-single"><div class="habit-info"><b class="habit-name">' + escape(name) +
    '</b><span class="habit-amount">' + escape(detail) + '</span></div>' + action + '</div>';
  return { title, value: status, text: date + " · " + name + " · " + detail, html };
}

export async function publish(ids: string[], single: string[], action?: string, cached?: { name: string; card: Card }[]) {
  // Only explicit archives invalidate a binding. A partial read can omit valid habits.
  const archived = new Set(live().filter(item => item.archived).map(item => item.id));
  if (ids.some(id => archived.has(id))) {
    if (JSON.stringify(await selectedIds()) !== JSON.stringify(ids)) return;
    ids = ids.filter(id => !archived.has(id));
    await nt.storage.set(widgetKey, ids);
  }
  if (single.some(id => archived.has(id))) {
    if (JSON.stringify(await selectedSingle()) !== JSON.stringify(single)) return;
    single = single.map(id => archived.has(id) ? "" : id);
    await nt.storage.set(singleKey, single);
  }
  const cards = cached ?? await nt.cards.list();
  const previous = cards.find(entry => entry.name === cardName)?.card;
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
  const changes: Record<string, Card | null> = {};
  function compare(name: string, before: Card | undefined, after: Card | null) {
    if (before?.title !== after?.title || before?.text !== after?.text || before?.html !== after?.html || before?.value !== after?.value) changes[name] = after;
  }
  compare(cardName, previous, next);
  singleNames.forEach((name, index) => {
    const prior = cards.find(entry => entry.name === name)?.card;
    const zh = prior?.value ? /[\u4e00-\u9fff]/.test(prior.value) : undefined;
    compare(name, prior, single[index] ? singleCard(single[index], date, zh) : null);
  });
  const names = Object.keys(changes);
  if (names.length === 1) await nt.cards.set(names[0], changes[names[0]]);
  else if (names.length) await nt.cards.set(changes);
}

export async function refreshCard(event?: { card: string; action: string }, count = 1) {
  if (!nt.cards || (event && event.card !== cardName && !singleNames.includes(event.card))) return;
  const [ids, single, cards] = await Promise.all([selectedIds(), selectedSingle(), nt.cards.list()]);
  const chosen = [...ids, ...single.filter(Boolean)];
  const date = today();
  if (chosen.length && !await read(chosen, date)) return;
  if (today() !== date) return refreshCard();
  if (event?.card === cardName && event.action.startsWith("page:")) return publish(ids, single, event.action, cards);
  let saved = false;
  let reminders: Promise<void> | undefined;
  if (event) {
    const parts = event.action.split(":");
    const id = parts[2];
    // Older widgets omit the displayed amount.
    const intent = parts[0] === "add" && parts.length === 5 && String(Number(parts[4])) === parts[4]
      ? parts.slice(0, 4).join(":") : event.action;
    const selected = event.card === cardName ? ids.includes(id) : single[singleNames.indexOf(event.card)] === id;
    const html = cards.find(card => card.name === event.card)?.card.html;
    const match = selected && rows([id], date).find(r => r.intent && r.intent === intent);
    if (match) {
      if (match.item.goal) {
        // A previous write can survive a failed card update and a background restart.
        // Compare the published amount, not the tap, so queued rapid taps still count.
        const prefix = 'data-action="' + escape(match.intent) + ':';
        if (html?.includes(prefix) && !html.includes('data-action="' + escape(match.action) + '"'))
          return publish(ids, single, undefined, cards);
        await increment(match.item, date, count);
      } else await toggle(match.item.id, date);
      saved = true;
      if (match.item.reminder) reminders = syncReminders(id).catch(() => {});
    }
  }
  try {
    await Promise.all([publish(ids, single, undefined, cards), reminders]);
  } catch (error) {
    if (!saved) throw error;
    // Re-read bindings and records, never replay an already committed tap.
    await refreshCard();
  }
}
