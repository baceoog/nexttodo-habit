# Habit Tracker for NextTodo

<!-- github -->
[中文](README.md) · [Download](https://github.com/baceoog/nexttodo-habit/releases/latest/download/plugin.zip) · [Report an issue](https://github.com/baceoog/nexttodo-habit/issues)
<!-- endgithub -->

Track habits in [NextTodo](https://github.com/JunieXD/NextTodo). Each row is a habit and each column is a day. Read daily, run three times a week or water your plants every ten days.

### Quick count and widgets

Enable **Numeric habit** and **Quick count**. For eight cups of water a day, set the target to 8 and the increment to 1. Tap a date on the home grid to add a cup, even after reaching the goal. Hold or right-click to correct the total. Full backups preserve increments. Loop CSV does not.

Select individual habits or all habits in **Widget · Today's habits**, then choose the card in NextTodo's plugin widgets. Selected names and progress sync to the card. Deselect all to remove it. The total covers all pages. Use the arrows (API 1.7) to browse one to seven habits per page depending on height. Each day starts on page one. On Android and Windows with API 1.7, tap to check or undo a regular habit, or use + to count. On older hosts, open the plugin to edit.

<!-- github -->
![Desktop habit grid with daily check-ins](docs/desktop-en.png)

| Check in | Review your month | Set a schedule |
| --- | --- | --- |
| ![Phone overview](docs/phone-en.png) | ![Habit details](docs/detail-en.png) | ![Habit editor](docs/editor-en.png) |

Screenshots show fictional records in a simulated NextTodo theme.

## Install

Open **Settings → Plugins → Add plugin** in NextTodo. Paste `https://github.com/baceoog/nexttodo-habit` and confirm to receive updates from GitHub. Open **Habit Tracker** in the app to get started.

Alternatively, choose **Install from file** and select the release asset `plugin.zip` without extracting it. File and GitHub installs use separate plugin IDs. Back up your records before switching sources. Data does not transfer automatically.
<!-- endgithub -->

## How to use

Open **Habit Tracker**. With NextTodo plugin API 1.5, successful check-ins use the app’s completion sound setting. Use the built-in editor for multiline descriptions, notes, checklists and Markdown. Displayed checklists are read-only and do not trigger check-ins.

### Features

| Feature | What you can do |
| --- | --- |
| Manage habits | Add descriptions, colors and groups. Drag to reorder, pause or archive habits. |
| Plan | Choose daily, selected weekdays, intervals, weekly targets or Flexible. Log numeric values in any mode. |
| Check in | Check in from the Next panel, scroll through history and jump back to today, backfill dates, add notes or skip days. |
| Review | See monthly success rates, best streaks and a yearly heatmap with subtle outlines around each month. |
| Manage data | View habit counts and storage use, back up and restore habits, exchange Loop CSV files and compress history automatically or manually. |

### First check-in

1. Choose **New habit**, enter a name, pick a color and set a schedule. Statistics start with your first record by default. You can backfill earlier dates.
2. Tap today's cell to check in. Tap again to undo. Tap the habit icon for details. Hold and drag it to reorder habits, or focus a habit and press Alt + Up/Down. The home panel lists today's pending habits or shows “Nothing pending today”.
3. Select a habit to see the calendar. Select the month title to open NextTodo’s date picker. Long-press or right-click a date to edit notes or skip a day. On a phone, choose **Edit check-ins** below the annual heatmap for larger cells.

With plugin API 1.11 or later, the picker opens on the selected day. Without a selection, it starts on today in the current month or the first day of the month in view. On Android with API 1.10 or later, opening a numeric check-in requests the number keyboard. Editing from the notes list focuses the note instead.

Scroll horizontally to browse history. When today leaves the screen, select **Today** in the top-left corner. Checking in updates only the affected cells and habit progress.

See **Check-in symbols** at the bottom of the plugin settings for the full key.

| Mark | Meaning |
| --- | --- |
| Solid check | Completed |
| Hollow check | Rest day or target already met. No extra check-in counted. |
| Circle / cross | Pending / missed |
| Check with a plus / dash | Extra completion / skipped day |

### Flexible check-ins

Choose **Flexible** for occasional events such as trips, haircuts or movie nights. Recorded dates light up. Empty days stay blank and never count as misses. These habits stay out of the Next panel.

- A regular check-in counts once per day. For multiple events per day, enable **Numeric habit** at creation and enter the daily total. Changing 2 to 3 adds just one to the total.
- Choose one of six animated icons for each flexible habit. The default statistic is this month’s total. Choose a yearly total, all-time total or days since the last check-in in the habit editor. Details show totals for the selected month, selected year and all time, plus days since the last entry. The heatmap counts days with entries.
- Switching to Flexible keeps your records and hides misses from earlier schedules. Switching back to a schedule applies it from that day forward.

### Schedules and insights

- **Daily or selected weekdays**. Run on Mondays, Wednesdays and Fridays. Checking in on Monday gives Tuesday a hollow check. Missing Wednesday leaves Thursday blank. Off days do not count as misses.
- **Intervals**. A ten-day interval completed on the 1st covers the 2nd through the 10th. The next check-in is due on the 11th. Choose fixed intervals to keep the original schedule.
- **Weekly goals**. Weeks run Monday through Sunday. Other imported periods count cycles. Changing the period length starts a new streak.
- **Numeric goals**. Set a unit and a minimum or maximum. Values support three decimal places.
- **Review**. The waves show recent consistency. Open a habit to see monthly success, the annual heatmap and up to five best streaks. Organize habits with groups, pauses and archiving.

Archiving preserves check-ins and stops misses until the day you unarchive. Manual pauses remain in effect. For older and Loop imports without an archive date, counting stops after the last non-automatic entry, or at the schedule start if there are none.

## Settings

Tap the gear to manage backups, check storage usage and review check-in symbols.

Enable **Protect past check-ins** to confirm edits to past dates on this device. Quick counts on Home and Next can be undone for five seconds. Today's habits counts only scheduled goals in its progress. Choose up to seven **Individual habit cards**. Search or filter habits in either selector and tap **Done** to save. Choose each card by habit name on the desktop.

Use the system back gesture, Back button or desktop breadcrumbs on supported versions of NextTodo. Leaving an edited habit or note prompts you before discarding unsaved changes.

Choose **Export habits**, select a full backup or Loop CSV and tap **Save ZIP**. On supported devices, choose **Share backup** to select a recipient in the system share sheet. This version requires NextTodo plugin API 1.6 or later. Full backups include archived habits, schedules, entries and notes, excluding trash and app settings. Keep the unencrypted ZIP private. Loop CSV cannot represent every schedule.

**Import habits** detects both ZIP formats and skips duplicate names by default. Full backups also support merging missing dates for unique matches with the same name and unit, or replacing all habits after confirmation. Originals stay in trash for seven days. Sync all devices and back up first. Keep the page open and avoid concurrent edits during restore.

Habit Tracker reads no NextTodo tasks and contacts no third-party services. NextTodo stores your records and manages sync. Keep personal logs and backups out of public issues.

Storage settings show usage and offer quarterly or manual compression. The most recent 30 days stay uncompressed. Older new entries are grouped by quarter. Compression does not encrypt records. If offline edits conflict, open the date and choose which version to keep.

## Permissions

Notifications (`notify`) are for optional check-in reminders. Choose one local time per habit in the editor. Reminders show the habit name and skip completed, excused, paused or archived habits. The plugin schedules the nearest 20 reminders within seven days. Reopen the app to refill the queue after a long absence.

<!-- github -->
## Development

With Node.js 24, run `npm ci`, `npm test`, `npm run build` and `npm run check -- --strict`. The installer is `dist/plugin.zip`. The package includes one WebP screenshot with fictional data.
<!-- endgithub -->

### Credits and license

Maintained by [baceoog](https://github.com/baceoog). Based on [vkboy/nexttodo-checkin-heatmap](https://github.com/vkboy/nexttodo-checkin-heatmap) 0.6.4. Interaction inspired by [Loop Habit Tracker](https://github.com/iSoron/uhabits). Compression by [fflate](https://github.com/101arrowz/fflate). MIT licensed.
