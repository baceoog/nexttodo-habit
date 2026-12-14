import { maintain, due, bytes, type Batch, type Schedule } from "./archive";
import "./style.css";
import { importLoop } from "./transfer";
import { button, tr } from "./ui";
import { colorVar, daysLeft, live, read, restoreItem, tidy, trashed } from "./store";

const TEXT = {
  zh: {
    trash: "最近删除",
    none: "没有最近删除的习惯",
    restore: "恢复",
    left: (n: number) => (n ? `${n} 天后彻底删除` : "即将彻底删除"),
    stats: "数据",
    items: "习惯",
    failed: "保存失败",
  },
  en: {
    trash: "Recently deleted",
    none: "Nothing deleted recently",
    restore: "Restore",
    left: (n: number) => (n ? `Gone for good in ${n} day${n === 1 ? "" : "s"}` : "Going for good soon"),
    stats: "Data",
    items: "Habits",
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
  const setting = el("nt-row", "", tr("自动压缩 · 每季度", "Auto-compress quarterly"));
  const toggle = button(enabled ? tr("已开启", "On") : tr("已关闭", "Off"), async () => {
    try {
      await nt.storage.set("archive-off", enabled);
      draw();
    } catch {
      nt.ui.toast(say().failed);
    }
  });
  toggle.slot = "end";
  toggle.setAttribute("aria-pressed", String(enabled));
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
    el(
      "p",
      "note",
      tr("保留最近 30 天。仅压缩新版新增的打卡和修改记录。", "Keeps 30 days. Only new edits are compressed."),
    ),
    run,
  );
}

function draw() {
  const t = say();
  const trash = el("div", "group");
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
  const stats = el("div", "group");
  const importRow = row(tr("导入习惯", "Import habits"), "Loop CSV ZIP");
  importRow.setAttribute("clickable", "");
  importRow.setAttribute("chevron", "");
  importRow.addEventListener("click", () => importLoop(() => void read().then(draw)));
  stats.append(importRow, row(t.items, String(live().length)));
  const storage = el("div", "group");
  box.replaceChildren(
    el("h2", "", t.stats),
    stats,
    el("h2", "", tr("存储管理", "Storage")),
    storage,
    el("h2", "", t.trash),
    trash,
  );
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
