# dev-reload-and-health Specification

## Purpose

定义独立管理页内的本地目录插件一键热重载与轻量扩展运行态体检契约。

## Requirements

### Requirement: Lightweight Extension Runtime Health Overview

在 Web 宿主环境下，独立管理页 MUST 通过同源 `codexhost/extensions/list` 读取全部已安装扩展状态，展示汇总计数（已安装、已启用、运行中后台进程数、异常数）、每个扩展的能力标签（`page` / `web` / `widget` / `desktop` / `backend`）与 `backendState`，并提供快捷启停（锁定保护 `better-plugins` 自身防误关）及一键复制诊断体检摘要。

#### Scenario: Inspecting installed extensions and copying health summary
- **WHEN** 用户在 Web 端打开「更好的插件」独立管理页并查看「运行体检与本地开发」区块
- **THEN** 页面 SHALL 展示所有已安装扩展的版本、入口能力、后台进程状态与错误信息（若有），且点击「复制体检摘要」可将结构化文本复制到剪贴板

### Requirement: One-Click Local Directory Extension Hot-Reload

独立管理页 MUST 允许用户在 `api.storage` 中为已安装扩展（尤其是 `source.type === "localDir"` 的本地开发扩展）登记本机目录路径，并提供「一键重载」按钮直接调用同源 `codexhost/extensions/update`（携带 `expectedDigest` 与 `{ type: "localDir", localDir }`）原地热更新。

#### Scenario: Hot-reloading a localDir extension in one click
- **WHEN** 用户为某扩展填写或保存了本地目录路径并点击「一键重载」
- **THEN** 页面 SHALL 调用 `codexhost/extensions/update` 完成原地更新并反馈最新版本号或明确的错误提示，无需重新打开官方导入对话框
