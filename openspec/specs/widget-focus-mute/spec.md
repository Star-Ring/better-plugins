# widget-focus-mute Specification

## Purpose

定义全局主窗口悬浮挂件（`widget`）的一键专注静默与逐项显隐控制契约。

## Requirements

### Requirement: Non-Destructive Focus Mute and Per-Widget Visibility

扩展 MUST 监听宿主挂载在 `document.body` 下的 `[data-cx-host-widget="<extensionId>"]` 容器，支持全局「专注静默（隐藏全部悬浮挂件）」与逐扩展显隐控制，且 MUST 仅通过 `api.dom.mark` + CSS 隐藏目标容器，SHALL NOT 销毁其 Shadow DOM、定时器或运行状态。

#### Scenario: Enabling one-click focus mute hides all widgets safely
- **WHEN** 用户开启 `muteAllWidgets`（可通过左侧「更多」浮层或独立管理页切换）
- **THEN** 页面上所有 `[data-cx-host-widget]` 容器 SHALL 被标记并隐藏，但节点仍保留在 DOM 中；关闭静默后原挂件 SHALL 立即恢复可见且保持先前运行状态

#### Scenario: Selectively hiding individual widgets
- **WHEN** `muteAllWidgets` 为 `false` 且用户将某扩展 ID 加入 `hiddenWidgetIds`
- **THEN** 仅该扩展对应的 `[data-cx-host-widget="<id>"]` 容器 SHALL 被隐藏，其余悬浮挂件保持正常显示

#### Scenario: Extension disable restores all hidden widgets
- **WHEN** 用户禁用或卸载 `better-plugins`
- **THEN** 所有附加在 `[data-cx-host-widget]` 上的标记 SHALL 被自动清除，全部悬浮挂件恢复原始可见状态
