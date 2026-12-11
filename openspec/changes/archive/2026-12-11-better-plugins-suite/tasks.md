# Tasks: Better Plugins Identity & Lightweight Enhancement Suite (v1.1)

## 1. 全仓更名与标识对齐（`better-plugins`）
- [x] 1.1 更新 `manifest.json`（`id: "better-plugins"`、`version: "1.1.0"`、更新中英文描述与特性说明）及 `scripts/pack.mjs`（输出 `better-plugins-<version>.zip`）
- [x] 1.2 全仓扫描并替换旧标识、本地存储键、DOM 标记前缀（`data-cx-ext-better-plugins-*`）、CSS 类前缀（`.bp-` / `.bpp-`）与日志前缀

## 2. 共享层配置模型与 RPC 能力扩展
- [x] 2.1 扩展 `shared/schema.mjs`：`leftNavOrder`、`muteAllWidgets`、`hiddenWidgetIds`、`enablePluginTabBarEnhance`、`pluginTabVisibility`、`pluginTabOrder`、`localDevPaths` 归一化、排序与辅助函数
- [x] 2.2 扩展 `shared/extensions-rpc.mjs`：`fetchExtensionsList`、`setExtensionEnabled`、`updateExtensionFromLocalDir`
- [x] 2.3 补齐 `shared/i18n.mjs` 与 `shared/icons.mjs` 新增功能的中英文双语文案及矢量图标

## 3. Web 宿主新增能力实现
- [x] 3.1 实现 `web/widget-mute.mjs`：监听 `[data-cx-host-widget]` 实现一键专注静默与逐项显隐（不销毁 Shadow DOM）
- [x] 3.2 实现 `web/plugins-tabbar.mjs`：识别 `[data-plugins-section] [role="tablist"]` 切页，实现 CSS `order` 排序、三态折叠、「更多」浮层与原地可视化整理面板
- [x] 3.3 升级 `web/left-sidebar.mjs`：新增非侵入 CSS `order` 自定义排序（内嵌自定义面板 `↑ / ↓` 按钮）与「更多」浮层内的一键专注静默快捷开关
- [x] 3.4 更新 `web/right-plugin-dock.mjs`、`web/index.mjs` 与 `web/style.css` 统一接入全部模块、写入串行队列与 32 档排序样式

## 4. 跨端独立管理页升级（`page/`）
- [x] 4.1 在 `page/index.mjs` 与 `page/style.css` 集成左侧导航 `↑ / ↓` 排序、悬浮挂件一键静默与逐项开关、插件工作区顶栏可视化整理
- [x] 4.2 在 `page/index.mjs` 实现轻量运行体检（状态统计、能力标签、后台进程态、安全启停、一键复制体检摘要）与本地目录扩展一键热重载

## 5. 测试、隔离实测、截图与打包归档
- [x] 5.1 扩展 `tests/plugin.test.mjs` 覆盖新增配置归一、左栏/顶栏排序、挂件静默逻辑与全仓标识及本地目录文件合法性校验
- [x] 5.2 在独立隔离 CodexHost Web 实例完成全量交互实测（左栏排序、挂件静默不丢番茄钟状态、顶栏切页整理、运行体检与一键本地热重载、禁用零残留回收），更新 `assets/` 真实截图
- [x] 5.3 更新 `README.md`，运行 `node scripts/pack.mjs` 生成并实测上传 `better-plugins-1.1.0.zip`，同步 OpenSpec 主规范并归档本变更
