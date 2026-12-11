/**
 * CH Web / CodexHost Desktop Shell 宿主入口（manifest.web）。
 * 纯前端零后台：统一调度左侧导航可视化排序与折叠、右侧会话旁插件坞、
 * 悬浮挂件一键专注静默，以及「插件」工作区顶部切页栏整理。
 */

import { DEFAULT_SETTINGS, normalizeSettings } from "../shared/schema.mjs";
import { createLeftSidebarController } from "./left-sidebar.mjs";
import { createPluginsTabbarController } from "./plugins-tabbar.mjs";
import { createRightPluginDockController } from "./right-plugin-dock.mjs";
import { createWidgetMuteController } from "./widget-mute.mjs";

export async function activate(api) {
  const doc = globalThis.document;
  if (!doc) return;

  let currentSettings = normalizeSettings(DEFAULT_SETTINGS);
  try {
    const stored = await api.storage.get();
    if (api.signal.aborted) return;
    currentSettings = normalizeSettings(stored);
  } catch (error) {
    console.debug("[better-plugins] initial storage.get fallback to defaults", error);
  }

  let leftController = null;
  let rightController = null;
  let widgetMuteController = null;
  let tabbarController = null;

  const getSettings = () => currentSettings;

  const syncAll = () => {
    leftController?.syncSettings();
    rightController?.syncSettings();
    widgetMuteController?.syncSettings();
    tabbarController?.syncSettings();
  };

  let writeInFlight = false;
  let pendingSettings = null;

  const flushWrites = async () => {
    if (writeInFlight || api.signal.aborted) return;
    writeInFlight = true;
    try {
      while (pendingSettings !== null && !api.signal.aborted) {
        const target = pendingSettings;
        pendingSettings = null;
        const saved = await api.storage.set(target);
        if (!api.signal.aborted && pendingSettings === null && saved && typeof saved === "object") {
          currentSettings = normalizeSettings(saved);
          syncAll();
        }
      }
    } catch (error) {
      console.error("[better-plugins] failed to persist settings", error);
    } finally {
      writeInFlight = false;
      if (pendingSettings !== null && !api.signal.aborted) {
        void flushWrites();
      }
    }
  };

  const updateSettings = (next) => {
    const normalized = normalizeSettings(next);
    currentSettings = normalized;
    pendingSettings = normalized;
    syncAll();
    return flushWrites();
  };

  widgetMuteController = createWidgetMuteController({
    api,
    doc,
    getSettings,
    onWidgetsChange: () => {
      leftController?.refreshPopover();
    },
  });

  rightController = createRightPluginDockController({
    api,
    doc,
    getSettings,
    updateSettings,
    onPluginCatalogChange: () => {
      leftController?.refreshPopover();
    },
  });

  leftController = createLeftSidebarController({
    api,
    doc,
    getSettings,
    updateSettings,
    getRightDockPlugins: () => rightController?.getPlugins() || [],
    openRightDockPlugin: (pluginId) => rightController?.openPlugin(pluginId),
    getActiveWidgetIds: () => widgetMuteController?.getWidgetIds() || [],
  });

  tabbarController = createPluginsTabbarController({
    api,
    doc,
    getSettings,
    updateSettings,
  });

  const stopStorageWatch = api.storage.onChange((nextValues) => {
    if (api.signal.aborted) return;
    currentSettings = normalizeSettings(nextValues);
    syncAll();
  });

  const dispose = () => {
    stopStorageWatch();
    tabbarController?.dispose();
    leftController?.dispose();
    rightController?.dispose();
    widgetMuteController?.dispose();
    tabbarController = null;
    leftController = null;
    rightController = null;
    widgetMuteController = null;
  };

  api.track(dispose);
  return dispose;
}
