## ADDED Requirements

### Requirement: Unified Better Plugins Identity and Full Visual Management Sections

扩展 MUST 将仓库目录、`manifest.json` 扩展 ID、本地缓存键、DOM 标记前缀与打包文件名统一为 `better-plugins`（中文名「更好的插件」，英文名「Better Plugins」），并在跨端独立管理页中集成左侧排序、悬浮挂件静默、插件工作区顶栏整理、运行体检与本地热重载全部可视化配置区块。

#### Scenario: Zero residual old identifier references across extension package
- **WHEN** 检查打包生成的 `better-plugins-1.1.0.zip` 与源码目录
- **THEN** `manifest.json` 的 `id` SHALL 为 `"better-plugins"`，所有 `api.dom.mark` 对应的 CSS 选择器 SHALL 使用 `data-cx-ext-better-plugins-*` 前缀，且独立管理页无任何旧名称残留
