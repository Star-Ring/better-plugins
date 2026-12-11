/**
 * 共享配置模型、默认值、归一化函数、排序工具与宿主条目识别器。
 * 供 web 入口、page 管理页与单元测试共同复用，零外部依赖。
 */

export const EXTENSION_ID = "better-plugins";
export const RIGHT_TAB_ID = "plugin-dock";
export const PLUGIN_CENTER_TAB_ID = "__center__";

/** 预设 CSS 排序槽位上限（与 web/style.css 规则一一对应）。 */
export const MAX_ORDER_SLOTS = 32;

/** 本地缓存已探测到的左侧栏导航条目元数据（供独立 page 工作台展示真实条目）。 */
export const DISCOVERED_ENTRIES_STORAGE_KEY = "codexhost.betterPlugins.discoveredEntries.v1";

/** 本地缓存已探测到的宿主悬浮挂件元数据（供独立 page 展示真实挂件）。 */
export const DISCOVERED_WIDGETS_STORAGE_KEY = "codexhost.betterPlugins.discoveredWidgets.v1";

/** CodexHost 官方右键菜单隐藏列表存储键（仅只读检测，不擅自覆盖）。 */
export const OFFICIAL_HIDDEN_ENTRIES_KEY = "codexhost.sidebar.hiddenEntries";

/** 左侧栏与插件顶栏单条目三态可见性枚举。 */
export const VISIBILITY = Object.freeze({
  SHOW: "show",
  MORE: "more",
  HIDE: "hide",
});

/** 左侧栏插件标识样式。 */
export const BADGE_STYLE = Object.freeze({
  ICON: "icon",
  PILL: "pill",
});

/** 左侧栏「更多」展开模式。 */
export const MORE_MODE = Object.freeze({
  POPOVER: "popover",
  INLINE: "inline",
});

/** 已知官方左侧全局导航条目目录（用于在 Web 未访问前提供默认回退文案）。 */
export const KNOWN_OFFICIAL_ENTRIES = Object.freeze([
  { id: "codexhost-import", label: { en: "Import Sessions", "zh-CN": "导入会话" } },
  { id: "codexhost-remote-access", label: { en: "Remote Access", "zh-CN": "远程访问" } },
  { id: "codexhost-plugins", label: { en: "Plugins", "zh-CN": "插件" } },
  { id: "codexhost-roles", label: { en: "Roles", "zh-CN": "角色" } },
]);

/** 插件完整默认设置。 */
export const DEFAULT_SETTINGS = Object.freeze({
  enableRightSidebarDock: true,
  pinRightSidebarStrip: true,
  rightDockShowDynamicTitle: true,
  showPluginBadge: true,
  pluginBadgeStyle: BADGE_STYLE.ICON,
  enableMoreMenu: true,
  moreMenuMode: MORE_MODE.POPOVER,
  moreMenuGroupBySource: true,
  moreMenuShowRightDockQuickLaunch: true,
  entryVisibility: Object.freeze({}),
  leftNavOrder: Object.freeze([]),
  rightDockHiddenIds: Object.freeze([]),
  rightDockOrder: Object.freeze([]),
  rightDockLastPluginId: "",
  muteAllWidgets: false,
  hiddenWidgetIds: Object.freeze([]),
  enablePluginTabBarEnhance: true,
  pluginTabVisibility: Object.freeze({}),
  pluginTabOrder: Object.freeze([]),
  localDevPaths: Object.freeze({}),
});

const VALID_VISIBILITY = new Set(Object.values(VISIBILITY));
const VALID_BADGE_STYLES = new Set(Object.values(BADGE_STYLE));
const VALID_MORE_MODES = new Set(Object.values(MORE_MODE));

/** 校验布尔值，非法值回退默认值。 */
function asBool(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

/** 校验去重后的字符串数组。 */
function asStringArray(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/** 归一化逐条目可见性映射表，仅保留非默认（more / hide）项以保持 settings.json 精简。 */
export function normalizeVisibilityMap(raw, { forbiddenKeys = [] } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const blocked = new Set(forbiddenKeys);
  const result = {};
  for (const [key, value] of Object.entries(raw)) {
    const id = typeof key === "string" ? key.trim() : "";
    if (!id || id.length > 256 || blocked.has(id)) continue;
    if (typeof value === "string" && VALID_VISIBILITY.has(value) && value !== VISIBILITY.SHOW) {
      result[id] = value;
    }
  }
  return result;
}

/** 兼容导出：归一化左侧栏逐条目可见性映射表。 */
export function normalizeEntryVisibility(raw) {
  return normalizeVisibilityMap(raw);
}

/** 归一化本地开发目录路径映射表（extensionId -> localDir）。 */
export function normalizeLocalDevPaths(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result = {};
  for (const [key, value] of Object.entries(raw)) {
    const id = typeof key === "string" ? key.trim() : "";
    const dir = typeof value === "string" ? value.trim() : "";
    if (!id || id.length > 128 || !dir || dir.length > 1024) continue;
    result[id] = dir;
  }
  return result;
}

/** 将存储读取的原始 JSON 对象归一化为安全的设置对象。 */
export function normalizeSettings(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const pluginBadgeStyle = VALID_BADGE_STYLES.has(src.pluginBadgeStyle)
    ? src.pluginBadgeStyle
    : DEFAULT_SETTINGS.pluginBadgeStyle;
  const moreMenuMode = VALID_MORE_MODES.has(src.moreMenuMode)
    ? src.moreMenuMode
    : DEFAULT_SETTINGS.moreMenuMode;
  const rightDockLastPluginId =
    typeof src.rightDockLastPluginId === "string" ? src.rightDockLastPluginId.trim() : "";

  return {
    enableRightSidebarDock: asBool(
      src.enableRightSidebarDock,
      DEFAULT_SETTINGS.enableRightSidebarDock,
    ),
    pinRightSidebarStrip: asBool(src.pinRightSidebarStrip, DEFAULT_SETTINGS.pinRightSidebarStrip),
    rightDockShowDynamicTitle: asBool(
      src.rightDockShowDynamicTitle,
      DEFAULT_SETTINGS.rightDockShowDynamicTitle,
    ),
    showPluginBadge: asBool(src.showPluginBadge, DEFAULT_SETTINGS.showPluginBadge),
    pluginBadgeStyle,
    enableMoreMenu: asBool(src.enableMoreMenu, DEFAULT_SETTINGS.enableMoreMenu),
    moreMenuMode,
    moreMenuGroupBySource: asBool(src.moreMenuGroupBySource, DEFAULT_SETTINGS.moreMenuGroupBySource),
    moreMenuShowRightDockQuickLaunch: asBool(
      src.moreMenuShowRightDockQuickLaunch,
      DEFAULT_SETTINGS.moreMenuShowRightDockQuickLaunch,
    ),
    entryVisibility: normalizeVisibilityMap(src.entryVisibility),
    leftNavOrder: asStringArray(src.leftNavOrder),
    rightDockHiddenIds: asStringArray(src.rightDockHiddenIds),
    rightDockOrder: asStringArray(src.rightDockOrder),
    rightDockLastPluginId,
    muteAllWidgets: asBool(src.muteAllWidgets, DEFAULT_SETTINGS.muteAllWidgets),
    hiddenWidgetIds: asStringArray(src.hiddenWidgetIds),
    enablePluginTabBarEnhance: asBool(
      src.enablePluginTabBarEnhance,
      DEFAULT_SETTINGS.enablePluginTabBarEnhance,
    ),
    pluginTabVisibility: normalizeVisibilityMap(src.pluginTabVisibility, {
      forbiddenKeys: [PLUGIN_CENTER_TAB_ID],
    }),
    pluginTabOrder: asStringArray(src.pluginTabOrder).filter((id) => id !== PLUGIN_CENTER_TAB_ID),
    localDevPaths: normalizeLocalDevPaths(src.localDevPaths),
  };
}

/** 生成更新某个左侧栏条目可见性后的新设置对象。 */
export function withEntryVisibility(settings, entryId, mode) {
  const normalized = normalizeSettings(settings);
  const nextMap = { ...normalized.entryVisibility };
  if (mode === VISIBILITY.MORE || mode === VISIBILITY.HIDE) {
    nextMap[entryId] = mode;
  } else {
    delete nextMap[entryId];
  }
  return {
    ...normalized,
    entryVisibility: nextMap,
  };
}

/** 查询指定左侧栏条目的当前可见性模式，默认为 show。 */
export function getEntryVisibility(settings, entryId) {
  const mode = settings?.entryVisibility?.[entryId];
  return VALID_VISIBILITY.has(mode) ? mode : VISIBILITY.SHOW;
}

/** 生成更新某个「插件」顶栏切页可见性后的新设置对象（「插件中心」始终锁定直显）。 */
export function withPluginTabVisibility(settings, extensionId, mode) {
  const normalized = normalizeSettings(settings);
  if (!extensionId || extensionId === PLUGIN_CENTER_TAB_ID) return normalized;
  const nextMap = { ...normalized.pluginTabVisibility };
  if (mode === VISIBILITY.MORE || mode === VISIBILITY.HIDE) {
    nextMap[extensionId] = mode;
  } else {
    delete nextMap[extensionId];
  }
  return {
    ...normalized,
    pluginTabVisibility: nextMap,
  };
}

/** 查询指定「插件」顶栏切页的当前可见性模式，默认为 show。 */
export function getPluginTabVisibility(settings, extensionId) {
  if (!extensionId || extensionId === PLUGIN_CENTER_TAB_ID) return VISIBILITY.SHOW;
  const mode = settings?.pluginTabVisibility?.[extensionId];
  return VALID_VISIBILITY.has(mode) ? mode : VISIBILITY.SHOW;
}

/** 判断指定扩展的悬浮挂件（widget）当前是否应处于隐藏/静默状态。 */
export function isWidgetHidden(settings, extensionId) {
  if (settings?.muteAllWidgets) return true;
  if (!extensionId) return false;
  return Array.isArray(settings?.hiddenWidgetIds) && settings.hiddenWidgetIds.includes(extensionId);
}

/** 按目标 ID 将序列中对应元素上移或下移一位，返回新顺序数组。 */
export function reorderIdList(orderedIds, targetId, delta) {
  const list = [...orderedIds];
  const idx = list.indexOf(targetId);
  if (idx < 0) return list;
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= list.length) return list;
  [list[idx], list[nextIdx]] = [list[nextIdx], list[idx]];
  return list;
}

/** 按用户自定义顺序表稳定排序任意对象列表（未出现在顺序表中的项保持原相对顺序排在后面）。 */
export function sortItemsByOrder(items, orderList, getKey = (item) => item.id) {
  if (!Array.isArray(orderList) || orderList.length === 0) return [...items];
  const rankMap = new Map(orderList.map((id, idx) => [id, idx]));
  return items
    .map((item, originalIndex) => ({
      item,
      originalIndex,
      rank: rankMap.has(getKey(item)) ? rankMap.get(getKey(item)) : Number.MAX_SAFE_INTEGER,
    }))
    .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.originalIndex - b.originalIndex))
    .map((wrapped) => wrapped.item);
}

/**
 * 解析 `data-sidebar-entry` 的归属来源。
 * CodexHost 宿主将所有 Web 扩展注册的侧栏面板固定命名为：
 * `cx-ext-panel:<extensionId>:<placement>:<contributionId>`
 */
export function classifySidebarEntry(entryId) {
  const id = typeof entryId === "string" ? entryId.trim() : "";
  if (id.startsWith("cx-ext-panel:")) {
    const rest = id.slice("cx-ext-panel:".length);
    const parts = rest.split(":");
    return {
      id,
      isPlugin: true,
      extensionId: parts[0] || null,
      placement: parts[1] || null,
      contributionId: parts.slice(2).join(":") || null,
    };
  }
  return {
    id,
    isPlugin: false,
    extensionId: null,
    placement: null,
    contributionId: null,
  };
}

/**
 * 解析「插件」工作区顶部切页栏按钮的 `id` 属性。
 * 宿主 `PluginsSection.tsx` 固定生成 `<reactId>-center` 与 `<reactId>-page-<extensionId>`。
 */
export function parsePluginTabButtonId(buttonId) {
  const raw = typeof buttonId === "string" ? buttonId.trim() : "";
  if (!raw) return null;
  if (raw.endsWith("-center")) {
    return { id: PLUGIN_CENTER_TAB_ID, isCenter: true };
  }
  const match = /-page-([a-z][a-z0-9._-]*)$/u.exec(raw);
  if (match) {
    return { id: match[1], isCenter: false };
  }
  return null;
}

/** 按用户自定义顺序和隐藏列表过滤并排序右侧插件坞可浏览插件列表。 */
export function sortAndFilterDockPlugins(plugins, settings, { includeHidden = false } = {}) {
  const hiddenSet = new Set(settings?.rightDockHiddenIds ?? []);
  const orderList = settings?.rightDockOrder ?? [];
  const orderMap = new Map(orderList.map((id, idx) => [id, idx]));

  const filtered = includeHidden
    ? [...plugins]
    : plugins.filter((item) => !hiddenSet.has(item.id));

  filtered.sort((a, b) => {
    const rankA = orderMap.has(a.id) ? orderMap.get(a.id) : Number.MAX_SAFE_INTEGER;
    const rankB = orderMap.has(b.id) ? orderMap.get(b.id) : Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
    return (a.title || a.id).localeCompare(b.title || b.id, undefined, { numeric: true });
  });

  return filtered;
}

/** 从 localStorage 读取上次在 Web 端探测到的左侧栏条目缓存。 */
export function readDiscoveredEntries(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(DISCOVERED_ENTRIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === "string" && item.id.trim().length > 0)
      .map((item, index) => ({
        id: item.id.trim(),
        label:
          typeof item.label === "string" && item.label.trim() ? item.label.trim() : item.id.trim(),
        isPlugin: Boolean(item.isPlugin),
        extensionId: typeof item.extensionId === "string" ? item.extensionId : null,
        order: typeof item.order === "number" ? item.order : index,
      }));
  } catch {
    return [];
  }
}

/** 将当前左侧栏探测到的导航条目写入 localStorage 供管理页同步展示。 */
export function writeDiscoveredEntries(entries, storage = globalThis.localStorage) {
  try {
    if (!storage?.setItem) return;
    const payload = entries.map((item, index) => ({
      id: item.id,
      label: item.label,
      isPlugin: Boolean(item.isPlugin),
      extensionId: item.extensionId ?? null,
      order: index,
    }));
    storage.setItem(DISCOVERED_ENTRIES_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // 忽略受限环境下的存储异常。
  }
}

/** 从 localStorage 读取上次在 Web 端探测到的活跃悬浮挂件列表。 */
export function readDiscoveredWidgets(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(DISCOVERED_WIDGETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === "string" && item.id.trim().length > 0)
      .map((item) => ({
        id: item.id.trim(),
        title: typeof item.title === "string" && item.title.trim() ? item.title.trim() : item.id.trim(),
      }));
  } catch {
    return [];
  }
}

/** 将探测到的活跃悬浮挂件元数据写入 localStorage 供管理页兜底展示。 */
export function writeDiscoveredWidgets(widgets, storage = globalThis.localStorage) {
  try {
    if (!storage?.setItem) return;
    const payload = widgets.map((w) => ({ id: w.id, title: w.title || w.id }));
    storage.setItem(DISCOVERED_WIDGETS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // 忽略受限环境存储异常。
  }
}

/** 只读读取 CodexHost 官方右键菜单隐藏的侧栏条目集合。 */
export function readOfficialHiddenEntries(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(OFFICIAL_HIDDEN_ENTRIES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item) => typeof item === "string" && item.length > 0));
  } catch {
    return new Set();
  }
}
