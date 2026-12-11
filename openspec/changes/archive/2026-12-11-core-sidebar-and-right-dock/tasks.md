# Tasks: Core Sidebar Visualization & Right-Better Plugins (v1.0)

## 1. 共享契约与工具模块
- [x] 1.1 实现 `shared/schema.mjs` 配置模型、三态可见性归一化与 `cx-ext-panel:` 条目识别
- [x] 1.2 实现 `shared/i18n.mjs` 中英文双语文案与 `shared/icons.mjs` 矢量图标
- [x] 1.3 实现 `shared/extensions-rpc.mjs` 同源 RPC 与共享事件流订阅

## 2. Web 宿主增强模块
- [x] 2.1 实现 `web/right-plugin-dock.mjs` 右侧原生「插件」标签注册、切页栏与 Shadow DOM 隔离挂载器
- [x] 2.2 实现 `web/left-sidebar.mjs` 左侧插件标识、「更多」浮层/内联菜单与内嵌可视化自定义面板
- [x] 2.3 实现 `web/style.css` 与 `web/index.mjs` 统一生命周期调度与卸载回收

## 3. 跨端独立管理页与资产
- [x] 3.1 实现 `page/index.mjs` 与 `page/style.css`（严格依赖 `--cx-page-*` 主题变量与实时侧栏预览）
- [x] 3.2 制作 `assets/icon.png` 并通过隔离 CodexHost 实例采集 4 张真实界面截图

## 4. 测试、打包与隔离验收
- [x] 4.1 编写 `tests/plugin.test.mjs` 单元测试与 `scripts/pack.mjs` 校验打包脚本
- [x] 4.2 在隔离 CodexHost Web 实例完成全流程交互、刷新持久化、暗色主题、ZIP 上传安装与零残留卸载验收
