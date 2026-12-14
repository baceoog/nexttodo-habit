import { moveItem, type Item } from "./store";
import { tr } from "./ui";

export function sortable(table: HTMLElement, items: Item[], reload: () => Promise<void>) {
  const rows = [...table.querySelectorAll<HTMLButtonElement>(".habit")];
  if (rows.length < 2) return;
  async function move(i: number, j: number) {
    if (i === j || !items[j]) return;
    try {
      await moveItem(items[i], items[j], j > i);
    } catch {
      nt.ui.toast(tr("排序保存失败", "Could not save order"));
    }
    await reload();
  }
  rows.forEach((row, i) => {
    const grip = row.querySelector<HTMLElement>(".grip")!;
    row.onkeydown = (e) => {
      if (!e.altKey || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
      e.preventDefault();
      const j = i + (e.key === "ArrowDown" ? 1 : -1);
      void move(i, j).then(() => document.querySelectorAll<HTMLButtonElement>(".matrix .habit")[j]?.focus());
    };
    grip.oncontextmenu = (e) => e.preventDefault();
    let suppressClick = false;
    grip.onclick = (event) => {
      if (suppressClick) event.stopPropagation();
    };
    // Allow native scrolling until a long press commits to reordering.
    grip.addEventListener("touchmove", (event) => {
      if (row.classList.contains("dragging") && event.cancelable) event.preventDefault();
    }, { passive: false });
    grip.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      suppressClick = false;
      grip.setPointerCapture(e.pointerId);
      row.classList.add("holding");
      const startDrag = () => {
        suppressClick = true;
        row.classList.add("dragging");
      };
      const timer = window.setTimeout(startDrag, 350);
      let y = e.clientY,
        target = i,
        frame = 0;
      const update = () => {
        if (!table.isConnected) return;
        const box = table.getBoundingClientRect();
        if (y < box.top + 28) table.scrollTop -= 7;
        if (y > box.bottom - 28) table.scrollTop += 7;
        const first = rows[0].getBoundingClientRect();
        const j = Math.max(0, Math.min(rows.length - 1, Math.floor((y - first.top) / first.height)));
        rows[target].classList.remove("before", "after");
        target = j;
        if (j !== i) rows[j].classList.add(j > i ? "after" : "before");
        if (y < box.top + 28 || y > box.bottom - 28) frame = requestAnimationFrame(update);
      };
      const finish = (event: PointerEvent) => {
        if (event.pointerId !== e.pointerId) return;
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        row.classList.remove("holding", "dragging");
        rows[target].classList.remove("before", "after");
        grip.onpointerup = grip.onpointermove = grip.onpointercancel = grip.onlostpointercapture = null;
        if (event.type === "pointerup") void move(i, target);
      };
      grip.onpointermove = (event) => {
        if (event.pointerId !== e.pointerId) return;
        if (!row.classList.contains("dragging")) {
          if (Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) <= 8) return;
          clearTimeout(timer);
          suppressClick = true;
          if (e.pointerType !== "mouse") return;
          startDrag();
        }
        y = event.clientY;
        cancelAnimationFrame(frame);
        update();
      };
      grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = finish;
    };
  });
}
