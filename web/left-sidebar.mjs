/**
 * 左侧全局导航增强模块：
 * 1. 自动识别插件注入的左侧入口（`data-sidebar-entry^="cx-ext-panel:"`），通过 `api.dom.mark` + CSS
 *    按用户配置渲染末尾插件图标或轻标签，绝不改动其他插件原有图标或 DOM 树；
 * 2. 支持通过 `api.dom.mark` + CSS `order` 对任意官方或插件入口进行零侵入 `↑ / ↓` 自定义排序；
 * 3. 支持将任意官方或插件入口设为「直显 / 折叠进更多 / 隐藏」；
 * 4. 在全局导航 `<nav>` 末尾挂载 CodexHost 原生风格的「更多」按钮，提供侧边浮层菜单
 *    （亦支持内联展开）、一键悬浮挂件专注静默快捷开关，以及实时生效的可视化侧栏自定义面板。
 */

import {
  BADGE_STYLE,
  MAX_ORDER_SLOTS,
  MORE_MODE,
  VISIBILITY,
  classifySidebarEntry,
  getEntryVisibility,
  normalizeSettings,
  readOfficialHiddenEntries,
  reorderIdList,
  sortAndFilterDockPlugins,
  sortItemsByOrder,
  withEntryVisibility,
  writeDiscoveredEntries,
} from "../shared/schema.mjs";
import { createTranslator, detectLocale } from "../shared/i18n.mjs";
import {
  createArrowLeftIcon,
  createCheckIcon,
  createChevronDownIcon,
  createChevronRightIcon,
  createEyeIcon,
  createEyeOffIcon,
  createMoreEntryIcon,
  createPuzzleIcon,
  createSlidersIcon,
  createSplitDockIcon,
} from "../shared/icons.mjs";

const HOVER_OPEN_DELAY_MS = 140;
const HOVER_CLOSE_DELAY_MS = 180;

/** 探测左侧栏当前是否处于 56px 窄图标轨折叠态。 */
function isSidebarCollapsedRail(sidebarEl, navEl) {
  if (!sidebarEl) return false;
  const rect = sidebarEl.getBoundingClientRect();
  if (rect.width > 0 && rect.width <= 84) return true;
  if (navEl) {
    const sampleBtn = navEl.querySelector("button[data-sidebar-entry]");
    if (sampleBtn && sampleBtn.querySelectorAll(":scope > span").length < 2) {
      return true;
    }
  }
  return false;
}

/** 安全克隆原侧栏按钮的图标节点（保留如「技能鸭」的 mask 样式属性，剔除重复 id）。 */
function cloneEntryGlyph(buttonEl, doc) {
  const glyphSpan = buttonEl?.querySelector?.(":scope > span");
  if (!glyphSpan) {
    return createPuzzleIcon(doc, 16);
  }
  const clone = glyphSpan.cloneNode(true);
  clone.removeAttribute?.("id");
  if (clone.querySelectorAll) {
    for (const node of clone.querySelectorAll("[id]")) {
      node.removeAttribute("id");
    }
  }
  return clone;
}

/** 创建左侧栏可视化控制器。 */
export function createLeftSidebarController({
  api,
  doc,
  getSettings,
  updateSettings,
  getRightDockPlugins,
  openRightDockPlugin,
  getActiveWidgetIds,
}) {
  let navMount = null;
  let mountedNavEl = null;
  let popoverMount = null;
  let popoverOpen = false;
  let popoverView = "menu"; // "menu" | "customize"
  let inlineExpanded = false;
  let hoverOpenTimer = null;
  let hoverCloseTimer = null;
  let syncScheduled = false;
  let lastDiscoveredSignature = "";
  let currentEntries = []; // 已按 leftNavOrder 排好序的条目数组

  const markedButtons = new Set();
  const markedSidebars = new Set();
  const appliedOrderMarks = new WeakMap();

  const clearHoverTimers = () => {
    if (hoverOpenTimer !== null) {
      clearTimeout(hoverOpenTimer);
      hoverOpenTimer = null;
    }
    if (hoverCloseTimer !== null) {
      clearTimeout(hoverCloseTimer);
      hoverCloseTimer = null;
    }
  };

  const getLocale = () => detectLocale(doc);
  const t = (key, vars) => createTranslator(getLocale())(key, vars);

  const safeUnmark = (el, name) => {
    if (!el || api.signal.aborted) return;
    try {
      api.dom.unmark(el, name);
    } catch {
      // 忽略卸载竞态。
    }
  };

  const safeMark = (el, name) => {
    if (!el || api.signal.aborted) return;
    try {
      api.dom.mark(el, name);
    } catch {
      // 忽略冲突。
    }
  };

  /** 为单个按钮切换 CSS `order` 槽位标记（O(1) 替换，不残留旧序号）。 */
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

  /** 关闭并清理浮层容器。 */
  const closePopover = () => {
    clearHoverTimers();
    popoverOpen = false;
    popoverView = "menu";
    if (popoverMount) {
      popoverMount.dispose();
      popoverMount = null;
    }
    updateMoreButtonAria();
  };

  /** 刷新「更多」按钮的展开状态属性。 */
  const updateMoreButtonAria = () => {
    const moreBtn = navMount?.container?.querySelector(".bp-more-btn");
    if (!moreBtn) return;
    const settings = normalizeSettings(getSettings());
    const expanded = settings.moreMenuMode === MORE_MODE.INLINE ? inlineExpanded : popoverOpen;
    moreBtn.setAttribute("aria-expanded", String(expanded));
    moreBtn.classList.toggle("is-open", expanded);
  };

  /** 根据「更多」按钮几何位置计算浮层定位（防止超出视口边界）。 */
  const positionPopover = (popoverEl) => {
    const trigger = navMount?.container?.querySelector(".bp-more-btn");
    if (!trigger || !popoverEl) return;
    const rect = trigger.getBoundingClientRect();
    const win = doc.defaultView;
    const vw = win?.innerWidth || 1280;
    const vh = win?.innerHeight || 800;

    popoverEl.style.left = `${Math.round(rect.right + 8)}px`;
    popoverEl.style.top = `${Math.round(rect.top)}px`;

    const popRect = popoverEl.getBoundingClientRect();
    let left = rect.right + 8;
    if (left + popRect.width > vw - 12) {
      left = Math.max(12, vw - popRect.width - 12);
    }
    let top = rect.top - 6;
    if (top + popRect.height > vh - 12) {
      top = Math.max(12, vh - popRect.height - 12);
    }
    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.top = `${Math.round(top)}px`;
  };

  /** 在「更多」菜单或内联列表中创建单条镜像按钮。 */
  const createMirroredEntryRow = (entry, settings, { onActivated, compact = false }) => {
    const row = doc.createElement("button");
    row.type = "button";
    row.className = compact ? "bp-inline-item" : "bp-popover-item";
    if (entry.active) row.classList.add("is-active");
    row.dataset.bpMirroredEntry = entry.id;
    row.setAttribute("aria-current", entry.active ? "page" : "false");

    const iconWrap = doc.createElement("span");
    iconWrap.className = "bp-item-glyph";
    iconWrap.append(cloneEntryGlyph(entry.button, doc));

    const label = doc.createElement("span");
    label.className = "bp-item-label";
    label.textContent = entry.label;

    row.append(iconWrap, label);

    if (entry.isPlugin && settings.showPluginBadge) {
      if (settings.pluginBadgeStyle === BADGE_STYLE.PILL) {
        const pill = doc.createElement("span");
        pill.className = "bp-item-plugin-pill";
        pill.textContent = t("left.pluginBadgeLabel");
        row.append(pill);
      } else {
        const badge = doc.createElement("span");
        badge.className = "bp-item-plugin-icon";
        badge.title = t("left.pluginBadgeTitle", { name: entry.extensionId || entry.label });
        badge.append(createPuzzleIcon(doc, 13));
        row.append(badge);
      }
    }

    if (entry.active) {
      const check = doc.createElement("span");
      check.className = "bp-item-active-dot";
      check.append(createCheckIcon(doc, 13));
      row.append(check);
    }

    row.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (entry.button && entry.button.isConnected) {
        entry.button.click();
      }
      onActivated?.();
    });

    return row;
  };

  /** 渲染浮层「菜单视图」。 */
  const buildPopoverMenuView = (panel, settings) => {
    const folded = currentEntries.filter(
      (item) => getEntryVisibility(settings, item.id) === VISIBILITY.MORE,
    );

    const head = doc.createElement("div");
    head.className = "bp-popover-head";

    const title = doc.createElement("span");
    title.className = "bp-popover-title";
    title.textContent = t("left.popoverTitle");

    const quickEditBtn = doc.createElement("button");
    quickEditBtn.type = "button";
    quickEditBtn.className = "bp-popover-icon-btn";
    quickEditBtn.title = t("left.customize");
    quickEditBtn.setAttribute("aria-label", t("left.customize"));
    quickEditBtn.append(createSlidersIcon(doc, 14));
    quickEditBtn.addEventListener("click", () => {
      popoverView = "customize";
      renderPopoverContent();
    });

    head.append(title, quickEditBtn);
    panel.append(head);

    const body = doc.createElement("div");
    body.className = "bp-popover-body";

    if (folded.length === 0) {
      const empty = doc.createElement("p");
      empty.className = "bp-popover-empty";
      empty.textContent = t("left.popoverEmpty");
      body.append(empty);
    } else {
      const officialFolded = folded.filter((e) => !e.isPlugin);
      const pluginFolded = folded.filter((e) => e.isPlugin);
      const shouldGroup =
        settings.moreMenuGroupBySource && officialFolded.length > 0 && pluginFolded.length > 0;

      const appendGroup = (groupTitle, list) => {
        if (list.length === 0) return;
        if (groupTitle) {
          const heading = doc.createElement("div");
          heading.className = "bp-popover-section-label";
          heading.textContent = groupTitle;
          body.append(heading);
        }
        for (const entry of list) {
          body.append(
            createMirroredEntryRow(entry, settings, {
              onActivated: closePopover,
            }),
          );
        }
      };

      if (shouldGroup) {
        appendGroup(t("left.groupOfficial"), officialFolded);
        appendGroup(t("left.groupPlugins"), pluginFolded);
      } else {
        appendGroup(null, folded);
      }
    }

    // 可选：会话旁右侧插件坞快捷入口
    if (settings.moreMenuShowRightDockQuickLaunch && settings.enableRightSidebarDock) {
      const dockPlugins = sortAndFilterDockPlugins(getRightDockPlugins?.() || [], settings, {
        includeHidden: false,
      });
      if (dockPlugins.length > 0) {
        const divider = doc.createElement("div");
        divider.className = "bp-popover-divider";
        body.append(divider);

        const dockLabel = doc.createElement("div");
        dockLabel.className = "bp-popover-section-label";
        dockLabel.textContent = t("left.groupQuickDock");
        body.append(dockLabel);

        const dockList = doc.createElement("div");
        dockList.className = "bp-popover-dock-list";
        for (const plugin of dockPlugins) {
          const itemBtn = doc.createElement("button");
          itemBtn.type = "button";
          itemBtn.className = "bp-popover-item bp-popover-dock-item";
          itemBtn.dataset.bpQuickDock = plugin.id;

          const iconWrap = doc.createElement("span");
          iconWrap.className = "bp-item-glyph";
          if (plugin.iconUrl) {
            const img = doc.createElement("img");
            img.src = plugin.iconUrl;
            img.alt = "";
            img.width = 15;
            img.height = 15;
            img.className = "bp-dock-mini-img";
            iconWrap.append(img);
          } else {
            iconWrap.append(createPuzzleIcon(doc, 15));
          }

          const label = doc.createElement("span");
          label.className = "bp-item-label";
          label.textContent = plugin.title;

          const splitIcon = doc.createElement("span");
          splitIcon.className = "bp-item-trailing-icon";
          splitIcon.append(createSplitDockIcon(doc, 13));

          itemBtn.append(iconWrap, label, splitIcon);
          itemBtn.addEventListener("click", () => {
            openRightDockPlugin?.(plugin.id);
            closePopover();
          });
          dockList.append(itemBtn);
        }
        body.append(dockList);
      }
    }

    panel.append(body);

    // 底部工具区：存在悬浮挂件或已开启静默时展示一键专注静默开关 + 自定义侧栏入口
    const footer = doc.createElement("div");
    footer.className = "bp-popover-footer";

    const activeWidgets = getActiveWidgetIds?.() || [];
    if (activeWidgets.length > 0 || settings.muteAllWidgets) {
      const muteBtn = doc.createElement("button");
      muteBtn.type = "button";
      muteBtn.className = settings.muteAllWidgets
        ? "bp-popover-footer-btn is-muted-on"
        : "bp-popover-footer-btn";
      muteBtn.dataset.bpAction = "toggle-widget-mute";
      muteBtn.append(
        settings.muteAllWidgets ? createEyeOffIcon(doc, 14) : createEyeIcon(doc, 14),
      );

      const muteLabel = doc.createElement("span");
      muteLabel.className = "bp-item-label";
      muteLabel.textContent = t("left.widgetMuteQuick");

      const statusBadge = doc.createElement("span");
      statusBadge.className = settings.muteAllWidgets
        ? "bp-mute-pill is-on"
        : "bp-mute-pill";
      statusBadge.textContent = settings.muteAllWidgets
        ? t("left.widgetMuteOn")
        : t("left.widgetMuteOff");

      muteBtn.append(muteLabel, statusBadge);
      muteBtn.addEventListener("click", () => {
        const cur = normalizeSettings(getSettings());
        void updateSettings({ ...cur, muteAllWidgets: !cur.muteAllWidgets });
      });
      footer.append(muteBtn);
    }

    const customizeBtn = doc.createElement("button");
    customizeBtn.type = "button";
    customizeBtn.className = "bp-popover-footer-btn";
    customizeBtn.dataset.bpAction = "open-customizer";
    customizeBtn.append(createSlidersIcon(doc, 14));
    const customizeText = doc.createElement("span");
    customizeText.textContent = t("left.customize");
    customizeBtn.append(customizeText);
    customizeBtn.addEventListener("click", () => {
      popoverView = "customize";
      renderPopoverContent();
    });

    footer.append(customizeBtn);
    panel.append(footer);
  };

  /** 渲染浮层「侧栏可视化自定义视图」（支持实时排序与三态可见性）。 */
  const buildPopoverCustomizeView = (panel, settings) => {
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
      if (settings.moreMenuMode === MORE_MODE.INLINE) {
        closePopover();
      } else {
        popoverView = "menu";
        renderPopoverContent();
      }
    });

    const title = doc.createElement("span");
    title.className = "bp-popover-title";
    title.textContent = t("customizer.title");

    leftGroup.append(backBtn, title);

    const resetBtn = doc.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "bp-link-btn";
    resetBtn.textContent = t("customizer.reset");
    resetBtn.addEventListener("click", () => {
      const cur = normalizeSettings(getSettings());
      void updateSettings({ ...cur, entryVisibility: {}, leftNavOrder: [] });
    });

    head.append(leftGroup, resetBtn);
    panel.append(head);

    // 快捷全局开关行
    const controls = doc.createElement("div");
    controls.className = "bp-customizer-controls";

    const badgeRow = doc.createElement("div");
    badgeRow.className = "bp-customizer-option";

    const badgeCheckLabel = doc.createElement("label");
    badgeCheckLabel.className = "bp-checkbox-label";
    const badgeCheckbox = doc.createElement("input");
    badgeCheckbox.type = "checkbox";
    badgeCheckbox.checked = settings.showPluginBadge;
    badgeCheckbox.addEventListener("change", () => {
      const cur = normalizeSettings(getSettings());
      void updateSettings({ ...cur, showPluginBadge: badgeCheckbox.checked });
    });
    const badgeText = doc.createElement("span");
    badgeText.textContent = t("customizer.badgeToggle");
    badgeCheckLabel.append(badgeCheckbox, badgeText);

    const badgeSeg = doc.createElement("div");
    badgeSeg.className = "bp-mini-seg";
    for (const [val, labelKey] of [
      [BADGE_STYLE.ICON, "customizer.badgeStyleIcon"],
      [BADGE_STYLE.PILL, "customizer.badgeStylePill"],
    ]) {
      const b = doc.createElement("button");
      b.type = "button";
      b.className =
        settings.pluginBadgeStyle === val ? "bp-mini-seg-btn is-active" : "bp-mini-seg-btn";
      b.disabled = !settings.showPluginBadge;
      b.textContent = t(labelKey);
      b.addEventListener("click", () => {
        const cur = normalizeSettings(getSettings());
        void updateSettings({ ...cur, pluginBadgeStyle: val });
      });
      badgeSeg.append(b);
    }
    badgeRow.append(badgeCheckLabel, badgeSeg);

    const modeRow = doc.createElement("div");
    modeRow.className = "bp-customizer-option";

    const modeLabel = doc.createElement("span");
    modeLabel.className = "bp-option-label";
    modeLabel.textContent = t("customizer.modeToggle");

    const modeSeg = doc.createElement("div");
    modeSeg.className = "bp-mini-seg";
    for (const [val, labelKey] of [
      [MORE_MODE.POPOVER, "customizer.modePopover"],
      [MORE_MODE.INLINE, "customizer.modeInline"],
    ]) {
      const b = doc.createElement("button");
      b.type = "button";
      b.className = settings.moreMenuMode === val ? "bp-mini-seg-btn is-active" : "bp-mini-seg-btn";
      b.textContent = t(labelKey);
      b.addEventListener("click", () => {
        const cur = normalizeSettings(getSettings());
        void updateSettings({ ...cur, moreMenuMode: val });
      });
      modeSeg.append(b);
    }
    modeRow.append(modeLabel, modeSeg);

    controls.append(badgeRow, modeRow);
    panel.append(controls);

    // 逐条目可视化列表（含 ↑ / ↓ 排序 + 直显/更多/隐藏 三态）
    const list = doc.createElement("div");
    list.className = "bp-customizer-list";

    if (currentEntries.length === 0) {
      const empty = doc.createElement("p");
      empty.className = "bp-popover-empty";
      empty.textContent = t("customizer.noEntries");
      list.append(empty);
    } else {
      const orderedIds = currentEntries.map((e) => e.id);
      currentEntries.forEach((entry, index) => {
        const currentMode = getEntryVisibility(settings, entry.id);
        const row = doc.createElement("div");
        row.className = "bp-customizer-row";
        row.dataset.bpConfigRow = entry.id;

        const info = doc.createElement("div");
        info.className = "bp-customizer-info";

        const orderBtns = doc.createElement("div");
        orderBtns.className = "bp-inline-order-btns";

        const move = (delta) => {
          const cur = normalizeSettings(getSettings());
          const nextOrder = reorderIdList(orderedIds, entry.id, delta);
          void updateSettings({ ...cur, leftNavOrder: nextOrder });
        };

        const upBtn = doc.createElement("button");
        upBtn.type = "button";
        upBtn.className = "bp-order-mini-btn";
        upBtn.disabled = index === 0;
        upBtn.textContent = "↑";
        upBtn.title = t("page.moveUp");
        upBtn.dataset.bpMove = "up";
        upBtn.addEventListener("click", () => move(-1));

        const downBtn = doc.createElement("button");
        downBtn.type = "button";
        downBtn.className = "bp-order-mini-btn";
        downBtn.disabled = index === currentEntries.length - 1;
        downBtn.textContent = "↓";
        downBtn.title = t("page.moveDown");
        downBtn.dataset.bpMove = "down";
        downBtn.addEventListener("click", () => move(1));

        orderBtns.append(upBtn, downBtn);

        const glyph = doc.createElement("span");
        glyph.className = "bp-item-glyph";
        glyph.append(cloneEntryGlyph(entry.button, doc));

        const name = doc.createElement("span");
        name.className = "bp-customizer-name";
        name.textContent = entry.label;
        name.title = entry.label;

        const sourceTag = doc.createElement("span");
        sourceTag.className = entry.isPlugin ? "bp-source-tag is-plugin" : "bp-source-tag";
        sourceTag.textContent = entry.isPlugin
          ? t("customizer.pluginBadge")
          : t("customizer.officialBadge");

        info.append(orderBtns, glyph, name, sourceTag);

        const seg = doc.createElement("div");
        seg.className = "bp-tri-seg";
        seg.setAttribute("role", "group");
        seg.setAttribute("aria-label", entry.label);

        for (const [modeVal, labelKey] of [
          [VISIBILITY.SHOW, "customizer.stateShow"],
          [VISIBILITY.MORE, "customizer.stateMore"],
          [VISIBILITY.HIDE, "customizer.stateHide"],
        ]) {
          const btn = doc.createElement("button");
          btn.type = "button";
          btn.className = currentMode === modeVal ? "bp-tri-seg-btn is-active" : "bp-tri-seg-btn";
          btn.dataset.bpSetState = modeVal;
          btn.textContent = t(labelKey);
          btn.addEventListener("click", () => {
            const cur = normalizeSettings(getSettings());
            const next = withEntryVisibility(cur, entry.id, modeVal);
            void updateSettings(next);
          });
          seg.append(btn);
        }

        row.append(info, seg);
        list.append(row);
      });
    }

    const officialHidden = readOfficialHiddenEntries();
    if (officialHidden.size > 0) {
      const note = doc.createElement("p");
      note.className = "bp-customizer-note";
      note.textContent = `${t("customizer.officialHiddenNote")} (${officialHidden.size})`;
      list.append(note);
    }

    panel.append(list);
  };

  /** 重绘当前浮层内容并校准定位。 */
  const renderPopoverContent = () => {
    if (!popoverOpen || !popoverMount) return;
    const settings = normalizeSettings(getSettings());
    const panel = doc.createElement("div");
    panel.className =
      popoverView === "customize" ? "bp-popover bp-popover-wide" : "bp-popover";
    panel.setAttribute("role", popoverView === "customize" ? "dialog" : "menu");
    panel.dataset.bpPopoverView = popoverView;

    panel.addEventListener("pointerenter", () => {
      if (hoverCloseTimer !== null) {
        clearTimeout(hoverCloseTimer);
        hoverCloseTimer = null;
      }
    });
    panel.addEventListener("pointerleave", () => {
      if (popoverView === "customize") return;
      const curSettings = normalizeSettings(getSettings());
      if (curSettings.moreMenuMode !== MORE_MODE.POPOVER) return;
      clearHoverTimers();
      hoverCloseTimer = setTimeout(() => {
        hoverCloseTimer = null;
        closePopover();
      }, HOVER_CLOSE_DELAY_MS);
    });

    if (popoverView === "customize") {
      buildPopoverCustomizeView(panel, settings);
    } else {
      buildPopoverMenuView(panel, settings);
    }

    popoverMount.container.replaceChildren(panel);
    positionPopover(panel);
    updateMoreButtonAria();
  };

  /** 打开浮层（菜单视图或可视化自定义视图）。 */
  const openPopover = (view = "menu") => {
    clearHoverTimers();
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
    renderPopoverContent();
  };

  /** 在 `<nav>` 末尾渲染「更多」按钮及可选内联折叠区。 */
  const renderMoreWidget = (navEl, sidebarEl, settings) => {
    if (!settings.enableMoreMenu) {
      if (navMount) {
        navMount.dispose();
        navMount = null;
        mountedNavEl = null;
      }
      closePopover();
      return;
    }

    if (!navMount || mountedNavEl !== navEl || !navMount.container.isConnected) {
      navMount?.dispose();
      navMount = api.dom.mount(navEl, "append");
      mountedNavEl = navEl;
      if (!navMount) return;
      navMount.container.className = "bp-more-host";
    }

    const collapsed = isSidebarCollapsedRail(sidebarEl, navEl);
    navMount.container.classList.toggle("is-rail", collapsed);

    const folded = currentEntries.filter(
      (item) => getEntryVisibility(settings, item.id) === VISIBILITY.MORE,
    );
    const hasActiveFolded = folded.some((item) => item.active);
    const isInline = settings.moreMenuMode === MORE_MODE.INLINE && !collapsed;

    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "bp-more-btn";
    if (hasActiveFolded) btn.classList.add("has-active-child");
    if (isInline ? inlineExpanded : popoverOpen) btn.classList.add("is-open");
    btn.setAttribute("aria-label", t("left.moreAria"));
    btn.setAttribute("aria-expanded", String(isInline ? inlineExpanded : popoverOpen));
    btn.title = collapsed ? t("left.more") : "";

    const glyph = doc.createElement("span");
    glyph.className = "bp-more-glyph";
    glyph.append(createMoreEntryIcon(doc, collapsed ? 18 : 16));
    btn.append(glyph);

    if (!collapsed) {
      const label = doc.createElement("span");
      label.className = "bp-more-label";
      label.textContent = t("left.more");
      btn.append(label);

      if (folded.length > 0) {
        const count = doc.createElement("span");
        count.className = "bp-more-count";
        count.textContent = t("left.moreCount", { count: folded.length });
        btn.append(count);
      }

      const chevron = doc.createElement("span");
      chevron.className = isInline ? "bp-more-chevron is-inline" : "bp-more-chevron";
      chevron.append(isInline ? createChevronDownIcon(doc, 13) : createChevronRightIcon(doc, 13));
      btn.append(chevron);
    }

    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (isInline) {
        inlineExpanded = !inlineExpanded;
        renderMoreWidget(navEl, sidebarEl, normalizeSettings(getSettings()));
      } else if (popoverOpen && popoverView === "menu") {
        closePopover();
      } else {
        openPopover("menu");
      }
    });

    if (!isInline) {
      btn.addEventListener("pointerenter", () => {
        clearHoverTimers();
        if (popoverOpen) return;
        hoverOpenTimer = setTimeout(() => {
          hoverOpenTimer = null;
          if (btn.isConnected && !popoverOpen) {
            openPopover("menu");
          }
        }, HOVER_OPEN_DELAY_MS);
      });
      btn.addEventListener("pointerleave", () => {
        if (popoverView === "customize") return;
        clearHoverTimers();
        if (!popoverOpen) return;
        hoverCloseTimer = setTimeout(() => {
          hoverCloseTimer = null;
          closePopover();
        }, HOVER_CLOSE_DELAY_MS);
      });
    }

    const fragment = doc.createDocumentFragment();
    fragment.append(btn);

    if (isInline && inlineExpanded) {
      const inlineBox = doc.createElement("div");
      inlineBox.className = "bp-inline-box";

      if (folded.length === 0) {
        const empty = doc.createElement("p");
        empty.className = "bp-inline-empty";
        empty.textContent = t("left.popoverEmpty");
        inlineBox.append(empty);
      } else {
        for (const entry of folded) {
          inlineBox.append(
            createMirroredEntryRow(entry, settings, {
              compact: true,
              onActivated: () => undefined,
            }),
          );
        }
      }

      const customizeRow = doc.createElement("button");
      customizeRow.type = "button";
      customizeRow.className = "bp-inline-customize";
      customizeRow.append(createSlidersIcon(doc, 13));
      const cLabel = doc.createElement("span");
      cLabel.textContent = t("left.customize");
      customizeRow.append(cLabel);
      customizeRow.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        openPopover("customize");
      });
      inlineBox.append(customizeRow);
      fragment.append(inlineBox);
    }

    navMount.container.replaceChildren(fragment);
  };

  /** 扫描左侧全局导航并同步标记、排序、隐藏状态与「更多」菜单。 */
  const syncSidebar = () => {
    syncScheduled = false;
    if (api.signal.aborted) return;

    const settings = normalizeSettings(getSettings());
    const sidebarEl = doc.querySelector('[data-cx-region="sidebar"]');
    const navEl = sidebarEl?.querySelector("nav[aria-label]") || null;

    if (sidebarEl) {
      const isZh = getLocale() === "zh-CN";
      markedSidebars.add(sidebarEl);
      safeMark(sidebarEl, isZh ? "lang-zh" : "lang-en");
      safeUnmark(sidebarEl, isZh ? "lang-en" : "lang-zh");
    }

    if (!sidebarEl || !navEl) {
      if (navMount) {
        navMount.dispose();
        navMount = null;
        mountedNavEl = null;
      }
      closePopover();
      return;
    }

    const buttons = [...navEl.querySelectorAll("button[data-sidebar-entry]")];
    const discovered = [];
    const seenButtons = new Set();

    for (const btn of buttons) {
      const entryId = btn.getAttribute("data-sidebar-entry")?.trim();
      if (!entryId) continue;
      seenButtons.add(btn);
      markedButtons.add(btn);

      const meta = classifySidebarEntry(entryId);
      const label =
        btn.getAttribute("aria-label")?.trim() ||
        btn.querySelector(":scope > span:nth-of-type(2)")?.textContent?.trim() ||
        btn.textContent?.trim() ||
        entryId;
      const active = btn.getAttribute("aria-current") === "page";

      discovered.push({
        id: entryId,
        label,
        isPlugin: meta.isPlugin,
        extensionId: meta.extensionId,
        button: btn,
        active,
      });

      // 1) 插件来源标识
      if (meta.isPlugin && settings.showPluginBadge) {
        safeMark(btn, "is-plugin");
        if (settings.pluginBadgeStyle === BADGE_STYLE.PILL) {
          safeMark(btn, "badge-pill");
          safeUnmark(btn, "badge-icon");
        } else {
          safeMark(btn, "badge-icon");
          safeUnmark(btn, "badge-pill");
        }
      } else {
        safeUnmark(btn, "is-plugin");
        safeUnmark(btn, "badge-icon");
        safeUnmark(btn, "badge-pill");
      }

      // 2) 三态可见性
      const vis = getEntryVisibility(settings, entryId);
      if (vis === VISIBILITY.HIDE) {
        safeMark(btn, "hidden");
        safeUnmark(btn, "folded");
      } else if (vis === VISIBILITY.MORE && settings.enableMoreMenu) {
        safeMark(btn, "folded");
        safeUnmark(btn, "hidden");
      } else {
        safeUnmark(btn, "folded");
        safeUnmark(btn, "hidden");
      }
    }

    for (const oldBtn of [...markedButtons]) {
      if (!seenButtons.has(oldBtn) || !oldBtn.isConnected) {
        markedButtons.delete(oldBtn);
      }
    }

    // 3) 非侵入 CSS `order` 自定义排序（不搬动 React 节点）
    const ordered = sortItemsByOrder(discovered, settings.leftNavOrder, (item) => item.id);
    const hasCustomOrder = settings.leftNavOrder.length > 0;
    ordered.forEach((entry, idx) => {
      if (hasCustomOrder) {
        const markName = idx < MAX_ORDER_SLOTS ? `nav-ord-${idx}` : "nav-ord-rest";
        setOrderMark(entry.button, markName);
      } else {
        setOrderMark(entry.button, null);
      }
    });

    currentEntries = ordered;

    const sig = discovered.map((e) => `${e.id}:${e.label}:${e.isPlugin ? 1 : 0}`).join("|");
    if (sig !== lastDiscoveredSignature) {
      lastDiscoveredSignature = sig;
      writeDiscoveredEntries(discovered);
    }

    renderMoreWidget(navEl, sidebarEl, settings);
    if (popoverOpen) {
      renderPopoverContent();
    }
  };

  const scheduleSync = () => {
    if (syncScheduled || api.signal.aborted) return;
    syncScheduled = true;
    const raf = doc.defaultView?.requestAnimationFrame;
    if (typeof raf === "function") {
      raf(() => syncSidebar());
    } else {
      setTimeout(() => syncSidebar(), 0);
    }
  };

  const observer = new MutationObserver((records) => {
    const relevant = records.some((rec) => {
      const target = rec.target;
      if (target instanceof Element) {
        if (target.closest(".bp-more-host, .bp-popover-portal, .bp-tabbar-more-host")) {
          return false;
        }
      }
      return true;
    });
    if (relevant) scheduleSync();
  });

  const attachObserver = () => {
    const appRoot = doc.querySelector('[data-cx-region="app"]') || doc.body;
    if (!appRoot) return;
    observer.observe(appRoot, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-current", "data-sidebar-entry", "style", "class", "lang"],
    });
  };

  const onGlobalPointerDown = (event) => {
    if (!popoverOpen) return;
    const target = event.target;
    if (
      target instanceof Element &&
      (target.closest(".bp-popover-portal") || target.closest(".bp-more-host"))
    ) {
      return;
    }
    closePopover();
  };

  const onGlobalKeyDown = (event) => {
    if (event.key === "Escape" && popoverOpen) {
      closePopover();
    }
  };

  const onWindowResize = () => {
    if (popoverOpen && popoverMount) {
      const panel = popoverMount.container.querySelector(".bp-popover");
      if (panel) positionPopover(panel);
    }
    scheduleSync();
  };

  doc.addEventListener("pointerdown", onGlobalPointerDown, { capture: true, signal: api.signal });
  doc.addEventListener("keydown", onGlobalKeyDown, { signal: api.signal });
  doc.defaultView?.addEventListener("resize", onWindowResize, { signal: api.signal });

  attachObserver();
  syncSidebar();

  return {
    syncSettings: scheduleSync,
    refreshPopover() {
      if (popoverOpen) renderPopoverContent();
    },
    dispose() {
      clearHoverTimers();
      observer.disconnect();
      closePopover();
      if (navMount) {
        navMount.dispose();
        navMount = null;
        mountedNavEl = null;
      }
      for (const btn of [...markedButtons]) {
        setOrderMark(btn, null);
        safeUnmark(btn, "is-plugin");
        safeUnmark(btn, "badge-icon");
        safeUnmark(btn, "badge-pill");
        safeUnmark(btn, "folded");
        safeUnmark(btn, "hidden");
      }
      markedButtons.clear();
      for (const sb of [...markedSidebars]) {
        safeUnmark(sb, "lang-zh");
        safeUnmark(sb, "lang-en");
      }
      markedSidebars.clear();
    },
  };
}
