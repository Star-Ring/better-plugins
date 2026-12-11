## ADDED Requirements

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
