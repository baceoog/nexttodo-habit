import { journal } from "./journal";
import "./panel.css";
import { drawAtMidnight, today } from "./date";
import { conflicts, colorVar, historyFor, live, read, toggle } from "./store";

const box = document.querySelector<HTMLElement>("#panel")!;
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
        b.addEventListener("click", () => {
          if (item.goal || conflicts.has(`d:${item.id}:${now}`)) return journal(item, now, draw);
          const p = toggle(item.id, now);
          draw();
          p.catch(() => {
            nt.ui.toast(failed());
            draw();
          });
        });
        return b;
      }),
  );
}

nt.on("data", () => void read().then(draw));
nt.on("context", () => draw());
void read().then(draw);
