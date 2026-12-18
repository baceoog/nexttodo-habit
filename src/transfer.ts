import { popup } from "./journal";
import { backupZip, preview, readBackup, restore, snapshot, type Mode } from "./backup";
import { today } from "./date";
import { loopZip, readLoop, unique } from "./loop";
import { insert, read, state, live } from "./store";
import { button, el, tr } from "./ui";

import "./transfer.css";

function transferDialog(title: string) {
  const dialog = popup(title);
  dialog.classList.add("transfer");
  const close = dialog.querySelector("button")!;
  close.setAttribute("aria-label", close.textContent!);
  close.textContent = "×";
  const content = el("div", "transfer-content");
  const actions = el("div", "transfer-actions");
  const status = el("div", "note transfer-status");
  status.setAttribute("role", "status");
  dialog.append(content, actions);
  return { dialog, content, actions, status };
}

function summaryRow(title: string, value: string) {
  const row = el("div", "transfer-row");
  row.append(el("span", "", title), el("span", "note", value));
  return row;
}

function previewList(count: number) {
  const details = el("details", "transfer-list");
  details.append(el("summary", "", tr("查看明细", "Preview") + " · " + count));
  return details;
}

export function importHabits(refresh: () => void) {
  const { dialog, content, actions, status } = transferDialog(tr("导入习惯", "Import habits"));
  dialog.addEventListener("cancel", (e) => {
    if (file.disabled) e.preventDefault();
  });
  dialog.addEventListener(
    "click",
    (e) => {
      if (file.disabled && e.target === dialog) e.stopImmediatePropagation();
    },
    true,
  );
  const file = el("input");
  file.type = "file";
  file.accept = ".zip,application/zip";
  file.hidden = true;
  const list = el("div", "preview");
  const fileName = el(
    "span",
    "transfer-name",
    tr("习惯追踪备份或 Loop CSV ZIP", "Habit Tracker backup or Loop CSV ZIP"),
  );
  const choose = button(tr("选择文件", "Choose ZIP"), () => file.click(), "pick-zip");
  const picker = el("div", "transfer-picker");
  picker.append(fileName, choose, file);
  content.append(picker, status, list);
  function finish(count: number) {
    const message = el("div", "transfer-success");
    const tick = el("span", "", "✓");
    tick.setAttribute("aria-hidden", "true");
    message.append(
      tick,
      el("b", "", tr("导入完成", "Import complete")),
      el("div", "note", tr("已导入 ", "Habits imported: ") + count + tr(" 个习惯", "")),
    );
    message.setAttribute("role", "status");
    content.replaceChildren(message);
    actions.replaceChildren(button(tr("完成", "Done"), () => dialog.close(), "primary"));
    actions.querySelector("button")!.focus();
  }
  file.onchange = async () => {
    const selected = file.files?.[0];
    if (!selected) return;
    list.replaceChildren();
    actions.replaceChildren();
    fileName.title = selected.name;
    fileName.textContent = selected.name;
    choose.textContent = tr("更换", "Change");
    choose.disabled = true;
    status.textContent = tr("正在读取…", "Reading…");
    try {
      file.disabled = true;
      if (selected.size > 32 * 1024 * 1024) throw Error("ZIP > 32 MB");
      const bytes = new Uint8Array(await selected.arrayBuffer());
      const dataSet = await readBackup(bytes);
      if (dataSet) {
        const backup = dataSet;
        const expected = JSON.stringify(await snapshot());
        const modes = el("div", "transfer-modes");
        modes.setAttribute("role", "radiogroup");
        modes.setAttribute("aria-label", tr("导入方式", "Import method"));
        const details = el("div", "preview");
        list.append(modes, details);
        const choices: [Mode, string][] = [
          ["new", tr("仅导入不重名习惯", "Import new habits only")],
          ["merge", tr("合并历史记录", "Merge history")],
          ["replace", tr("完整恢复", "Replace all habits")],
        ];
        function show(mode: Mode) {
          const changes = preview(backup, mode);
          details.replaceChildren();
          actions.replaceChildren();
          status.textContent = tr("完整备份 · ", "Full backup · ") + backup.length + tr(" 个习惯", " habits");
          details.append(
            el(
              "div",
              mode === "replace" ? "note transfer-warning" : "note",
              mode === "replace"
                ? tr(
                    "当前习惯将移入最近删除，保留 7 天。请先备份并完成多端同步。",
                    "Current habits move to trash for 7 days. Sync and back up first.",
                  )
                : mode === "merge"
                  ? tr(
                      "添加新习惯。同名且单位一致时只补缺失日期，保留当前记录。",
                      "Add new habits and fill missing dates for matching names and units.",
                    )
                  : tr("同名习惯将跳过。", "Matching names will be skipped."),
            ),
          );
          if (!changes.length) return details.append(el("div", "note", tr("没有可导入的数据", "Nothing to import")));
          const rows = previewList(changes.length);
          for (const c of changes)
            rows.append(summaryRow(c.name, (c.merge ? tr("补充 ", "Fill ") : "") + c.days + tr(" 天", " days")));
          details.append(rows);
          const apply = button(
            mode === "replace"
              ? tr("确认完整恢复", "Replace all habits")
              : tr("确认导入 " + changes.length + " 个习惯", "Import habits · " + changes.length),
            async () => {
              file.disabled = true;
              const controls = dialog.querySelectorAll("button,input");
              controls.forEach((c) => c.setAttribute("disabled", ""));
              try {
                if (
                  mode === "replace" &&
                  !(await nt.ui.confirm(
                    tr(
                      "用备份替换全部现有习惯？原习惯可在最近删除中恢复 7 天。",
                      "Replace all habits? Originals remain in trash for 7 days.",
                    ),
                  ))
                )
                  return;
                content.scrollTop = 0;
                status.textContent = tr(
                  "正在恢复，请勿关闭或在其他设备编辑",
                  "Restoring. Keep open and avoid other edits.",
                );
                await restore(
                  backup,
                  mode,
                  expected,
                  (n) => (status.textContent = tr("恢复中，请勿关闭 · 已写入 ", "Restoring, keep open · Writes ") + n),
                );
                finish(changes.length);
              } catch (error) {
                list.replaceChildren();
                actions.replaceChildren();
                status.textContent = String(error);
              } finally {
                controls.forEach((c) => c.removeAttribute("disabled"));
                file.disabled = false;
                refresh();
              }
            },
            "primary",
          );
          actions.append(apply);
        }
        for (const [mode, label] of choices) {
          const radio = el("input");
          radio.type = "radio";
          radio.name = "mode";
          radio.checked = mode === "new";
          radio.onchange = () => show(mode);
          const caption = el("label", "transfer-mode");
          caption.append(radio, el("span", "", label));
          modes.append(caption);
        }
        show("new");
        return;
      }
      const data = readLoop(bytes);
      await read();
      const fresh = unique(data, state.items);
      status.textContent =
        tr("可导入 ", "New ") +
        fresh.length +
        tr(" · 重名跳过 ", " · Duplicates skipped ") +
        (data.length - fresh.length);
      if (!fresh.length) return;
      const rows = previewList(fresh.length);
      for (const habit of fresh) rows.append(summaryRow(habit.name, habit.automatic ? "—" : habit.rules![0].from));
      list.append(rows);
      const apply = button(
        tr("导入不重名习惯", "Import new habits"),
        async () => {
          const controls = dialog.querySelectorAll("button,input");
          controls.forEach((c) => c.setAttribute("disabled", ""));
          let count = 0;
          try {
            await read();
            let order = Math.max(0, ...state.items.map((item) => item.order));
            for (const habit of unique(fresh, state.items)) {
              await insert({ ...habit, id: await nt.id(), order: ++order });
              count++;
            }
            finish(count);
          } catch {
            status.textContent = tr("导入中断，重新选文件可续传。已写入 ", "Reselect file to resume. Saved ") + count;
          } finally {
            controls.forEach((c) => c.removeAttribute("disabled"));
            refresh();
          }
        },
        "primary",
      );
      actions.append(apply);
    } catch (error) {
      status.textContent = String(error);
    } finally {
      file.disabled = false;
      choose.disabled = false;
      file.value = "";
    }
  };

  dialog.showModal();
}

export function exportHabits() {
  const { dialog, content, actions, status } = transferDialog(tr("导出习惯", "Export habits"));
  content.append(status);
  dialog.showModal();
  const canSave = typeof nt.files?.save === "function";
  const canShare = nt.context.can?.share && typeof nt.device?.share === "function";
  if (!canSave && !canShare) {
    status.textContent = tr(
      "当前 NextTodo 未提供文件保存接口。请升级至支持插件 API 1.2 的版本。备份导入仍可使用。",
      "Saving requires NextTodo plugin API 1.2. Import is still available.",
    );
    return;
  }
  status.textContent = tr("ZIP 文件未加密，请妥善保管。", "Keep your unencrypted ZIP private.");
  for (const full of [true, false]) {
    const choice = button(full ? tr("完整备份 ZIP", "Full backup ZIP") : "Loop CSV ZIP", async () => {
      content.replaceChildren(el("div", "note", tr("正在生成备份…", "Preparing backup…")));
      try {
        const habits = await snapshot();
        if (!habits.length) throw Error(tr("暂无习惯", "No habits"));
        const data = full ? await backupZip(habits) : loopZip(live(), state.logs);
        const name = (full ? "Habit Tracker Backup " : "Loop Habits CSV ") + today() + ".zip";
        const blob = new File([new Uint8Array(data)], name, { type: "application/zip" });
        content.replaceChildren(summaryRow(name, Math.ceil(blob.size / 1024) + " KiB"), status);
        // Native save needs a fresh user gesture after asynchronous reads and hashing.

        async function send(share: boolean) {
          const buttons = actions.querySelectorAll("button");
          buttons.forEach((b) => (b.disabled = true));
          try {
            if (share) await nt.device.share({ files: [blob] });
            else await nt.files.save(blob, name);
            dialog.close();
          } catch {
            status.textContent = share
              ? tr("未能分享，请重试或保存 ZIP。", "Sharing failed. Retry or save the ZIP.")
              : tr("未能保存，请重试。", "Could not save. Please retry.");
          } finally {
            buttons.forEach((b) => (b.disabled = false));
          }
        }
        if (canSave) actions.append(button(tr("保存 ZIP", "Save ZIP"), () => send(false), "primary"));
        if (canShare) actions.append(button(tr("分享备份", "Share backup"), () => send(true)));
        actions.querySelector("button")?.focus();
      } catch (error) {
        content.replaceChildren(status);
        status.textContent = String(error);
      }
    });
    choice.className = "transfer-format";
    const title = el("b", "", choice.textContent!);
    const hint = full
      ? tr(
          "含计划、打卡、备注和归档，不含最近删除。",
          "Includes schedules, entries, notes and archives. Excludes trash.",
        )
      : tr("跨应用迁移时，部分计划规则会丢失。", "For migration. Some schedules cannot be preserved.");
    const arrow = el("span", "", "›");
    arrow.setAttribute("aria-hidden", "true");
    choice.replaceChildren(title, el("span", "note", hint), arrow);
    content.insertBefore(choice, status);
  }
}
