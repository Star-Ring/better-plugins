# right-plugin-dock Specification

## Purpose

定义右侧会话工作区原生「插件」标签页（会话旁插件同屏坞）的注册方式、切页栏行为与目标插件 UI 隔离契约。

## Requirements

### Requirement: Right-Sidebar Native Plugins Tab Registration

扩展 MUST 通过宿主 `api.rightSidebar.registerTab` 注册原生「插件」标签页，在右侧栏「开始」页显示原生入口卡片，并按配置决定是否在右侧顶栏快捷区固定一键图标。

#### Scenario: User opens right sidebar guide next to a conversation
- **WHEN** 扩展已启用且 `enableRightSidebarDock` 为 `true`
- **THEN** 右侧栏「开始」页 SHALL 展示「插件」原生胶囊按钮，且当 `pinRightSidebarStrip` 为 `true` 时右侧顶栏快捷区 SHALL 显示固定图标

#### Scenario: Extension is disabled or unloaded
- **WHEN** 用户禁用或卸载本扩展
- **THEN** 宿主与扩展 SHALL 注销右侧栏标签、关闭打开的插件坞标签页并移除顶栏快捷按钮，不留残留节点

### Requirement: Isolated Original-UI Plugin Page Hosting

右侧插件坞 MUST 在独立 Shadow DOM 中挂载目标扩展的 `manifest.page`，仅注入目标扩展自身声明的 `page.style` 并透传宿主 8 个 `--cx-page-*` 主题变量与完整 `HostExtensionPageApi` v1，SHALL NOT 改写目标插件原有 UI 样式。

#### Scenario: Switching between enabled page plugins side by side
- **WHEN** 用户在右侧插件坞顶部切页栏点击任意已启用的带 `manifest.page` 插件
- **THEN** 前一挂载插件的 `signal` SHALL 被中止并执行其清理函数，目标插件 SHALL 在全新隔离 Shadow DOM 中以原始 UI 完整渲染，且右侧标签标题按设置同步为当前插件名

#### Scenario: Handling web-only panel extensions honestly
- **WHEN** 某已启用扩展仅声明 `web` 面板而未声明 `manifest.page`
- **THEN** 右侧插件坞 SHALL NOT 强行挂载其主面板 DOM，仅在筛选区列出为主视图快捷跳转入口
