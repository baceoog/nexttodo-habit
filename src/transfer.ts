import { popup } from "./journal";
import { readLoop, unique } from "./loop";
import { insert, read, state } from "./store";
import { button, el, tr } from "./ui";

export function importLoop(refresh: () => void) {
  const dialog = popup(tr("导入习惯", "Import habits"));
  const status = el("div", "note");
  const file = el("input");
  file.type = "file";
  file.accept = ".zip,application/zip";
  const list = el("div", "preview");
  file.onchange = async () => {
    list.replaceChildren();
    status.textContent = "";
    const selected = file.files?.[0];
    if (!selected) return;
    try {
      const data = readLoop(new Uint8Array(await selected.arrayBuffer()));
      await read();
      const fresh = unique(data, state.items);
      status.textContent =
        tr("可导入 ", "New ") +
        fresh.length +
        tr(" · 重名跳过 ", " · Duplicates skipped ") +
        (data.length - fresh.length);
      for (const habit of fresh)
        list.append(el("div", "", habit.name + " · " + (habit.automatic ? "—" : habit.rules![0].from)));
      if (!fresh.length) return;
      const apply = button(
        tr("导入不重名习惯", "Import new habits"),
        async () => {
          apply.disabled = file.disabled = true;
          let count = 0;
          try {
            await read();
            let order = Math.max(0, ...state.items.map((item) => item.order));
            for (const habit of unique(fresh, state.items)) {
              await insert({ ...habit, id: await nt.id(), order: ++order });
              count++;
            }
            list.replaceChildren();
            status.textContent = tr("已导入 ", "Imported ") + count;
          } catch {
            status.textContent = tr("导入中断，重新选文件可续传。已写入 ", "Reselect file to resume. Saved ") + count;
          } finally {
            file.disabled = false;
            refresh();
          }
        },
        "primary",
      );
      list.append(apply);
    } catch (error) {
      status.textContent = String(error);
    }
  };
  dialog.append(
    el(
      "span",
      "",
      tr(
        "选择 Loop 导出的完整 CSV ZIP，预览后导入。同名习惯不会覆盖。",
        "Select a Loop CSV ZIP. Existing names are skipped.",
      ),
    ),
    file,
    status,
    list,
  );
  dialog.showModal();
}

