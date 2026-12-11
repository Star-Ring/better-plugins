/**
 * 「插件」工作区顶部切页栏可视化整理控制器。
 *
 * 识别 `[data-plugins-section] [role="tablist"]` 内所有独立页切页按钮（`-center` 与 `-page-<id>`）：
 * - 「插件中心（-center）」始终固定排在首位且不可被隐藏；
 * - 其余独立页切页支持通过 `api.dom.mark` + CSS `order` 零侵入排序与三态（直显 / 更多 / 隐藏）；
 * - 在切页栏末尾挂载原生行高（32px）「更多」按钮与浮层，支持快速切换收纳切页与原地可视化整理。
 */

import {
  MAX_ORDER_SLOTS,
  PLUGIN_CENTER_TAB_ID,
  VISIBILITY,
  getPluginTabVisibility,
  normalizeSettings,
  parsePluginTabButtonId,
  reorderIdList,
  sortItemsByOrder,
  withPluginTabVisibility,
} from "../shared/schema.mjs";
import { createTranslator, detectLocale } from "../shared/i18n.mjs";
import {
  createArrowLeftIcon,
  createCheckIcon,
  createChevronDownIcon,
  createMoreEntryIcon,
  createPuzzleIcon,
  createSlidersIcon,
} from "../shared/icons.mjs";

/** 安全克隆顶部切页图标节点，剔除重复 id。 */
function cloneTabIcon(buttonEl, doc) {
  const iconSpan = buttonEl?.querySelector?.(":scope > span");
  if (!iconSpan) return createPuzzleIcon(doc, 15);
  const clone = iconSpan.cloneNode(true);
  clone.removeAttribute?.("id");
  if (clone.querySelectorAll) {
    for (const node of clone.querySelectorAll("[id]")) {
      node.removeAttribute("id");
    }
  }
  return clone;
}

/** 创建「插件」工作区顶栏切页整理控制器。 */
export function createPluginsTabbarController({ api, doc, getSettings, updateSettings }) {
  let tabListMount = null;
  let mountedTabListEl = null;
  let popoverMount = null;
  let popoverOpen = false;
  let popoverView = "menu"; // "menu" | "organize"
  let syncScheduled = false;
  let currentTabs = []; // Array<{ id, label, button, selected, isCenter }>

  const markedButtons = new Set();
  const appliedOrderMarks = new WeakMap();

  const getLocale = () => detectLocale(doc);
  const t = (key, vars) => createTranslator(getLocale())(key, vars);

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

  const setOrderMark = (btn, markName) => {
    const prev = appliedOrderMarks.get(btn);
    if (prev === markName) return;
    if (prev) safeUnmark(btn, prev);
    if (markName) {
      safeMark(btn, markName);
      appliedOrderMarks.set(btn, markName);
    } else {
      appliedOrderMarks.delete(btn);
    }
  };

  const clearButtonMarks = (btn) => {
    setOrderMark(btn, null);
    safeUnmark(btn, "tab-center");
    safeUnmark(btn, "tab-folded");
    safeUnmark(btn, "tab-hidden");
  };

  const closePopover = () => {
    popoverOpen = false;
    popoverView = "menu";
    if (popoverMount) {
      popoverMount.dispose();
      popoverMount = null;
    }
    const trigger = tabListMount?.container?.querySelector(".bp-tabbar-more-btn");
    if (trigger) {
      trigger.setAttribute("aria-expanded", "false");
      trigger.classList.remove("is-open");
    }
  };

  const positionPopover = (panelEl) => {
    const trigger = tabListMount?.container?.querySelector(".bp-tabbar-more-btn");
    if (!trigger || !panelEl) return;
    const rect = trigger.getBoundingClientRect();
    const win = doc.defaultView;
    const vw = win?.innerWidth || 1280;
    const vh = win?.innerHeight || 800;

    panelEl.style.left = `${Math.round(rect.left)}px`;
    panelEl.style.top = `${Math.round(rect.bottom + 6)}px`;

    const popRect = panelEl.getBoundingClientRect();
    let left = rect.right - popRect.width;
    if (left < 12) left = Math.min(rect.left, vw - popRect.width - 12);
    if (left + popRect.width > vw - 12) left = Math.max(12, vw - popRect.width - 12);
    let top = rect.bottom + 6;
    if (top + popRect.height > vh - 12) {
      top = Math.max(12, vh - popRect.height - 12);
    }
    panelEl.style.left = `${Math.round(left)}px`;
    panelEl.style.top = `${Math.round(top)}px`;
  };

  const renderPopoverContent = () => {
    if (!popoverOpen || !popoverMount) return;
    const settings = normalizeSettings(getSettings());
    const pluginTabs = sortItemsByOrder(
      currentTabs.filter((tab) => !tab.isCenter),
      settings.pluginTabOrder,
      (tab) => tab.id,
    );

    const panel = doc.createElement("div");
    panel.className =
      popoverView === "organize" ? "bp-popover bp-popover-wide" : "bp-popover";
    panel.setAttribute("role", popoverView === "organize" ? "dialog" : "menu");
    panel.dataset.bpTabbarPopover = popoverView;

    if (popoverView === "organize") {
      const head = doc.createElement("div");
      head.className = "bp-popover-head";

      const leftGroup = doc.createElement("div");
      leftGroup.className = "bp-popover-head-left";

      const backBtn = doc.createElement("button");
      backBtn.type = "button";
      backBtn.className = "bp-popover-icon-btn";
      backBtn.title = t("customizer.back");
      backBtn.setAttribute("aria-label", t("customizer.back"));
      backBtn.append(createArrowLeftIcon(doc, 14));
      backBtn.addEventListener("click", () => {
        popoverView = "menu";
        renderPopoverContent();
      });

      const title = doc.createElement("span");
      title.className = "bp-popover-title";
      title.textContent = t("tabbar.organizeTitle");
      leftGroup.append(backBtn, title);

      const resetBtn = doc.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "bp-link-btn";
      resetBtn.textContent = t("tabbar.reset");
      resetBtn.addEventListener("click", () => {
        const cur = normalizeSettings(getSettings());
        void updateSettings({ ...cur, pluginTabVisibility: {}, pluginTabOrder: [] });
      });

      head.append(leftGroup, resetBtn);
      panel.append(head);

      const list = doc.createElement("div");
      list.className = "bp-customizer-list";

      const orderedIds = pluginTabs.map((tab) => tab.id);
      pluginTabs.forEach((tab, index) => {
        const mode = getPluginTabVisibility(settings, tab.id);
        const row = doc.createElement("div");
        row.className = "bp-customizer-row";
        row.dataset.bpTabConfigRow = tab.id;

        const info = doc.createElement("div");
        info.className = "bp-customizer-info";

        const orderBtns = doc.createElement("div");
        orderBtns.className = "bp-inline-order-btns";

        const move = (delta) => {
          const cur = normalizeSettings(getSettings());
          const nextOrder = reorderIdList(orderedIds, tab.id, delta);
          void updateSettings({ ...cur, pluginTabOrder: nextOrder });
        };

        const upBtn = doc.createElement("button");
        upBtn.type = "button";
        upBtn.className = "bp-order-mini-btn";
        upBtn.disabled = index === 0;
        upBtn.textContent = "↑";
        upBtn.title = t("page.moveUp");
        upBtn.dataset.bpTabMove = "up";
        upBtn.addEventListener("click", () => move(-1));

        const downBtn = doc.createElement("button");
        downBtn.type = "button";
        downBtn.className = "bp-order-mini-btn";
        downBtn.disabled = index === pluginTabs.length - 1;
        downBtn.textContent = "↓";
        downBtn.title = t("page.moveDown");
        downBtn.dataset.bpTabMove = "down";
        downBtn.addEventListener("click", () => move(1));

        orderBtns.append(upBtn, downBtn);

        const glyph = doc.createElement("span");
        glyph.className = "bp-item-glyph";
        glyph.append(cloneTabIcon(tab.button, doc));

        const name = doc.createElement("span");
        name.className = "bp-customizer-name";
        name.textContent = tab.label;
        name.title = tab.label;

        info.append(orderBtns, glyph, name);

        const seg = doc.createElement("div");
        seg.className = "bp-tri-seg";
        for (const [val, labelKey] of [
          [VISIBILITY.SHOW, "customizer.stateShow"],
          [VISIBILITY.MORE, "customizer.stateMore"],
          [VISIBILITY.HIDE, "customizer.stateHide"],
        ]) {
          const btn = doc.createElement("button");
          btn.type = "button";
          btn.className = mode === val ? "bp-tri-seg-btn is-active" : "bp-tri-seg-btn";
          btn.dataset.bpTabState = val;
          btn.textContent = t(labelKey);
          btn.addEventListener("click", () => {
            const cur = normalizeSettings(getSettings());
            void updateSettings(withPluginTabVisibility(cur, tab.id, val));
          });
          seg.append(btn);
        }

        row.append(info, seg);
        list.append(row);
      });

      panel.append(list);
    } else {
      const folded = pluginTabs.filter(
        (tab) => getPluginTabVisibility(settings, tab.id) === VISIBILITY.MORE,
      );

      const head = doc.createElement("div");
      head.className = "bp-popover-head";

      const title = doc.createElement("span");
      title.className = "bp-popover-title";
      title.textContent = t("tabbar.more");

      const editBtn = doc.createElement("button");
      editBtn.type = "button";
      editBtn.className = "bp-popover-icon-btn";
      editBtn.title = t("tabbar.organize");
      editBtn.setAttribute("aria-label", t("tabbar.organize"));
      editBtn.append(createSlidersIcon(doc, 14));
      editBtn.addEventListener("click", () => {
        popoverView = "organize";
        renderPopoverContent();
      });

      head.append(title, editBtn);
      panel.append(head);

      const body = doc.createElement("div");
      body.className = "bp-popover-body";

      if (folded.length === 0) {
        const empty = doc.createElement("p");
        empty.className = "bp-popover-empty";
        empty.textContent = t("tabbar.emptyFolded");
        body.append(empty);
      } else {
        for (const tab of folded) {
          const row = doc.createElement("button");
          row.type = "button";
          row.className = tab.selected ? "bp-popover-item is-active" : "bp-popover-item";
          row.dataset.bpMirroredTab = tab.id;

          const icon = doc.createElement("span");
          icon.className = "bp-item-glyph";
          icon.append(cloneTabIcon(tab.button, doc));

          const label = doc.createElement("span");
          label.className = "bp-item-label";
          label.textContent = tab.label;

          row.append(icon, label);
          if (tab.selected) {
            const check = doc.createElement("span");
            check.className = "bp-item-active-dot";
            check.append(createCheckIcon(doc, 13));
            row.append(check);
          }

          row.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (tab.button?.isConnected) tab.button.click();
            closePopover();
          });
          body.append(row);
        }
      }

      panel.append(body);

      const footer = doc.createElement("div");
      footer.className = "bp-popover-footer";

      const orgBtn = doc.createElement("button");
      orgBtn.type = "button";
      orgBtn.className = "bp-popover-footer-btn";
      orgBtn.dataset.bpAction = "open-tabbar-organizer";
      orgBtn.append(createSlidersIcon(doc, 14));
      const orgTxt = doc.createElement("span");
      orgTxt.textContent = t("tabbar.organize");
      orgBtn.append(orgTxt);
      orgBtn.addEventListener("click", () => {
        popoverView = "organize";
        renderPopoverContent();
      });

      footer.append(orgBtn);
      panel.append(footer);
    }

    popoverMount.container.replaceChildren(panel);
    positionPopover(panel);
  };

  const openPopover = (view = "menu") => {
    popoverView = view;
    popoverOpen = true;
    if (!popoverMount || !popoverMount.container.isConnected) {
      popoverMount?.dispose();
      popoverMount = api.dom.mount("app", "append");
      if (!popoverMount) {
        popoverOpen = false;
        return;
      }
      popoverMount.container.className = "bp-popover-portal";
    }
    const trigger = tabListMount?.container?.querySelector(".bp-tabbar-more-btn");
    if (trigger) {
      trigger.setAttribute("aria-expanded", "true");
      trigger.classList.add("is-open");
    }
    renderPopoverContent();
  };

  const renderMoreControl = (tabListEl, settings, foldedTabs) => {
    if (!tabListMount || mountedTabListEl !== tabListEl || !tabListMount.container.isConnected) {
      tabListMount?.dispose();
      tabListMount = api.dom.mount(tabListEl, "append");
      mountedTabListEl = tabListEl;
      if (!tabListMount) return;
      tabListMount.container.className = "bp-tabbar-more-host";
    }

    const hasActiveFolded = foldedTabs.some((tab) => tab.selected);

    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "bp-tabbar-more-btn";
    if (hasActiveFolded) btn.classList.add("has-active-child");
    if (popoverOpen) btn.classList.add("is-open");
    btn.setAttribute("aria-label", t("tabbar.moreAria"));
    btn.setAttribute("aria-expanded", String(popoverOpen));
    btn.title = t("tabbar.moreAria");

    const icon = doc.createElement("span");
    icon.className = "bp-tabbar-more-icon";
    icon.append(createMoreEntryIcon(doc, 14));
    btn.append(icon);

    if (foldedTabs.length > 0) {
      const label = doc.createElement("span");
      label.textContent = t("tabbar.more");
      const count = doc.createElement("span");
      count.className = "bp-more-count";
      count.textContent = String(foldedTabs.length);
      btn.append(label, count);
    }

    const chev = doc.createElement("span");
    chev.className = "bp-tabbar-more-chev";
    chev.append(createChevronDownIcon(doc, 12));
    btn.append(chev);

    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (popoverOpen) closePopover();
      else openPopover(foldedTabs.length > 0 ? "menu" : "organize");
    });

    tabListMount.container.replaceChildren(btn);
  };

  const syncTabBar = () => {
    syncScheduled = false;
    if (api.signal.aborted) return;

    const settings = normalizeSettings(getSettings());
    const tabListEl = doc.querySelector('[data-plugins-section] [role="tablist"]');

    if (!tabListEl || !settings.enablePluginTabBarEnhance) {
      if (tabListMount) {
        tabListMount.dispose();
        tabListMount = null;
        mountedTabListEl = null;
      }
      closePopover();
      for (const btn of [...markedButtons]) {
        clearButtonMarks(btn);
      }
      markedButtons.clear();
      currentTabs = [];
      return;
    }

    const rawButtons = [...tabListEl.querySelectorAll(':scope > button[role="tab"]')];
    const parsedTabs = [];
    const seen = new Set();

    for (const btn of rawButtons) {
      const info = parsePluginTabButtonId(btn.id);
      if (!info) continue;
      seen.add(btn);
      markedButtons.add(btn);

      const label =
        btn.getAttribute("title")?.trim() || btn.textContent?.trim() || info.id;
      const selected = btn.getAttribute("aria-selected") === "true";
      parsedTabs.push({
        id: info.id,
        isCenter: info.isCenter,
        label,
        button: btn,
        selected,
      });
    }

    for (const oldBtn of [...markedButtons]) {
      if (!seen.has(oldBtn) || !oldBtn.isConnected) {
        markedButtons.delete(oldBtn);
      }
    }

    currentTabs = parsedTabs;

    // 锁定「插件中心」排在首位且直显
    const pluginTabs = parsedTabs.filter((tab) => !tab.isCenter);
    const orderedPluginTabs = sortItemsByOrder(
      pluginTabs,
      settings.pluginTabOrder,
      (tab) => tab.id,
    );
    const hasCustomOrder = settings.pluginTabOrder.length > 0;
    const foldedTabs = [];

    for (const tab of parsedTabs) {
      if (tab.isCenter) {
        safeMark(tab.button, "tab-center");
        setOrderMark(tab.button, null);
        safeUnmark(tab.button, "tab-folded");
        safeUnmark(tab.button, "tab-hidden");
      }
    }

    orderedPluginTabs.forEach((tab, idx) => {
      safeUnmark(tab.button, "tab-center");
      if (hasCustomOrder) {
        const slotMark = idx < MAX_ORDER_SLOTS ? `tab-ord-${idx}` : "tab-ord-rest";
        setOrderMark(tab.button, slotMark);
      } else {
        setOrderMark(tab.button, null);
      }

      const vis = getPluginTabVisibility(settings, tab.id);
      if (vis === VISIBILITY.HIDE) {
        safeMark(tab.button, "tab-hidden");
        safeUnmark(tab.button, "tab-folded");
      } else if (vis === VISIBILITY.MORE) {
        safeMark(tab.button, "tab-folded");
        safeUnmark(tab.button, "tab-hidden");
        foldedTabs.push(tab);
      } else {
        safeUnmark(tab.button, "tab-folded");
        safeUnmark(tab.button, "tab-hidden");
      }
    });

    if (pluginTabs.length > 0) {
      renderMoreControl(tabListEl, settings, foldedTabs);
    } else if (tabListMount) {
      tabListMount.dispose();
      tabListMount = null;
      mountedTabListEl = null;
      closePopover();
    }

    if (popoverOpen) {
      renderPopoverContent();
    }
  };

  const scheduleSync = () => {
    if (syncScheduled || api.signal.aborted) return;
    syncScheduled = true;
    const raf = doc.defaultView?.requestAnimationFrame;
    if (typeof raf === "function") {
      raf(() => syncTabBar());
    } else {
      setTimeout(() => syncTabBar(), 0);
    }
  };

  const observer = new MutationObserver((records) => {
    const relevant = records.some((rec) => {
      const target = rec.target;
      if (target instanceof Element) {
        if (target.closest(".bp-tabbar-more-host, .bp-popover-portal, .bp-more-host")) {
          return false;
        }
      }
      return true;
    });
    if (relevant) scheduleSync();
  });

  const appRoot = doc.querySelector('[data-cx-region="app"]') || doc.body;
  if (appRoot) {
    observer.observe(appRoot, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-selected", "data-plugins-section"],
    });
  }

  const onGlobalPointerDown = (event) => {
    if (!popoverOpen) return;
    const target = event.target;
    if (
      target instanceof Element &&
      (target.closest(".bp-popover-portal") || target.closest(".bp-tabbar-more-host"))
    ) {
      return;
    }
    closePopover();
  };

  const onGlobalKeyDown = (event) => {
    if (event.key === "Escape" && popoverOpen) closePopover();
  };

  const onWindowResize = () => {
    if (popoverOpen && popoverMount) {
      const panel = popoverMount.container.querySelector(".bp-popover");
      if (panel) positionPopover(panel);
    }
  };

  doc.addEventListener("pointerdown", onGlobalPointerDown, { capture: true, signal: api.signal });
  doc.addEventListener("keydown", onGlobalKeyDown, { signal: api.signal });
  doc.defaultView?.addEventListener("resize", onWindowResize, { signal: api.signal });

  syncTabBar();

  return {
    syncSettings: scheduleSync,
    dispose() {
      observer.disconnect();
      closePopover();
      if (tabListMount) {
        tabListMount.dispose();
        tabListMount = null;
        mountedTabListEl = null;
      }
      for (const btn of [...markedButtons]) {
        clearButtonMarks(btn);
      }
      markedButtons.clear();
      currentTabs = [];
    },
  };
}
