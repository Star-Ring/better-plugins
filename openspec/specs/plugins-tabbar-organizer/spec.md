# plugins-tabbar-organizer Specification

## Purpose

定义「插件」工作区顶部切页栏（`[data-plugins-section] [role="tablist"]`）的可视化排序、三态收纳与「更多」溢出菜单契约。

## Requirements

### Requirement: Plugins Workspace Top Tab Bar Tri-State Organization and Ordering

扩展 MUST 识别 `[data-plugins-section] [role="tablist"]` 中以 `-page-<extensionId>` 结尾的插件独立页切页按钮，支持按用户配置通过 `api.dom.mark` 与 CSS `order` 调整显示顺序，并支持将任意插件切页设为「直显（`show`）」「收纳进更多切页（`more`）」或「隐藏（`hide`）」，同时 MUST 始终保留「插件中心（`-center`）」直显且排在首位。

#### Scenario: Folding and reordering plugin page tabs without touching React DOM
- **WHEN** 用户调整 `pluginTabOrder` 并将部分插件切页设为 `more` 或 `hide`
- **THEN** 「插件中心」SHALL 固定在最左侧且不可被隐藏；其余直显切页 SHALL 通过标记驱动的 CSS `order` 按设定顺序排列；设为 `more` 的切页 SHALL 隐藏原按钮并在切页栏末尾的「更多」浮层菜单中可点击切换（触发原按钮 `click()`）；设为 `hide` 的切页不显示在顶栏和「更多」中

#### Scenario: Indicating active folded top tab and quick customization
- **WHEN** 当前选中的插件独立页属于被收纳至 `more` 的切页
- **THEN** 顶栏末尾「更多」按钮 SHALL 展示激活态提示，且浮层底部提供快捷入口进入顶栏自定义或打开「更好的插件」管理页

#### Scenario: Clean teardown on extension disable
- **WHEN** 禁用或卸载 `better-plugins`
- **THEN** 顶栏「更多」挂载节点与全部切页排序/隐藏标记 SHALL 完整回收，恢复宿主原始切页栏顺序与可见性
