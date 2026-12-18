import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { today, range } from "./date.ts";
import { type Item, type Entry, type Log, pack, unpack, validDate, inferredStart, history } from "./records.ts";
import { shift, type Plan } from "./schedule.ts";

export function csv(s: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false;
  s = s.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  for (let i = 0; i <= s.length; i++) {
    const c = s[i] ?? "\n";
    if (c === '"') {
      if (quoted && s[i + 1] === '"') {
        field += '"';
        i++;
      } else if (quoted || !field) quoted = !quoted;
      else field += c;
    } else if (!quoted && (c === "," || c === "\n" || c === "\r")) {
      row.push(field);
      field = "";
      if (c !== ",") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else field += c;
  }
  if (quoted) throw Error("CSV 引号不完整 / Unclosed CSV quote");
  return rows;
}
const line = (a: unknown[]) => a.map((x) => '"' + String(x ?? "").replaceAll('"', '""') + '"').join(",") + "\n";
const flags: Record<string, Entry["flag"]> = {
  YES_MANUAL: "yes",
  YES_AUTO: "auto",
  NO: "no",
  SKIP: "skip",
  "2": "yes",
  "1": "auto",
  "0": "no",
  "3": "skip",
};
function decode(value: string, note: string, numeric: boolean): Entry {
  const entry: Entry = note ? { note } : {};
  if (["", "-1", "UNKNOWN"].includes(value)) return entry;
  if (value === "SKIP") entry.flag = "skip";
  else if (value === "YES_AUTO" || value === "YES_MANUAL") entry.flag = flags[value];
  else if (numeric) {
    const n = Number(value === "NO" ? "0" : value);
    if (!Number.isFinite(n) || n < 0) throw Error("Invalid Loop value: " + value);
    entry.value = n / 1000;
  } else if (Object.hasOwn(flags, value)) entry.flag = flags[value];
  else throw Error("Unknown Loop value: " + value);
  return entry;
}
function planFor(num: number, den: number): Plan {
  if (!Number.isInteger(num) || !Number.isInteger(den) || num < 1 || den < num || den > 36500)
    throw Error("Invalid frequency");
  if (num === den) return { type: "daily" };
  if (num === 1) return { type: "interval", every: den, rolling: true };
  return { type: "weekly", period: den, target: num };
}
export type Candidate = Omit<Item, "id">;
export function readLoop(bytes: Uint8Array, now = today()): Candidate[] {
  let size = 0;
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (!/(?:^|\/)(Habits|Scores|Checkmarks)\.csv$/i.test(f.name)) return false;
      size += f.originalSize;
      if (size > 32 * 1024 * 1024) throw Error("CSV > 32 MB");
      return true;
    },
  });
  const keys = Object.keys(files);
  const meta = keys.find((k) => /(^|\/)Habits\.csv$/i.test(k));
  if (!meta) throw Error("请选择含 Habits.csv 的完整 ZIP / Missing Habits.csv");
  const root = meta.slice(0, -10);
  const rows = (k?: string) => (k && files[k] ? csv(strFromU8(files[k])) : []);
  const [header, ...habits] = rows(meta);
  const [columns, ...combined] = rows(root + "Checkmarks.csv");
  const result: Candidate[] = [];
  for (const row of habits) {
    const data = Object.fromEntries(header.map((k, i) => [k.trim(), row[i] ?? ""]));
    const name = data.Name?.trim(),
      pos = Number(data.Position);
    if (!name || !Number.isInteger(pos)) throw Error("Invalid Habits.csv");
    const file = keys.find(
      (k) => k.startsWith(root) && Number(k.slice(root.length).match(/^(\d+)[^/]*\/Checkmarks\.csv$/i)?.[1]) === pos,
    );
    const col = columns?.indexOf(data.Name) ?? -1;
    if (!file && col < 1) continue;
    const entries: Log = {},
      scores: Record<string, number> = {};
    const numeric = data.Type === "NUMERICAL" || data.Type === "1";
    const records = file ? rows(file).slice(1) : combined.map((r) => [r[0], r[col], ""]);
    for (const [date, value, note] of records) {
      if (!validDate(date) || (date > now && value !== "YES_AUTO")) throw Error("Invalid date: " + date);
      const e = decode(value.trim(), note, numeric);
      if (Object.keys(e).length) entries[date] = e;
    }
    if (file)
      for (const [date, value] of rows(file.replace(/Checkmarks.csv$/i, "Scores.csv")).slice(1)) {
        if (validDate(date) && Number.isFinite(Number(value))) scores[date] = Number(value);
      }
    const plan = planFor(Number(data.FrequencyNumerator || 1), Number(data.FrequencyDenominator || 1));
    const goal = numeric
      ? { unit: data.Unit ?? "", target: Number(data["Target Value"]), max: data["Target Type"] === "AT_MOST" }
      : undefined;
    if (goal && !Number.isFinite(goal.target)) throw Error("Invalid numeric target");
    const from = inferredStart(entries);
    result.push({
      name,
      order: pos,
      color: /^#[a-f\d]{6}$/i.test(data.Color) ? data.Color : "chart-1",
      group: data.Category ?? "",
      archived: /^(true|1)$/i.test(data["Archived?"]),
      goal,
      origin: "Loop",
      automatic: !from,
      rules: [{ from: from ?? now, plan }],
      createdAt: Date.now(),
      base: pack({ entries, scores, question: data.Question, description: data.Description }),
    });
  }
  if (!result.length) throw Error("未找到可导入的习惯 / No habits");
  return result;
}
export const canonical = (s: string) => s.normalize("NFKC").trim().toLowerCase();
export function unique(entries: Candidate[], existing: { name: string }[]) {
  const seen = new Set(existing.map((i) => canonical(i.name)));
  return entries.filter((i) => {
    const k = canonical(i.name);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
const encode = (e?: Entry) =>
  e?.value !== undefined
    ? String(Math.round(e.value * 1000))
    : e?.flag
      ? { yes: "YES_MANUAL", auto: "YES_AUTO", skip: "SKIP", no: "NO" }[e.flag]
      : "UNKNOWN";
export function loopZip(items: Item[], logs: Map<string, Log>, now = today()) {
  const files: Record<string, Uint8Array> = {};
  let meta = line([
    "Position",
    "Name",
    "Type",
    "Question",
    "Description",
    "FrequencyNumerator",
    "FrequencyDenominator",
    "Color",
    "Unit",
    "Target Type",
    "Target Value",
    "Archived?",
    "Category",
  ]);
  let first = now;
  const series = items.map((i, index) => {
    const pos = String(index + 1).padStart(3, "0"),
      folder =
        pos +
        " " +
        i.name
          .replace(/[^ a-zA-Z0-9._-]/g, "")
          .slice(0, 100)
          .trim() +
        "/";
    const data = unpack(i),
      log = logs.get(i.id) ?? {},
      plan = i.rules?.at(-1)?.plan;
    const [num, den] =
      plan?.type === "interval"
        ? [1, plan.every]
        : plan?.type === "weekdays"
          ? [plan.days.length, 7]
          : plan?.type === "weekly"
            ? [plan.target, plan.period ?? 7]
            : [1, 1];
    meta += line([
      pos,
      i.name,
      i.goal ? "NUMERICAL" : "YES_NO",
      i.question ?? data.question,
      i.description ?? data.description,
      num,
      den,
      i.color.startsWith("#") ? i.color : "#607D8B",
      i.goal?.unit,
      i.goal ? (i.goal.max ? "AT_MOST" : "AT_LEAST") : "",
      i.goal?.target,
      i.archived ?? false,
      i.group,
    ]);
    const h = history(i, log, now);
    const dates = Object.keys(log).sort();
    const from = dates[0] ?? now;
    if (from < first) first = from;
    const marks: Record<string, string> = {},
      scores: Record<string, string> = {};
    let score = 0;
    const last = [now, dates.at(-1) ?? now, h.nextDue ? shift(h.nextDue, -1) : now].sort().at(-1)!;
    for (const d of range(from, last)) {
      const s = h.status(d);
      marks[d] =
        s === "skip"
          ? "SKIP"
          : (log[d]?.flag && log[d].flag !== "auto") || log[d]?.value !== undefined
            ? encode(log[d])
            : !i.goal && (h.auto.has(d) || h.covered(d) || (s === "rest" && !(d in (data.scores ?? {}))))
              ? "YES_AUTO"
              : "UNKNOWN";
      score = data.scores?.[d] ?? (h.trend.has(d) ? h.trend.get(d)! / 100 : score);
      scores[d] = score.toFixed(4);
    }
    const ds = Object.keys(marks).reverse();
    files[folder + "Checkmarks.csv"] = strToU8(
      line(["Date", "Value", "Notes"]) +
        ds
          .filter((d) => marks[d] !== "UNKNOWN" || log[d]?.note)
          .map((d) => line([d, marks[d], log[d]?.note]))
          .join(""),
    );
    files[folder + "Scores.csv"] = strToU8(
      line(["Date", "Score"]) +
        ds
          .filter((d) => d <= now)
          .map((d) => line([d, scores[d]]))
          .join(""),
    );
    return { marks, scores };
  });
  files["Habits.csv"] = strToU8(meta);
  const dates = range(first, now).reverse();
  for (const key of ["marks", "scores"] as const)
    files[key === "marks" ? "Checkmarks.csv" : "Scores.csv"] = strToU8(
      line(["Date", ...items.map((i) => i.name), ""]) +
        dates
          .map((d) => line([d, ...series.map((s) => s[key][d] ?? (key === "marks" ? "UNKNOWN" : "0.0000")), ""]))
          .join(""),
    );
  return zipSync(files);
}
