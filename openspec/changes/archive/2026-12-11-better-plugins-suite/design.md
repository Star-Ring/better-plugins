# Design: Better Plugins Identity & Lightweight Enhancement Suite (v1.1)

## 1. 全仓标识与命名统一（`better-plugins`）

- 目录名：`better-plugins/`
- `manifest.json`：`id: "better-plugins"`、`version: "1.1.0"`、`name: { en: "Better Plugins", "zh-CN": "更好的插件" }`、`page.title` 同名。
- `api.dom.mark(el, name)` 生成属性为 `data-cx-ext-better-plugins-<name>`，所有 `web/style.css` 规则同步改为 `[data-cx-ext-better-plugins-*]`。
- 自定义元素类名前缀由 `.bp-` / `.bpp-` 统一升级为 `.bp-` / `.bpp-`（避让 `prompt-enhancement` 使用的 `.pe-`，零冲突）。
- 打包产物名：`better-plugins-<version>.zip`。

## 2. 扩展配置模型（`shared/schema.mjs`）

在既有配置基础上新增纯 JSON 字段（省略 `settingsSchema`，由共享 Host `settings.json` 直接持久化）：
- `leftNavOrder: string[]` — 左侧全局导航自定义顺序；
- `muteAllWidgets: boolean`（默认 `false`）— 悬浮挂件一键专注静默；
- `hiddenWidgetIds: string[]` — 逐项隐藏的悬浮挂件扩展 ID 列表；
- `enablePluginTabBarEnhance: boolean`（默认 `true`）— 启用「插件」工作区顶部切页栏整理；
- `pluginTabVisibility: Record<string, "show" | "more" | "hide">` — 顶栏切页三态映射；
- `pluginTabOrder: string[]` — 顶栏切页自定义顺序；
- `localDevPaths: Record<string, string>` — 本地目录开发扩展的路径记忆表。

## 3. 非侵入 CSS `order` 排序机制（左侧导航 & 顶栏切页栏）

为严格遵守 `SKILL.md`「不直接改写原生元素的 `style`/`class`、不搬动 React 子节点」规范：
- 在 `web/style.css` 预置 32 档顺序规则：`[data-cx-ext-better-plugins-nav-ord-0] { order: 0; }` … `nav-ord-31`（以及 `tab-ord-0` … `tab-ord-31`），未排序项默认保持自然顺序或排在已排序项之后（`nav-ord-rest { order: 100; }`），而「插件中心」恒为 `order: -1`，扩展挂载的「更多」按钮恒为 `order: 9999`。
- 切换顺序时仅调用 `api.dom.mark` / `unmark` 切换单个序号标记；扩展禁用时由宿主 `reclaim()` 100% 自动清除。

## 4. 悬浮挂件静默器（`web/widget-mute.mjs`）

- 通过 `MutationObserver` 监听 `document.body` 直接子节点 `[data-cx-host-widget]`；
- 命中 `muteAllWidgets === true` 或 `hiddenWidgetIds.includes(id)` 时调用 `api.dom.mark(el, "widget-muted")`，CSS `[data-cx-host-widget][data-cx-ext-better-plugins-widget-muted] { display: none !important; }` 隐藏外观，完整保留其 Shadow DOM 与运行态；
- 同时把当前页面探测到的悬浮挂件列表同步给左侧「更多」浮层与 `localStorage` 缓存（供独立管理页展示）。

## 5. 插件工作区顶栏整理器（`web/plugins-tabbar.mjs`）

- 监听 `[data-plugins-section] [role="tablist"]` 出现与变动；
- 通过按钮 `id` 末尾 `-center`（插件中心）与 `-page-<extensionId>` 精准提取扩展 ID；
- 按 `pluginTabOrder` 与 `pluginTabVisibility` 施加 `tab-ord-*` / `tab-folded` / `tab-hidden` 标记；
- 当存在折叠切页或启用整理时，在 `tabList` 末尾通过 `api.dom.mount(tabList, "append")` 挂载原生行高（32px）的「更多」按钮（`order: 9999`）与极简「整理」触发按钮；点击「更多」在 `api.dom.mount("app")` 弹出浮层菜单（点击调用原切页 `realTab.click()`），点击「整理」打开原地可视化排序/三态配置浮层。

## 6. 独立管理页运行体检与本地热重载（`page/index.mjs` + `shared/extensions-rpc.mjs`）

- 在 `shared/extensions-rpc.mjs` 封装 `fetchExtensionsList`（兼容 `includeOperations: true` 降级）、`enableExtension`、`disableExtension`、`updateLocalDirExtension`；
- 在 `page/index.mjs` 新增「悬浮挂件控制」「插件工作区顶栏整理」「运行体检与本地热重载」三个清晰分组卡片（Desktop 端优雅展示同步提示，Web 端全量可交互）。
