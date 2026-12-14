# 习惯 · Habit

<!-- github -->
[English](README.en.md) · [安装包](https://github.com/baceoog/nexttodo-habit/releases/latest/download/plugin.zip) · [反馈问题](https://github.com/baceoog/nexttodo-habit/issues)
<!-- endgithub -->

在 [NextTodo](https://github.com/JunieXD/NextTodo) 里记录习惯。每行一个习惯，每列一天。既可以每天读书，也可以每周跑三次，或每隔十天给植物浇一次水。

<!-- github -->
![桌面打卡表，左侧为习惯，右侧为每天的完成状态](docs/desktop.png)

| 手机打卡 | 月历与连续记录 | 自定义计划 |
| --- | --- | --- |
| ![手机打卡列表](docs/phone.png) | ![习惯详情](docs/detail.png) | ![编辑习惯](docs/editor.png) |

截图使用虚构数据，在模拟的 NextTodo 主题环境中生成。

## 安装

在 NextTodo 的「设置 → 插件 → 添加插件」中粘贴 `https://github.com/baceoog/nexttodo-habit`，确认安装。通过仓库安装可接收更新。

也可从 Release 下载 `plugin.zip`，选择「从文件安装」，无需解压。文件版和仓库版的插件 ID 不同，数据不会自动互通。已有记录时请先备份，再切换安装来源。
<!-- endgithub -->

## 从第一次打卡开始

1. 点「新建习惯」，填入名称，选择颜色和计划。统计默认从首次记录开始，可以补记更早的日期。
2. 点当天的格子打卡，再点可撤销。按住左侧圆环拖动排序，或聚焦习惯后按 Alt + ↑ / ↓。首页「接下来」面板只显示今天待打卡的习惯。
3. 点习惯名查看月历，点年月文字跳转。右键日期或选「备注 / 请假」可编辑记录。手机上可点年度热力图下方的「编辑打卡」打开大格月历。

| 标记 | 含义 |
| --- | --- |
| 实心勾 | 已完成 |
| 空心勾 | 休息或周期目标已达成，不增加实际打卡次数 |
| 空圈 / 叉号 | 待打卡 / 漏打 |
| 勾加号 / 横线 | 额外完成 / 请假跳过 |

## 计划与统计

- **每天或指定星期**。例如周一、三、五运动，周一完成后周二显示空心勾，周三漏打则周四留空。非计划日不计漏打。
- **每 N 天**。默认从完成日重新计时。每 10 天一次，1 日完成后，2 至 10 日显示空心勾，11 日再次到期。也可选择固定间隔。
- **每周 N 次**。按周一至周日统计，按连续达标周数排名。
- **数值目标**。填写单位和上下限，支持三位小数。可记录阅读页数或屏幕时长。
- **复盘**。首页圆环反映近期坚持程度。详情展示月度达标率、年度热力图和最长的五段连续记录。分组、暂停和归档可帮助整理列表。

## 迁移与隐私

在齿轮设置中点「导入习惯」，选择 Loop Habit Tracker 导出的完整 CSV ZIP。预览后只导入不重名的习惯。请保留原始备份，CSV 无法表达所有计划规则。插件不提供 ZIP 下载。

无需额外权限，不读取 NextTodo 待办，不连接第三方服务。记录保存在 NextTodo 的插件存储中，随宿主的同步设置同步。请勿在公开反馈中附上私人打卡记录或备份。

「存储管理」显示用量并提供季度自动压缩和手动压缩。保留最近 30 天的记录，按季度整理较早的新增记录。压缩仅节省空间，不提供加密。多端离线编辑同一天产生分歧时，打开该日期选择要保留的版本。

<!-- github -->
## 开发

使用 Node.js 24，依次运行 `npm ci`、`npm test`、`npm run build`、`npm run check -- --strict`。安装包生成于 `dist/plugin.zip`。截图只用于 GitHub 展示。
<!-- endgithub -->

## 致谢与许可

由 [baceoog](https://github.com/baceoog) 维护。基于 [vkboy/nexttodo-checkin-heatmap](https://github.com/vkboy/nexttodo-checkin-heatmap) 0.6.4 开发，交互参考 [Loop Habit Tracker](https://github.com/iSoron/uhabits)，压缩使用 [fflate](https://github.com/101arrowz/fflate)。采用 MIT 许可证。
