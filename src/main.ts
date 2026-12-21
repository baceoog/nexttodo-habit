import { backLayer } from "./back";
import { sortable } from "./sort";
import { maintain } from "./archive";
import "./style.css";
import { drawAtMidnight, today } from "./date";
import { editor } from "./editor";
import { inksFor } from "./ink";
import { level } from "./intensity";
import { monthNav } from "./month-nav";
import { monthWeeks } from "./month";
import { shift, summary, weekday, type History, type Status } from "./schedule";
import { conflicts, colorVar, doneOf, live, read, toggle, type Item, historyFor, logOf, updateItem } from "./store";
import { effective, eventStats, habitDescription } from "./records";
import { journal, popup } from "./journal";
import { insights } from "./insights";
import { button, describe, el, mark, statusName, tr, week } from "./ui";

const root = document.querySelector("main")!;
let active = "",
  editing = false,
  offset = 0;
let picked: string | undefined;
let month = today().slice(0, 7);
let group = "";
let archived = false;
let recordMode = false;
let listTop = 0;
let slide: Animation | undefined;

// Commit the page and native back layer synchronously. An interrupted slide never owns navigation.
function navigate(direction: "push" | "pop", render: () => void) {
  if (direction === "push" && !active) {
    listTop = root.querySelector(".matrix")?.scrollTop ?? 0;
    offset = root.querySelector(".scroll")?.scrollLeft ?? offset;
  }
  render();
  const matrix = root.querySelector(".matrix");
  if (matrix) matrix.scrollTop = listTop;
  document.documentElement.scrollTop = 0;

  try {
    slide?.cancel();
    slide = undefined;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !root.animate) return;
    slide = root.animate(
      [{ transform: direction === "push" ? "translateX(100%)" : "translateX(-28%)", opacity: 0.6 },
       { transform: "none", opacity: 1 }],
      { duration: 250, easing: "cubic-bezier(.2, 0, 0, 1)" },
    );
    // Cancelling a running Web Animation rejects its finished promise.
    void slide.finished.catch(() => {});
  } catch {
    // Older WebViews can reject animation setup. The destination is already visible.
    slide = undefined;
  }
}

let releaseDetail: (() => void) | undefined;
function leaveDetail() {
  if (editing || !active || document.querySelector("dialog[open]")) return;
  releaseDetail?.();
  releaseDetail = undefined;
  navigate("pop", () => {
    active = "";
    recordMode = false;
    draw();
  });
}

function edit(item?: Item) {
  if (editing) return;
  navigate("push", () => {
    refreshOverview = undefined;
    editing = true;
    root.className = "";
    const exit = () => navigate("pop", () => {
      editing = false;
      draw();
    });
    editor(root, exit, item);
  });
}
let refreshOverview: ((id?: string, date?: string) => void) | undefined;

function redrawCheck(item: Item, date?: string) {
  if (refreshOverview) refreshOverview(item.id, date);
  else draw();
}

function sparkleIcon() {
  const icon = el("i", "event-icon");
  icon.innerHTML = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor">' +
    '<path d="M11.2 1.4Q12 -1.4 12.8 1.4C14.4 8.1 15.9 9.6 22.6 11.2Q25.4 12 22.6 12.8C15.9 14.4 14.4 15.9 12.8 22.6Q12 25.4 11.2 22.6C9.6 15.9 8.1 14.4 1.4 12.8Q-1.4 12 1.4 11.2C8.1 9.6 9.6 8.1 11.2 1.4Z"/></svg>';
  return icon;
}

function animateCheck(b: HTMLButtonElement, before: HTMLButtonElement, date: string) {
  const icon = b.firstElementChild;
  if (b.dataset.date === date && b.ariaPressed === "true") {
    icon?.animate([{ transform: "scale(.55)", opacity: 0 }, { transform: "scale(1.12)" }, { transform: "scale(1)", opacity: 1 }], { duration: 220, easing: "ease-out" });
  } else if (b.dataset.date === date && before.ariaPressed === "true" && before.firstElementChild) {
    const ghost = before.firstElementChild;
    ghost.classList.add("undo-mark");
    ghost.setAttribute("aria-hidden", "true");
    b.append(ghost);
    const fade = ghost.animate([{ opacity: 1 }, { opacity: 0, transform: "scale(.5)" }], 150);
    fade.onfinish = () => ghost.remove();
    icon?.animate([{ opacity: 0 }, { opacity: 1 }], { delay: 100, duration: 100, fill: "backwards" });
  } else if (b.classList.contains("rest")) {
    icon?.animate([{ opacity: 0 }, { opacity: .78 }], 180);
  }
}

function check(item: Item, d: string) {
  const saving = toggle(item.id, d);
  redrawCheck(item, d);
  saving.catch(() => {
    nt.ui.toast(tr("保存失败，请稍后重试", "Save failed. Try again later."));
    redrawCheck(item);
  });
}
function cell(item: Item, d: string, s: Status, editDay?: (date: string) => void) {
  const entry = logOf(item.id)[d];
  const conflict = conflicts.has(`d:${item.id}:${d}`);
  const open = () => editDay ? editDay(d) : journal(item, d, () => redrawCheck(item, d));
  const b = button(
    "",
    () => (conflict || editDay || item.goal || recordMode || entry?.note || s === "skip" || s === "inactive" ? open() : check(item, d)),
    s,
  );
  b.dataset.date = d;
  b.disabled = s === "future";
  b.oncontextmenu = (event) => {
    event.preventDefault();
    if (!b.disabled) open();
  };
  b.title = [
    item.name,
    d,
    statusName(s),
    conflict && tr("有不同版本，点击选择", "Conflicting edits"),
    entry?.value === undefined ? "" : entry.value + " " + item.goal?.unit,
    entry?.note,
  ]
    .filter(Boolean)
    .join(" · ");
  if (conflict || entry?.note) b.classList.add("annotated");
  b.setAttribute("aria-label", b.title);
  b.setAttribute("aria-pressed", String(s === "done" || s === "extra"));
  if (d === today()) b.classList.add("today");
  return b;
}
function ring(h: History) {
  const e = el("i", "ring");
  e.style.setProperty("--percent", h.strength + "%");
  e.title = tr("习惯强度 ", "Strength ") + h.strength + "%";
  return e;
}

function progress(h: History) {
  return h.nextDue ? tr("下次 ", "Next ") + h.nextDue.slice(5).replace("-", "/") : h.progress;
}

function overview() {
  root.className = "wide";
  const all = live();
  const hasArchived = all.some((item) => item.archived);
  if (!hasArchived) archived = false;
  const items = all.filter((item) => !!item.archived === archived);
  if (group && !items.some((item) => item.group === group)) group = "";
  const rows = items.filter((item) => !group || item.group === group).map((item) => ({ item, h: historyFor(item) }));
  const now = today();
  const status = el("div", "note daily-status");
  function updateHeadline(animate = false) {
    const pending = rows.filter((r) => r.h.status(now) === "pending");
    const completed = rows.some(({ h }) => !h.free && (h.status(now) === "done" || h.status(now) === "extra"));
    const headline = archived ? tr("已归档 ", "Archived ") + rows.length
      : !rows.length ? tr("开始你的第一个习惯", "Start your first habit")
      : pending.length ? tr("今日待打卡 ", "Pending today · ") + pending.length
      : !archived && rows.every(r => r.h.free) ? tr("自由打卡", "Flexible")
    : completed ? tr("✓ 今日已完成", "✓ All done today")
      : tr("今日休息", "Rest day");
    if (status.textContent === headline) return;
    status.textContent = headline;
    const done = !archived && !pending.length && completed;
    status.classList.toggle("all-done", done);
    if (animate && done) status.animate([{ opacity: 0 }, { opacity: 1 }], 200);
  }
  updateHeadline();
  const bar = el("div", "bar");
  const tools = el("div", "options");
  if (hasArchived) {
    tools.append(
      button(archived ? tr("返回习惯", "Active habits") : tr("已归档", "Archived"), () => {
        archived = !archived;
        group = "";
        draw();
      }),
    );
  }
  tools.append(button(tr("＋ 新建习惯", "+ New habit"), () => edit(), "primary"));
  bar.append(status, tools);
  root.append(bar);
  if (!rows.length) {
    root.append(
      el(
        "div",
        "card empty",
        archived
          ? tr("暂无归档习惯", "No archived habits")
          : tr("创建第一个习惯，选择适合自己的节奏。", "Create a habit and choose your own schedule."),
      ),
    );
    return;
  }
  const groups = [...new Set(items.map((item) => item.group).filter(Boolean))];
  if (groups.length) {
    const picker = button(group || tr("所有分组", "All groups"), async () => {
      const value = await nt.ui.choose(
        ["", ...groups].map((value) => ({ value: value!, label: value || tr("所有分组", "All groups") })),
        { at: picker, value: group },
      );
      if (value !== null) {
        group = value;
        draw();
      }
    });
    tools.prepend(picker);
  }
  const scroll = el("div", "scroll");
  const table = el("div", "matrix");
  const labels = el("div", "labels");
  const dates = Array.from({ length: 56 }, (_, i) => shift(now, -i));
  const corner = el("div", "corner", rows.some(r => r.h.free) ? tr("习惯", "Habit") : tr("习惯 / 强度", "Habit / score"));
  const jump = button(tr("← 回到今天", "← Today"), () => {
    scroll.scrollTo({ left: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }, "corner jump");
  labels.append(corner, jump);
  jump.hidden = true;
  for (const d of dates) {
    const label = el("div", "date" + (d === now ? " today" : ""));
    label.append(week()[weekday(d) - 1], el("b", "", d.slice(5).replace("-", "/")));
    scroll.append(label);
  }
  const updates = new Map<string, (date?: string) => void>();
  for (const row of rows) {
    const { item, h } = row;
    const name = button(
      "",
      () => navigate("push", () => {
        if (active || editing || !name.isConnected) return;
        active = item.id;
        releaseDetail = backLayer(tr("习惯详情", "Habit details"), leaveDetail);
        picked = undefined;
        month = today().slice(0, 7);
        draw();
      }),
      "habit",
    );
    name.dataset.habit = item.id;
    const label = el("span", "");
    const unit = item.goal?.unit || tr("次", "");
    const subtitle = el("small");
    function updateSubtitle(h: History) {
      const pause = item.pauses?.at(-1);
      const paused = pause && !pause.to;
      const total = h.free ? eventStats(logOf(item.id), now.slice(0, 7), now).monthly : undefined;
      const stat = total === undefined ? h.strength + "%" : tr("本月 ", "This month ") + total + (unit ? " " + unit : "");
      const text = paused ? tr("暂停中", "Paused") : h.nextDue ? progress(h) :
        [stat, progress(h), item.group].filter(Boolean).join(" · ");
      subtitle.classList.toggle("empty-month", !paused && total === 0);
      if (subtitle.textContent !== text) {
        subtitle.textContent = text;
        name.title = item.name + " · " + text;
      }
    }
    updateSubtitle(h);
    label.append(el("b", "", item.name), subtitle);
    name.title = item.name + " · " + detail;
    const grip = el("span","grip");
    const circle = h.free ? sparkleIcon() : ring(h);
    grip.append(circle);
    grip.title = tr("点击查看详情 · 长按拖动排序 · Alt + ↑/↓", "Tap for details · Hold to reorder · Alt + ↑/↓");
    name.append(grip, label);
    const color = colorVar(item.color);
    name.style.setProperty("--c", color);
    labels.append(name);
    const cells = new Map<string, { button: HTMLButtonElement; key: string }>();
    function updateCells(animateDate?: string) {
      const log = logOf(item.id);
      for (const d of dates) {
        const s = row.h.status(d);
        const entry = log[d];
        const key = JSON.stringify([s, entry?.value, entry?.note, conflicts.has("d:" + item.id + ":" + d)]);
        const old = cells.get(d);
        if (old?.key === key) continue;
        const b = cell(item, d, s);
        b.dataset.habit = item.id;
        b.style.setProperty("--c", color);
        if (entry?.value !== undefined) b.append(el("small", "amount", String(entry.value)));
        else b.append(mark(s));
        cells.set(d, { button: b, key });
        if (!old) scroll.append(b);
        else {
          const focused = document.activeElement === old.button;
          old.button.replaceWith(b);
          if (focused) b.focus({ preventScroll: true });
          if (row.h.free && animateDate === d) {
            const star = circle.querySelector("svg");
            star?.getAnimations().forEach(a => a.cancel());
            if (s === "done" && old.button.ariaPressed !== "true") {
              star?.animate([
                { transform: "scale(1)", filter: "brightness(1)" },
                { transform: "scale(1.2)", filter: "brightness(1.4)", offset: 0.35 },
                { transform: "scale(1)", filter: "brightness(1)" },
              ], { duration: 380, easing: "ease-out" });
            }
          }
          if (animateDate) animateCheck(b, old.button, animateDate);
        }
      }
    }
    updateCells();
    updates.set(item.id, (date) => {
      row.h = historyFor(item);
      updateSubtitle(row.h);
      const from = circle.style.getPropertyValue("--percent");
      const to = row.h.strength + "%";
      if (!row.h.free && from !== to) {
        circle.style.setProperty("--percent", to);
        circle.title = tr("习惯强度 ", "Strength ") + to;
        if (date) circle.animate([{ "--percent": from }, { "--percent": to }], { duration: 300, easing: "ease-out" });
      }
      updateCells(date);
    });
  }
  // Sync can change membership, ordering or plans. Only rebuild for structural changes.
  const structure = JSON.stringify(all);
  refreshOverview = (id, date) => {
    if (today() !== now || (!id && JSON.stringify(live()) !== structure)) return draw();
    const animate = !!date && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (id) updates.get(id)?.(animate ? date : undefined);
    else for (const update of updates.values()) update();
    updateHeadline(animate);
  };
  table.append(labels, scroll);
  sortable(table, rows.map(row => row.item), load);
  root.append(table);
  scroll.scrollLeft = offset;
  const todayColumn = scroll.firstElementChild!;
  function syncCorner(event?: Event) {
    offset = scroll.scrollLeft;
    const away = offset >= todayColumn.getBoundingClientRect().width - 0.5;
    if (corner.hidden === away) return;
    corner.hidden = away;
    jump.hidden = !away;
    if (event) (away ? jump : corner).classList.add("reveal");
  }
  scroll.onscroll = syncCorner;
  syncCorner();
}

function calendar(item: Item, h: History, period: string, selected?: string, editDay?: (date: string) => void) {
  const log = logOf(item.id);
  const weekdays = el("div", "weekdays");
  weekdays.append(...week().map((s) => el("span", "wd", s)));
  const grid = el("div", "cal");
  const ink = inksFor(item.color);
  for (const d of monthWeeks(period).flat()) {
    if (!d.startsWith(period)) {
      grid.append(el("div", "day out"));
      continue;
    }
    const s = h.status(d);
    const b = cell(item, d, s, editDay);
    b.textContent = String(Number(d.slice(8)));
    b.classList.add("day");
    if (d === selected) b.classList.add("picked");
    if (s === "done" || s === "extra") {
      const n = level(h.heat.get(d) ?? 0);
      b.classList.add("l" + n);
      b.style.color = ink[n];
    }
    if (h.covered(d)) {
      b.classList.add("rest");
      b.append(mark("rest"));
      b.title = item.name + " · " + d + " · " + tr("计划休息", "Planned rest");
      b.setAttribute("aria-label", b.title);
    } else if (["rest", "missed", "extra", "skip"].includes(s)) b.append(mark(s));
    if (log[d]?.value !== undefined) b.append(el("small", "amount", String(log[d].value)));
    grid.append(b);
  }
  return [weekdays, grid];
}

function editCalendar(item: Item) {
  const dialog = popup(tr("编辑打卡", "Edit check-ins"));
  dialog.classList.add("calendar-editor");
  dialog.style.setProperty("--c", colorVar(item.color));
  const body = el("div");
  dialog.append(body);
  function render(period: string, selected?: string) {
    const current = live().find((i) => i.id === item.id);
    if (!current) return dialog.close();
    const open = (date: string) => journal(current, date, () => {
      draw();
      render(period, date);
    });
    const h = historyFor(current);
    body.replaceChildren(monthNav(period, render, h.nextDue), ...calendar(current, h, period, selected, open));
  }
  render(month, picked);
  dialog.showModal();
  const release = backLayer(tr("编辑打卡", "Edit check-ins"), () => dialog.close());
  dialog.addEventListener("close", release, { once: true });
}

function detail(item: Item) {
  root.className = "";
  const h = historyFor(item);
  const checks = doneOf(item.id);
  const log = logOf(item.id);
  const rules = effective(item, log);
  const plan = rules.at(-1)!.plan;
  const stats = summary(h, month, checks);
  const bar = el("div", "bar");
  const back = button("", leaveDetail, "detail-back");
  back.innerHTML = `<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
    <path d="M15.5 5 8.5 12l7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
  back.setAttribute("aria-label", tr("返回习惯列表", "Back to habits"));
  if (typeof nt.ui.onBack === "function") bar.style.justifyContent = "flex-end";
  else bar.append(back);
  bar.append(button(tr("编辑", "Edit"), () => edit(item)));
  const card = el("section", "card");
  card.style.setProperty("--c", colorVar(item.color));
  const top = el("div", "profile");
  const label = el("div");
  label.append(el("strong", "", item.name), el("div", "note", [describe(plan), progress(h)].filter(Boolean).join(" · ")));
  top.append(label);
  const metrics = el("div", "metrics");
  const weeks = plan.type === "weekly";
  const events = h.free ? eventStats(log, month) : undefined;
  const unit = item.goal?.unit ?? "";
  for (const [title, value] of events ? [
    [unit ? tr("本月", "Month") : tr("本月次数", "Month"), events.monthly + unit],
    [unit ? tr("本年", "Year") : tr("本年次数", "Year"), events.annual + unit],
    [unit ? tr("累计", "Total") : tr("累计次数", "Total"), events.total + unit],
    [tr("距上次", "Last"), events.days === null ? "—" : events.days === 0 ? tr("今天", "Today") : events.days + tr(" 天", "d")],
  ] as const : [
    [tr("实际打卡", "Check-ins"), stats.actual],
    [tr("计划达标率", "Success"), stats.rate],
    [weeks ? tr("连续周数", "Weeks") : tr("连续次数", "Streak"), h.streak],
    [weeks ? tr("最长周数", "Best weeks") : tr("最长次数", "Best"), h.best],
  ] as const) {
    const metric = el("div", "note", title);
    metric.append(el("b", "", String(value)));
    metrics.append(metric);
  }
  const nav = monthNav(month, (target, date) => {
    month = target;
    picked = date;
    draw();
    root.querySelector<HTMLElement>(".day.picked")?.scrollIntoView({ block: "nearest" });
  }, h.nextDue);
  const [weekdays, grid] = calendar(item, h, month, picked);
  const mode = button(tr("备注 / 请假", "Notes / skip"), () => {
    recordMode = !recordMode;
    draw();
  });
  mode.setAttribute("aria-pressed", String(recordMode));
  const actions = el("div", "options management");
  const paused = item.pauses?.at(-1) && !item.pauses.at(-1)?.to;
  async function change(patch: Partial<Item>) {
    try {
      await updateItem(item, patch);
      await load();
    } catch {
      nt.ui.toast(tr("保存失败", "Save failed"));
    }
  }
  actions.append(
    mode,
    button(paused ? tr("恢复习惯", "Resume") : tr("暂停习惯", "Pause"), () => {
      const pauses = [...(item.pauses ?? [])];
      if (paused) {
        const last = pauses.pop()!;
        if (last.from < today()) pauses.push({ ...last, to: shift(today(), -1) });
      } else pauses.push({ from: today() });
      return change({ pauses });
    }),
    button(item.archived ? tr("取消归档", "Unarchive") : tr("归档", "Archive"), async () => {
      await change({ archived: !item.archived });
      navigate("pop", () => {
        active = "";
        archived = recordMode = false;
        draw();
      });
    }),
  );
  card.append(top);
  if (item.goal && !h.free)
    card.append(el("div", "note", (item.goal.max ? "≤ " : "≥ ") + item.goal.target + " " + item.goal.unit));
  card.append(metrics, nav, weekdays, grid, actions);
  if (recordMode)
    card.append(
      el(
        "p",
        "note",
        tr("点击日期编辑记录，再次点「备注 / 请假」退出。", "Select a date to edit. Tap Notes / skip again to exit."),
      ),
    );
  root.append(bar, card);
  const notes = Object.entries(log)
    .filter(([date, entry]) => date.startsWith(month) && entry.note)
    .sort(([left], [right]) => right.localeCompare(left));
  if (notes.length) {
    const list = el("section", "card notes");
    list.append(el("strong", "", tr("本月备注", "Monthly notes")));
    for (const [date, entry] of notes) list.append(button(date + " · " + entry.note, () => journal(item, date, draw)));
    root.append(list);
  }
  const statsCard = insights(month.slice(0, 4), h, (date) => {
    month = date.slice(0, 7);
    picked = date;
    draw();
    root.querySelector(".day.picked")?.scrollIntoView({ block: "center" });
  }, () => editCalendar(item));
  statsCard.style.setProperty("--c", colorVar(item.color));
  root.append(statsCard);
  const text = habitDescription(item);
  if (text) root.append(el("div", "card source-text", text));
}

function draw() {
  drawAtMidnight(draw);
  if (editing) return;
  const top = document.documentElement.scrollTop;
  const y = root.querySelector(".matrix")?.scrollTop ?? 0;
  refreshOverview = undefined;
  root.replaceChildren();
  const item = live().find((i) => i.id === active);
  if (item) detail(item);
  else {
    releaseDetail?.();
    releaseDetail = undefined;
    active = "";
    overview();
  }
  const matrix = root.querySelector(".matrix");
  if (matrix) matrix.scrollTop = y;
  document.documentElement.scrollTop = top;
}
async function load() {
  await read();
  if (refreshOverview) refreshOverview();
  else draw();
}
let refresh = 0;
nt.on("data", () => {
  clearTimeout(refresh);
  refresh = window.setTimeout(function reloadWhenIdle() {
    if (root.querySelector(".habit:active, .habit.holding")) {
      refresh = window.setTimeout(reloadWhenIdle, 100);
      return;
    }
    void load();
  }, 100);
});
nt.on("context", draw);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void load().then(() => maintain());
});
void load().then(() => maintain());
