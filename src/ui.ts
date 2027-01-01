import type { Plan, Status } from "./schedule";
import { checkPath, pendingPath } from "./marks.ts";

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

export async function safePick(open: () => Promise<string | null>) {
  try {
    return await open();
  } catch {
    nt.ui.toast(tr("无法打开选择器，请重试", "Could not open the picker. Try again."));
    return null;
  }
}

export async function pickGroup(at: HTMLElement, groups: string[], current: string) {
  // NextTodo requires nonempty IDs, at most 100 choices and 100 characters per label.
  const size = groups.length <= 99 ? 99 : 97;
  const selected = groups.indexOf(current);
  let offset = Math.floor(Math.max(0, selected) / size) * size;
  while (at.isConnected) {
    const all = tr("所有分组", "All groups");
    const options = [{ value: "all", label: all }];
    if (offset) options.push({ value: "prev", label: tr("‹ 上一页", "‹ Previous") });
    groups.slice(offset, offset + size).forEach((name, i) => {
      const chars = Array.from(name);
      const label = chars.length > 100 ? chars.slice(0, 99).join("") + "…" : name === all ? "· " + name : name;
      options.push({ value: String(offset + i), label });
    });
    if (offset + size < groups.length) options.push({ value: "next", label: tr("下一页 ›", "Next ›") });
    const value = selected < 0 ? "all" : selected >= offset && selected < offset + size ? String(selected) : undefined;
    const choice = await safePick(() => nt.ui.choose(options, { at, value }));
    if (!at.isConnected || !options.some(option => option.value === choice)) return null;
    if (choice === "next") offset += size;
    else if (choice === "prev") offset -= size;
    else return choice === "all" ? "" : groups[Number(choice)] ?? null;
  }
  return null;
}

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
function shellSpring(button: HTMLElement) {
  // Spring the two offsets and symmetric strain matrix, avoiding angle jumps on reversal.
  const position = new Float64Array(5);
  const velocity = position.slice();
  const target = position.slice();
  let frame = 0, last = 0, held = false;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  function tick(now: number) {
    frame = 0;
    const omega = held ? 47 : 24;
    const damping = held ? .83 : .57;
    let dt = Math.min(.05, (now - last) / 1000);
    last = now;
    while (dt > 0) {
      const step = Math.min(dt, 1 / 240);
      for (let i = 0; i < position.length; i++) {
        const force = omega * omega * (target[i] - position[i]);
        velocity[i] += step * (force - 2 * damping * omega * velocity[i]);
        position[i] += step * velocity[i];
      }
      dt -= step;
    }
    const moving = position.some((v, i) => Math.abs(v - target[i]) > .0001 || Math.abs(velocity[i]) > .001);
    if (!button.isConnected || reduced.matches || !moving) {
      velocity.fill(0);
      position.set(target);
      if (!held || !button.isConnected || reduced.matches) {
        position.fill(0);
        button.style.removeProperty("--shell-transform");
        return;
      }
    } else frame = requestAnimationFrame(tick);
    const [x, y, a, b, shear] = position;
    const offset = 2 / Math.max(1, Math.hypot(x, y));
    button.style.setProperty("--shell-transform",
      `matrix(${1 + a},${shear},${shear},${1 + b},${x * offset},${y * offset})`);
  }

  return (pressed: boolean, dx = 0, dy = 0) => {
    if (reduced.matches && !frame && !held) return;
    held = pressed;
    const distance = Math.hypot(dx, dy);
    const u = distance ? dx / distance : 1, v = distance ? dy / distance : 0;
    const t = Math.tanh(distance / 30);
    if (held) {
      target.set([t * u, t * v, -.03 + t * (.25 * u * u - .06 * v * v),
        -.03 + t * (.25 * v * v - .06 * u * u), t * .31 * u * v]);
      button.style.setProperty("--pull-x", String(target[0]));
      button.style.setProperty("--pull-y", String(target[1]));
    } else {
      target.fill(0);
      button.style.removeProperty("--pull-x");
      button.style.removeProperty("--pull-y");
    }
    if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };
}

export function roundButton(label: string, action: () => void, cls: string) {
  let pointer: number | undefined;
  let startX = 0, startY = 0, dragged = false;
  const b = el("button", cls + " round-action");
  const spring = shellSpring(b);
  b.type = "button";
  b.dataset.look = nt.context.theme?.controls ?? nt.context.theme?.base ?? "default";
  b.setAttribute("aria-label", label);
  b.title = label;
  b.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    dragged = false;
    startX = e.clientX;
    startY = e.clientY;
    pointer = e.pointerId;
    b.setPointerCapture(pointer);
    b.classList.add("tracking");
    spring(true);
  };
  b.onpointermove = e => {
    if (e.pointerId !== pointer) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.hypot(dx, dy) > 8) dragged = true;
    spring(true, dx, dy);
  };
  function release(e: PointerEvent) {
    if (e.pointerId !== pointer) return;
    pointer = undefined;
    b.classList.remove("tracking");
    spring(false);
  }
  b.onpointerup = b.onpointercancel = b.onlostpointercapture = release;
  // Pointer capture can deliver a click even when the drag ends outside the button.
  b.onclick = e => {
    if (!dragged || e.detail === 0) action();
  };
  return b;
}

export function backButton(label: string, action: () => void) {
  const back = roundButton(label, action, "detail-back");
  back.innerHTML = `<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
      <path d="M15.5 5 8.5 12l7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  return back;
}

export function mark(s: Status) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  const shapes = {
    done: checkPath,
    rest: checkPath,
    extra: "M2 12l2-2 5 5L20 4l2 2L9 19Z M17 14h2v3h3v2h-3v3h-2v-3h-3v-2h3Z",
    missed: "M6 8l2-2 4 4 4-4 2 2-4 4 4 4-2 2-4-4-4 4-2-2 4-4Z",
    pending: pendingPath,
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
