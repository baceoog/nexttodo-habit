import { backLayer, guardChanges } from "./back";
import { colorVar, live, read, type Item } from "./store";
import { button, el, groupCard, tr } from "./ui";
import { assignSlots, publish, selectedIds, selectedSingle, singleKey, singleNames, widgetKey } from "./widget";

export function widgetHelp(root: HTMLElement) {
  const guide = document.createDocumentFragment();
  root.className = "widget-guide";
  root.hidden = false;
  for (const [heading, description] of [
    [tr("今日习惯", "Today's habits"), tr("每页显示 1～7 个习惯，点击箭头翻页。", "Use the arrows to browse 1–7 habits per page.")],
    [tr("独立习惯卡片", "Individual habit cards"), tr("最多添加 7 张独立卡片，可与「今日习惯」同时使用。", "Add up to 7 separate cards alongside Today's habits.")],
    [tr("添加到桌面", "Add to your desktop"), tr("在桌面添加 NextTodo「插件卡片」，选择习惯名称或「今日习惯」。", "Add a NextTodo plugin widget and choose a habit name or Today's habits.")],
    [tr("桌面打卡", "Check in"), tr("点击勾号打卡或撤销，点击加号累加数值。打卡和翻页需要 NextTodo API 1.7 及以上版本。", "Tap the check to toggle a habit or + to increment. Actions and paging require NextTodo API 1.7 or later.")],
  ]) {
    const section = el("section");
    section.append(el("strong", "", heading), el("p", "", description));
    guide.append(section);
  }
  root.replaceChildren(guide, button(tr("知道了", "Got it"), () => nt.ui.close(), "primary"));
}

type PickerData = { items: Pick<Item, "id" | "name" | "group" | "color">[]; original: string[] };

export async function chooseWidgets(root: HTMLElement, args: Record<string, string>) {
  const separate = args.widgets === "single";
  root.className = "widget-picker";
  root.style.setProperty("--picker-height", Math.min(520, 220 + Math.max(3, Number(args.count ?? 6)) * 50) + "px");
  root.hidden = false;
  let data: PickerData;
  if (args.snapshot) data = JSON.parse(args.snapshot);
  else {
    root.replaceChildren();
    const timer = window.setTimeout(() => {
      root.replaceChildren(el("div", "widget-empty", tr("正在加载习惯…", "Loading habits…")));
    }, 200);
    try {
      const [original, current] = await Promise.all([separate ? selectedSingle() : selectedIds(), read()]);
      if (!current) throw Error("Stale selection");
      data = { original, items: live().filter(item => !item.archived) };
    } catch {
      const error = el("div", "widget-empty");
      error.append(button(tr("加载失败，点击重试", "Retry loading"), () => chooseWidgets(root, args)));
      root.replaceChildren(error);
      return;
    } finally {
      clearTimeout(timer);
    }
  }
  const { items, original } = data;
  const active = new Set(items.map(item => item.id));
  const initial = new Set(original.filter(id => active.has(id)));
  const selected = new Set(initial);
  const limit = separate ? singleNames.length : Infinity;
  const dirty = () => initial.size !== selected.size || [...initial].some(id => !selected.has(id));
  let busy = false;
  const close = () => {
    release();
    void nt.ui.close();
  };
  const cancel = guardChanges(close, dirty, () => busy);
  const release = backLayer(tr("选择习惯", "Choose habits"), cancel);
  const toolbar = el("div", "widget-toolbar");
  const footer = el("div", "widget-controls");
  const summary = el("strong");
  summary.setAttribute("aria-live", "polite");
  const done = button(tr("完成", "Done"), save, "primary");
  const field = el("label", "widget-search");
  field.innerHTML = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>';
  const search = el("input");
  search.type = "search";
  search.placeholder = tr("搜索习惯或分组", "Search habits or groups");
  search.setAttribute("aria-label", search.placeholder);
  field.append(search);
  const filters = document.createElement("nt-segmented");
  filters.setAttribute("value", "all");
  filters.setAttribute("aria-label", tr("筛选习惯", "Filter habits"));
  filters.append(new Option(tr("全部", "All"), "all"), new Option(tr("已选择", "Selected"), "yes"),
    new Option(tr("未选择", "Unselected"), "no"));
  const select = button(tr("全选", "Select all"), () => change(true));
  const clear = button(tr("清空", "Clear"), () => change(false));
  footer.append(summary, select, clear, done);
  toolbar.append(field, filters);
  const list = el("div", "widget-list");
  const empty = el("div", "widget-empty");
  empty.setAttribute("role", "status");
  const groups = new Map<string, typeof items>();
  for (const item of items) {
    const group = item.group || tr("未分组", "Ungrouped");
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(item);
  }
  const sections = [...groups].map(([group, habits]) => {
    const card = groupCard();
    list.append(card);
    const rows = habits.map(item => {
      const line = el("label", "widget-option");
      const dot = el("span", "dot");
      dot.style.background = colorVar(item.color);
      const check = el("input");
      check.type = "checkbox";
      check.onchange = () => {
        if (check.checked && selected.size < limit) selected.add(item.id);
        if (!check.checked) selected.delete(item.id);
        sync();
      };
      const mark = el("span", "widget-check");
      mark.setAttribute("aria-hidden", "true");
      line.append(dot, el("span", "", item.name), check, mark);
      card.append(line);
      return { id: item.id, line, check, text: (group + " " + item.name).toLowerCase() };
    });
    return { group, card, rows };
  });
  list.append(empty);
  let visible: string[] = [];
  function change(enable: boolean) {
    for (const id of visible) {
      if (!enable) selected.delete(id);
      else if (selected.size < limit) selected.add(id);
    }
    sync();
  }
  function sync() {
    const query = search.value.trim().toLowerCase();
    const filter = filters.getAttribute("value");
    const full = selected.size >= limit;
    visible = [];
    for (const { card, group, rows } of sections) {
      let count = 0;
      const start = visible.length;
      for (const { id, line, check, text } of rows) {
        const on = selected.has(id);
        if (on) count++;
        check.checked = on;
        check.disabled = busy || (full && !on);
        line.hidden = !text.includes(query) || (filter === "yes" && !on) || (filter === "no" && on);
        if (!line.hidden) visible.push(id);
      }
      card.hidden = start === visible.length;
      if (groups.size > 1 || items[0]?.group) card.setAttribute("label", group + " · " + count + "/" + rows.length);
    }
    empty.hidden = !!visible.length;
    if (empty.hidden) empty.textContent = "";
    else if (filter === "yes" && !selected.size) empty.textContent = tr("暂未选择习惯", "No habits selected");
    else if (query) empty.textContent = tr("未找到相关习惯", "No matching habits");
    else if (filter === "no" && items.length) empty.textContent = tr("已选择全部习惯", "All habits selected");
    else empty.textContent = tr("暂无可选习惯", "No active habits");
    const value = selected.size + "/" + (separate ? limit : items.length);
    summary.textContent = tr("已选 " + value, value + " selected");
    const filtered = !!query || filter !== "all";
    const missing = visible.filter(id => !selected.has(id)).length;
    select.textContent = filtered ? tr("选中结果", "Select matches") : tr("全选", "Select all");
    clear.textContent = filtered ? tr("清除结果", "Clear matches") : tr("清空", "Clear");
    select.hidden = !missing || selected.size + missing > limit;
    clear.hidden = visible.length === missing;
    select.disabled = clear.disabled = busy;
    done.disabled = busy;
  }
  function filterList() {
    sync();
    list.scrollTop = 0;
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      list.animate([{ opacity: 0.55 }, { opacity: 1 }], 120);
  }
  search.oninput = filters.onchange = filterList;
  sync();
  root.replaceChildren(toolbar, list, footer);

  async function save() {
    if (busy) return;
    if (!dirty() && !original.some(id => id && !active.has(id))) return close();
    busy = true;
    sync();
    try {
      const [ids, slots, current] = await Promise.all([selectedIds(), selectedSingle(), read()]);
      const valid = new Set(live().filter(item => !item.archived).map(item => item.id));
      if (!current || JSON.stringify(separate ? slots : ids) !== JSON.stringify(original) ||
          [...selected].some(id => !valid.has(id))) {
        nt.ui.toast(tr("习惯或选择已变化，请返回后重新选择", "Selection changed. Go back and reopen."));
        return;
      }
      const next = separate ? assignSlots(slots, selected) : [...selected];
      await nt.storage.set(separate ? singleKey : widgetKey, next);
      try {
        await publish(separate ? ids : next, separate ? next : slots);
      } catch {
        nt.ui.toast(tr("已保存，卡片将在后台重试更新", "Saved. The card will refresh in the background."));
      }
      close();
    } catch {
      nt.ui.toast(tr("保存失败，请重试", "Could not save. Try again."));
    } finally {
      busy = false;
      sync();
    }
  }
}
