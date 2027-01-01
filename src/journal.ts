import { backLayer, guardChanges } from "./back";
import { today } from "./date";
import { allowHistory } from "./interactions";
import { read, observed, conflicts, logOf, record, type Item } from "./store";
import { button, el, textEditor, tr } from "./ui";
import { goalOn, isFree, type Entry } from "./records";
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

export const hosted = nt.context.place === "dialog" && nt.context.id === "checkin";
let opening = false;
export function hostDialog(title: string, args: Record<string, string>, refresh: () => void) {
  if (hosted || typeof nt.ui.dialog !== "function") return false;
  if (!opening) {
    opening = true;
    void nt.ui.dialog("checkin", { title: title.slice(0, 100), args })
      .then(() => read()).then(refresh)
      .catch(() => nt.ui.toast(tr("无法打开弹窗或刷新数据", "Could not open dialog or refresh data")))
      .finally(() => { opening = false; });
  }
  return true;
}

export function journal(item: Item, date: string, refresh: () => void, editNote = false) {
  if (date > today()) return;
  if (hostDialog(tr("打卡记录", "Check-in"), { item: item.id, date, focus: editNote ? "note" : "value" }, refresh)) return;
  const dialog = popup(item.name, () => dismiss());
  const parents = observed(item.id,date);
  const original = logOf(item.id)[date] ?? {};
  const input = el("input");
  input.type = "number";
  input.inputMode = "decimal";
  input.min = "0";
  input.step = "0.001";
  input.value = original.value?.toString() ?? "";
  const note = textEditor(original.note ?? "", tr("打卡备注（可选）", "Optional note"), 4);
  note.setAttribute("aria-label", tr("打卡备注", "Check-in note"));
  function showKeyboard() {
    // The host handles Android; older clients use the ordinary focus behavior.
    void nt.ui.showKeyboard?.().catch(() => {});
  }
  input.addEventListener("focus", showKeyboard);
  note.addEventListener("focusin", showKeyboard);
  dialog.classList.add("entry-sheet");
  dialog.setAttribute("aria-label", item.name);
  const heading = dialog.querySelector("strong")!;
  heading.append(el("small", "", new Date(date + "T12:00:00").toLocaleDateString(
    nt.context.language === "zh" ? "zh-CN" : "en-US",
    { year: "numeric", month: "long", day: "numeric", weekday: "short" },
  )));
  const actions = el("div", "entry-options");
  actions.setAttribute("role", "group");
  actions.setAttribute("aria-label", tr("打卡状态", "Status"));
  const initial = original.flag === "skip" ? "skip" : original.flag === "yes" || original.value !== undefined ? "done" : "clear";
  let choice = initial;
  function option(key: typeof initial, label: string) {
    const control = button(label, () => {
      choice = key;
      for (const child of actions.children) child.setAttribute("aria-pressed", String(child === control));
      error.textContent = "";
      if (item.goal && key === "done") input.focus();
    });
    control.setAttribute("aria-pressed", String(key === initial));
    actions.append(control);
  }
  option("done", item.goal ? tr("记录数值", "Value") : tr("已完成", "Done"));
  if (!isFree(item, date) || initial === "skip") option("skip", tr("请假", "Skip"));
  option("clear", tr("未记录", "Unset"));
  dialog.append(actions);
  input.oninput = () => {
    if (choice !== "done") (actions.firstElementChild as HTMLButtonElement).click();
  };
  const goal = goalOn(item, date);
  if (goal) {
    const label = el(
      "label",
      "",
      isFree(item, date) ? tr("当日总量 ", "Daily total ") + goal.unit : tr("实际数值 · 目标 ", "Value · target ") +
        (goal.max ? "≤ " : "≥ ") +
        goal.target +
        " " +
        goal.unit,
    );
    label.append(input);
    dialog.append(label);
  }
  const error = el("div", "error");
  let busy = false;
  const dismiss = guardChanges(
    () => dialog.close(),
    () => choice !== initial || note.value !== (original.note ?? "") || input.value !== (original.value?.toString() ?? ""),
    () => busy,
  );
  async function save(entry: Entry) {
    if (busy) return;
    busy = true;
    try {
      if (date !== today() && !await allowHistory(date)) return;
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
    tr("保存", "Save"),
    () => {
      if (choice === initial && input.value === (original.value?.toString() ?? "")) {
        const copy = { ...original };
        delete copy.note;
        return save({ ...copy, ...withNote() });
      }
      if (choice === "clear") return save(withNote());
      if (choice === "skip") return save({ ...withNote(), flag: "skip" });
      if (!item.goal) return save({ ...withNote(), flag: "yes" });
      if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) {
        error.textContent = tr("请输入非负数，最多三位小数", "Enter a non-negative number with up to three decimals");
        return;
      }
      return save({ ...withNote(), value: input.valueAsNumber });
    },
    "primary",
  );
  dialog.append(note, error, submit);
  if (hosted) {
    dialog.classList.add("host-content");
    dialog.querySelector("button")!.textContent = tr("返回", "Back");
    dialog.show();
  } else dialog.showModal();
  const release = backLayer(tr("打卡记录", "Check-in"), dismiss);
  dialog.addEventListener("close", release, { once: true });
  if (editNote) note.focus();
  else if (item.goal) input.focus();
  return dialog;
}
