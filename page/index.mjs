/**
 * 「更好的插件（better-plugins）」跨端独立管理页（manifest.page）：
 * 同一份 ESM 模块同时运行在 Desktop「设置 → 插件页面」与 Web「插件」顶部切页栏。
 * 严格依赖宿主 8 个标准 `--cx-page-*` 主题变量与 `api.storage`，提供：
 * 1. 左侧全局导航可视化折叠与自定义排序（含实时迷你预览）；
 * 2. 左侧插件标识与「更多」菜单行为；
 * 3. 悬浮挂件（widget）一键专注静默与逐项显隐；
 * 4. 「插件」工作区顶部切页栏可视化排序与收纳；
 * 5. 右侧会话旁插件坞开关与排序；
 * 6. 运行态体检、摘要复制与本地目录插件一键热重载（Web 端）。
 */

import {
  BADGE_STYLE,
  DEFAULT_SETTINGS,
  EXTENSION_ID,
  KNOWN_OFFICIAL_ENTRIES,
  MORE_MODE,
  PLUGIN_CENTER_TAB_ID,
  VISIBILITY,
  classifySidebarEntry,
  getEntryVisibility,
  getPluginTabVisibility,
  isWidgetHidden,
  normalizeSettings,
  readDiscoveredEntries,
  readDiscoveredWidgets,
  readOfficialHiddenEntries,
  reorderIdList,
  sortAndFilterDockPlugins,
  sortItemsByOrder,
  withEntryVisibility,
  withPluginTabVisibility,
} from "../shared/schema.mjs";
import { createTranslator, normalizeLocale, pickLocalized } from "../shared/i18n.mjs";
import {
  createChevronRightIcon,
  createCopyIcon,
  createMoreEntryIcon,
  createPuzzleIcon,
  createRefreshIcon,
} from "../shared/icons.mjs";
import {
  fetchExtensionsList,
  fetchExtensionsSnapshot,
  resolveExtensionAssetUrl,
  setExtensionEnabled,
  updateExtensionFromLocalDir,
} from "../shared/extensions-rpc.mjs";

/** 合并本地已探测条目、已知官方条目与历史已配置条目，并按 leftNavOrder 排序。 */
function buildSidebarCatalog(settings, locale) {
  const map = new Map();

  for (const item of readDiscoveredEntries()) {
    map.set(item.id, {
      id: item.id,
      label: item.label,
      isPlugin: Boolean(item.isPlugin),
      extensionId: item.extensionId ?? null,
    });
  }

  for (const item of KNOWN_OFFICIAL_ENTRIES) {
    if (!map.has(item.id)) {
      map.set(item.id, {
        id: item.id,
        label: pickLocalized(item.label, locale),
        isPlugin: false,
        extensionId: null,
      });
    }
  }

  for (const entryId of [
    ...Object.keys(settings.entryVisibility || {}),
    ...(settings.leftNavOrder || []),
  ]) {
    if (!map.has(entryId)) {
      const meta = classifySidebarEntry(entryId);
      map.set(entryId, {
        id: entryId,
        label: meta.extensionId || entryId,
        isPlugin: meta.isPlugin,
        extensionId: meta.extensionId,
      });
    }
  }

  return sortItemsByOrder([...map.values()], settings.leftNavOrder, (item) => item.id);
}

/** 构造用于剪贴板导出的结构化运行体检摘要文本。 */
function formatHealthReport(installedList, enabledSet, locale) {
  const isZh = locale === "zh-CN";
  const runningBackends = installedList.filter((x) => x.backendState === "running").length;
  const failedItems = installedList.filter(
    (x) => x.backendState === "failed" || x.state === "invalid",
  );
  const lines = [
    isZh
      ? `# CodexHost 扩展运行体检摘要（共 ${installedList.length} 个已安装，${enabledSet.size} 个已启用，${runningBackends} 个后台运行中，${failedItems.length} 个异常）`
      : `# CodexHost Extension Health Report (${installedList.length} installed, ${enabledSet.size} enabled, ${runningBackends} backends running, ${failedItems.length} failed)`,
    "",
  ];

  for (const item of installedList) {
    const m = item.manifest || {};
    const caps = ["page", "web", "widget", "desktop", "backend"].filter((k) => Boolean(m[k]));
    const status = enabledSet.has(item.id) ? "enabled" : "disabled";
    const backend = item.backendState || "none";
    const src = item.source?.type || "unknown";
    const title = pickLocalized(m.name, locale) || item.id;
    lines.push(
      `- ${title} (${item.id} v${m.version || "?"}) | ${status} | source:${src} | caps:[${caps.join(",")}] | backend:${backend}`,
    );
  }
  return lines.join("\n");
}

export async function mount(root, api) {
  const doc = root.ownerDocument;
  let currentLocale = normalizeLocale(api.locale);
  let currentScheme = api.colorScheme === "dark" ? "dark" : "light";
  let currentSettings = normalizeSettings(DEFAULT_SETTINGS);
  let searchQuery = "";
  let saveState = "idle"; // "idle" | "saving" | "saved"
  let saveTimer = null;
  let copySuccess = false;
  let copyTimer = null;

  // Web 端动态数据
  let allPagePlugins = []; // 含自身在内的所有已启用 page 插件（供顶栏切页整理）
  let dockPlugins = []; // 排除自身后的已启用 page 插件（供右侧栏插件坞）
  let widgetPlugins = []; // 已启用的 widget 插件
  let installedExtensions = []; // 全部已安装扩展（供运行体检与本地热重载）
  let enabledIdSet = new Set();
  let configRevision = 0;
  let reloadFeedback = {}; // Record<extId, { state: "loading" | "ok" | "error", text: string }>
  let pathDrafts = {}; // Record<extId, string>
  let expandedPathInputs = new Set(); // 允许为非 localDir 扩展手动展开路径输入框
  let disposed = false;

  const t = (key, vars) => createTranslator(currentLocale)(key, vars);

  try {
    const stored = await api.storage.get();
    if (api.signal.aborted) return;
    currentSettings = normalizeSettings(stored);
    pathDrafts = { ...currentSettings.localDevPaths };
  } catch {
    currentSettings = normalizeSettings(DEFAULT_SETTINGS);
  }

  const refreshHostCatalogs = async () => {
    if (api.hostTarget !== "web" || api.signal.aborted) return;
    try {
      const [snapshot, listRes] = await Promise.all([
        fetchExtensionsSnapshot(api.signal, doc).catch(() => null),
        fetchExtensionsList(api.signal, doc).catch(() => null),
      ]);
      if (api.signal.aborted) return;

      const snapExts = Array.isArray(snapshot?.extensions) ? snapshot.extensions : [];
      allPagePlugins = snapExts
        .filter((item) => item?.manifest?.page?.entry)
        .map((item) => ({
          id: item.id,
          title:
            pickLocalized(item.manifest.page.title, currentLocale) ||
            pickLocalized(item.manifest.name, currentLocale) ||
            item.id,
          description: pickLocalized(item.manifest.description, currentLocale) || "",
          iconUrl: item.manifest.icon ? resolveExtensionAssetUrl(item, item.manifest.icon, doc) : null,
        }));

      dockPlugins = allPagePlugins.filter((item) => item.id !== EXTENSION_ID);

      const widgetMap = new Map();
      for (const item of snapExts) {
        if (!item?.manifest?.widget) continue;
        widgetMap.set(item.id, {
          id: item.id,
          title: pickLocalized(item.manifest.name, currentLocale) || item.id,
          description: pickLocalized(item.manifest.description, currentLocale) || "",
          iconUrl: item.manifest.icon ? resolveExtensionAssetUrl(item, item.manifest.icon, doc) : null,
        });
      }
      for (const cached of readDiscoveredWidgets()) {
        if (!widgetMap.has(cached.id)) {
          widgetMap.set(cached.id, {
            id: cached.id,
            title: cached.title || cached.id,
            description: "",
            iconUrl: null,
          });
        }
      }
      widgetPlugins = [...widgetMap.values()];

      if (listRes) {
        installedExtensions = Array.isArray(listRes.extensions)
          ? listRes.extensions
          : Array.isArray(listRes.items)
            ? listRes.items
            : [];
        const enabledArr = Array.isArray(listRes.configuration?.enabled)
          ? listRes.configuration.enabled
          : [];
        enabledIdSet = new Set(enabledArr);
        if (typeof listRes.configuration?.revision === "number") {
          configRevision = listRes.configuration.revision;
        }
      }

      render();
    } catch {
      // 忽略临时 RPC 不可用场景。
    }
  };

  let writeInFlight = false;
  let pendingPersist = null;

  const flushPersist = async () => {
    if (writeInFlight || disposed || api.signal.aborted) return;
    writeInFlight = true;
    try {
      while (pendingPersist !== null && !disposed && !api.signal.aborted) {
        const target = pendingPersist;
        pendingPersist = null;
        const saved = await api.storage.set(target);
        if (disposed || api.signal.aborted) return;
        if (pendingPersist === null) {
          currentSettings = normalizeSettings(saved);
          saveState = "saved";
          render();
          if (saveTimer) clearTimeout(saveTimer);
          saveTimer = setTimeout(() => {
            if (!disposed) {
              saveState = "idle";
              render();
            }
          }, 1800);
        }
      }
    } catch (error) {
      console.error("[better-plugins] page storage.set failed", error);
      saveState = "idle";
      render();
    } finally {
      writeInFlight = false;
      if (pendingPersist !== null && !disposed && !api.signal.aborted) {
        void flushPersist();
      }
    }
  };

  const persist = (nextSettings) => {
    const normalized = normalizeSettings(nextSettings);
    currentSettings = normalized;
    pendingPersist = normalized;
    saveState = "saving";
    render();
    return flushPersist();
  };

  const createToggleRow = ({ title, desc, checked, onChange }) => {
    const row = doc.createElement("label");
    row.className = "bpp-toggle-row";

    const copy = doc.createElement("div");
    copy.className = "bpp-toggle-copy";

    const nameEl = doc.createElement("div");
    nameEl.className = "bpp-toggle-title";
    nameEl.textContent = title;
    copy.append(nameEl);

    if (desc) {
      const descEl = doc.createElement("div");
      descEl.className = "bpp-toggle-desc";
      descEl.textContent = desc;
      copy.append(descEl);
    }

    const switchWrap = doc.createElement("span");
    switchWrap.className = checked ? "bpp-switch is-on" : "bpp-switch";

    const input = doc.createElement("input");
    input.type = "checkbox";
    input.checked = checked;
    input.className = "bpp-switch-input";
    input.addEventListener("change", () => onChange(input.checked));

    const thumb = doc.createElement("span");
    thumb.className = "bpp-switch-thumb";
    switchWrap.append(input, thumb);

    row.append(copy, switchWrap);
    return row;
  };

  const createSegmentedRow = ({ title, value, options, disabled = false, onChange }) => {
    const row = doc.createElement("div");
    row.className = "bpp-seg-row";

    const nameEl = doc.createElement("div");
    nameEl.className = "bpp-toggle-title";
    nameEl.textContent = title;

    const seg = doc.createElement("div");
    seg.className = "bpp-seg";
    for (const opt of options) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = opt.value === value ? "bpp-seg-btn is-active" : "bpp-seg-btn";
      btn.disabled = disabled;
      btn.textContent = opt.label;
      btn.addEventListener("click", () => onChange(opt.value));
      seg.append(btn);
    }

    row.append(nameEl, seg);
    return row;
  };

  /** 构建左侧栏实时可视化预览卡片（反映实时顺序、三态与插件标识）。 */
  const buildLivePreviewCard = (entries) => {
    const preview = doc.createElement("aside");
    preview.className = "bpp-preview";

    const shown = entries.filter((e) => getEntryVisibility(currentSettings, e.id) === VISIBILITY.SHOW);
    const folded = entries.filter((e) => getEntryVisibility(currentSettings, e.id) === VISIBILITY.MORE);

    const head = doc.createElement("div");
    head.className = "bpp-preview-head";
    head.textContent = "codex HOST";
    preview.append(head);

    const list = doc.createElement("div");
    list.className = "bpp-preview-list";

    for (const entry of shown) {
      const item = doc.createElement("div");
      item.className = "bpp-preview-row";

      const dot = doc.createElement("span");
      dot.className = entry.isPlugin ? "bpp-preview-dot is-plugin" : "bpp-preview-dot";

      const text = doc.createElement("span");
      text.className = "bpp-preview-label";
      text.textContent = entry.label;

      item.append(dot, text);

      if (entry.isPlugin && currentSettings.showPluginBadge) {
        if (currentSettings.pluginBadgeStyle === BADGE_STYLE.PILL) {
          const pill = doc.createElement("span");
          pill.className = "bpp-preview-pill";
          pill.textContent = t("left.pluginBadgeLabel");
          item.append(pill);
        } else {
          const badge = doc.createElement("span");
          badge.className = "bpp-preview-badge";
          badge.append(createPuzzleIcon(doc, 12));
          item.append(badge);
        }
      }

      list.append(item);
    }

    if (currentSettings.enableMoreMenu) {
      const moreRow = doc.createElement("div");
      moreRow.className = "bpp-preview-row is-more";

      const icon = doc.createElement("span");
      icon.className = "bpp-preview-more-icon";
      icon.append(createMoreEntryIcon(doc, 14));

      const label = doc.createElement("span");
      label.className = "bpp-preview-label";
      label.textContent = t("left.more");

      moreRow.append(icon, label);

      if (folded.length > 0) {
        const count = doc.createElement("span");
        count.className = "bpp-preview-count";
        count.textContent = String(folded.length);
        moreRow.append(count);
      }

      const chevron = doc.createElement("span");
      chevron.className = "bpp-preview-chevron";
      chevron.append(createChevronRightIcon(doc, 12));
      moreRow.append(chevron);

      list.append(moreRow);
    }

    preview.append(list);
    return preview;
  };

  /** 构建图标小盒子。 */
  const createSmallIconEl = (iconUrl) => {
    const iconWrap = doc.createElement("span");
    iconWrap.className = "bpp-dock-icon";
    if (iconUrl) {
      const img = doc.createElement("img");
      img.src = iconUrl;
      img.alt = "";
      img.width = 18;
      img.height = 18;
      iconWrap.append(img);
    } else {
      iconWrap.append(createPuzzleIcon(doc, 16));
    }
    return iconWrap;
  };

  const render = () => {
    if (disposed) return;
    const entries = buildSidebarCatalog(currentSettings, currentLocale);
    const officialHidden = readOfficialHiddenEntries();
    const shownCount = entries.filter(
      (e) => getEntryVisibility(currentSettings, e.id) === VISIBILITY.SHOW,
    ).length;
    const moreCount = entries.filter(
      (e) => getEntryVisibility(currentSettings, e.id) === VISIBILITY.MORE,
    ).length;
    const hiddenCount = entries.filter(
      (e) => getEntryVisibility(currentSettings, e.id) === VISIBILITY.HIDE,
    ).length;

    const wrap = doc.createElement("div");
    wrap.className = "bpp-root";
    wrap.dataset.scheme = currentScheme;

    // 顶栏
    const header = doc.createElement("header");
    header.className = "bpp-header";

    const titleBox = doc.createElement("div");
    titleBox.className = "bpp-header-copy";
    const h1 = doc.createElement("h1");
    h1.className = "bpp-title";
    h1.textContent = t("plugin.name");
    const desc = doc.createElement("p");
    desc.className = "bpp-subtitle";
    desc.textContent = t("page.heroDesc");
    titleBox.append(h1, desc);

    const headerActions = doc.createElement("div");
    headerActions.className = "bpp-header-actions";

    if (saveState !== "idle") {
      const badge = doc.createElement("span");
      badge.className = "bpp-status-pill";
      badge.textContent = saveState === "saving" ? t("page.saving") : t("page.saved");
      headerActions.append(badge);
    }

    const resetBtn = doc.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "bpp-btn";
    resetBtn.textContent = t("page.resetAll");
    resetBtn.addEventListener("click", () => {
      const preservedPaths = { ...currentSettings.localDevPaths };
      void persist({ ...DEFAULT_SETTINGS, localDevPaths: preservedPaths });
    });
    headerActions.append(resetBtn);

    header.append(titleBox, headerActions);
    wrap.append(header);

    if (api.hostTarget === "desktop") {
      const notice = doc.createElement("div");
      notice.className = "bpp-notice";
      notice.textContent = t("page.desktopNotice");
      wrap.append(notice);
    }

    // =========================================================================
    // 区块 1：左侧栏导航可视化与排序 + 实时迷你预览
    // =========================================================================
    const secLeft = doc.createElement("section");
    secLeft.className = "bpp-card";

    const secLeftHead = doc.createElement("div");
    secLeftHead.className = "bpp-card-head";

    const secLeftTitle = doc.createElement("div");
    const h2Left = doc.createElement("h2");
    h2Left.className = "bpp-card-title";
    h2Left.textContent = t("page.sectionLeftNav");
    const pLeft = doc.createElement("p");
    pLeft.className = "bpp-card-desc";
    pLeft.textContent = t("page.sectionLeftNavDesc");
    secLeftTitle.append(h2Left, pLeft);

    const stats = doc.createElement("div");
    stats.className = "bpp-stats";
    for (const [cls, txt] of [
      ["is-show", t("page.statShown", { count: shownCount })],
      ["is-more", t("page.statMore", { count: moreCount })],
      ["is-hide", t("page.statHidden", { count: hiddenCount })],
    ]) {
      const chip = doc.createElement("span");
      chip.className = `bpp-stat-chip ${cls}`;
      chip.textContent = txt;
      stats.append(chip);
    }

    secLeftHead.append(secLeftTitle, stats);
    secLeft.append(secLeftHead);

    const toolbar = doc.createElement("div");
    toolbar.className = "bpp-toolbar";

    const searchInput = doc.createElement("input");
    searchInput.type = "search";
    searchInput.className = "bpp-input";
    searchInput.placeholder = t("page.searchPlaceholder");
    searchInput.value = searchQuery;
    searchInput.addEventListener("input", () => {
      searchQuery = searchInput.value;
      render();
      const refreshed = root.querySelector(".bpp-input");
      if (refreshed instanceof HTMLInputElement) {
        refreshed.focus();
        refreshed.setSelectionRange(searchQuery.length, searchQuery.length);
      }
    });

    const batchGroup = doc.createElement("div");
    batchGroup.className = "bpp-batch-actions";

    const showAllBtn = doc.createElement("button");
    showAllBtn.type = "button";
    showAllBtn.className = "bpp-btn";
    showAllBtn.textContent = t("page.showAll");
    showAllBtn.addEventListener("click", () => {
      void persist({ ...currentSettings, entryVisibility: {} });
    });

    const foldPluginsBtn = doc.createElement("button");
    foldPluginsBtn.type = "button";
    foldPluginsBtn.className = "bpp-btn";
    foldPluginsBtn.textContent = t("page.foldAllPlugins");
    foldPluginsBtn.addEventListener("click", () => {
      const nextMap = { ...currentSettings.entryVisibility };
      for (const item of entries) {
        if (item.isPlugin) nextMap[item.id] = VISIBILITY.MORE;
      }
      void persist({ ...currentSettings, entryVisibility: nextMap });
    });

    const resetOrderBtn = doc.createElement("button");
    resetOrderBtn.type = "button";
    resetOrderBtn.className = "bpp-btn";
    resetOrderBtn.disabled = currentSettings.leftNavOrder.length === 0;
    resetOrderBtn.textContent = t("page.resetOrder");
    resetOrderBtn.addEventListener("click", () => {
      void persist({ ...currentSettings, leftNavOrder: [] });
    });

    batchGroup.append(showAllBtn, foldPluginsBtn, resetOrderBtn);
    toolbar.append(searchInput, batchGroup);
    secLeft.append(toolbar);

    const splitGrid = doc.createElement("div");
    splitGrid.className = "bpp-left-grid";

    const entryList = doc.createElement("div");
    entryList.className = "bpp-entry-list";

    const allOrderedIds = entries.map((e) => e.id);
    const queryLower = searchQuery.trim().toLowerCase();
    const filteredEntries = queryLower
      ? entries.filter(
          (e) =>
            e.label.toLowerCase().includes(queryLower) || e.id.toLowerCase().includes(queryLower),
        )
      : entries;

    filteredEntries.forEach((entry) => {
      const fullIndex = allOrderedIds.indexOf(entry.id);
      const mode = getEntryVisibility(currentSettings, entry.id);
      const row = doc.createElement("div");
      row.className = "bpp-entry-row";
      row.dataset.bppLeftRow = entry.id;

      const meta = doc.createElement("div");
      meta.className = "bpp-entry-meta";

      const orderBtns = doc.createElement("div");
      orderBtns.className = "bpp-order-btns";

      const moveEntry = (delta) => {
        const nextOrder = reorderIdList(allOrderedIds, entry.id, delta);
        void persist({ ...currentSettings, leftNavOrder: nextOrder });
      };

      const upBtn = doc.createElement("button");
      upBtn.type = "button";
      upBtn.className = "bpp-btn bpp-btn-xs";
      upBtn.disabled = fullIndex <= 0;
      upBtn.textContent = "↑";
      upBtn.title = t("page.moveUp");
      upBtn.addEventListener("click", () => moveEntry(-1));

      const downBtn = doc.createElement("button");
      downBtn.type = "button";
      downBtn.className = "bpp-btn bpp-btn-xs";
      downBtn.disabled = fullIndex >= allOrderedIds.length - 1;
      downBtn.textContent = "↓";
      downBtn.title = t("page.moveDown");
      downBtn.addEventListener("click", () => moveEntry(1));

      orderBtns.append(upBtn, downBtn);

      const name = doc.createElement("span");
      name.className = "bpp-entry-name";
      name.textContent = entry.label;

      const tag = doc.createElement("span");
      tag.className = entry.isPlugin ? "bpp-tag is-plugin" : "bpp-tag";
      tag.textContent = entry.isPlugin ? t("page.sourcePlugin") : t("page.sourceOfficial");

      meta.append(orderBtns, name, tag);

      if (officialHidden.has(entry.id)) {
        const warn = doc.createElement("span");
        warn.className = "bpp-official-hidden-tag";
        warn.textContent = t("customizer.officialHiddenNote");
        meta.append(warn);
      }

      const seg = doc.createElement("div");
      seg.className = "bpp-seg";
      for (const [val, key] of [
        [VISIBILITY.SHOW, "customizer.stateShow"],
        [VISIBILITY.MORE, "customizer.stateMore"],
        [VISIBILITY.HIDE, "customizer.stateHide"],
      ]) {
        const b = doc.createElement("button");
        b.type = "button";
        b.className = mode === val ? "bpp-seg-btn is-active" : "bpp-seg-btn";
        b.textContent = t(key);
        b.addEventListener("click", () => {
          void persist(withEntryVisibility(currentSettings, entry.id, val));
        });
        seg.append(b);
      }

      row.append(meta, seg);
      entryList.append(row);
    });

    splitGrid.append(entryList, buildLivePreviewCard(entries));
    secLeft.append(splitGrid);
    wrap.append(secLeft);

    // =========================================================================
    // 区块 2：左侧标识与「更多」行为
    // =========================================================================
    const secLeftOpts = doc.createElement("section");
    secLeftOpts.className = "bpp-card";
    const h2Opts = doc.createElement("h2");
    h2Opts.className = "bpp-card-title";
    h2Opts.textContent = t("page.sectionLeftOptions");
    secLeftOpts.append(h2Opts);

    const optStack = doc.createElement("div");
    optStack.className = "bpp-stack";
    optStack.append(
      createToggleRow({
        title: t("page.optShowBadge"),
        desc: t("page.optShowBadgeDesc"),
        checked: currentSettings.showPluginBadge,
        onChange: (checked) => void persist({ ...currentSettings, showPluginBadge: checked }),
      }),
      createSegmentedRow({
        title: t("page.optBadgeStyle"),
        value: currentSettings.pluginBadgeStyle,
        disabled: !currentSettings.showPluginBadge,
        options: [
          { value: BADGE_STYLE.ICON, label: t("page.optBadgeIcon") },
          { value: BADGE_STYLE.PILL, label: t("page.optBadgePill") },
        ],
        onChange: (val) => void persist({ ...currentSettings, pluginBadgeStyle: val }),
      }),
      createToggleRow({
        title: t("page.optEnableMore"),
        desc: t("page.optEnableMoreDesc"),
        checked: currentSettings.enableMoreMenu,
        onChange: (checked) => void persist({ ...currentSettings, enableMoreMenu: checked }),
      }),
      createSegmentedRow({
        title: t("page.optMoreMode"),
        value: currentSettings.moreMenuMode,
        disabled: !currentSettings.enableMoreMenu,
        options: [
          { value: MORE_MODE.POPOVER, label: t("page.optMorePopover") },
          { value: MORE_MODE.INLINE, label: t("page.optMoreInline") },
        ],
        onChange: (val) => void persist({ ...currentSettings, moreMenuMode: val }),
      }),
      createToggleRow({
        title: t("page.optMoreGroup"),
        desc: t("page.optMoreGroupDesc"),
        checked: currentSettings.moreMenuGroupBySource,
        onChange: (checked) =>
          void persist({ ...currentSettings, moreMenuGroupBySource: checked }),
      }),
      createToggleRow({
        title: t("page.optMoreQuickDock"),
        desc: t("page.optMoreQuickDockDesc"),
        checked: currentSettings.moreMenuShowRightDockQuickLaunch,
        onChange: (checked) =>
          void persist({ ...currentSettings, moreMenuShowRightDockQuickLaunch: checked }),
      }),
    );

    secLeftOpts.append(optStack);
    wrap.append(secLeftOpts);

    // =========================================================================
    // 区块 3：悬浮挂件（Widget）一键专注静默与逐项显隐
    // =========================================================================
    const secWidgets = doc.createElement("section");
    secWidgets.className = "bpp-card";
    secWidgets.dataset.bppSection = "widgets";

    const wHead = doc.createElement("div");
    wHead.className = "bpp-card-head";
    const wTitleBox = doc.createElement("div");
    const h2Widgets = doc.createElement("h2");
    h2Widgets.className = "bpp-card-title";
    h2Widgets.textContent = t("page.sectionWidgets");
    const pWidgets = doc.createElement("p");
    pWidgets.className = "bpp-card-desc";
    pWidgets.textContent = t("page.sectionWidgetsDesc");
    wTitleBox.append(h2Widgets, pWidgets);
    wHead.append(wTitleBox);
    secWidgets.append(wHead);

    const wStack = doc.createElement("div");
    wStack.className = "bpp-stack";
    wStack.append(
      createToggleRow({
        title: t("page.optMuteAllWidgets"),
        desc: t("page.optMuteAllWidgetsDesc"),
        checked: currentSettings.muteAllWidgets,
        onChange: (checked) => void persist({ ...currentSettings, muteAllWidgets: checked }),
      }),
    );
    secWidgets.append(wStack);

    if (api.hostTarget === "web") {
      const wList = doc.createElement("div");
      wList.className = "bpp-dock-list";
      if (widgetPlugins.length === 0) {
        const empty = doc.createElement("p");
        empty.className = "bpp-empty-note";
        empty.textContent = t("page.widgetsEmpty");
        wList.append(empty);
      } else {
        for (const widget of widgetPlugins) {
          const hidden = isWidgetHidden(currentSettings, widget.id);
          const row = doc.createElement("div");
          row.className = "bpp-dock-row";
          row.dataset.bppWidgetRow = widget.id;

          const left = doc.createElement("div");
          left.className = "bpp-dock-check";
          left.append(createSmallIconEl(widget.iconUrl));

          const info = doc.createElement("div");
          info.className = "bpp-dock-info";
          const name = doc.createElement("div");
          name.className = "bpp-entry-name";
          name.textContent = widget.title;
          info.append(name);
          if (widget.description) {
            const sub = doc.createElement("div");
            sub.className = "bpp-toggle-desc";
            sub.textContent = widget.description;
            info.append(sub);
          }
          left.append(info);

          const seg = doc.createElement("div");
          seg.className = "bpp-seg";
          const indivHidden = currentSettings.hiddenWidgetIds.includes(widget.id);
          for (const [isMutedChoice, labelKey] of [
            [false, "page.widgetVisible"],
            [true, "page.widgetMuted"],
          ]) {
            const b = doc.createElement("button");
            b.type = "button";
            const active = currentSettings.muteAllWidgets ? isMutedChoice : indivHidden === isMutedChoice;
            b.className = active ? "bpp-seg-btn is-active" : "bpp-seg-btn";
            b.disabled = currentSettings.muteAllWidgets;
            b.textContent = t(labelKey);
            b.addEventListener("click", () => {
              const nextSet = new Set(currentSettings.hiddenWidgetIds);
              if (isMutedChoice) nextSet.add(widget.id);
              else nextSet.delete(widget.id);
              void persist({ ...currentSettings, hiddenWidgetIds: [...nextSet] });
            });
            seg.append(b);
          }

          if (hidden && currentSettings.muteAllWidgets) {
            row.classList.add("is-dimmed");
          }
          row.append(left, seg);
          wList.append(row);
        }
      }
      secWidgets.append(wList);
    }
    wrap.append(secWidgets);

    // =========================================================================
    // 区块 4：「插件」工作区顶部切页栏整理
    // =========================================================================
    const secTabbar = doc.createElement("section");
    secTabbar.className = "bpp-card";
    secTabbar.dataset.bppSection = "tabbar";

    const tbHead = doc.createElement("div");
    tbHead.className = "bpp-card-head";
    const tbTitleBox = doc.createElement("div");
    const h2Tabbar = doc.createElement("h2");
    h2Tabbar.className = "bpp-card-title";
    h2Tabbar.textContent = t("page.sectionTabbar");
    const pTabbar = doc.createElement("p");
    pTabbar.className = "bpp-card-desc";
    pTabbar.textContent = t("page.sectionTabbarDesc");
    tbTitleBox.append(h2Tabbar, pTabbar);

    const tbBatch = doc.createElement("div");
    tbBatch.className = "bpp-batch-actions";
    const tbShowAll = doc.createElement("button");
    tbShowAll.type = "button";
    tbShowAll.className = "bpp-btn";
    tbShowAll.textContent = t("page.tabbarShowAll");
    tbShowAll.addEventListener("click", () => {
      void persist({ ...currentSettings, pluginTabVisibility: {} });
    });
    const tbResetOrder = doc.createElement("button");
    tbResetOrder.type = "button";
    tbResetOrder.className = "bpp-btn";
    tbResetOrder.disabled = currentSettings.pluginTabOrder.length === 0;
    tbResetOrder.textContent = t("page.tabbarResetOrder");
    tbResetOrder.addEventListener("click", () => {
      void persist({ ...currentSettings, pluginTabOrder: [] });
    });
    tbBatch.append(tbShowAll, tbResetOrder);
    tbHead.append(tbTitleBox, tbBatch);
    secTabbar.append(tbHead);

    const tbOpts = doc.createElement("div");
    tbOpts.className = "bpp-stack";
    tbOpts.append(
      createToggleRow({
        title: t("page.optEnableTabbar"),
        desc: t("page.optEnableTabbarDesc"),
        checked: currentSettings.enablePluginTabBarEnhance,
        onChange: (checked) =>
          void persist({ ...currentSettings, enablePluginTabBarEnhance: checked }),
      }),
    );
    secTabbar.append(tbOpts);

    if (api.hostTarget === "web") {
      const sortedTabs = sortItemsByOrder(
        allPagePlugins,
        currentSettings.pluginTabOrder,
        (item) => item.id,
      );
      const tbList = doc.createElement("div");
      tbList.className = "bpp-dock-list";

      if (sortedTabs.length === 0) {
        const empty = doc.createElement("p");
        empty.className = "bpp-empty-note";
        empty.textContent = t("page.tabbarEmpty");
        tbList.append(empty);
      } else {
        // 锁定行：插件中心
        const centerRow = doc.createElement("div");
        centerRow.className = "bpp-dock-row is-locked";
        const centerLeft = doc.createElement("div");
        centerLeft.className = "bpp-dock-check";
        centerLeft.append(createSmallIconEl(null));
        const centerName = doc.createElement("span");
        centerName.className = "bpp-entry-name";
        centerName.textContent = currentLocale === "zh-CN" ? "插件中心" : "Plugin Center";
        const lockTag = doc.createElement("span");
        lockTag.className = "bpp-tag";
        lockTag.textContent = t("tabbar.centerLocked");
        centerLeft.append(centerName, lockTag);
        centerRow.append(centerLeft);
        tbList.append(centerRow);

        const tabIds = sortedTabs.map((item) => item.id);
        sortedTabs.forEach((plugin, idx) => {
          const mode = getPluginTabVisibility(currentSettings, plugin.id);
          const row = doc.createElement("div");
          row.className = "bpp-dock-row";
          row.dataset.bppTabbarRow = plugin.id;

          const left = doc.createElement("div");
          left.className = "bpp-dock-check";

          const orderBtns = doc.createElement("div");
          orderBtns.className = "bpp-order-btns";

          const moveTab = (delta) => {
            const nextOrder = reorderIdList(tabIds, plugin.id, delta);
            void persist({ ...currentSettings, pluginTabOrder: nextOrder });
          };

          const upBtn = doc.createElement("button");
          upBtn.type = "button";
          upBtn.className = "bpp-btn bpp-btn-xs";
          upBtn.disabled = idx === 0 || !currentSettings.enablePluginTabBarEnhance;
          upBtn.textContent = "↑";
          upBtn.title = t("page.moveUp");
          upBtn.addEventListener("click", () => moveTab(-1));

          const downBtn = doc.createElement("button");
          downBtn.type = "button";
          downBtn.className = "bpp-btn bpp-btn-xs";
          downBtn.disabled = idx === sortedTabs.length - 1 || !currentSettings.enablePluginTabBarEnhance;
          downBtn.textContent = "↓";
          downBtn.title = t("page.moveDown");
          downBtn.addEventListener("click", () => moveTab(1));

          orderBtns.append(upBtn, downBtn);

          const name = doc.createElement("span");
          name.className = "bpp-entry-name";
          name.textContent = plugin.title;

          left.append(orderBtns, createSmallIconEl(plugin.iconUrl), name);

          const seg = doc.createElement("div");
          seg.className = "bpp-seg";
          for (const [val, key] of [
            [VISIBILITY.SHOW, "customizer.stateShow"],
            [VISIBILITY.MORE, "customizer.stateMore"],
            [VISIBILITY.HIDE, "customizer.stateHide"],
          ]) {
            const b = doc.createElement("button");
            b.type = "button";
            b.className = mode === val ? "bpp-seg-btn is-active" : "bpp-seg-btn";
            b.disabled = !currentSettings.enablePluginTabBarEnhance || plugin.id === PLUGIN_CENTER_TAB_ID;
            b.textContent = t(key);
            b.addEventListener("click", () => {
              void persist(withPluginTabVisibility(currentSettings, plugin.id, val));
            });
            seg.append(b);
          }

          row.append(left, seg);
          tbList.append(row);
        });
      }

      secTabbar.append(tbList);
    }
    wrap.append(secTabbar);

    // =========================================================================
    // 区块 5：右侧会话旁插件坞
    // =========================================================================
    const secRight = doc.createElement("section");
    secRight.className = "bpp-card";

    const rightHead = doc.createElement("div");
    rightHead.className = "bpp-card-head";

    const rightTitleBox = doc.createElement("div");
    const h2Right = doc.createElement("h2");
    h2Right.className = "bpp-card-title";
    h2Right.textContent = t("page.sectionRightDock");
    const pRight = doc.createElement("p");
    pRight.className = "bpp-card-desc";
    pRight.textContent = t("page.sectionRightDockDesc");
    rightTitleBox.append(h2Right, pRight);

    rightHead.append(rightTitleBox);
    if (api.hostTarget === "web") {
      const refreshBtn = doc.createElement("button");
      refreshBtn.type = "button";
      refreshBtn.className = "bpp-btn bpp-btn-icon";
      refreshBtn.append(createRefreshIcon(doc, 13));
      const rTxt = doc.createElement("span");
      rTxt.textContent = t("page.refreshList");
      refreshBtn.append(rTxt);
      refreshBtn.addEventListener("click", () => void refreshHostCatalogs());
      rightHead.append(refreshBtn);
    }
    secRight.append(rightHead);

    const rightOpts = doc.createElement("div");
    rightOpts.className = "bpp-stack";
    rightOpts.append(
      createToggleRow({
        title: t("page.optRightEnable"),
        desc: t("page.optRightEnableDesc"),
        checked: currentSettings.enableRightSidebarDock,
        onChange: (checked) =>
          void persist({ ...currentSettings, enableRightSidebarDock: checked }),
      }),
      createToggleRow({
        title: t("page.optRightPin"),
        desc: t("page.optRightPinDesc"),
        checked: currentSettings.pinRightSidebarStrip,
        onChange: (checked) => void persist({ ...currentSettings, pinRightSidebarStrip: checked }),
      }),
      createToggleRow({
        title: t("page.optRightDynamicTitle"),
        desc: t("page.optRightDynamicTitleDesc"),
        checked: currentSettings.rightDockShowDynamicTitle,
        onChange: (checked) =>
          void persist({ ...currentSettings, rightDockShowDynamicTitle: checked }),
      }),
    );
    secRight.append(rightOpts);

    if (api.hostTarget === "web") {
      const sortedDock = sortAndFilterDockPlugins(dockPlugins, currentSettings, {
        includeHidden: true,
      });
      const hiddenSet = new Set(currentSettings.rightDockHiddenIds);

      const dockBox = doc.createElement("div");
      dockBox.className = "bpp-dock-list";

      if (sortedDock.length === 0) {
        const empty = doc.createElement("p");
        empty.className = "bpp-empty-note";
        empty.textContent = t("page.rightListEmpty");
        dockBox.append(empty);
      } else {
        sortedDock.forEach((plugin, index) => {
          const row = doc.createElement("div");
          row.className = "bpp-dock-row";

          const left = doc.createElement("label");
          left.className = "bpp-dock-check";

          const cb = doc.createElement("input");
          cb.type = "checkbox";
          cb.checked = !hiddenSet.has(plugin.id);
          cb.addEventListener("change", () => {
            const nextHidden = new Set(currentSettings.rightDockHiddenIds);
            if (cb.checked) nextHidden.delete(plugin.id);
            else nextHidden.add(plugin.id);
            void persist({ ...currentSettings, rightDockHiddenIds: [...nextHidden] });
          });

          const info = doc.createElement("div");
          info.className = "bpp-dock-info";
          const name = doc.createElement("div");
          name.className = "bpp-entry-name";
          name.textContent = plugin.title;
          info.append(name);
          if (plugin.description) {
            const sub = doc.createElement("div");
            sub.className = "bpp-toggle-desc";
            sub.textContent = plugin.description;
            info.append(sub);
          }

          left.append(cb, createSmallIconEl(plugin.iconUrl), info);

          const orderBtns = doc.createElement("div");
          orderBtns.className = "bpp-order-btns";

          const move = (delta) => {
            const ids = sortedDock.map((p) => p.id);
            const nextOrder = reorderIdList(ids, plugin.id, delta);
            void persist({ ...currentSettings, rightDockOrder: nextOrder });
          };

          const upBtn = doc.createElement("button");
          upBtn.type = "button";
          upBtn.className = "bpp-btn bpp-btn-xs";
          upBtn.disabled = index === 0;
          upBtn.textContent = "↑";
          upBtn.title = t("page.moveUp");
          upBtn.addEventListener("click", () => move(-1));

          const downBtn = doc.createElement("button");
          downBtn.type = "button";
          downBtn.className = "bpp-btn bpp-btn-xs";
          downBtn.disabled = index === sortedDock.length - 1;
          downBtn.textContent = "↓";
          downBtn.title = t("page.moveDown");
          downBtn.addEventListener("click", () => move(1));

          orderBtns.append(upBtn, downBtn);
          row.append(left, orderBtns);
          dockBox.append(row);
        });
      }

      secRight.append(dockBox);
    }
    wrap.append(secRight);

    // =========================================================================
    // 区块 6：运行体检与本地目录一键热重载（Web 端）
    // =========================================================================
    if (api.hostTarget === "web") {
      const secHealth = doc.createElement("section");
      secHealth.className = "bpp-card";
      secHealth.dataset.bppSection = "health";

      const runningCount = installedExtensions.filter((e) => e.backendState === "running").length;
      const failedCount = installedExtensions.filter(
        (e) => e.backendState === "failed" || e.state === "invalid",
      ).length;

      const hHead = doc.createElement("div");
      hHead.className = "bpp-card-head";

      const hTitleBox = doc.createElement("div");
      const h2Health = doc.createElement("h2");
      h2Health.className = "bpp-card-title";
      h2Health.textContent = t("page.sectionHealth");
      const pHealth = doc.createElement("p");
      pHealth.className = "bpp-card-desc";
      pHealth.textContent = t("page.sectionHealthDesc");
      hTitleBox.append(h2Health, pHealth);

      const hActions = doc.createElement("div");
      hActions.className = "bpp-batch-actions";

      const copyBtn = doc.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "bpp-btn";
      copyBtn.dataset.bppAction = "copy-health";
      copyBtn.append(createCopyIcon(doc, 13));
      const copyTxt = doc.createElement("span");
      copyTxt.textContent = copySuccess ? t("page.copiedHealth") : t("page.copyHealth");
      copyBtn.append(copyTxt);
      copyBtn.addEventListener("click", async () => {
        const text = formatHealthReport(installedExtensions, enabledIdSet, currentLocale);
        try {
          await doc.defaultView?.navigator?.clipboard?.writeText(text);
        } catch {
          // 受限剪贴板环境下静默降级。
        }
        copySuccess = true;
        render();
        if (copyTimer) clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
          if (!disposed) {
            copySuccess = false;
            render();
          }
        }, 1800);
      });

      const refreshHealthBtn = doc.createElement("button");
      refreshHealthBtn.type = "button";
      refreshHealthBtn.className = "bpp-btn";
      refreshHealthBtn.append(createRefreshIcon(doc, 13));
      const rhTxt = doc.createElement("span");
      rhTxt.textContent = t("page.refreshList");
      refreshHealthBtn.append(rhTxt);
      refreshHealthBtn.addEventListener("click", () => void refreshHostCatalogs());

      hActions.append(copyBtn, refreshHealthBtn);
      hHead.append(hTitleBox, hActions);
      secHealth.append(hHead);

      const healthStats = doc.createElement("div");
      healthStats.className = "bpp-stats";
      for (const [cls, txt] of [
        ["", t("page.healthTotal", { count: installedExtensions.length })],
        ["is-more", t("page.healthEnabled", { count: enabledIdSet.size })],
        ["is-ok", t("page.healthBackends", { count: runningCount })],
        [failedCount > 0 ? "is-danger" : "", t("page.healthFailed", { count: failedCount })],
      ]) {
        const chip = doc.createElement("span");
        chip.className = cls ? `bpp-stat-chip ${cls}` : "bpp-stat-chip";
        chip.textContent = txt;
        healthStats.append(chip);
      }
      secHealth.append(healthStats);

      const hList = doc.createElement("div");
      hList.className = "bpp-health-list";

      const sortedInstalled = [...installedExtensions].sort((a, b) => {
        const aLocal = a.source?.type === "localDir" || Boolean(currentSettings.localDevPaths[a.id]);
        const bLocal = b.source?.type === "localDir" || Boolean(currentSettings.localDevPaths[b.id]);
        if (aLocal !== bLocal) return aLocal ? -1 : 1;
        return a.id.localeCompare(b.id);
      });

      for (const item of sortedInstalled) {
        const m = item.manifest || {};
        const isSelf = item.id === EXTENSION_ID;
        const isEnabled = enabledIdSet.has(item.id);
        const isLocalSource = item.source?.type === "localDir";
        const savedPath = currentSettings.localDevPaths[item.id] || "";
        const showPathRow = isLocalSource || Boolean(savedPath) || expandedPathInputs.has(item.id);

        const card = doc.createElement("div");
        card.className = "bpp-health-item";
        card.dataset.bppHealthRow = item.id;

        const topRow = doc.createElement("div");
        topRow.className = "bpp-health-top";

        const meta = doc.createElement("div");
        meta.className = "bpp-health-meta";

        const titleRow = doc.createElement("div");
        titleRow.className = "bpp-health-title-row";

        const name = doc.createElement("span");
        name.className = "bpp-entry-name";
        name.textContent = pickLocalized(m.name, currentLocale) || item.id;

        const ver = doc.createElement("span");
        ver.className = "bpp-version-tag";
        ver.textContent = `v${m.version || "?"}`;

        const sourceMap = {
          localDir: t("page.sourceLocal"),
          zip: t("page.sourceZip"),
          catalog: t("page.sourceCatalog"),
          github: t("page.sourceGithub"),
        };
        const srcTag = doc.createElement("span");
        srcTag.className = isLocalSource ? "bpp-tag is-plugin" : "bpp-tag";
        srcTag.textContent = sourceMap[item.source?.type] || item.source?.type || "local";

        titleRow.append(name, ver, srcTag);

        // 能力标签 + 后台状态
        const capsRow = doc.createElement("div");
        capsRow.className = "bpp-caps-row";
        for (const cap of ["page", "web", "widget", "desktop", "backend"]) {
          if (!m[cap]) continue;
          const capChip = doc.createElement("span");
          capChip.className = "bpp-cap-chip";
          capChip.textContent = cap;
          capsRow.append(capChip);
        }

        const backendBadge = doc.createElement("span");
        const bState = item.backendState || "none";
        backendBadge.className = `bpp-backend-badge is-${bState}`;
        const backendLabelMap = {
          running: t("page.backendRunning"),
          none: t("page.backendNone"),
          inactive: t("page.backendInactive"),
          starting: t("page.backendStarting"),
          failed: t("page.backendFailed"),
        };
        backendBadge.textContent = backendLabelMap[bState] || bState;
        capsRow.append(backendBadge);

        meta.append(titleRow, capsRow);

        const rightControls = doc.createElement("div");
        rightControls.className = "bpp-health-controls";

        if (!showPathRow) {
          const bindBtn = doc.createElement("button");
          bindBtn.type = "button";
          bindBtn.className = "bpp-btn bpp-btn-xs";
          bindBtn.textContent = t("page.sourceLocal");
          bindBtn.addEventListener("click", () => {
            expandedPathInputs.add(item.id);
            render();
          });
          rightControls.append(bindBtn);
        }

        if (isSelf) {
          const selfTag = doc.createElement("span");
          selfTag.className = "bpp-tag";
          selfTag.textContent = t("page.selfProtected");
          rightControls.append(selfTag);
        } else {
          const toggleBtn = doc.createElement("button");
          toggleBtn.type = "button";
          toggleBtn.className = isEnabled ? "bpp-btn bpp-btn-xs is-on" : "bpp-btn bpp-btn-xs";
          toggleBtn.textContent = isEnabled ? t("page.toggleEnabled") : t("page.toggleDisabled");
          toggleBtn.addEventListener("click", async () => {
            toggleBtn.disabled = true;
            try {
              await setExtensionEnabled(item.id, !isEnabled, configRevision, api.signal, doc);
              await refreshHostCatalogs();
            } catch (err) {
              reloadFeedback[item.id] = {
                state: "error",
                text: err instanceof Error ? err.message : String(err),
              };
              render();
            }
          });
          rightControls.append(toggleBtn);
        }

        topRow.append(meta, rightControls);
        card.append(topRow);

        if (showPathRow) {
          const devRow = doc.createElement("div");
          devRow.className = "bpp-dev-reload-row";

          const pathInput = doc.createElement("input");
          pathInput.type = "text";
          pathInput.className = "bpp-input bpp-path-input";
          pathInput.placeholder = t("page.localPathPlaceholder");
          pathInput.value = pathDrafts[item.id] ?? savedPath;
          pathInput.addEventListener("input", () => {
            pathDrafts[item.id] = pathInput.value;
          });
          pathInput.addEventListener("blur", () => {
            const trimmed = (pathDrafts[item.id] || "").trim();
            if (trimmed !== savedPath) {
              const nextPaths = { ...currentSettings.localDevPaths };
              if (trimmed) nextPaths[item.id] = trimmed;
              else delete nextPaths[item.id];
              void persist({ ...currentSettings, localDevPaths: nextPaths });
            }
          });

          const fb = reloadFeedback[item.id];
          const reloadBtn = doc.createElement("button");
          reloadBtn.type = "button";
          reloadBtn.className = "bpp-btn";
          reloadBtn.dataset.bppReloadId = item.id;
          reloadBtn.disabled = fb?.state === "loading";
          reloadBtn.append(createRefreshIcon(doc, 13));
          const rLabel = doc.createElement("span");
          rLabel.textContent = fb?.state === "loading" ? t("page.reloading") : t("page.reloadLocal");
          reloadBtn.append(rLabel);
          reloadBtn.addEventListener("click", async () => {
            const dir = (pathDrafts[item.id] ?? savedPath).trim();
            if (!dir) {
              reloadFeedback[item.id] = { state: "error", text: t("page.reloadNeedPath") };
              render();
              return;
            }
            if (dir !== savedPath) {
              const nextPaths = { ...currentSettings.localDevPaths, [item.id]: dir };
              await persist({ ...currentSettings, localDevPaths: nextPaths });
            }
            reloadFeedback[item.id] = { state: "loading", text: t("page.reloading") };
            render();
            try {
              const updated = await updateExtensionFromLocalDir(
                item.id,
                item.digest,
                dir,
                api.signal,
                doc,
              );
              const nextVer = updated?.manifest?.version || m.version || "?";
              reloadFeedback[item.id] = {
                state: "ok",
                text: t("page.reloadSuccess", { version: nextVer }),
              };
              await refreshHostCatalogs();
            } catch (err) {
              reloadFeedback[item.id] = {
                state: "error",
                text: err instanceof Error ? err.message : String(err),
              };
              render();
            }
          });

          devRow.append(pathInput, reloadBtn);
          card.append(devRow);
        }

        const fb = reloadFeedback[item.id];
        if (fb && fb.state !== "loading") {
          const msg = doc.createElement("div");
          msg.className = fb.state === "error" ? "bpp-feedback is-error" : "bpp-feedback is-ok";
          msg.textContent = fb.text;
          card.append(msg);
        }

        hList.append(card);
      }

      secHealth.append(hList);
      wrap.append(secHealth);
    }

    root.replaceChildren(wrap);
  };

  const stopLocale = api.onLocaleChange((next) => {
    currentLocale = normalizeLocale(next);
    render();
    void refreshHostCatalogs();
  });

  const stopScheme = api.onColorSchemeChange((next) => {
    currentScheme = next === "dark" ? "dark" : "light";
    render();
  });

  const stopStorage = api.storage.onChange((next) => {
    currentSettings = normalizeSettings(next);
    for (const [k, v] of Object.entries(currentSettings.localDevPaths)) {
      if (!(k in pathDrafts)) pathDrafts[k] = v;
    }
    render();
  });

  render();
  void refreshHostCatalogs();

  return () => {
    disposed = true;
    if (saveTimer) clearTimeout(saveTimer);
    if (copyTimer) clearTimeout(copyTimer);
    stopLocale();
    stopScheme();
    stopStorage();
    root.replaceChildren();
  };
}
