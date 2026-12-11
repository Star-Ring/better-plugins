/**
 * 悬浮挂件（widget）一键专注静默与逐项显隐控制器。
 *
 * 宿主 `widgets.ts` 统一将每个主窗口悬浮挂件挂载在 `document.body > div[data-cx-host-widget="<id>"]`。
 * 本模块仅使用 `api.dom.mark(el, "widget-muted")` + CSS 隐藏容器外观，绝不移除节点或销毁 Shadow DOM，
 * 确保番茄钟倒计时等后台/前端运行态完全不中断，禁用本扩展时 100% 恢复可见。
 */

import {
  isWidgetHidden,
  normalizeSettings,
  writeDiscoveredWidgets,
} from "../shared/schema.mjs";

/** 创建宿主悬浮挂件静默控制器。 */
export function createWidgetMuteController({ api, doc, getSettings, onWidgetsChange }) {
  const markedWidgets = new Set();
  let currentWidgetIds = [];
  let lastSig = "";
  let syncScheduled = false;

  const safeMark = (el, name) => {
    if (!el || api.signal.aborted) return;
    try {
      api.dom.mark(el, name);
    } catch {
      // 忽略卸载竞态。
    }
  };

  const safeUnmark = (el, name) => {
    if (!el || api.signal.aborted) return;
    try {
      api.dom.unmark(el, name);
    } catch {
      // 忽略卸载竞态。
    }
  };

  const syncWidgets = () => {
    syncScheduled = false;
    if (api.signal.aborted || !doc.body) return;

    const settings = normalizeSettings(getSettings());
    const nodes = [...doc.body.querySelectorAll(":scope > [data-cx-host-widget]")];
    const seen = new Set();
    const ids = [];

    for (const el of nodes) {
      const widgetId = el.getAttribute("data-cx-host-widget")?.trim();
      if (!widgetId) continue;
      seen.add(el);
      markedWidgets.add(el);
      ids.push(widgetId);

      if (isWidgetHidden(settings, widgetId)) {
        safeMark(el, "widget-muted");
      } else {
        safeUnmark(el, "widget-muted");
      }
    }

    for (const oldEl of [...markedWidgets]) {
      if (!seen.has(oldEl) || !oldEl.isConnected) {
        markedWidgets.delete(oldEl);
      }
    }

    currentWidgetIds = ids;
    const sig = ids.join("|");
    if (sig !== lastSig) {
      lastSig = sig;
      writeDiscoveredWidgets(ids.map((id) => ({ id, title: id })));
      onWidgetsChange?.(ids);
    }
  };

  const scheduleSync = () => {
    if (syncScheduled || api.signal.aborted) return;
    syncScheduled = true;
    const raf = doc.defaultView?.requestAnimationFrame;
    if (typeof raf === "function") {
      raf(() => syncWidgets());
    } else {
      setTimeout(() => syncWidgets(), 0);
    }
  };

  const observer = new MutationObserver((records) => {
    const relevant = records.some(
      (rec) =>
        rec.type === "childList" &&
        ([...rec.addedNodes, ...rec.removedNodes].some(
          (node) => node instanceof Element && node.hasAttribute("data-cx-host-widget"),
        )),
    );
    if (relevant) scheduleSync();
  });

  if (doc.body) {
    observer.observe(doc.body, { childList: true });
  }
  syncWidgets();

  return {
    syncSettings: scheduleSync,
    getWidgetIds: () => [...currentWidgetIds],
    dispose() {
      observer.disconnect();
      for (const el of [...markedWidgets]) {
        safeUnmark(el, "widget-muted");
      }
      markedWidgets.clear();
      currentWidgetIds = [];
    },
  };
}
