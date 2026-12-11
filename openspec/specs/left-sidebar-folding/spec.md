# left-sidebar-folding Specification

## Purpose

定义左侧全局导航的插件来源识别、三态可见性折叠、非侵入排序、「更多」浮层/内联菜单以及内嵌可视化自定义面板的行为契约。

## Requirements

### Requirement: Deterministic Plugin Source Badge on Left Sidebar

扩展 MUST 按 `data-sidebar-entry` 前缀 `cx-ext-panel:` 自动识别插件注入的左侧全局导航按钮，并通过 `api.dom.mark` 与纯 CSS 伪元素渲染可选插件标识（极简拼图图标 / 轻量文字标签 / 关闭），SHALL NOT 修改 React 按钮内部子节点或其他插件自带图标。

#### Scenario: Distinguishing plugin entries from built-in entries
- **WHEN** 左侧全局导航同时包含官方入口（如 `codexhost-plugins`、`codexhost-roles`）与插件入口（如 `cx-ext-panel:skill-duck:*`）且 `showPluginBadge` 为 `true`
- **THEN** 仅插件入口末尾 SHALL 显示所选样式的插件标识，且不改动其他插件原有图标

#### Scenario: Sidebar collapses to icon rail
- **WHEN** 左侧栏收起至 56px 窄图标轨模式
- **THEN** 末尾插件标识 SHALL 自动隐藏，避免挤占窄轨图标

### Requirement: Selective Tri-State Folding and Collapsible More Menu

扩展 MUST 允许将左侧全局导航中的任意官方入口或插件入口独立设为「直显（`show`）」「折叠进更多（`more`）」或「隐藏（`hide`）」，并在 `<nav>` 末尾通过 `api.dom.mount` 挂载 CodexHost 原生风格的「更多」按钮与浮层/内联菜单。

#### Scenario: Folding both built-in and plugin entries into More popover
- **WHEN** 用户在自定义面板中将官方按钮和插件按钮均设为 `more`
- **THEN** 原生按钮 SHALL 通过 `api.dom.mark` 隐藏且保留 React 事件活性，「更多」按钮 SHALL 显示折叠计数并在展开浮层中按配置分组展示对应镜像项；点击镜像项 SHALL 触发原生按钮点击并保留激活态提示

#### Scenario: Compatibility with official Global Panels toggle
- **WHEN** 用户点击宿主官方「全局面板」`^` 按钮折叠整组导航
- **THEN** 扩展挂载的「更多」按钮与已打开浮层 SHALL 自动收起，待官方恢复展开后自动恢复

### Requirement: Non-Destructive Left-Sidebar Navigation Ordering

扩展 MUST 支持通过 `leftNavOrder` 自定义左侧全局导航条目的显示顺序，且 MUST 仅通过 `api.dom.mark` 附加序号标记并由 CSS `order` 控制排列，SHALL NOT 搬动 React 管理的 `<button data-sidebar-entry>` DOM 节点，且「更多」挂件 MUST 始终保持在导航列表末尾（`order: 9999`）。

#### Scenario: Reordering left sidebar entries live from customizer or management page
- **WHEN** 用户在内嵌自定义面板或独立管理页中点击某条目的「上移 / 下移」
- **THEN** 左侧全局导航的视觉顺序 SHALL 立即按新顺序更新并持久化至 `api.storage`，且不触发 React 节点重排错误或丢失原按钮状态

### Requirement: Quick Widget Focus Mute Toggle in Left More Menu

当宿主页面存在已挂载的悬浮挂件（`[data-cx-host-widget]`）或已开启 `muteAllWidgets` 时，左侧栏「更多」浮层 MUST 提供一键切换「专注静默（隐藏悬浮挂件）」的轻量快捷开关。

#### Scenario: Toggling focus mute directly from the left More popover
- **WHEN** 用户打开左侧「更多」浮层并点击「悬浮挂件专注静默」开关
- **THEN** `muteAllWidgets` SHALL 立即翻转并同步生效于当前页面与 `api.storage`
