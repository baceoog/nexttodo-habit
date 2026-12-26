import { journal } from "./journal";
import { watchCardEdits } from "./widget";
import "./panel.css";
import { button, tr } from "./ui";
import { drawAtMidnight, today } from "./date";
import { conflicts, colorVar, historyFor, live, read, toggle, logOf } from "./store";
import { quickCount } from "./interactions";

const box = document.querySelector<HTMLElement>("#panel")!;
watchCardEdits();
const failed = () => (nt.context.language === "en" ? "Couldn't save" : "保存失败");

/** The home panel only shows pending habits. Undo from the matrix. */
function draw() {
  const now = today();
  drawAtMidnight(draw);
  box.replaceChildren(
    ...live()
      .filter((item) => {
        return !item.archived && historyFor(item).status(now) === "pending";
      })
      .map((item) => {
        const b = document.createElement("button");
        b.className = "pill";
        b.style.setProperty("--c", colorVar(item.color));

        const dot = document.createElement("span");
        dot.className = "dot";
        b.append(dot, item.name);
        if (item.goal?.step) b.append(" · " + (logOf(item.id)[now]?.value ?? 0) + (item.goal.max ? "/≤" : "/≥") + item.goal.target + item.goal.unit);
        b.addEventListener("click", () => {
          if ((item.goal && !item.goal.step) || conflicts.has(`d:${item.id}:${now}`)) return journal(item, now, draw);
          if (now !== today()) return draw();
          const p = item.goal ? quickCount(item, now, draw, document.body) : toggle(item.id, now);
          draw();
          p.catch(() => {
            nt.ui.toast(failed());
            draw();
          });
        });
        return b;
      }),
  );
  if (!box.childElementCount) box.textContent = tr("习惯 · 今日暂无待打卡", "Habits · Nothing pending today");
}

async function refresh() {
  if (!box.childElementCount) box.textContent = tr("正在加载习惯…", "Loading habits…");
  try {
    await read();
    draw();
  } catch {
    box.replaceChildren(button(tr("习惯加载失败，点击重试", "Couldn't load habits. Retry"), refresh, "pill"));
  }
}

nt.on("data", refresh);
nt.on("context", refresh);
void refresh();
