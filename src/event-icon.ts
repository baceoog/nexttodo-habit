import type { FreeIcon } from "./records";
import { el, tr } from "./ui";

const labels = {
  ripple: ["水面涟漪", "Water ripple"], star: ["四角星芒", "Sparkle"], rings: ["同心涟漪", "Concentric rings"],
  moon: ["月相", "Moon"], heart: ["心跳", "Heartbeat"], flower: ["绽放", "Bloom"],
} as const;
export const iconLabel = (key: FreeIcon) => tr(labels[key][0], labels[key][1]);

const dot = '<circle cx="12" cy="12" r="2.4" stroke="none" fill="currentColor"/>';
const shapes: Record<FreeIcon, string> = {
  ripple: '<circle cx="12" cy="5" r="2.4" stroke="none" fill="currentColor"/>' +
    '<ellipse cx="12" cy="15" rx="5" ry="2.3"/><path opacity=".65" d="M5 11C-2 14 2 20.5 12 20.5S26 14 19 11"/>',
  star: '<path fill="currentColor" stroke="none" d="M11.35 1Q12 -1 12.65 1C14 8.8 15.2 10 23 11.35Q25 12 23 12.65C15.2 14 14 15.2 12.65 23Q12 25 11.35 23C10 15.2 8.8 14 1 12.65Q-1 12 1 11.35C8.8 10 10 8.8 11.35 1Z"/>',
  rings: dot + '<circle cx="12" cy="12" r="6"/><circle opacity=".55" cx="12" cy="12" r="10"/>',
  moon: '<path d="M19.8 16A9.4 9.4 0 0 1 8 3.2 9.5 9.5 0 1 0 19.8 16Z" fill="currentColor" fill-opacity=".18"/><path d="M17 3v6m-3-3h6"/>',
  heart: '<path d="M12 20.6C9 18.5 2 14 2 8.6 2 3 9 1.8 12 7 15 1.8 22 3 22 8.6 22 14 15 18.5 12 20.6Z" fill="currentColor" fill-opacity=".12"/>',
  flower: Array.from({ length: 6 }, (_, i) =>
    '<g transform="rotate(' + 60 * i + ' 12 12)"><ellipse cx="12" cy="5.6" rx="2.65" ry="3.8" stroke-width="1.65"/></g>'
  ).join("") + dot,
};

export function eventIcon(key: FreeIcon = "ripple") {
  const icon = el("i", "event-icon");
  icon.dataset.icon = key;
  icon.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + shapes[key] + '</svg>';
  return icon;
}

export function eventFeedback(icon: HTMLElement, done: boolean) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!done) icon.getAnimations().forEach(a => a.cancel());
  const svg = icon.querySelector("svg")!;
  for (const part of svg.querySelectorAll("circle, ellipse, path")) {
    const running = part.getAnimations();
    if (!running.length) continue;
    const { transform, opacity } = getComputedStyle(part);
    running.forEach(a => a.cancel());
    if (!done) part.animate([{ transform, opacity }, {}], { duration: 100, easing: "ease-out" });
  }
  if (!done) return;
  const [first, second, third] = svg.children;
  function play(part: Element, frames: PropertyIndexedKeyframes, duration: number, delay = 0) {
    part.animate(frames, { duration, delay, easing: "ease-out" });
  }
  switch (icon.dataset.icon) {
    case "star":
      play(first, { transform: ["rotate(0deg)", "rotate(14deg) scale(1.2)", "rotate(-3deg) scale(.96)", "rotate(0deg)"] }, 380);
      break;
    case "rings":
      play(first, { transform: ["scale(1)", "scale(1.35)", "scale(1)"] }, 400);
      [second, third].forEach((part, i) => play(part, {
        transform: ["scale(.22)", "scale(.92)", "scale(1)"], opacity: [0, 1, i ? .55 : 1],
      }, 420, 95 * i));
      break;
    case "moon":
      play(first, { transform: ["rotate(0deg)", "rotate(-18deg)", "rotate(0deg)"], fillOpacity: [.18, .85, .18] }, 600);
      play(second, { transform: ["scale(1)", "scale(.4)", "scale(1.35)", "scale(1)"] }, 490, 70);
      break;
    case "heart":
      play(first, { transform: ["scale(1)", "scale(1.1)", "scale(.96)", "scale(1.22)", "scale(1)"], fillOpacity: [.12, .42, .18, .72, .12] }, 580);
      break;
    case "flower":
      svg.querySelectorAll("ellipse").forEach((part, i) => play(part, {
        transform: ["translateY(3px) scale(.25)", "scale(1.08)", "scale(1)"], opacity: [.2, 1, 1],
      }, 340, i * 45));
      break;
    case "ripple":
      ripple(first, second, third);
  }
}

function ripple(drop: Element, inner: Element, outer: Element) {
  drop.animate([
    { transform: "translateY(0)", easing: "ease-in" },
    { transform: "translateY(9px) scale(.65)", opacity: 0, offset: .32 },
    { transform: "scale(.5)", opacity: 0, offset: .58 },
    { transform: "scale(1)", opacity: 1 },
  ], 500);
  for (const [index, wave] of [inner, outer].entries()) {
    wave.animate([
      {},
      { transform: "scale(.62)", opacity: .3, offset: .18 },
      { transform: "scale(1.04)", opacity: 1, offset: .76 },
      { transform: "scale(1)" },
    ], { duration: 340, delay: 95 + index * 65, easing: "ease-out" });
  }
}
