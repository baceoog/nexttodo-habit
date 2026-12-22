import { el } from "./ui";
import { colorVar } from "./store";
/**
 * Fills are the item's color mixed into the surface, so how dark they come out depends on the
 * theme and on the color itself. Read the four fills back and give each one the ink that wins on it,
 * otherwise a pale color under dark mode leaves near-white digits on near-white cells.
 */
export function inksFor(color: string, fill = colorVar(color)): string[] {
  const probe = el("i", "sq");
  probe.style.cssText = "position:absolute;left:-9999px;width:0;height:0";
  probe.style.setProperty("--c", fill);
  document.body.append(probe);
  const ink = [""];
  for (let n = 1; n <= 4; n++) {
    probe.className = `sq l${n}`;
    const bg = getComputedStyle(probe).backgroundColor;
    ink[n] = inkOn(bg);
  }
  probe.remove();
  return ink;
}

const channelLum = (c: number) => {
  const x = c / 255;
  return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};

// A mixed fill comes back in whatever syntax the browser prefers — `rgb(…)` or `color(srgb 0.43 …)`
// with 0–1 channels — and canvas will not take the latter, so parse both shapes here.
function parseRgb(css: string): [number, number, number] {
  const srgb = css.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i);
  if (srgb) {
    const [r, g, b] = srgb.slice(1, 4).map((v) => Math.round(Number(v) * 255));
    return [r, g, b];
  }
  const hex = css.match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    const h = hex[1];
    const step = h.length > 4 ? 2 : 1;
    const at = (i: number) => parseInt(h.slice(i * step, i * step + step).padEnd(2, h[i * step]), 16);
    return [at(0), at(1), at(2)];
  }
  const [r, g, b] = (css.match(/[\d.]+/g) ?? ["255", "255", "255"]).slice(0, 3).map(Number);
  return [r, g, b];
}

function inkOn(css: string): string {
  const [r, g, b] = parseRgb(css);
  const lum = 0.2126 * channelLum(r) + 0.7152 * channelLum(g) + 0.0722 * channelLum(b);
  const onLight = 1.05 / (lum + 0.05);
  const onDark = (lum + 0.05) / (0.2126 * channelLum(18) + 0.7152 * channelLum(20) + 0.0722 * channelLum(26) + 0.05);
  return onDark >= onLight ? "#12141a" : "#ffffff";
}
