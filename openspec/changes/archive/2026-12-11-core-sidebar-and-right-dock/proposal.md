# Proposal: Core Sidebar Visualization & Right-Better Plugins (v1.0)

## Why

在 CodexHost Web 与 CodexHost 桌面壳中，当用户同时启用多款扩展后存在三类核心交互摩擦：
1. 对话或阅读 AI 报告时，若要查看其他插件内容只能切离主会话，右侧工作区面板缺少统一的「插件」同屏浏览入口；
2. 左侧全局导航将官方功能与插件入口混排，无法一眼区分来源；
3. 官方「全局面板」仅支持全收/全放或右键彻底隐藏，无法按条目选择性地把部分官方按钮或插件按钮折叠进可展开的「更多」菜单。

## What Changes

- 新增纯前端、零后台进程的 `manifestVersion: 2` 扩展（声明 `web` + `page` 入口，不引入 `widget` 与 `backend`）。
- **右侧会话旁插件同屏坞**：通过 `api.rightSidebar.registerTab` 在右侧栏「开始」页与顶栏快捷条注册原生「插件」标签页，并在独立 Shadow DOM 中原样挂载其他已启用 `page` 插件（零 UI 改写）。
- **左侧栏插件标识与选择性折叠**：通过 `api.dom.mark` + 扩展样式表自动标识 `cx-ext-panel:*` 插件入口，支持将任意官方或插件按钮设为「直显 / 折叠进更多 / 隐藏」，并在 `<nav>` 底部挂载 CodexHost 风格的「更多」浮层/内联菜单与内嵌可视化自定义面板。
- **跨端独立管理页**：实现 Desktop & Web 共用的 `page/index.mjs`（仅使用 8 个 `--cx-page-*` 主题变量），提供左侧栏实时预览与右侧插件排序/筛选。

## Out of Scope

- 不提供主窗口悬浮挂件（`widget`）与 Node 后台子进程（`backend`）。
- 不搬运仅声明 `web` 主面板而无 `manifest.page` 的扩展进入右侧栏（仅提供主视图快捷跳转）。
- 不修改或覆盖任何其他插件自身 UI、图标或内部 DOM。

## Capabilities

### New Capabilities

- `right-plugin-dock`: 右侧工作区原生「插件」标签页与 Shadow DOM 隔离的插件同屏浏览。
- `left-sidebar-folding`: 左侧全局导航插件来源标识、三态选择性折叠、「更多」菜单与内嵌自定义面板。
- `visual-config-page`: 跨端独立可视化配置管理页与共享 Host `api.storage` 持久化。
