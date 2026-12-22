import { maintain, due, bytes, type Batch, type Schedule } from "./archive";
import "./style.css";
import { importHabits, exportHabits } from "./transfer";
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

function feedbackCard() {
  const label = tr("打卡音效", "Check-in sound");
  const setting = el("nt-row", "", label);
  const note = el("span", "", tr("仅对这台设备生效，开启后跟随应用音效设置。", "On this device only. When on, follows app sound settings."));
  note.slot = "sub";
  const toggle = el("nt-switch");
  toggle.slot = "end";
  toggle.setAttribute("aria-label", label);
  toggle.setAttribute("disabled", "");
  nt.device.storage.get(soundKey).then(value => {
    toggle.toggleAttribute("checked", value !== false);
    toggle.removeAttribute("disabled");
  }).catch(() => { note.textContent = tr("无法读取音效设置", "Couldn’t load sound settings"); });
  toggle.addEventListener("change", async () => {
    const enabled = toggle.hasAttribute("checked");
    toggle.setAttribute("disabled", "");
    try {
      await nt.device.storage.set(soundKey, enabled);
    } catch {
      toggle.toggleAttribute("checked", !enabled);
      nt.ui.toast(say().failed);
    } finally {
      toggle.removeAttribute("disabled");
    }
  });
  setting.append(note, toggle);
  return card(tr("交互反馈", "Feedback"), setting);
}

async function storageInfo(group: HTMLElement) {
  const keys = await nt.storage.keys();
  const data = new Map(await Promise.all(keys.map(async (k) => [k, await nt.storage.get(k)] as const)));
  if (!group.isConnected) return;
  const enabled = !data.get("archive-off");
  const batches = keys
    .filter((k) => k.startsWith("a:"))
    .map((k) => data.get(k) as Batch)
    .filter(Boolean);
  const size = (n: number) => (n / 1024).toFixed(2) + " KiB";
  const label = tr("自动压缩 · 每季度", "Auto-compress quarterly");
  const setting = el("nt-row", "", label);
  const toggle = el("nt-switch");
  toggle.setAttribute("aria-label", label);
  toggle.toggleAttribute("checked", enabled);
  toggle.addEventListener("change", async () => {
    toggle.setAttribute("disabled", "");
    try {
      await nt.storage.set("archive-off", !toggle.hasAttribute("checked"));
      draw();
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
  group.append(
    row(tr("数据用量", "Usage"), size(bytes(Object.fromEntries(data))) + " / 1 MB"),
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
    skip: tr("请假或暂停期间跳过，不计漏打。", "Skipped or paused days do not count as misses."),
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

function draw() {
  const t = say();
  const trash = card(t.trash);
  const list = trashed();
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
    b.addEventListener("click", () => void restoreItem(item).then(draw, () => nt.ui.toast(t.failed)));
    r.append(name, sub, b);
    trash.append(r);
  }
  const transfers = card(t.stats);
  function transferRow(label: string, arrow: string, action: () => void) {
    const control = el("nt-row");
    control.setAttribute("clickable", "");
    control.addEventListener("click", action);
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
    transferRow(tr("导入习惯", "Import habits"), "M7.5 9.5 12 14l4.5-4.5", () => importHabits(() => void read().then(draw))),
    transferRow(tr("导出习惯", "Export habits"), "M7.5 7.5 12 3l4.5 4.5", exportHabits),
  );
  const stats = card();
  stats.append(row(t.items, String(live().length)));
  const storage = card(tr("存储管理", "Storage"));
  const help = card(tr("标记说明", "Check-in symbols"));
  help.append(markGuide());
  box.replaceChildren(stats, transfers, storage, trash, help);
  if (nt.device?.storage && typeof nt.ui.sound === "function") storage.before(feedbackCard());
  void storageInfo(storage).catch(() => (storage.textContent = say().failed));
}

let refresh = 0;
nt.on("data", () => {
  clearTimeout(refresh);
  refresh = window.setTimeout(() => void read().then(draw), 150);
});
nt.on("context", () => draw());
void read()
  .then(draw)
  .then(() => tidy(10));
