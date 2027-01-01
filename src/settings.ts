import { maintain, due, bytes, type Batch, type Schedule } from "./archive";
import { selectedIds, selectedSingle } from "./widget";
import { protectionKey } from "./interactions";
import { updateReminders } from "./reminders";
import "./style.css";
import { hostDialog } from "./journal";
import "./transfer.css";
import { groupCard as card, button, mark, statusName, tr } from "./ui";
import { colorVar, daysLeft, live, read, restoreItem, soundKey, tidy, trashed } from "./store";

const TEXT = {
  zh: {
    trash: "最近删除",
    none: "没有最近删除的习惯",
    restore: "恢复",
    left: (n: number) => (n ? `${n} 天后彻底删除` : "即将彻底删除"),
    stats: "导入与导出",
    items: "习惯数量",
    failed: "保存失败",
  },
  en: {
    trash: "Recently deleted",
    none: "Nothing deleted recently",
    restore: "Restore",
    left: (n: number) => (n ? `Gone for good in ${n} day${n === 1 ? "" : "s"}` : "Going for good soon"),
    stats: "Import and export",
    items: "Habit count",
    failed: "Couldn't save",
  },
};
const say = () => TEXT[nt.context.language] ?? TEXT.zh;
const box = document.querySelector<HTMLElement>("#settings")!;

const el = (tag: string, cls = "", text = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

function row(label: string, value: string) {
  const r = el("nt-row", "", label);
  const v = el("span", "note", value);
  v.slot = "end";
  r.append(v);
  return r;
}

function deviceSetting(key: string, label: string, description: string, initial: boolean) {
  const setting = el("nt-row", "", label);
  const note = el("span", "", description);
  note.slot = "sub";
  const control = el("nt-switch");
  control.slot = "end";
  control.setAttribute("aria-label", label);
  control.setAttribute("disabled", "");
  nt.device.storage.get(key).then(value => {
    control.toggleAttribute("checked", typeof value === "boolean" ? value : initial);
    control.removeAttribute("disabled");
  }).catch(() => { note.textContent = say().failed; });
  control.addEventListener("change", async () => {
    const enabled = control.hasAttribute("checked");
    control.setAttribute("disabled", "");
    try {
      await nt.device.storage.set(key, enabled);
    } catch {
      control.toggleAttribute("checked", !enabled);
      nt.ui.toast(say().failed);
    } finally {
      control.removeAttribute("disabled");
    }
  });
  setting.append(note, control);
  return setting;
}

function feedbackCard() {
  const group = card(tr("交互反馈", "Feedback"));
  if (typeof nt.ui.sound === "function") group.append(deviceSetting(soundKey, tr("打卡音效", "Check-in sound"),
    tr("仅对这台设备生效，开启后跟随应用音效设置。", "On this device only. When on, follows app sound settings."), true));
  group.append(deviceSetting(protectionKey, tr("历史打卡保护", "Protect past check-ins"),
    tr("仅在这台设备上，修改过去日期的记录前需要确认。", "Confirm changes to past dates on this device."), false));
  return group;
}

let storageRevision = 0;
let storageSignature = "";
async function storageInfo(group: HTMLElement) {
  const revision = ++storageRevision;
  const keys = await nt.storage.keys();
  const data = new Map(await Promise.all(keys.map(async (k) => [k, await nt.storage.get(k)] as const)));
  if (!group.isConnected || revision !== storageRevision) return;
  const enabled = !data.get("archive-off");
  const batches = keys
    .filter((k) => k.startsWith("a:"))
    .map((k) => data.get(k) as Batch)
    .filter(Boolean);
  const size = (n: number) => (n / 1024).toFixed(2) + " KiB";
  const usage = size(bytes(Object.fromEntries(data)));
  const signature = JSON.stringify([usage, enabled, data.get("archive-clock"), batches.map(b => [b.at, b.saved])]);
  if (signature === storageSignature && group.childElementCount && !group.querySelector("[disabled]")) return;
  storageSignature = signature;
  const label = tr("自动压缩 · 每季度", "Auto-compress quarterly");
  const setting = el("nt-row", "", label);
  const toggle = el("nt-switch");
  toggle.setAttribute("aria-label", label);
  toggle.toggleAttribute("checked", enabled);
  toggle.addEventListener("change", async () => {
    toggle.setAttribute("disabled", "");
    try {
      await nt.storage.set("archive-off", !toggle.hasAttribute("checked"));
      await storageInfo(group);
    } catch {
      toggle.toggleAttribute("checked", enabled);
      toggle.removeAttribute("disabled");
      nt.ui.toast(say().failed);
    }
  });
  toggle.slot = "end";
  setting.append(toggle);
  const run = button(
    tr("立即压缩", "Compress now"),
    async () => {
      run.disabled = true;
      const status = await maintain(true);
      nt.ui.toast(
        status === "failed"
          ? tr("压缩中断，稍后重试", "Compression interrupted")
          : status === "done"
            ? tr("检查完成，已保留近期记录", "Check complete")
            : tr("正在分批处理", "In progress"),
      );
      draw();
    },
    "primary",
  );
  const schedule = (data.get("archive-clock") ?? {}) as Schedule;
  const note = el("span", "", tr("保留最近 30 天。仅压缩新版新增的打卡和修改记录。", "Keeps 30 days. Only new edits are compressed."));
  note.slot = "note";
  const actions = el("nt-row");
  actions.append(run);
  group.replaceChildren(
    row(tr("数据用量", "Usage"), usage + " / 1 MB"),
    setting,
    row(tr("下次检查", "Next check"), enabled ? due(schedule) : "—"),
    row(
      tr("上次压缩", "Last compressed"),
      batches
        .map((b) => b.at)
        .sort()
        .at(-1) ?? "—",
    ),
    row(tr("压缩节省（估算）", "Estimated savings"), size(batches.reduce((sum, b) => sum + b.saved, 0))),
    actions,
    note,
  );
}

function markGuide() {
  const guide = el("div", "mark-guide");
  const meanings = {
    done: tr("按计划完成了打卡。", "You met the scheduled goal."),
    rest: tr("之前的打卡已覆盖这一天，不增加实际打卡次数。", "Earlier check-ins cover this day. It adds no check-in."),
    pending: tr("当前计划还未完成。", "The current goal is still open."),
    missed: tr("到期时未完成计划。", "The goal was not met by the deadline."),
    extra: tr("计划外或超出目标次数的打卡。", "A check-in outside the schedule or beyond the target."),
    skip: tr("请假、暂停或归档期间不计漏打。", "Skipped, paused and archived days do not count as misses."),
    off: tr("空白格表示当天没有安排，也没有自动达标。", "A blank cell can mean an unscheduled day without coverage."),
  };
  for (const state of Object.keys(meanings) as (keyof typeof meanings)[]) {
    const line = el("div", "mark-row");
    const icon = mark(state);
    icon.classList.add(state);
    const text = el("div", "", statusName(state));
    text.append(el("div", "note", meanings[state]));
    line.append(icon, text);
    guide.append(line);
  }
  return guide;
}

function statsGuide() {
  const guide = card(tr("统计说明", "How stats work"));
  const entries = [
    [tr("习惯强度", "Habit strength"), tr(
      "首页的百分比反映近期坚持程度，跨月保留。从 0% 开始，每次结算保留原强度的 95%，达标再加 5 个百分点。休息、请假和待打卡不影响强度。",
      "The home percentage carries across months. Starting at 0%, each settled result keeps 95% of the previous score and adds 5 percentage points for a success. Rest, skipped and pending days have no effect.")],
    [tr("本月达标率", "Month rate"), tr(
      "所选月份的达标次数 ÷ 已结算次数。比如达标 9 次、漏打 1 次，达标率为 90%。每周目标每周结算一次，计入该周周日所在的月份。尚无结果时显示 —。",
      "Successes divided by settled results in the selected month. Nine successes and one miss give 90%. Each weekly goal counts once, in the month containing that week's Sunday. A dash means no results yet.")],
    [tr("实际打卡", "Check-ins"), tr(
      "所选月份实际完成打卡的天数，包含额外打卡。自动覆盖的休息日不计入。",
      "Days checked in during the selected month, including extra check-ins. Covered rest days do not count.")],
    [tr("连续次数与最长次数", "Current and best streaks"), tr(
      "漏打会中断连续记录，休息、请假、暂停和归档不会。每周目标按周计，导入的其他周期目标按实际周期计。周期长度改变后重新计算连续记录。",
      "Misses break a streak. Rest, skipped, paused and archived days do not. Weekly goals count weeks. Other imported goals count cycles. A change in cycle length starts a new streak.")],
    [tr("自由打卡", "Flexible check-ins"), tr(
      "普通打卡按天计次，数值型累加每天填写的数值。距上次打卡从最近一次有效记录算到今天。自由打卡不计算强度和达标率。",
      "Count recorded days or sum daily values. Days since last check-in runs from the latest recorded event to today. Flexible habits have no strength or success rate.")],
  ];
  for (const [title, text] of entries) {
    const line = el("nt-row", "", title);
    const explanation = el("div", "stat-explanation", text);
    explanation.slot = "sub";
    line.append(explanation);
    guide.append(line);
  }
  return guide;
}

let saved: string[] = [];
let single: string[] = [];
let syncSelection = () => {};

function widgetSettings(group: HTMLElement) {
  const title = tr("小组件使用说明", "Widget help");
  const info = button("", () => hostDialog(title, { widgets: "help" }, draw), "widget-info");
  info.setAttribute("aria-label", title);
  info.setAttribute("aria-haspopup", "dialog");
  info.innerHTML = '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v6m0-10v.5"/></svg>';
  group.after(info);
  function entry(label: string, widgets: string) {
    const row = el("nt-row");
    const content = el("span", "transfer-link", label);
    const icon = widgets === "today"
      ? '<path d="m3 6 1.5 1.5L7.5 4M11 6h10M3 12l1.5 1.5L7.5 10M11 12h10M3 18l1.5 1.5L7.5 16M11 18h10"/>'
      : '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>';
    content.insertAdjacentHTML("afterbegin", '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + icon + '</svg>');
    row.append(content);
    row.setAttribute("aria-haspopup", "dialog");
    row.setAttribute("clickable", "");
    row.setAttribute("chevron", "");
    const summary = el("span", "note");
    summary.slot = "end";
    row.append(summary);
    row.onclick = () => {
      const items = live().filter(item => !item.archived).map(({ id, name, group, color }) => ({ id, name, group, color }));
      const snapshot = JSON.stringify({ items, original: widgets === "single" ? single : saved });
      const args: Record<string, string> = { widgets, count: String(items.length) };
      if (new TextEncoder().encode(JSON.stringify(snapshot)).length < 96000) args.snapshot = snapshot;
      hostDialog(label, args, () => void reload().catch(() => nt.ui.toast(say().failed)));
    };
    group.append(row);
    return summary;
  }
  const today = entry(tr("今日习惯", "Today's habits"), "today");
  const separate = entry(tr("独立习惯卡片", "Individual habit cards"), "single");
  syncSelection = () => {
    const active = new Set(live().filter(item => !item.archived).map(item => item.id));
    const total = saved.filter(id => active.has(id)).length;
    const count = single.filter(id => active.has(id)).length;
    today.textContent = tr("已选 " + total + " 项", total + " selected");
    separate.textContent = tr("已选 " + count + "/7 项", count + "/7 selected");
  };
  syncSelection();
}

let layout = "";
let storageCard: HTMLElement;
let storageTimer = 0;
function draw() {
  const signature = JSON.stringify([nt.context.language, live().map(i => [i.id, i.name, i.archived]),
    trashed().map(i => [i.id, i.name, i.color, daysLeft(i)])]);
  if (layout === signature) {
    syncSelection();
    clearTimeout(storageTimer);
    storageTimer = window.setTimeout(() => void storageInfo(storageCard).catch(() => {}), 1200);
    return;
  }
  layout = signature;
  clearTimeout(storageTimer);
  const t = say();
  const trash = card(t.trash);
  const list = trashed().filter(item => daysLeft(item) > 0);
  if (!list.length) trash.append(el("nt-row", "", t.none));
  for (const item of list) {
    const r = el("nt-row");
    const dot = el("span", "dot");
    dot.style.background = colorVar(item.color);
    const name = el("span", "rname");
    name.append(dot, item.name);
    const sub = el("span", "", t.left(daysLeft(item)));
    sub.slot = "sub";
    const b = el("nt-button", "", t.restore);
    b.slot = "end";
    b.setAttribute("variant", "tonal");
    b.addEventListener("click", () => void restoreItem(item).then(draw, () => {
      nt.ui.toast(daysLeft(item) ? t.failed : tr("恢复期限已过", "The recovery period has ended"));
      void reload().catch(() => nt.ui.toast(t.failed));
    }));
    r.append(name, sub, b);
    trash.append(r);
  }
  const transfers = card(t.stats);
  function transferRow(label: string, arrow: string, transfer: "import" | "export") {
    const control = el("nt-row");
    control.setAttribute("clickable", "");
    control.addEventListener("click", () => {
      if (!hostDialog(label, { transfer }, draw))
        void nt.ui.toast(tr("请升级 NextTodo 以使用原生弹窗", "Update NextTodo to use native dialogs"));
    });
    control.setAttribute("aria-haspopup", "dialog");
    const content = el("span", "transfer-link", label);
    content.insertAdjacentHTML("afterbegin", `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M12 3v11 ${arrow}"/>
    </svg>`);
    control.append(content);
    return control;
  }
  transfers.append(
    transferRow(tr("导入习惯", "Import habits"), "M7.5 9.5 12 14l4.5-4.5", "import"),
    transferRow(tr("导出习惯", "Export habits"), "M7.5 7.5 12 3l4.5 4.5", "export"),
  );
  const stats = card();
  const countRow = el("nt-row");
  const count = el("div", "habit-count");
  count.append(el("span", "", t.items), el("span", "", String(live().length)));
  countRow.append(count);
  stats.append(countRow);
  const storage = card(tr("存储管理", "Storage"));
  storageCard = storage;
  const help = card(tr("标记说明", "Check-in symbols"));
  help.append(markGuide());
  box.replaceChildren(stats, transfers, storage, trash, help, statsGuide());
  if (nt.cards) {
    const section = el("section", "widget-settings");
    const widget = card(tr("桌面小组件", "Desktop widgets"));
    section.append(widget);
    stats.after(section);
    widgetSettings(widget);
  }
  if (nt.device?.storage) storage.before(feedbackCard());
  void storageInfo(storage).catch(() => (storage.textContent = say().failed));
}

let refresh = 0;
let reloadRevision = 0;
async function reload() {
  const request = ++reloadRevision;
  const [current, ids, picked] = await Promise.all([read(), nt.cards ? selectedIds() : [], nt.cards ? selectedSingle() : []]);
  if (!current || request !== reloadRevision) return;
  single = picked;
  void updateReminders();
  saved = ids;
  draw();
}
nt.on("data", () => {
  clearTimeout(refresh);
  refresh = window.setTimeout(() => void reload().catch(() => nt.ui.toast(say().failed)), 150);
});
nt.on("context", () => { if (layout) draw(); });
void reload().then(() => tidy(10)).catch(() => nt.ui.toast(say().failed));
