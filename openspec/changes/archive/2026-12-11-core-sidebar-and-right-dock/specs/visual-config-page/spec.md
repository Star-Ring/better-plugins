## Purpose

定义跨端独立管理页（`manifest.page`）的视觉规范、共享 Host 配置同步以及无后台进程的纯前端架构约束。

## ADDED Requirements

### Requirement: Cross-End Visual Configuration Page

扩展 MUST 提供基于标准 ESM 导出的 `mount(root, api)` 独立管理页，仅依赖宿主 8 个标准 `--cx-page-*` 主题变量，在 Desktop「设置 → 插件页面」与 Web「插件」顶部切页栏均可一致运行并实时同步 `api.storage`。

#### Scenario: Persisting structured visibility configuration without settingsSchema
- **WHEN** 用户在独立管理页或侧栏内嵌自定义面板修改任意开关、逐条目三态映射或右侧插件顺序
- **THEN** 变更 SHALL 持久化至共享 Host `settings.json`，并在刷新页面及跨视图间双向即时同步

#### Scenario: Zero backend process guarantee
- **WHEN** 扩展通过本地目录或 `.zip` 安装并启用
- **THEN** 宿主 SHALL 报告 `backendState: "none"` 且不启动任何扩展后台子进程
