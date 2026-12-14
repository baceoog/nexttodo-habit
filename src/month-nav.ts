import { today } from "./date";
import { addMonths, monthLabel } from "./month";
import { button, el, tr, zh } from "./ui";

export function monthNav(month: string, jump: (month: string, date?: string) => void, through = today()) {
  const first = "1000-01";
  const current = today().slice(0, 7);
  const minYear = Number(first.slice(0, 4));
  const last = through.slice(0, 7);
  const maxYear = Number(last.slice(0, 4));
  const nav = el("div", "bar");
  const panel = el("dialog", "month-picker");
  panel.setAttribute("aria-label", tr("跳转日期", "Jump to date"));
  const title = button(monthLabel(month, zh()), open);
  title.setAttribute("aria-haspopup", "dialog");
  let year = Number(month.slice(0, 4));
  let lastYear = maxYear;

  function arrow(delta: number, label: string, disabled: boolean, action: () => void) {
    const b = button(delta < 0 ? "‹" : "›", action, "arrow");
    b.setAttribute("aria-label", label);
    b.disabled = disabled;
    return b;
  }
  nav.append(
    arrow(-1, tr("上个月", "Previous month"), month <= first, () => jump(addMonths(month, -1))),
    title,
    arrow(1, tr("下个月", "Next month"), month >= last, () => jump(addMonths(month, 1))),
    panel,
  );

  function close() {
    panel.close();
    title.setAttribute("aria-expanded", "false");
  }
  panel.onclose = () => title.setAttribute("aria-expanded", "false");
  // The backdrop consumes the outside click so it cannot toggle an underlying day.
  panel.onclick = (event) => {
    if (event.target !== panel) return;
    const r = panel.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close();
  };
  function open() {
    year = Number(month.slice(0, 4));
    render(false);
    title.setAttribute("aria-expanded", "true");
    panel.showModal();
    const room = innerHeight - panel.offsetHeight - 8;
    const top = Math.min(title.getBoundingClientRect().bottom + 4, room);
    panel.style.top = Math.max(8, top) + "px";
  }
  function select(target: string, date?: string) {
    close();
    jump(target, date);
  }
  async function pick() {
    close();
    try {
      const d = await nt.ui.pickDate();
      if (!d || !nav.isConnected) return;
      if (d > through) {
        nt.ui.toast(tr("最晚可查看 ", "Latest available date: ") + through);
        return;
      }
      jump(d.slice(0, 7), d);
    } catch {
      nt.ui.toast(tr("无法打开日期选择器", "Could not open the date picker"));
    }
  }
  function render(years: boolean) {
    const header = el("div", "bar");
    const grid = el("div", "month-options");
    const footer = el("div", "bar");
    if (years) {
      const move = (delta: number) => {
        lastYear += delta;
        render(true);
      };
      header.append(
        arrow(-1, tr("更早年份", "Earlier years"), lastYear - 11 <= minYear, () => move(-12)),
        button(lastYear - 11 + " – " + lastYear, () => render(false)),
        arrow(1, tr("更晚年份", "Later years"), lastYear >= maxYear, () => move(12)),
      );
      for (let y = lastYear - 11; y <= lastYear; y++) {
        const b = button(String(y), () => {
          year = y;
          render(false);
        });
        b.disabled = y < minYear || y > maxYear;
        b.setAttribute("aria-pressed", String(year === y));
        grid.append(b);
      }
      footer.append(
        button(tr("回到今年", "This year"), () => {
          year = Number(current.slice(0, 4));
          render(false);
        }),
      );
    } else {
      const move = (delta: number) => {
        year += delta;
        render(false);
      };
      header.append(
        arrow(-1, tr("上一年", "Previous year"), year <= minYear, () => move(-1)),
        button(String(year) + tr("年", ""), () => {
          lastYear = maxYear - 12 * Math.floor((maxYear - year) / 12);
          render(true);
        }),
        arrow(1, tr("下一年", "Next year"), year >= maxYear, () => move(1)),
      );
      for (let i = 1; i <= 12; i++) {
        const value = year + "-" + String(i).padStart(2, "0");
        const label = zh() ? i + "月" : new Date(year, i - 1, 1).toLocaleDateString("en", { month: "short" });
        const b = button(label, () => select(value));
        b.disabled = value < first || value > last;
        b.setAttribute("aria-pressed", String(value === month));
        if (value === current) b.setAttribute("aria-current", "date");
        grid.append(b);
      }
      footer.append(
        button(tr("回到本月", "This month"), () => select(current)),
        button(tr("指定日期", "Pick date"), pick),
      );
    }
    panel.replaceChildren(header, grid, footer);
    if (panel.open) header.querySelectorAll("button")[1].focus();
  }
  return nav;
}
