import type { Plan, Status } from "./schedule";

export const zh = () => nt.context.language === "zh";
export const tr = (cn: string, en: string) => (zh() ? cn : en);
export const week = () => (zh() ? [..."一二三四五六日"] : ["M", "Tu", "W", "Th", "F", "Sa", "Su"]);
export const say = () => ({
  color: tr("颜色", "Color"),
  customColor: tr("自定义颜色", "Custom color"),
});
export function describe(plan: Plan) {
  switch (plan.type) {
    case "free": return tr("自由打卡", "Flexible");
    case "daily":
      return tr("每天", "Daily");
    case "weekdays":
      return tr("每周", "") + plan.days.map((i) => week()[i - 1]).join(tr("、", " · "));
    case "interval":
      return (
        tr("每 " + plan.every + " 天", "Every " + plan.every + " days") +
        (plan.rolling ? tr(" · 完成后重算", " · after check-in") : "")
      );
    case "weekly":
      if (plan.period && plan.period !== 7)
        return tr("每 " + plan.period + " 天 " + plan.target + " 次", plan.target + "× / " + plan.period + " days");
      return tr("每周 " + plan.target + " 次", plan.target + "× per week");
  }
}
export const statusName = (s: Status) =>
  ({
    done: tr("已完成", "Done"),
    pending: tr("待打卡", "Pending"),
    rest: tr("休息 / 已达标", "Rest / covered"),
    missed: tr("漏打", "Missed"),
    extra: tr("额外完成", "Extra"),
    off: tr("非计划日", "Off schedule"),
    inactive: tr("可补记", "Backfill"),
    skip: tr("跳过", "Skipped"),
    future: tr("未来", "Future"),
  })[s];

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}
export function groupCard(label = "", ...children: HTMLElement[]) {
  const group = document.createElement("nt-card");
  if (label) group.setAttribute("label", label);
  group.append(...children);
  return group;
}

export function textEditor(value: string, placeholder: string, rows: number) {
  const field = customElements.get("nt-editor")
    ? document.createElement("nt-editor") as HTMLElement & { value: string }
    : document.createElement("textarea");
  if (field instanceof HTMLTextAreaElement) field.rows = rows;
  field.setAttribute("placeholder", placeholder);
  field.value = value;
  return field;
}

export function formattedText(text: string) {
  if (!customElements.get("nt-markdown")) return el("div", "source-text", text);
  const view = document.createElement("nt-markdown");
  view.setAttribute("text", text);
  return view;
}

export function button(label: string, action: () => unknown, cls = "") {
  const b = el("button", cls, label);
  b.type = "button";
  b.onclick = action;
  return b;
}
export function backButton(label: string, action: () => void) {
  const back = button("", action, "detail-back");
  back.innerHTML = `<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
      <path d="M15.5 5 8.5 12l7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  back.setAttribute("aria-label", label);
  back.title = label;
  return back;
}

export function mark(s: Status) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  const shapes = {
    done: "M2 12l3-3 5 5L20 4l3 3-13 13Z",
    rest: "M2 12l3-3 5 5L20 4l3 3-13 13Z",
    extra: "M2 12l2-2 5 5L20 4l2 2L9 19Z M17 14h2v3h3v2h-3v3h-2v-3h-3v-2h3Z",
    missed: "M6 8l2-2 4 4 4-4 2 2-4 4 4 4-2 2-4-4-4 4-2-2 4-4Z",
    pending: "M12 5a7 7 0 1 0 .01 0Z",
    off: "",
    inactive: "",
    skip: "M5 11h14v2H5Z",
    future: "",
  };
  path.setAttribute("d", shapes[s]);
  const outline = s === "rest" || s === "pending";
  path.setAttribute("fill", outline ? "none" : "currentColor");
  path.setAttribute("stroke", outline ? "currentColor" : "none");
  path.setAttribute("stroke-width", "1.6");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

export function mousePan(scroll: HTMLElement) {
  let drag: { id: number; x: number; left: number } | undefined;
  let moved = false;
  scroll.onpointerdown = e => {
    moved = false;
    if (e.pointerType !== "mouse" || e.button !== 0 || e.target === scroll) return;
    drag = { id: e.pointerId, x: e.clientX, left: scroll.scrollLeft };
  };
  scroll.onpointermove = e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!(e.buttons & 1)) return end();
    const delta = drag.x - e.clientX;
    if (!moved) {
      if (Math.abs(delta) < 6) return;
      moved = true;
      scroll.setPointerCapture(e.pointerId);
      scroll.classList.add("panning");
    }
    scroll.scrollLeft = drag.left + delta;
  };
  function end() {
    drag = undefined;
    scroll.classList.remove("panning");
  }
  scroll.onpointerup = scroll.onpointercancel = scroll.onlostpointercapture = end;
  scroll.addEventListener("click", e => {
    if (moved && e.detail) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
}
