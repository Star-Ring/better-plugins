# Proposal: Better Plugins Identity & Lightweight Enhancement Suite (v1.1)

## Why

将扩展目录与标识全面升级为 `better-plugins`（更好的插件），并在保持纯前端零后台进程、不改写其他插件 UI 的前提下，补齐重度多插件用户在日常使用与本地开发中的 4 项高频轻量痛点：
1. 多个悬浮挂件（`widget`）在屏幕边缘堆叠或阅读报告时分心，缺少不中断运行态的一键静默与逐项显隐控制；
2. 「插件」工作区顶部切页栏在启用多个独立页插件后拥挤不可排序、低频配置页占位；
3. 左侧全局导航虽已支持三态折叠，但尚无法调整直显入口的显示顺序；
4. 本地目录开发插件每次改完都需重新走导入对话框填写路径，且缺少轻量的扩展运行态与后台进程体检面板。

## What Changes

- **全仓统一更名为 `better-plugins`**：同步更新目录名、`manifest.json`（`id: "better-plugins"`、`version: "1.1.0"`）、`EXTENSION_ID`、本地缓存键、DOM 标记前缀（`data-cx-ext-better-plugins-*`）、CSS 命名前缀（`.bp-`，避让 `prompt-enhancement` 的 `.pe-`）、日志标签、打包产物名（`better-plugins-1.1.0.zip`）、文档与测试。
- **悬浮挂件（`widget`）一键专注静默 / 逐项显隐**：通过观察宿主统一的 `[data-cx-host-widget="<id>"]` 容器并使用 `api.dom.mark` 隐藏，支持一键全部静默与按扩展逐项开关，绝不销毁目标挂件的 Shadow DOM 或运行态（如番茄钟倒计时）。
- **「插件」工作区顶部切页栏可视化整理**：识别 `[data-plugins-section] [role="tablist"]` 内所有独立页切页（`id` 匹配 `-page-<extensionId>`），支持通过 `api.dom.mark` + CSS `order` 排序、三态「直显 / 收纳进更多切页 / 隐藏」，并在切页栏末尾挂载 CodexHost 风格的「更多」浮层菜单（锁定保留「插件中心」不可隐藏）。
- **左侧全局导航自定义排序**：利用 `<nav>` 的 Flex 列布局，通过 `api.dom.mark` + CSS `order` 实现零 DOM 搬动的逐项 `↑ / ↓` 排序，同时支持内嵌自定义浮层与独立管理页双向实时同步。
- **本地目录插件一键热重载 & 轻量运行体检**：在独立 `page` 中新增「运行体检与本地开发」区块，读取 `codexhost/extensions/list` 展示后台进程状态、能力角标、启停开关与体检摘要复制，并记住用户登记的本地目录路径，一键调用 `codexhost/extensions/update` 完成热重载。

## Out of Scope

- 不新增 Node 后台进程或 `widget` 入口；
- 不篡改其他插件内部 Shadow DOM 或页面组件样式；
- 不引入会话列表整理、全局换肤或与现有市场插件重复的重型工作台。

## Capabilities

### New Capabilities

- `widget-focus-mute`: 宿主悬浮挂件一键专注静默与逐项显隐控制。
- `plugins-tabbar-organizer`: 「插件」工作区顶部切页栏可视化排序、收纳与隐藏。
- `dev-reload-and-health`: 本地目录扩展一键热重载与轻量运行态体检面板。

### Modified Capabilities

- `left-sidebar-folding`: 增加左侧全局导航零侵入 CSS `order` 自定义排序及「更多」浮层内的专注静默快捷开关。
- `visual-config-page`: 升级扩展 ID 为 `better-plugins`，并在跨端管理页集成挂件静默、顶栏切页整理、左栏排序与运行体检/热重载模块。
