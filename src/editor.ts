import { backLayer, guardChanges } from "./back";
import { descriptionChanges, effective, freeIcons, habitDescription, homeStats, validStep, type HomeStat } from "./records";
import { eventIcon, eventFeedback, iconLabel } from "./event-icon";
import { firstDay } from "./month";
import { today } from "./date";
import { revise, type Plan } from "./schedule";
import { PALETTE, colorVar, addItem, logOf, live, removeItem, updateItem, type Item } from "./store";
import { backButton, button, groupCard, el, safePick, say, textEditor, tr, week, zh } from "./ui";
import { canRemind } from "./reminders";

export function editor(root: HTMLElement, exit: () => void, item?: Item) {
  const prior = item ? effective(item, logOf(item.id)) : [];
  const previous = prior.at(-1)?.plan;
  const period = previous?.type === "weekly" ? previous.period ?? 7 : 7;
  let from = prior[0]?.from ?? today();
  let color = item?.color ?? PALETTE[live().length % PALETTE.length];
  let type = previous?.type ?? "daily";
  const days = new Set(previous?.type === "weekdays" ? previous.days : [1, 3, 5, 7]);
  const name = el("input");

  name.placeholder = tr("例如，健身", "e.g. Workout");
  name.value = item?.name ?? "";
  const initialName = name.value;
  const card = el("section", "form habit-form");
  function section(title: string) {
    const group = groupCard(title);
    const fields = el("div", "form grouped-fields");
    group.append(fields);
    card.append(group);
    return fields;
  }
  function switchControl(label: string, checked: boolean, disabled = false) {
    const native = !!customElements.get("nt-switch");
    const control = native
      ? document.createElement("nt-switch") as HTMLElement & { checked: boolean }
      : el("input");
    if (control instanceof HTMLInputElement) control.type = "checkbox";
    control.checked = checked;
    control.toggleAttribute("disabled", disabled);
    control.setAttribute("aria-label", label);
    const row = el("label", "switch-row", label);
    row.append(control);
    return { control, row };
  }
  root.replaceChildren(card);
  if (typeof nt.ui.onBack !== "function") {
    const head = el("div", "bar");
    head.append(
      button(tr("取消", "Cancel"), () => cancel()),
      el("strong", "", item ? tr("编辑习惯", "Edit habit") : tr("新建习惯", "New habit")),
    );
    card.append(head);
  } else if (nt.context.layout === "wide") {
    card.append(backButton(tr("返回", "Back"), () => cancel()));
  }
  const basic = section(tr("基本信息", "Basics"));
  function field(title: string, control: HTMLElement, parent = basic) {
    parent.append(el("h2", "", title), control);
    control.setAttribute("aria-label", title);
  }
  const title = tr("习惯名称", "Habit name");
  const heading = el("h2", "bar", title);
  const counter = el("span", "note");
  heading.append(counter);
  const hint = el("div", "note");
  hint.id = "habit-name-hint";
  name.setAttribute("aria-label", title);
  name.setAttribute("aria-describedby", hint.id);
  basic.append(heading, name, hint);
  function checkName() {
    const value = name.value.trim();
    const characters = typeof Intl.Segmenter === "function"
      ? Array.from(new Intl.Segmenter().segment(value), part => part.segment)
      : Array.from(value);
    const units = characters.reduce((sum, c) => sum + (/^[\x20-\x7e]$/.test(c) ? 1 : 2), 0);
    const unchanged = item && name.value === initialName;
    const limit = 32;
    const invalid = units > limit && !unchanged;
    counter.textContent = units + "/" + limit;
    hint.textContent = invalid
      ? tr("最多 16 个汉字或 32 个英文字符。汉字占 2 格，英文字母和数字各占 1 格。", "Use up to 32 characters. Each Chinese character counts as two.")
      : units > limit
        ? tr("原名称可保留，改名时限 16 个汉字或 32 个英文字符。", "You can keep this name. The 32-character limit applies when renaming.")
        : units > 10 ? tr("较长名称在首页可能显示不全。", "Long names may be shortened on the overview.") : "";
    hint.hidden = !hint.textContent;
    hint.classList.toggle("error", invalid);
    name.setAttribute("aria-invalid", String(invalid));
    return !invalid;
  }
  name.oninput = checkName;
  checkName();
  const description = textEditor(
    "",
    tr("可选，写下目标、步骤或打卡标准", "Optional goals, steps or criteria"),
    3,
  );
  const descTitle = tr("习惯描述", "Description");
  const desc = section(descTitle);
  description.setAttribute("aria-label", descTitle);
  if (description.tagName === "NT-EDITOR") desc.replaceWith(description);
  else desc.append(description);
  const schedule = section(tr("重复计划", "Schedule"));
  const palette = el("div");
  const icons = el("div", "free-icons");
  icons.lang = zh() ? "zh" : "en";
  icons.setAttribute("role", "group");
  icons.setAttribute("aria-label", tr("图标", "Icon"));
  let freeIcon = freeIcons.find(key => key === item?.freeIcon) ?? "ripple";
  for (const key of freeIcons) {
    const icon = eventIcon(key);
    const option = button("", () => {
      freeIcon = key;
      for (const child of icons.children) child.setAttribute("aria-pressed", String(child === option));
      eventFeedback(icon, true);
    });
    option.title = iconLabel(key);
    option.setAttribute("aria-label", option.title);
    option.setAttribute("aria-pressed", String(key === freeIcon));
    option.append(icon, el("span", "icon-caption", option.title));
    icons.append(option);
  }
  function colors(c: string) {
    color = c;
    icons.style.setProperty("--c", colorVar(c));
    palette.style.setProperty("--c", c);
    palette.replaceChildren(swatches(c, colors));
  }
  colors(color);
  field(say().color, palette);
  const group = el("input");
  group.value = item?.group ?? "";
  group.placeholder = tr("可选，例如健康", "Optional, e.g. Health");
  field(tr("分组", "Group"), group);
  const { control: numeric, row: mode } = switchControl(
    tr("数值型习惯", "Numeric habit"), !!item?.goal, !!item && Object.keys(logOf(item.id)).length > 0,
  );
  const unit = el("input");
  unit.placeholder = tr("单位，如分钟", "Unit");
  unit.value = item?.goal?.unit ?? "";
  const target = el("input");
  target.type = "number";
  target.min = "0";
  target.step = "0.001";
  target.value = String(item?.goal?.target ?? 1);
  target.setAttribute("aria-label", tr("目标值", "Target"));
  const condition = el("div", "form goal-condition");
  const conditionTitle = tr("达标条件", "Goal condition");
  const comparison = document.createElement("nt-segmented");
  comparison.setAttribute("aria-label", conditionTitle);
  comparison.append(new Option(tr("≥ 至少达到", "≥ At least"), "min"), new Option(tr("≤ 不超过", "≤ At most"), "max"));
  comparison.setAttribute("value", item?.goal?.max ? "max" : "min");
  const isMaximum = () => comparison.getAttribute("value") === "max";
  const goalHint = el("small", "note");
  goalHint.setAttribute("aria-live", "polite");
  function explainGoal() {
    const amount = target.value + (unit.value.trim() ? tr("", " ") + unit.value.trim() : "");
    goalHint.textContent = !target.value || !target.validity.valid ? tr("请输入有效目标", "Enter a valid target")
      : isMaximum() ? tr("当天有记录且不超过 " + amount + " 即达标，超过后取消达标。", "Record at most " + amount + " to qualify. Going over cancels completion.")
      : tr("当天达到 " + amount + " 即达标，继续累加仍算完成。", "Reach " + amount + " to complete. Extra counts keep it complete.");
  }
  comparison.onchange = explainGoal;
  target.oninput = unit.oninput = explainGoal;
  explainGoal();
  condition.append(el("span", "", conditionTitle), comparison, goalHint);
  const goalBox = el("div", "form");
  const { control: quick, row: quickRow } = switchControl(tr("快捷计数", "Quick count"), !!item?.goal?.step);
  const step = el("input");
  step.type = "number";
  step.min = step.step = "0.001";
  step.value = String(item?.goal?.step ?? 1);
  const stepBox = el("div", "form");
  const stepLabel = el("label", "switch-row", tr("每次增加", "Add per tap"));
  stepLabel.append(step);
  stepBox.append(stepLabel, el("small", "note", tr("首页轻点累加，长按修改。达标后仍可累加。", "Tap to add on Home, hold to edit. You can keep adding after reaching the goal.")));
  stepBox.hidden = !quick.checked;
  quick.onchange = () => (stepBox.hidden = !quick.checked);
  goalBox.append(target, unit, condition, quickRow, stepBox);
  goalBox.hidden = !numeric.checked;
  numeric.onchange = () => (goalBox.hidden = !numeric.checked);
  section(tr("记录方式", "Tracking")).append(mode, goalBox);
  let reminder = item?.reminder;
  if (canRemind() && typeof nt.ui.pickTime === "function") {
    const label = tr("时间提醒", "Reminder time");
    const off = tr("关闭", "Off");
    const picker = button(reminder ?? off, async () => {
      const time = await safePick(() => nt.ui.pickTime({ at: picker, value: reminder, optional: true }));
      if (time === null) return;
      reminder = time || undefined;
      picker.textContent = reminder ?? off;
    });
    picker.setAttribute("aria-label", label);
    const line = el("div", "home-stat", label);
    line.append(picker);
    section(tr("打卡提醒", "Reminders")).append(line, el("small", "note", tr(
      "按本地时间提醒，达标、请假或暂停时跳过。选择无时间可关闭。",
      "Local time. Completed, skipped and paused days are excluded. Clear the time to turn off.")));
  }
  const types = el("div", "plan-picker");
  types.lang = zh() ? "zh" : "en";
  const segmented = customElements.get("nt-segmented")
    ? document.createElement("nt-segmented") : el("div", "plan-fallback");
  segmented.setAttribute("aria-label", tr("重复计划", "Schedule"));
  const labels = {
    daily: tr("每天", "Daily"),
    weekdays: tr("星期", "Days"),
    interval: tr("间隔", "Every N"),
    weekly: period === 7 ? tr("每周", "Weekly") : tr("周期", "Cycle"),
    free: tr("自由", "Free"),
  };
  const keys = Object.keys(labels) as Plan["type"][];
  function selectPlan(key: Plan["type"]) {
    if (type === key) return;
    type = key;
    renderOptions();
  }
  for (const key of keys) {
    if (segmented.tagName === "NT-SEGMENTED") {
      const option = el("option", "", labels[key]);
      option.value = key;
      segmented.append(option);
    } else {
      segmented.append(button(labels[key], () => selectPlan(key)));
    }
  }
  segmented.onchange = () => {
    const key = keys.find(k => k === segmented.getAttribute("value"));
    if (key) selectPlan(key);
  };
  types.append(segmented);
  const details = el("div", "options");
  const number = el("input");
  number.type = "number";
  number.min = "1";
  number.setAttribute("aria-label", tr("次数或天数", "Count or days"));
  const { control: rolling, row: rollingRow } = switchControl(
    tr("从上次完成日重新计时", "Restart after each check-in"), previous?.type !== "interval" || previous.rolling,
  );
  let homeStat: HomeStat = item?.homeStat ?? "monthly";
  const statLabels = {
    monthly: tr("本月", "This month"), annual: tr("本年", "This year"),
    total: tr("累计", "All time"), days: tr("距上次打卡", "Days since last check-in"),
  };
  function renderOptions() {
    segmented.setAttribute("value", type);
    segmented.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(type === keys[i])));
    details.replaceChildren();
    starts.hidden = type === "free";
    starts.previousElementSibling!.toggleAttribute("hidden", starts.hidden);
    target.hidden = condition.hidden = type === "free";
    if (type === "free") {
      const row = el("div", "home-stat", tr("首页显示", "Show on home"));
      const picker = button(statLabels[homeStat], async () => {
        const choice = await safePick(() => nt.ui.choose(homeStats.map(value => ({ value, label: statLabels[value] })),
          { at: picker, value: homeStat }));
        const selected = homeStats.find(key => key === choice);
        if (!selected) return;
        homeStat = selected;
        picker.textContent = statLabels[selected];
      });
      picker.setAttribute("aria-haspopup", "menu");
      row.append(picker);
      details.append(row, el("h2", "", tr("图标", "Icon")), icons);
      details.append(el("div", "note", tr("不设打卡频率，不计漏打。普通打卡按天计次，数值型按每日填写的数值累加。", "No schedule or missed days. Count recorded days or sum daily values.")));
    } else if (type === "weekdays") {
      week().forEach((label, i) => {
        const n = i + 1;
        const b = button(label, () => {
          if (days.has(n)) days.delete(n);
          else days.add(n);
          b.setAttribute("aria-pressed", String(days.has(n)));
        });
        b.setAttribute("aria-pressed", String(days.has(n)));
        details.append(b);
      });
    } else if (type === "weekly" || type === "interval") {
      const weekly = type === "weekly";
      number.max = weekly ? String(period) : "365";
      number.value = String(
        weekly
          ? previous?.type === "weekly"
            ? previous.target
            : 3
          : previous?.type === "interval"
            ? previous.every
            : 2,
      );
      const line = el("div", "frequency-row");
      const control = el("div", "frequency-value");
      if (customElements.get("nt-stepper")) {
        const stepper = document.createElement("nt-stepper");
        stepper.setAttribute("min", number.min);
        stepper.setAttribute("max", number.max);
        stepper.setAttribute("value", number.value);
        stepper.setAttribute("aria-label", weekly
          ? period === 7 ? tr("每周次数", "Times per week") : tr("每周期次数", "Times per cycle")
          : tr("间隔天数", "Interval in days"));
        stepper.onchange = () => {
          number.value = stepper.getAttribute("value") ?? "";
        };
        control.append(stepper);
      } else control.append(number);
      control.append(weekly ? tr("次", "times") : tr("天", "days"));
      const frequency = period === 7 ? labels.weekly : tr(`每 ${period} 天`, `Every ${period} days`);
      line.append(weekly ? frequency : tr("间隔", "Every"), control);
      details.append(line);
      if (!weekly) {
        details.append(rollingRow);
      }
    }
  }
  schedule.append(types, details);
  let automatic = item?.automatic ?? !item;
  const autoText = () => tr("自动 · 从首次记录计算", "Auto · first record");
  const start = button(automatic ? autoText() : from, async () => {
    const date = await safePick(() => nt.ui.pickDate({ value: from }));
    if (date && date <= today()) {
      automatic = false;
      start.textContent = from = date < firstDay ? firstDay : date;
    }
  });
  const starts = el("div", "options");
  starts.append(
    start,
    button(tr("自动", "Auto"), () => {
      automatic = true;
      start.textContent = autoText();
    }),
  );
  field(tr("统计起点（可选，始终允许补记）", "Statistics start (optional)"), starts, schedule);
  if (item) schedule.append(el("div", "note", tr("计划、目标值和达标条件的修改从今天起生效。", "Schedule, target and comparison changes apply from today.")));
  renderOptions();
  const error = el("div", "error");
  error.setAttribute("role", "alert");
  const save = button(
    tr("保存", "Save"),
    async () => {
      if (!checkName()) {
        name.focus();
        return;
      }
      const n = item && name.value === initialName ? item.name : name.value.trim();
      if (!n) return (error.textContent = tr("请填写名称", "Enter a name"));
      if (n !== item?.name && live().some((i) => i.name === n && i.id !== item?.id))
        return (error.textContent = tr("名称已存在", "Name already exists"));
      if (type === "weekdays" && !days.size) return (error.textContent = tr("至少选择一天", "Select at least one day"));
      const count = number.valueAsNumber;
      if ((type === "weekly" || type === "interval") && (!Number.isInteger(count) || !number.validity.valid))
        return (error.textContent = tr("请输入整数 1–", "Enter an integer 1–") + number.max);
      const plan: Plan =
        type === "weekdays"
          ? { type, days: [...days].sort() }
          : type === "weekly"
            ? { type, target: count }
            : type === "interval"
              ? { type, every: count, rolling: rolling.checked }
              : { type };
      if (numeric.checked && type !== "free" && (!target.validity.valid || !Number.isFinite(target.valueAsNumber)))
        return (error.textContent = tr("请输入有效目标", "Invalid target"));
      if (numeric.checked && quick.checked && !validStep(step.valueAsNumber))
        return (error.textContent = tr("每次增加须大于 0，最多三位小数", "Enter a positive increment with up to three decimal places"));
      const opts = {
        ...descriptionChanges(item, description.value),
        group: group.value.trim(),
        reminder,
        ...(type === "free" ? { homeStat, freeIcon } : {}),
        automatic,
        goal: numeric.checked ? {
          max: isMaximum(), unit: unit.value.trim(),
          target: type === "free" ? (item?.goal?.target ?? 1) : target.valueAsNumber,
          ...(quick.checked ? { step: step.valueAsNumber } : {}),
        } : undefined,
      };
      if (previous?.type === "weekly" && plan.type === "weekly" && previous.period) plan.period = previous.period;
      save.disabled = true;
      try {
        if (item) {
          const latest = live().find((i) => i.id === item.id);
          if (!latest || JSON.stringify(latest) !== JSON.stringify(item)) {
            save.disabled = false;
            return (error.textContent = tr(
              "习惯已在其他页面更改，请取消后重新打开",
              "Habit changed elsewhere. Cancel and reopen.",
            ));
          }
          const rules = revise(prior, plan, today()).map((r) => ({ ...r }));
          if (!automatic && from !== prior[0].from) {
            if (rules[1] && from >= rules[1].from) throw Error("Overlapping rules");
            rules[0] = { from, plan: rules[0].plan };
          }
          await updateItem(latest, {
            name: n,
            color,
            rules,
            ...opts,
          });
        } else await addItem(n, color, [{ from: automatic ? today() : from, plan }], opts);
        finish();
      } catch {
        error.textContent = tr("保存失败，请重试", "Save failed. Try again.");
        save.disabled = false;
      }
    },
    "primary",
  );
  card.append(error, save);
  if (item)
    card.append(
      button(
        tr("删除习惯", "Delete habit"),
        async () => {
          if (
            !(await nt.ui.confirm(
              tr("删除后 7 天内可在插件设置恢复。确认删除？", "Delete habit? Restore in settings within 7 days."),
            ))
          )
            return;
          try {
            await removeItem(item);
            finish();
          } catch {
            error.textContent = tr("删除失败", "Delete failed");
          }
        },
        "error",
      ),
    );
  const values = () => JSON.stringify([
    homeStat, freeIcon, reminder,
    name.value, description.value, group.value, numeric.checked, color, type,
    numeric.checked && [unit.value, target.value, isMaximum(), quick.checked, quick.checked && step.value],
    type === "weekdays" && [...days].sort(),
    (type === "weekly" || type === "interval") && number.value,
    type === "interval" && rolling.checked, automatic, !automatic && from,
  ]);
  // nt-editor measures on assignment only while connected. Fit before the
  // host observes page height to avoid a second resize during notification.
  description.value = item ? habitDescription(item) : "";
  const initial = values();
  const cancel = guardChanges(finish, () => values() !== initial, () => save.disabled);
  const release = backLayer(item ? tr("编辑习惯", "Edit habit") : tr("新建习惯", "New habit"), cancel);
  function finish() {
    release();
    exit();
  }
  if (!item) name.focus();
}

function swatches(currentColor: string, pick: (c: string) => void) {
  const box = el("div", "swatches");
  box.setAttribute("role", "radiogroup");
  box.setAttribute("aria-label", say().color);
  for (const c of PALETTE) {
    const b = el("button", "swatch") as HTMLButtonElement;
    b.type = "button";
    b.style.setProperty("--c", colorVar(c));
    b.setAttribute("aria-label", c);
    b.setAttribute("aria-pressed", String(c === currentColor));
    b.addEventListener("click", () => pick(c));
    box.append(b);
  }
  // Any color: a round chip that opens the system picker, so it reads as one of the swatches.
  const custom = currentColor.startsWith("#");
  const resolved = getComputedStyle(document.documentElement).getPropertyValue(`--nt-${currentColor}`).trim();
  const chip = el("label", "custom");
  chip.setAttribute("aria-label", say().customColor);
  chip.setAttribute("aria-pressed", String(custom));
  chip.title = say().customColor;
  const input = document.createElement("input");
  input.type = "color";
  input.value = custom ? currentColor : /^#[0-9a-f]{6}$/i.test(resolved) ? resolved : "#3b82f6";
  input.addEventListener("change", () => pick(input.value.toLowerCase()));
  chip.append(input);
  box.append(chip);
  return box;
}
