import { eventIcon, eventFeedback } from "./event-icon";
import { watchCardEdits } from "./widget";
import { chooseWidgets, widgetHelp } from "./widget-picker";
import tideSvg from "../icon.svg?raw";
import { backLayer } from "./back";
import { sortable } from "./sort";
import { maintain } from "./archive";
import "./style.css";
import { drawAtMidnight, today } from "./date";
import { editor } from "./editor";
import { inksFor } from "./ink";
import { level } from "./intensity";
import { monthNav } from "./month-nav";
import { addMonths, daysIn, firstDay, firstMonth, editorDays, monthWeeks } from "./month";
import { shift, summary, weekday, type History, type Status } from "./schedule";
import { conflicts, colorVar, doneOf, live, read, toggle, type Item, historyFor, logOf, updateItem } from "./store";
import { allowHistory, quickCount } from "./interactions";
import { updateReminders } from "./reminders";
import { effective, eventSummary, goalOn, habitDescription, manuallyPaused } from "./records";
import { hosted, hostDialog, journal, popup } from "./journal";
import { importHabits, exportHabits } from "./transfer";
import { checkinGoals, insights, milestones, noteCard } from "./insights";
import { backButton, button, groupCard, describe, el, formattedText, mark, mousePan, roundButton, statusName, tr, week } from "./ui";

const root = document.querySelector("main")!;
watchCardEdits();
// Some mobile WebViews defer :active until the tap has already ended.
let pressedCell: HTMLButtonElement | undefined;
function clearPress() {
  pressedCell?.classList.remove("touch-pressed");
  pressedCell = undefined;
}
root.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.pointerType !== "touch") return;
  clearPress();
  pressedCell = (event.target as Element).closest<HTMLButtonElement>("button[data-date]:enabled, .annual .sq:enabled") ?? undefined;
  pressedCell?.classList.add("touch-pressed");
}, true);
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) root.addEventListener(type, clearPress, true);
window.addEventListener("blur", clearPress);
let active = "",
  editing = false,
  offset = 0;
let picked: string | undefined;
let month = today().slice(0, 7);
let heatYear: string | undefined;
let group = "";
let archived = false;
let listTop = 0;
let slide: Animation | undefined;

// Commit the page and native back layer synchronously. An interrupted slide never owns navigation.
function navigate(direction: "push" | "pop", render: () => void) {
  if (direction === "push" && !active) {
    listTop = root.querySelector(".matrix-body")?.scrollTop ?? 0;
    offset = root.querySelector(".matrix-body .scroll")?.scrollLeft ?? offset;
  }
  render();
  const matrix = root.querySelector(".matrix-body");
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
    draw();
  });
}

function habitAction(item?: Item) {
  const label = item ? tr("编辑习惯", "Edit habit") : tr("新建习惯", "New habit");
  const action = roundButton(label, () => edit(item), item ? "edit-habit" : "add-habit");
  const icon = document.createElement("nt-icon");
  icon.setAttribute("name", item ? "pencil" : "plus");
  icon.setAttribute("size", "22");
  icon.setAttribute("aria-hidden", "true");
  action.append(icon);
  return action;
}

function edit(item?: Item) {
  if (editing) return;
  navigate("push", () => {
    stopPrefetch();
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
let cancelPrefetch: (() => void) | undefined;
function stopPrefetch() {
  cancelPrefetch?.();
  cancelPrefetch = undefined;
}

function redrawCheck(item: Item, date?: string) {
  if (refreshOverview) refreshOverview(item.id, date);
  else draw();
}

function animateCheck(b: HTMLButtonElement, before: HTMLButtonElement, date: string, free: boolean) {
  const icon = b.firstElementChild;
  if (b.dataset.date === date && b.ariaPressed === "true") {
    icon?.animate([{ transform: "scale(.55)", opacity: 0 }, { transform: "scale(1.12)" }, { transform: "scale(1)", opacity: 1 }], { duration: 220, easing: "ease-out" });
  } else if (b.dataset.date === date && before.ariaPressed === "true" && before.firstElementChild) {
    const ghost = before.firstElementChild;
    ghost.classList.add("undo-mark");
    ghost.setAttribute("aria-hidden", "true");
    b.append(ghost);
    ghost.getAnimations().forEach(a => a.cancel());
    const fade = ghost.animate([{ opacity: 1 }, free ? { opacity: 0 } : { opacity: 0, transform: "scale(.5)" }], 150);
    fade.onfinish = () => ghost.remove();
    icon?.animate([{ opacity: 0 }, { opacity: 1 }], { delay: 100, duration: 100, fill: "backwards" });
  } else if (b.classList.contains("rest")) {
    icon?.animate([{ opacity: 0 }, { opacity: .78 }], 180);
  }
}

async function check(item: Item, d: string, source: HTMLButtonElement) {
  if (d !== today() && !await allowHistory(d)) return;
  if (!source.isConnected) return;
  const saving = item.goal?.step ? quickCount(item, d, () => redrawCheck(item)) : toggle(item.id, d);
  redrawCheck(item, d);
  saving.catch(() => {
    nt.ui.toast(tr("保存失败，请稍后重试", "Save failed. Try again later."));
    redrawCheck(item);
  });
}
function cell(item: Item, d: string, s: Status, mode: "home" | "month" | ((date: string) => void)) {
  const entry = logOf(item.id)[d];
  const editDay = typeof mode === "function" ? mode : undefined;
  const conflict = conflicts.has(`d:${item.id}:${d}`);
  const open = () => editDay ? editDay(d) : journal(item, d, () => redrawCheck(item, d));
  const quick = mode === "home" && !!item.goal?.step && !archived && s !== "skip" && s !== "inactive" && !conflict;
  const b = button(
    "",
    () => (conflict || editDay || (!quick && (item.goal || entry?.note)) || s === "skip" || s === "inactive" ? open() : check(item, d, b)),
    s,
  );
  b.dataset.date = d;
  b.disabled = s === "future";
  let held = false;
  const holdToEdit = quick || mode === "month";
  if (holdToEdit && !b.disabled) {
    let timer = 0;
    const stop = () => clearTimeout(timer);
    b.onpointerdown = e => {
      if (!e.isPrimary) return;
      held = false;
      if (e.button !== 0) return;
      timer = window.setTimeout(() => {
        if (b.isConnected && !held && !document.querySelector("dialog[open]")) {
          held = true;
          open();
        }
      }, 500);
      b.onpointermove = move => {
        if (Math.hypot(move.clientX - e.clientX, move.clientY - e.clientY) > 8) stop();
      };
    };
    b.onpointerup = b.onpointercancel = b.onpointerleave = stop;
    b.addEventListener("contextmenu", stop, true);
    b.addEventListener("click", e => {
      if (held && e.detail) e.stopImmediatePropagation();
    }, true);
  }
  b.oncontextmenu = (event) => {
    event.preventDefault();
    if (!b.disabled && !held) {
      held = holdToEdit;
      open();
    }
  };
  b.title = [
    item.name,
    d,
    statusName(s),
    quick && tr("轻点累加，长按修改", "Tap to add, hold to edit"),
    conflict && tr("有不同版本，点击选择", "Conflicting edits"),
    entry?.value === undefined ? "" : entry.value + " " + goalOn(item, d)?.unit,
    entry?.note,
  ]
    .filter(Boolean)
    .join(" · ");
  if (conflict || entry?.note) b.classList.add("annotated");
  if (quick) b.classList.add("quick-count");
  b.setAttribute("aria-label", b.title);
  b.setAttribute("aria-pressed", String(s === "done" || s === "extra"));
  if (d === today()) b.classList.add("today");
  return b;
}
function tideIcon(h: History) {
  const icon = el("i", "tide-icon");
  icon.innerHTML = tideSvg;
  const svg = icon.querySelector("svg")!;
  svg.setAttribute("aria-hidden", "true");
  const outline = svg.querySelector("path")!;
  outline.style.opacity = ".22";
  // The logo stores its waves top first. Fill from the bottom up.
  const waves = outline.getAttribute("d")!.split("M").slice(1).reverse();
  waves.forEach((wave, index) => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M" + wave);
    path.setAttribute("pathLength", "100");
    path.style.setProperty("--start", String(index * 100));
    svg.append(path);
  });
  updateTide(icon, h.strength);
  return icon;
}

function updateTide(icon: HTMLElement, strength: number, animate = false) {
  const from = icon.style.getPropertyValue("--tide");
  const to = String(strength);
  if (from === to) return;
  icon.style.setProperty("--tide", to);
  icon.title = tr("习惯强度 ", "Strength ") + to + "%";
  if (animate) icon.animate([{ "--tide": from }, { "--tide": to }], { duration: 350, easing: "ease-out" });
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
  status.setAttribute("role", "status");
  function updateHeadline(animate = false) {
    const pending = rows.filter((r) => r.h.status(now) === "pending");
    const completed = rows.some(({ h }) => !h.free && (h.status(now) === "done" || h.status(now) === "extra"));
    const headline = archived ? tr("已归档 ", "Archived ") + rows.length
      : !rows.length ? tr("开始你的第一个习惯", "Start your first habit")
      : pending.length ? [tr("今日还有 ", ""), String(pending.length), tr(" 项待打卡", " left today")]
      : !archived && rows.every(r => r.h.free) ? tr("自由打卡", "Flexible")
      : completed ? tr("✓ 今日全部完成", "✓ All done today")
      : tr("今日休息", "Rest day");
    if (typeof headline === "string") {
      if (status.textContent === headline) return;
      status.textContent = headline;
    } else {
      if (status.textContent === headline.join("")) return;
      status.replaceChildren(headline[0], el("strong", "", headline[1]), headline[2]);
    }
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
  const add = habitAction();
  tools.append(add);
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
  const table = el("div", "matrix matrix-body");
  const head = el("div", "matrix matrix-head");
  const heading = el("div", "labels");
  const timeline = el("div", "scroll");
  head.append(heading, timeline);
  const frame = el("div", "matrix-frame");
  frame.append(head, table);
  const labels = el("div", "labels");
  const batch = 30;
  let earliest = shift(now, 1 - batch);
  for (const { item } of rows) {
    const log = logOf(item.id);
    const start = effective(item, log, now)[0].from;
    if (start < earliest) earliest = start;
    for (const d of Object.keys(log)) if (d < earliest) earliest = d;
  }
  if (earliest < firstDay) earliest = firstDay;
  const limit = 1 + (Date.parse(now) - Date.parse(earliest)) / 86400000;
  let loaded = batch;
  let first = 0;
  // Keep the scroll range independent of the number of mounted columns.
  const narrow = matchMedia("(max-width: 560px)");
  const initial = narrow.matches && !offset ? 8 : batch;
  let dates = Array.from({ length: initial }, (_, i) => shift(now, -i));
  const headers = new Map<string, HTMLElement>();
  const renderRows: (() => void)[] = [];
  function position(node: HTMLElement, column: number, row: number) {
    node.style.gridArea = `${row || 1} / ${column + 1}`;
    (row ? scroll : timeline).append(node);
  }
  const corner = el("div", "corner", tr("习惯", "Habit"));
  const jump = button("", () => {
    const instant = scroll.scrollLeft > scroll.clientWidth * 3 || matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroll.scrollTo({ left: 0, behavior: instant ? "instant" : "smooth" });
  }, "corner jump");
  jump.setAttribute("aria-label", tr("回到今天", "Back to today"));
  const pill = el("span", "today-pill");
  pill.dataset.look = add.dataset.look;
  pill.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  pill.append(tr("今天", "Today"));
  jump.append(pill);
  heading.append(corner, jump);
  jump.hidden = true;
  function renderDates() {
    for (const [d, header] of headers) {
      if (!dates.includes(d)) {
        header.remove();
        headers.delete(d);
      }
    }
    dates.forEach((d, i) => {
      if (headers.has(d)) return;
      const label = el("div", "date" + (d === now ? " today" : ""));
      label.append(week()[weekday(d) - 1], el("b", "", d.slice(5).replace("-", "/")));
      headers.set(d, label);
      position(label, first + i, 0);
    });
    for (const render of renderRows) render();
  }
  frame.style.setProperty("--days", String(loaded));
  renderDates();
  const updates = new Map<string, (date?: string) => void>();
  for (const [index, row] of rows.entries()) {
    const { item, h } = row;
    const name = button(
      "",
      () => navigate("push", () => {
        if (active || editing || !name.isConnected) return;
        active = item.id;
        heatYear = undefined;
        releaseDetail = backLayer(tr("习惯详情", "Habit details"), leaveDetail);
        picked = undefined;
        month = today().slice(0, 7);
        draw();
      }),
      "habit",
    );
    name.dataset.habit = item.id;
    const label = el("span", "");
    const subtitle = el("small");
    function updateSubtitle(h: History) {
      const paused = manuallyPaused(item);
      let stat = h.strength + "%";
      let empty = false;
      if (h.free) {
        const totals = eventSummary(item, logOf(item.id), now.slice(0, 7), now, tr("次", ""));
        const key = item.homeStat ?? "monthly";
        if (key === "days") {
          empty = totals.days === null;
          stat = totals.days === null ? tr("暂无记录", "No check-ins") : totals.days === 0 ? tr("今天已打卡", "Today") :
            tr("距上次 ", "") + totals.days + tr(" 天", "d ago");
        } else {
          const prefix = { monthly: tr("本月 ", "This month "), annual: tr("本年 ", "This year "), total: tr("累计 ", "Total ") };
          empty = totals[key] === "0" + (item.goal?.unit || tr("次", ""));
          stat = prefix[key] + totals[key];
        }
      }
      const goal = item.goal;
      const count = goal?.step && !h.free && !["inactive", "skip"].includes(h.status(now))
        ? (logOf(item.id)[now]?.value ?? 0) + (goal.max ? " / ≤" : " / ≥") + goal.target + goal.unit : "";
      const text = paused ? tr("暂停中", "Paused") : count || (h.nextDue ? progress(h) :
        [stat, progress(h), item.group].filter(Boolean).join(" · "));
      subtitle.classList.toggle("empty-month", !paused && empty);
      if (subtitle.textContent !== text) {
        subtitle.textContent = text;
        name.title = item.name + " · " + text;
      }
    }
    updateSubtitle(h);
    label.append(el("b", "", item.name), subtitle);
    const grip = el("span","grip");
    const circle = h.free ? eventIcon(item.freeIcon) : tideIcon(h);
    grip.append(circle);
    grip.title = tr("点击查看详情 · 长按拖动排序 · Alt + ↑/↓", "Tap for details · Hold to reorder · Alt + ↑/↓");
    name.append(grip, label);
    const color = colorVar(item.color);
    name.style.setProperty("--c", color);
    labels.append(name);
    const cells = new Map<string, { button: HTMLButtonElement; key: string }>();
    function updateCells(animateDate?: string, scrolling = false) {
      const log = logOf(item.id);
      for (const [d, old] of cells) {
        if (!headers.has(d)) {
          old.button.remove();
          cells.delete(d);
        }
      }
      for (const [i, d] of dates.entries()) {
        const old = cells.get(d);
        if (scrolling && old) continue;
        const s = row.h.status(d);
        const entry = log[d];
        const key = JSON.stringify([s, entry?.value, entry?.note, conflicts.has("d:" + item.id + ":" + d)]);
        if (old?.key === key) continue;
        const b = cell(item, d, s, "home");
        b.dataset.habit = item.id;
        b.style.setProperty("--c", color);
        if (entry?.value !== undefined) b.append(el("small", "amount", String(entry.value)));
        else if (b.classList.contains("quick-count") && d === now) b.append(el("span", "", "+"));
        else b.append(mark(s));
        cells.set(d, { button: b, key });
        if (!old) position(b, first + i, index + 1);
        else {
          b.style.gridArea = old.button.style.gridArea;
          const focused = document.activeElement === old.button;
          old.button.replaceWith(b);
          if (focused) b.focus({ preventScroll: true });
          if (!row.h.free && animateDate === d && s === "done" && old.button.ariaPressed !== "true") {
            circle.querySelector("circle")?.animate(
              [{ opacity: .22 }, { opacity: 1, filter: "brightness(1.6)" }, {}], 350
            );
          }
          if (row.h.free && animateDate === d) {
            eventFeedback(circle, s === "done" && old.button.ariaPressed !== "true");
          }
          if (animateDate) animateCheck(b, old.button, animateDate, row.h.free);
        }
      }
    }
    updateCells();
    renderRows.push(() => updateCells(undefined, true));
    updates.set(item.id, (date) => {
      const previous = row.h;
      row.h = historyFor(item);
      if (date && doneOf(item.id).has(date) && !["done", "extra"].includes(previous.status(date)) &&
          (checkinGoals.includes(doneOf(item.id).size) || row.h.streakDates.size > previous.streakDates.size)) {
        circle.animate([
          { transform: "scale(1)" },
          { transform: "scale(1.14)", filter: "brightness(1.5)" },
          { transform: "scale(1)" },
        ], { duration: 540, easing: "ease-in-out" });
      }
      updateSubtitle(row.h);
      if (!row.h.free) updateTide(circle, row.h.strength, !!date);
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
  const overview = groupCard("", frame);
  overview.className = "overview-card";
  const list = el("div", "overview-list");
  const footer = el("footer", "tide-note", tr("潮水退去，痕迹依旧", "The tide recedes, the traces remain."));
  list.append(overview, footer);
  root.append(list);
  sortable(table, rows.map(row => row.item), load);
  let reveal = 0;
  function syncFooter() {
    // Transfer the trailing scroll space to the outside footer without changing the scroll range.
    const remaining = table.scrollHeight - table.clientHeight - table.scrollTop;
    const next = Math.max(0, Math.min(footer.offsetHeight, footer.offsetHeight - remaining));
    if (next === reveal) return;
    reveal = next;
    list.style.setProperty("--revealed", next + "px");
  }
  table.onscroll = syncFooter;
  function syncLayout() {
    head.style.paddingRight = (table.offsetWidth - table.clientWidth) + "px";
  }
  syncLayout();
  syncFooter();
  mousePan(scroll);
  mousePan(timeline);
  const width = () => headers.values().next().value!.getBoundingClientRect().width;
  function extend(count: number) {
    if (count <= loaded || loaded >= limit) return;
    loaded = Math.min(limit, batch * Math.ceil(count / batch));
    frame.style.setProperty("--days", String(loaded));
  }
  if (offset && width()) extend(Math.ceil(offset / width()) + batch);
  scroll.scrollLeft = offset;
  function grow(size: number) {
    while (dates.length < size) dates.push(shift(now, -(first + dates.length)));
    renderDates();
  }
  function prefetch() {
    cancelPrefetch = undefined;
    if (!table.isConnected || document.hidden || first || dates.length >= 16) return;
    grow(Math.min(16, dates.length + 2));
    if (dates.length < 16) schedulePrefetch();
  }
  function schedulePrefetch() {
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(prefetch);
      cancelPrefetch = () => cancelIdleCallback(id);
    } else {
      const id = window.setTimeout(prefetch, 80);
      cancelPrefetch = () => clearTimeout(id);
    }
  }
  let idle: ReturnType<typeof setTimeout>;
  function syncCorner(event?: Event) {
    const column = width();
    if (!column) return;
    offset = scroll.scrollLeft;
    if (timeline.scrollLeft !== offset) timeline.scrollLeft = offset;
    const start = Math.floor(offset / column);
    const end = Math.ceil((offset + scroll.clientWidth) / column);
    extend(end + 5);
    const more = offset + scroll.clientWidth < loaded * column - 1;
    // Keep earlier columns on the first swipe instead of recycling cells each frame.
    if (!first && dates.length < batch && (!narrow.matches || end + 2 > dates.length)) {
      grow(narrow.matches ? Math.min(batch, end + 3) : batch);
    }
    // Keep the full scroll range, but only mount a buffer around the viewport.
    if (dates.length >= batch && (start < first + 4 || end > first + dates.length - 4)) {
      const size = Math.min(loaded, Math.max(batch, end - start + 16));
      const next = Math.max(0, Math.min(start - 8, loaded - size));
      if (first !== next || dates.length !== size) {
        first = next;
        dates = Array.from({ length: size }, (_, i) => shift(now, -(first + i)));
        renderDates();
      }
    }
    if (event) {
      scroll.classList.add("scrolling");
      clearTimeout(idle);
      idle = setTimeout(() => scroll.classList.remove("scrolling"), 850);
    }
    frame.classList.toggle("fade-start", offset > 1);
    frame.classList.toggle("fade-end", more);
    const away = offset >= column - 0.5;
    if (corner.hidden === away) return;
    corner.hidden = away;
    jump.hidden = !away;
    if (event) (away ? jump : corner).classList.add("reveal");
  }
  scroll.onscroll = syncCorner;
  timeline.onscroll = () => {
    if (timeline.scrollLeft !== offset) scroll.scrollLeft = timeline.scrollLeft;
  };
  const resize = new ResizeObserver(() => {
    syncLayout();
    syncCorner();
  });
  resize.observe(scroll);
  resize.observe(table);
  new ResizeObserver(() => requestAnimationFrame(syncFooter)).observe(list);
  syncCorner();
  if (dates.length < 16 && !document.hidden) {
    const id = requestAnimationFrame(schedulePrefetch);
    cancelPrefetch = () => cancelAnimationFrame(id);
  }
}

function calendar(item: Item, h: History, period: string, selected?: string) {
  const log = logOf(item.id);
  const weekdays = el("div", "weekdays");
  weekdays.append(...week().map((s) => el("span", "wd", s)));
  const grid = el("div", "cal");
  const fill = `color-mix(in srgb, ${colorVar(item.color)} 78%, var(--nt-surface))`;
  grid.style.setProperty("--c", fill);
  const ink = inksFor(item.color, fill);
  for (const d of monthWeeks(period).flat()) {
    if (!d.startsWith(period)) {
      grid.append(el("div", "day out"));
      continue;
    }
    const s = h.status(d);
    const b = cell(item, d, s, "month");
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

function animateMonth(grid: HTMLElement, previous: string, period: string) {
  if (previous === period || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  grid.animate([
    { transform: period > previous ? "translateX(18%)" : "translateX(-18%)", opacity: 0 },
    { transform: "translateX(0)", opacity: 1 },
  ], { duration: 200, easing: "ease-out" });
}

function editCalendar(item: Item, period = month, selected = picked) {
  const title = tr("编辑打卡", "Edit check-ins");
  if (hostDialog(title, { item: item.id, month: period, selected: selected ?? "" }, draw)) return;
  const dialog = popup(title);
  dialog.classList.add("calendar-editor");
  dialog.style.setProperty("--c", colorVar(item.color));
  dialog.style.setProperty("--ink", inksFor(item.color)[4]);
  dialog.querySelector("button")!.textContent = tr("完成", "Done");
  dialog.setAttribute("aria-label", title);
  const body = el("div", "sheet-month");
  const footer = el("div", "bar");
  footer.append(
    el("span", "note", item.goal ? tr("轻点日期填写数值", "Tap a date to enter a value") : tr("轻点打卡或撤销，长按编辑", "Tap to toggle · Hold to edit")),
    button(tr("今天", "Today"), () => render(today().slice(0, 7), today())),
  );
  dialog.append(body, footer);
  let visible = period;
  function open(date: string) {
    const current = live().find(i => i.id === item.id);
    if (!current || !dialog.open || dialog.classList.contains("editing-day")) return;
    const form = journal(current, date, () => render(visible, date));
    if (form) {
      dialog.classList.add("editing-day");
      form.addEventListener("close", () => dialog.classList.remove("editing-day"), { once: true });
    }
  }
  function render(period: string, selected?: string) {
    const previous = visible;
    visible = period;
    const current = live().find(i => i.id === item.id);
    if (!current) return dialog.close();
    const h = historyFor(current);
    const grid = el("div", "round-grid");
    const log = logOf(item.id);
    const weekdays = el("div", "sheet-week");
    weekdays.append(...week().map(day => el("span", "wd", day)));
    const last = today().slice(0, 7);
    for (const date of editorDays(period)) {
      if (!date.startsWith(period)) {
        const target = date.slice(0, 7);
        const neighbor = button(String(Number(date.slice(8))), () => render(target, date), "round-date neighbor");
        neighbor.disabled = target < firstMonth || target > last;
        neighbor.setAttribute("aria-label", tr("跳转至 ", "Go to ") + date);
        grid.append(neighbor);
        continue;
      }
      const status = h.status(date);
      const b = cell(current, date, status, open);
      b.classList.add("round-date");
      b.classList.toggle("covered", h.covered(date) || status === "rest");
      b.classList.toggle("picked-date", selected === date);
      b.append(el("span", "", String(Number(date.slice(8)))));
      if (log[date]?.note) b.classList.add("has-note");
      b.classList.remove("annotated");
      if (!current.goal && status !== "skip" && !conflicts.has("d:" + item.id + ":" + date)) {
        b.onclick = async () => {
          if (date !== today() && !await allowHistory(date)) return;
          if (!b.isConnected) return;
          const focus = document.activeElement === b;
          const saving = toggle(current.id, date);
          render(period, date);
          const updated = body.querySelector<HTMLButtonElement>(`[data-date="${date}"]`);
          if (focus) updated?.focus({ preventScroll: true });
          if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
            updated?.firstElementChild?.animate([{ transform: "scale(.78)" }, { transform: "scale(1.08)" }, { transform: "scale(1)" }], 200);
          saving.catch(() => {
            nt.ui.toast(tr("保存失败", "Save failed"));
            if (dialog.open) render(visible);
            else draw();
          });
        };
      }
      grid.append(b);
    }
    body.replaceChildren(monthNav(period, render, today(), selected), weekdays, grid);
    animateMonth(grid, previous, period);
  }
  let hold = 0;
  let suppress = false;
  body.onpointerdown = e => {
    suppress = false;
    const grid = (e.target as Element).closest<HTMLElement>(".round-grid");
    if (!e.isPrimary || e.button !== 0 || !grid) return;
    const b = (e.target as Element).closest<HTMLButtonElement>("button[data-date]");
    const stop = () => {
      clearTimeout(hold);
      grid.onpointermove = grid.onpointerup = grid.onpointercancel = grid.onpointerleave = null;
    };
    grid.onpointercancel = grid.onpointerleave = stop;
    if (b && !b.disabled) hold = window.setTimeout(() => {
      stop();
      suppress = true;
      open(b.dataset.date!);
    }, 500);
    grid.onpointermove = move => {
      if (Math.hypot(move.clientX - e.clientX, move.clientY - e.clientY) > 10) {
        clearTimeout(hold);
        suppress = true;
      }
    };
    grid.onpointerup = up => {
      stop();
      const dx = up.clientX - e.clientX;
      const dy = up.clientY - e.clientY;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      suppress = true;
      const next = addMonths(visible, dx < 0 ? 1 : -1);
      if (next >= firstMonth && next <= today().slice(0, 7)) render(next);
    };
  };
  body.addEventListener("click", e => {
    if (suppress && e.detail) e.stopPropagation();
  }, true);
  render(period < firstMonth ? firstMonth : period > today().slice(0, 7) ? today().slice(0, 7) : period, selected);
  if (hosted) {
    dialog.classList.add("host-content");
    dialog.querySelector(".journal-head")!.remove();
    dialog.show();
    dialog.addEventListener("close", () => void nt.ui.close(), { once: true });
    return;
  }
  dialog.showModal();
  const release = backLayer(title, () => dialog.close());
  dialog.addEventListener("close", () => { clearTimeout(hold); release(); draw(); }, { once: true });
}

function detail(item: Item) {
  root.className = "";
  const h = historyFor(item);
  const checks = doneOf(item.id);
  const log = logOf(item.id);
  const rules = effective(item, log);
  const plan = rules.at(-1)!.plan;
  const stats = summary(h, month, checks);
  if (typeof nt.ui.onBack !== "function" || nt.context.layout === "wide") {
    root.append(backButton(tr("返回习惯列表", "Back to habits"), leaveDetail));
  }
  const content = el("div", "habit-detail");
  content.style.setProperty("--c", colorVar(item.color));
  root.append(content);
  const card = el("section", "detail-summary");
  const top = el("div", "profile");
  const label = el("div");
  const name = el("strong", "", item.name);
  name.prepend(el("i", "dot"));
  label.append(name, el("div", "note", [describe(plan), progress(h)].filter(Boolean).join(" · ")));
  top.append(label, habitAction(item));
  const metrics = el("div", "metrics");
  const events = h.free ? eventSummary(item, log, month) : undefined;
  const unit = item.goal?.unit ?? "";
  metrics.classList.toggle("scheduled", !events);
  for (const [title, value] of events ? [
    [unit ? tr("本月", "Month") : tr("本月次数", "Month"), events.monthly],
    [unit ? tr("本年", "Year") : tr("本年次数", "Year"), events.annual],
    [unit ? tr("累计", "Total") : tr("累计次数", "Total"), events.total],
    [tr("距上次", "Last"), events.days === null ? "—" : events.days === 0 ? tr("今天", "Today") : events.days + tr(" 天", "d")],
  ] as const : [
    [tr("实际打卡", "Check-ins"), stats.actual],
    [tr("本月达标率", "Month rate"), stats.rate],
    [h.weekly ? tr("连续周数", "Weeks") : h.period ? tr("连续周期", "Cycles") : tr("连续次数", "Streak"), h.streak],
    [h.weekly ? tr("最长周数", "Best weeks") : h.period ? tr("最长周期", "Best cycles") : tr("最长次数", "Best"), h.best],
  ] as const) {
    const metric = el("div", "note", title);
    metric.prepend(el("b", "", String(value)));
    metrics.append(metric);
  }
  const viewport = el("div", "month-viewport");
  function showMonth(target: string, date?: string) {
    const height = viewport.getBoundingClientRect().height;
    const previous = month;
    month = target;
    heatYear = undefined;
    picked = date;
    draw();
    const dates = root.querySelector<HTMLElement>(".cal");
    if (dates) animateMonth(dates, previous, target);
    const next = root.querySelector<HTMLElement>(".month-viewport");
    if (next && previous !== target && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const end = next.getBoundingClientRect().height;
      if (height !== end) {
        next.animate([{ height: height + "px" }, { height: end + "px" }], {
          duration: 250, easing: "cubic-bezier(.22,.61,.36,1)",
        });
      }
    }
    root.querySelector<HTMLElement>(".day.picked")?.scrollIntoView({ block: "nearest" });
    const jump = root.querySelector<HTMLButtonElement>(".jump-today");
    if (jump && previous !== target && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (jump.disabled) jump.animate([{ opacity: 1 }, { opacity: 0 }], 150);
      else if (previous === today().slice(0, 7)) jump.animate([{ opacity: 0 }, { opacity: 1 }], 150);
    }
  }
  const nav = monthNav(month, showMonth, h.nextDue, picked);
  const [weekdays, grid] = calendar(item, h, month, picked);
  const actions = el("div", "options management");
  const jumpToday = button(tr("回到今天", "Today"), () => {
    showMonth(today().slice(0, 7));
    const current = root.querySelector<HTMLElement>(".day.today");
    current?.scrollIntoView({ block: "nearest" });
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      current?.animate([{ outline: "2px solid var(--nt-primary)" }, { outline: "2px solid transparent" }], 750);
  }, "jump-today");
  jumpToday.disabled = month === today().slice(0, 7);
  if (jumpToday.disabled) jumpToday.setAttribute("aria-hidden", "true");
  const paused = manuallyPaused(item);
  async function change(patch: Partial<Item>) {
    try {
      await updateItem(item, patch);
      await load();
      return true;
    } catch {
      nt.ui.toast(tr("保存失败", "Save failed"));
      return false;
    }
  }
  actions.append(
    button(paused ? tr("恢复习惯", "Resume") : tr("暂停习惯", "Pause"), () => {
      const pauses = [...(item.pauses ?? [])];
      if (paused) {
        const index = pauses.findIndex(p => !p.archive && !p.to);
        const pause = pauses[index];
        if (pause.from < today()) pauses[index] = { ...pause, to: shift(today(), -1) };
        else pauses.splice(index, 1);
      } else pauses.push({ from: today() });
      return change({ pauses });
    }),
    jumpToday,
    button(item.archived ? tr("取消归档", "Unarchive") : tr("归档习惯", "Archive habit"), async () => {
      if (!await change({ archived: !item.archived })) return;
      navigate("pop", () => {
        active = "";
        archived = false;
        draw();
      });
    }),
  );
  card.append(top);
  const goalDate = picked?.startsWith(month) ? picked : today().startsWith(month) ? today() : month + "-" + daysIn(month);
  const goal = goalOn(item, goalDate);
  if (goal && !h.free)
    card.append(el("div", "note", (goal.max ? "≤ " : "≥ ") + goal.target + " " + goal.unit));
  viewport.append(grid);
  card.append(metrics);
  const calendarBody = el("section", "detail-month");
  calendarBody.append(nav, weekdays, viewport, actions);
  content.append(groupCard("", card), groupCard("", calendarBody));
  const text = habitDescription(item);
  if (text.trim()) {
    const description = el("div", "detail-description");
    description.append(formattedText(text));
    content.append(groupCard(tr("习惯描述", "Description"), description));
  }
  function selectDate(date: string) {
    if (date < firstDay) {
      nt.ui.toast(tr("最早可查看 2016 年 1 月", "Earliest available month: January 2016"));
      return;
    }
    heatYear = undefined;
    month = date.slice(0, 7);
    picked = date;
    draw();
    root.querySelector(".day.picked")?.scrollIntoView({ block: "center" });
  }
  const notes = noteCard(log, month, selectDate, date => journal(item, date, draw, true));
  if (notes) content.append(notes);
  const year = heatYear ?? month.slice(0, 4);
  content.append(...insights(year, h, selectDate, next => { heatYear = next; }, date => {
    const viewed = heatYear ?? year;
    const target = date?.slice(0, 7) ?? viewed + month.slice(4);
    editCalendar(item, target, date ?? (picked?.startsWith(viewed) ? picked : ""));
  }));
  const badges = milestones(checks, h, selectDate);
  if (badges) content.append(badges);
}

function draw() {
  drawAtMidnight(draw);
  if (editing) return;
  const top = document.documentElement.scrollTop;
  const y = root.querySelector(".matrix-body")?.scrollTop ?? 0;
  stopPrefetch();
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
  const matrix = root.querySelector(".matrix-body");
  if (matrix) matrix.scrollTop = y;
  document.documentElement.scrollTop = top;
}
async function load(maintainAfterRead = false) {
  if (!await read()) return;
  if (refreshOverview) refreshOverview();
  else draw();
  if (maintainAfterRead) void maintain();
  if (maintainAfterRead) void updateReminders();
}
async function showHostedDialog() {
  const args = nt.context.args as Record<string, string>;
  if (args?.widgets === "help") return widgetHelp(root);
  if (args?.widgets) return chooseWidgets(root, args);
  root.hidden = true;
  if (args?.transfer === "import") return importHabits();
  if (args?.transfer === "export") return exportHabits();
  await read();
  const item = live().find(i => i.id === args?.item);
  if (!item) return nt.ui.close();
  if (args.date) {
    const form = journal(item, args.date, () => {}, args.focus === "note");
    if (!form) return nt.ui.close();
    form.addEventListener("close", () => void nt.ui.close(), { once: true });
  } else {
    month = args.month;
    picked = args.selected || undefined;
    editCalendar(item);
  }
}

function startPage() {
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
  function viewContext() {
    const { language, layout, theme } = nt.context;
    return [language, layout, theme?.controls ?? theme?.base].join(":");
  }
  let context = viewContext();
  nt.on("context", () => {
    const next = viewContext();
    if (next === context) return;
    context = next;
    // Before the first successful read, an empty store says nothing about the user's habits.
    if (root.childElementCount) draw();
  });
  let hidden = document.hidden;
  document.addEventListener("visibilitychange", () => {
    if (hidden === document.hidden) return;
    hidden = document.hidden;
    clearTimeout(refresh);
    if (hidden) stopPrefetch();
    else void load(true);
  });
  if (!hidden) void load(true);
}

if (hosted) void showHostedDialog().catch(() => nt.ui.toast(tr("加载失败", "Loading failed")));
else startPage();
