import { today } from "./date";
import { addMonths, firstDay, firstMonth, monthLabel, pickerStart } from "./month";
import { button, el, tr, zh } from "./ui";

export function monthNav(month: string, jump: (month: string, date?: string) => void, through = today(), selected?: string) {
  const last = through.slice(0, 7);
  const nav = el("div", "bar");
  const title = button(monthLabel(month, zh()), pick);
  title.setAttribute("aria-haspopup", "dialog");

  function arrow(delta: number, label: string, disabled: boolean, action: () => void) {
    const b = button(delta < 0 ? "‹" : "›", action, "arrow");
    b.setAttribute("aria-label", label);
    b.disabled = disabled;
    return b;
  }
  nav.append(
    arrow(-1, tr("上个月", "Previous month"), month <= firstMonth, () => jump(addMonths(month, -1))),
    title,
    arrow(1, tr("下个月", "Next month"), month >= last, () => jump(addMonths(month, 1))),
  );

  async function pick() {
    try {
      const d = await nt.ui.pickDate({ value: pickerStart(month, selected) });
      if (!d || !nav.isConnected) return;
      if (d < firstDay) {
        nt.ui.toast(tr("最早可查看 ", "Earliest available date: ") + firstDay);
        return;
      }
      if (d > through) {
        nt.ui.toast(tr("最晚可查看 ", "Latest available date: ") + through);
        return;
      }
      jump(d.slice(0, 7), d);
    } catch {
      nt.ui.toast(tr("无法打开日期选择器", "Could not open the date picker"));
    }
  }
  return nav;
}
