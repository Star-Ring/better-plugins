# Design: Core Sidebar Visualization & Right-Better Plugins (v1.0)

## Architecture Decisions

1. **纯前端双入口（`web` + `page`，无 `backend` / `widget`）**：
   - 同源共享 Host RPC（`POST api/ch/v1/rpc`）可直接获取已启用扩展快照（`codexhost/extensions/snapshot`）并代理目标插件的 `settings` 与 `backend.invoke`，无需引入任何 Node 子进程。
   - 省略 `manifest.json` 中的 `settingsSchema`，使共享 Host `writeHostExtensionSettings` 允许持久化结构化映射（`entryVisibility`）与排序数组（`rightDockOrder`、`rightDockHiddenIds`）。
2. **右侧插件坞 Shadow DOM 强隔离**：
   - 每个目标插件独立创建 `attachShadow({ mode: "open" })`，只挂入目标插件自身 `manifest.page.style` 并继承 `.bp-dock-root` / 宿主 `.host` 暴露的 8 个 `--cx-page-*` 语义变量。
3. **左侧栏零侵入 DOM 标记**：
   - 所有隐藏、折叠与插件标识均通过 `api.dom.mark` + 样式表实现，绝不改写原生 React 元素的 inline style 或搬动子节点；「更多」容器通过 `api.dom.mount(navEl, "append")` + `order: 9999` 锁定在 Flex 列末尾。
