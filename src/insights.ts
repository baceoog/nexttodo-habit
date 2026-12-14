import { day, monday, parse, range } from "./date";
import { level } from "./intensity";
import { type History } from "./schedule";
import { button, el, statusName, tr } from "./ui";

export function insights(year: string, history: History, select: (date: string) => void, edit: () => void) {
  const box = el("section", "card insights");
  const first = year + "-01-01";
  const dates = range(first, year + "-12-31");
  const grid = el("div", "annual");
  const scroll = el("div", "annual-scroll");
  const caption = el("div", "note", tr("点选日期定位至月历", "Select a day to open its month"));
  let count = 0;
  for (const date of range(day(monday(parse(first))), dates.at(-1)!)) {
    if (date < first) {
      grid.append(el("span"));
      continue;
    }
    const status = history.status(date);
    const checked = status === "done" || status === "extra";
    if (checked) count++;
    const cell = button("", () => select(date), "sq l" + (checked ? level(history.heat.get(date) ?? 0.1) : 0));
    cell.title = date + " · " + statusName(status);
    cell.setAttribute("aria-label", cell.title);
    cell.disabled = status === "future";
    cell.onfocus = cell.onmouseenter = () => {
      caption.textContent = cell.title;
    };
    if (status === "skip") cell.classList.add("leave");
    grid.append(cell);
  }
  scroll.append(grid);
  box.append(
    el("strong", "", year + tr(" 年热力图", " calendar")),
    el("span", "note", tr("实际打卡 ", "Check-ins · ") + count),
    scroll,
    caption,
    button(tr("编辑打卡", "Edit check-ins"), edit, "edit-calendar"),
  );
  box.append(el("strong", "runs-title", tr("最佳连续记录", "Best streaks")));
  if (!history.bestRuns.length)
    box.append(el("span", "note", tr("首次达标后将在这里显示", "Complete your first goal to start a streak.")));
  for (const run of history.bestRuns) {
    const row = button("", () => select(run.to), "run");
    const period = run.from === run.to ? run.to : run.from + " – " + run.to;
    const count = run.count + (history.weekly ? tr(" 周", " wk") : tr(" 次", "×"));
    row.append(el("span", "", period), el("b", "", count));
    if (run === history.currentRun) row.append(el("small", "", tr("进行中", "Active")));
    const bar = el("i");
    bar.style.width = (100 * run.count) / history.best + "%";
    row.append(bar);
    box.append(row);
  }
  return box;
}
