import { parse, range, today } from "./date";
import { calendarYear, firstDay, firstYear } from "./month";
import type { Log } from "./records";
import { level } from "./intensity";
import { weekday, type History } from "./schedule";
import { button, el, formattedText, groupCard, mousePan, statusName, tr } from "./ui";

export const checkinGoals = [1, 10, 30, 100, 365, 500, 1000];

export function milestones(checks: Set<string>, history: History, select: (date: string) => void) {
  const now = today();
  const days = [...checks].filter(d => d <= now).sort();
  if (!days.length) return;
  const entries = checkinGoals.filter(n => n <= days.length).map(n => ({
    date: days[n - 1],
    title: n === 1 ? tr("首次打卡", "First check-in") : tr("累计 " + n + " 次", n + " check-ins"),
  }));
  for (const [count, date] of history.streakDates) {
    const unit = history.weekly ? tr(" 周", " weeks") : history.period ? tr(" 个周期", " cycles") : tr(" 次", " check-ins");
    entries.push({ date, title: tr("连续 ", "Streak · ") + count + unit });
  }
  const card = groupCard(tr("里程碑", "Milestones"));
  for (const entry of entries.sort((a, b) => b.date.localeCompare(a.date))) {
    const row = document.createElement("nt-row");
    row.append(entry.title);
    const date = el("span", "note", entry.date);
    date.slot = "end";
    row.append(date);
    row.setAttribute("clickable", "");
    row.onclick = () => select(entry.date);
    card.append(row);
  }
  return card;
}

export function noteCard(log: Log, month: string, select: (date: string) => void, edit: (date: string) => void) {
  const dates = Object.keys(log).filter(d => log[d].note?.trim()).sort().reverse();
  if (!dates.length) return;
  const current = dates.filter(d => d.startsWith(month));
  const heading = el("div", "notes-heading");
  const title = el("strong");
  const search = el("div", "notes-search");
  const input = el("input");
  input.type = "search";
  input.placeholder = tr("搜索日期或备注", "Search dates or notes");
  input.setAttribute("aria-label", input.placeholder);
  search.append(input);
  const results = el("div", "notes-results");
  let all = false;
  let limit = 30;
  const toggle = button("", () => {
    all = !all;
    input.value = "";
    limit = 30;
    render();
  });
  heading.append(title, toggle);
  function render() {
    title.textContent = all ? tr("全部备注", "All notes") : tr("本月备注", "Monthly notes");
    toggle.textContent = all ? tr("返回本月", "This month") : tr("查看全部", "View all") + " (" + dates.length + ")";
    toggle.setAttribute("aria-expanded", String(all));
    search.hidden = !all;
    const query = input.value.trim().toLowerCase();
    const matches = all ? dates.filter(d => d.includes(query) || log[d].note!.toLowerCase().includes(query)) : current;
    results.replaceChildren();
    if (!matches.length) results.append(el("div", "note", all ? tr("没有匹配的备注", "No matching notes") : tr("本月暂无备注", "No notes this month")));
    let previous = "";
    for (const date of all ? matches.slice(0, limit) : matches) {
      const period = date.slice(0, 7);
      if (all && period !== previous) results.append(el("div", "note", period));
      previous = period;
      const row = document.createElement("nt-row");
      row.append(date);
      row.setAttribute("clickable", "");
      const note = formattedText(log[date].note!);
      note.slot = "sub";
      row.append(note);
      if (all && date >= firstDay) {
        const action = button(tr("编辑", "Edit"), () => edit(date));
        action.slot = "end";
        action.setAttribute("aria-label", tr("编辑备注 ", "Edit note ") + date);
        action.addEventListener("click", event => event.stopPropagation());
        row.append(action);
      }
      row.onclick = event => {
        if (!event.composedPath().some(node => node instanceof HTMLAnchorElement)) (all ? select : edit)(date);
      };
      results.append(row);
    }
    if (all && matches.length > limit) results.append(button(tr("加载更多", "Load more"), () => {
      limit += 30;
      render();
    }, "notes-more"));
  }
  input.oninput = () => { limit = 30; render(); };
  render();
  return groupCard("", heading, search, results);
}

function annualGrid(year: string, history: History, edit: (date?: string) => void) {
  const first = year + "-01-01";
  const dates = range(first, year + "-12-31");
  const grid = el("div", "annual");
  const months = el("div", "annual-months");
  const scroll = el("div", "annual-scroll");
  mousePan(scroll);
  let selectedDate: string | undefined;
  const caption = el("div", "note", tr("点选日期查看打卡状态", "Select a day to see its status"));
  let count = 0;
  for (let i = 1; i < weekday(first); i++) grid.append(el("span"));
  for (const date of dates) {
    const status = history.status(date);
    const checked = status === "done" || status === "extra";
    if (checked) count++;
    const cell = button("", () => {
      grid.querySelector(".selected")?.classList.remove("selected");
      cell.classList.add("selected");
      selectedDate = date;
      caption.textContent = cell.title;
    }, "sq l" + (checked ? level(history.heat.get(date) ?? 0.1) : 0));
    // Weeks run down each column. A month can start or end mid-column.
    const d = parse(date);
    const n = d.getDate();
    if (n === 1) {
      const label = el("span", "annual-month", tr((d.getMonth() + 1) + "月", d.toLocaleString("en", { month: "short" })));
      label.setAttribute("aria-hidden", "true");
      label.style.gridColumn = String(Math.floor(grid.childElementCount / 7) + 1);
      months.append(label);
    }
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    if (n <= 7) cell.classList.add("month-left");
    if (n + 7 > last) cell.classList.add("month-right");
    if (n === 1 || d.getDay() === 1) cell.classList.add("month-top");
    if (n === last || d.getDay() === 0) cell.classList.add("month-bottom");
    cell.title = date + " · " + statusName(status);
    cell.setAttribute("aria-label", cell.title);
    cell.disabled = status === "future";
    cell.onfocus = cell.onmouseenter = () => { caption.textContent = cell.title; };
    cell.onmouseleave = () => {
      const selected = grid.querySelector<HTMLButtonElement>(".selected");
      if (selected) caption.textContent = selected.title;
    };
    if (status === "skip") cell.classList.add("leave");
    grid.append(cell);
  }
  const columns = Math.ceil(grid.childElementCount / 7);
  months.style.gridTemplateColumns = "repeat(" + columns + ", minmax(9px, 1fr))";
  scroll.append(months, grid);
  return [
    el("span", "note", (history.free ? tr("记录天数 ", "Days logged · ") : tr("实际打卡 ", "Check-ins · ")) + count),
    scroll,
    caption,
    button(tr("编辑打卡", "Edit check-ins"), () => edit(selectedDate), "edit-calendar"),
  ];
}

export function insights(year: string, history: History, select: (date: string) => void,
  changeYear: (year: string) => void, edit: (date?: string) => void) {
  const box = el("section", "insights");
  const nav = el("div", "bar annual-nav");
  const current = today().slice(0, 4);
  const prev = button("‹", () => show(String(Number(year) - 1)), "arrow");
  const next = button("›", () => show(String(Number(year) + 1)), "arrow");
  prev.setAttribute("aria-label", tr("上一年", "Previous year"));
  next.setAttribute("aria-label", tr("下一年", "Next year"));
  const label = el("label", "annual-year");
  const input = el("input");
  input.inputMode = "numeric";
  input.enterKeyHint = "done";
  input.maxLength = 4;
  input.setAttribute("aria-label", tr("热力图年份", "Heatmap year"));
  input.onfocus = () => input.select();
  input.onkeydown = event => {
    if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
    event.preventDefault();
    if (event.key === "Escape") input.value = year;
    input.blur();
  };
  input.onblur = () => {
    const value = calendarYear(input.value, year, current);
    input.value = value;
    if (value !== year && nav.isConnected) show(value);
  };
  label.append(input, tr("年", ""));
  nav.append(prev, label, next);
  box.append(nav);
  function show(value: string) {
    const left = box.querySelector(".annual-scroll")?.scrollLeft ?? 0;
    year = value;
    if (box.isConnected) changeYear(year);
    input.value = year;
    prev.disabled = year <= firstYear;
    next.disabled = year >= current;
    const [count, scroll, caption, action] = annualGrid(year, history, edit);
    while (nav.nextSibling) nav.nextSibling.remove();
    box.append(count, scroll, caption, action);
    scroll.scrollLeft = left;
  }
  show(calendarYear(year, current, current));
  const cards = [groupCard(tr("年度热力图", "Yearly heatmap"), box)];
  if (history.free) return cards;
  const runs = el("section", "insights");
  cards.push(groupCard(tr("最佳连续记录", "Best streaks"), runs));
  if (!history.bestRuns.length)
    runs.append(el("span", "note", tr("首次达标后将在这里显示", "Complete your first goal to start a streak.")));
  for (const run of history.bestRuns) {
    const row = button("", () => select(run.to), "run");
    const period = run.from === run.to ? run.to : run.from + " – " + run.to;
    const count = run.count + (history.weekly ? tr(" 周", " wk") :
      history.period ? tr(" 个周期", run.count === 1 ? " cycle" : " cycles") : tr(" 次", "×"));
    row.append(el("span", "", period), el("b", "", count));
    if (run === history.currentRun) row.append(el("small", "", tr("进行中", "Active")));
    const bar = customElements.get("nt-progress") ? document.createElement("nt-progress") : el("i");
    bar.setAttribute("value", String(run.count));
    bar.setAttribute("max", String(history.best));
    if (bar.tagName === "I") bar.style.width = (100 * run.count) / history.best + "%";
    row.append(bar);
    runs.append(row);
  }
  return cards;
}
