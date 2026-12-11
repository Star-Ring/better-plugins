# Better Plugins · 更好的插件

面向 CodexHost（`manifestVersion: 2`）的纯前端、零后台进程轻量级插件体验增强套件。

## 核心特性

- **右侧会话旁「插件」原生标签页**：通过 `api.rightSidebar.registerTab` 注册为右侧工作区原生入口（出现在「开始」页与顶栏快捷区），采用独立 **Shadow DOM 强隔离**原样挂载其他已启用 `page` 插件，看报告与用插件两不误，绝不改写他人 UI。
- **左侧全局导航插件标识、选择性折叠与自定义排序**：自动识别插件注入的左侧入口（`cx-ext-panel:*`）并可选显示拼图图标或轻标签；支持对任意官方与插件按钮进行非侵入 CSS `order` 排序和「直显 / 折叠进更多 / 隐藏」，折叠项收入 CodexHost 原生风格的「更多 >」浮层或内联菜单。
- **悬浮挂件（`widget`）一键专注静默 / 逐项显隐**：支持在左侧「更多」浮层或管理页一键隐藏全部屏幕边缘悬浮挂件（或按扩展逐项开关），仅通过标记隐藏外观，**不销毁 Shadow DOM、不中断番茄钟等运行态**。
- **「插件」工作区顶部切页栏可视化整理**：支持对主界面「插件」顶部切页条进行 `↑ / ↓` 排序、收纳进「更多」浮层或隐藏（始终锁定保留「插件中心」在首位）。
- **运行体检与本地目录一键热重载**：在跨端管理页（`page`）一屏查看所有已安装扩展的能力标签、后台进程状态与异常，一键复制体检摘要，并记住本地开发插件路径、一键调用 `codexhost/extensions/update` 原地热更新。

## 安装与启用

### 方式一：通过 GitHub 仓库直接导入并拉取更新（推荐）

1. 在 CodexHost Web / Desktop Shell 打开左侧 **「插件」** 工作区（或在 Codex Desktop 打开 **「设置 → 插件」**）；
2. 点击 **「导入插件」**，选择 **GitHub 仓库**，填入：`https://github.com/Star-Ring/better-plugins`（或 `Star-Ring/better-plugins`）；
3. 启用后即可生效；后续发布新的 GitHub Release 时，可在 CodexHost 插件列表直接拉取最新正式版本。

### 方式二：通过 `.zip` 或本地目录导入

1. 在 **「插件」** 工作区（Web）或 **「设置 → 插件」**（Desktop）点击 **「导入插件」**；
2. 选择从 [Releases](https://github.com/Star-Ring/better-plugins/releases) 下载的 `better-plugins-1.0.0.zip`，或开发期直接选择本地克隆目录 `<your-path>/better-plugins`；
3. 导入并启用后：
   - **右侧栏**：「开始」页与顶栏快捷区立即可见 **「插件」** 入口；
   - **左侧栏**：插件入口自动带来源标识，底部出现 **「更多」** 入口（支持自定义排序、折叠与一键悬浮挂件静默）；
   - **「插件」顶栏**：末尾出现 **「更多」** / 整理入口，可原地排序与收纳顶部切页；
   - **独立管理页**：Web 从 **「插件」** 工作区顶部切页栏打开，Desktop 从 **「设置」左侧「插件页面」** 分组打开 **「更好的插件」** 工作台（含运行体检与本地一键热重载，配置经共享 Host 自动同步）。

## 开发、测试与打包

```bash
# 运行单元测试
node --test tests/plugin.test.mjs

# 校验 OpenSpec 规范
openspec validate --all

# 校验 manifest.json 与资源体积并打包根级含 manifest.json 的 .zip
node scripts/pack.mjs
```

打包产物会输出至上级目录 `../better-plugins-<version>.zip`。

## 发布 GitHub Release

1. 递增 `manifest.json` 的 `version` 并运行 `node scripts/pack.mjs` 生成 `../better-plugins-<version>.zip`；
2. 推送版本 Tag（如 `git tag v1.0.0 && git push origin v1.0.0`）；
3. 发布公开正式 Release（非 Draft / Pre-release），上传唯一 1 个 `better-plugins-<version>.zip` 以及与 `manifest.json` 中 `icon` / `screenshots` 逐字节一致的同名图片资产（`icon.png`、`screenshot-*.png`），确保同时兼容直接 GitHub 拉取与 CodexHost 官方扩展市场同步。
