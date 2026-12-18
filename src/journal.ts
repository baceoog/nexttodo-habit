import { backLayer, guardChanges } from "./back";
import { today } from "./date";
import { observed, conflicts, logOf, record, type Item } from "./store";
import { button, el, tr } from "./ui";
import { isFree, type Entry } from "./records";
import "./journal.css";

export function popup(title: string, dismiss?: () => void) {
  const dialog = el("dialog", "journal");
  const close = dismiss ?? (() => dialog.close());
  const head = el("div", "journal-head");
  head.append(
    el("strong", "", title),
    button(tr("关闭", "Close"), close),
  );
  dialog.append(head);
  if (dismiss) dialog.oncancel = (event) => {
    event.preventDefault();
    close();
  };
  dialog.onclose = () => dialog.remove();
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      close();
  });
  document.body.append(dialog);
  return dialog;
}

export function journal(item: Item, date: string, refresh: () => void) {
  if (date > today()) return;
  const dialog = popup(item.name, () => dismiss());
  const parents = observed(item.id,date);
  const original = logOf(item.id)[date] ?? {};
  const input = el("input");
  input.type = "number";
  input.min = "0";
  input.step = "0.001";
  input.value = original.value?.toString() ?? "";
  const note = el("textarea");
  note.rows = 4;
  note.placeholder = tr("打卡备注（可选）", "Optional note");
  note.value = original.note ?? "";
  const actions = el("div", "journal-actions");
  dialog.append(el("span", "", date));
  if (item.goal) {
    const label = el(
      "label",
      "",
      isFree(item, date) ? tr("当日总量 ", "Daily total ") + item.goal.unit : tr("实际数值 · 目标 ", "Value · target ") +
        (item.goal.max ? "≤ " : "≥ ") +
        item.goal.target +
        " " +
        item.goal.unit,
    );
    label.append(input);
    dialog.append(label);
  }
  const error = el("div", "error");
  let busy = false;
  const dismiss = guardChanges(
    () => dialog.close(),
    () => note.value !== (original.note ?? "") || input.value !== (original.value?.toString() ?? ""),
    () => busy,
  );
  async function save(entry: Entry) {
    if (busy) return;
    busy = true;
    try {
      await record(item, date, entry, parents);
      dialog.close();
      refresh();
    } catch {
      error.textContent = tr("保存失败，请重试", "Could not save");
    } finally {
      busy = false;
    }
  }
  const versions = conflicts.get("d:" + item.id + ":" + date);
  if (versions) {
    dialog.append(el("strong","",tr("多端修改，请选择保留的版本","Conflicting edits · select a version")));
    for (const e of versions) {
      const status = e.value !== undefined ? String(e.value) :
        e.flag === "yes" ? tr("已完成","Done") : e.flag === "skip" ? tr("跳过","Skipped") :
        e.flag === "auto" ? tr("自动达标","Covered") : e.flag === "no" ? tr("未完成","Missed") : tr("清除状态","Clear");
      dialog.append(button([status,e.note].filter(Boolean).join(" · "), () => save(e)));
    }
  }
  const withNote = () => (note.value ? { note: note.value } : {});
  const submit = button(
    item.goal ? tr("保存数值", "Save value") : tr("完成打卡", "Check in"),
    () => {
      if (!item.goal) return save({ ...withNote(), flag: "yes" });
      if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) {
        error.textContent = tr("请输入非负数，最多三位小数", "Enter a non-negative number with up to three decimals");
        return;
      }
      return save({ ...withNote(), value: input.valueAsNumber });
    },
    "primary",
  );
  actions.append(
    submit,
    button(tr("仅保存备注", "Save note only"), () => {
      const copy = { ...original };
      delete copy.note;
      return save({ ...copy, ...withNote() });
    }),
  );
  if (!isFree(item, date)) actions.append(button(tr("请假跳过", "Skip day"), () => save({ ...withNote(), flag: "skip" })));
  if (original.flag || original.value !== undefined)
    actions.append(button(tr("清除状态", "Clear status"), () => save(withNote())));
  dialog.append(note, actions, error);
  dialog.showModal();
  const release = backLayer(tr("打卡记录", "Check-in"), dismiss);
  dialog.addEventListener("close", release, { once: true });
  if (item.goal) input.focus();
}
