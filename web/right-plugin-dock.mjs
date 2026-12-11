/**
 * 右侧栏「插件」原生标签页（会话旁插件坞）。
 *
 * 能力边界与核心原则：
 * 1. 通过宿主官方 `api.rightSidebar.registerTab` 注册为原生一等标签页（出现在右侧栏「开始」页与顶栏快捷条）；
 * 2. 顶部仅渲染极简切页栏与操作按钮，不修改任何其他插件的 UI；
 * 3. 每个目标插件的独立 `page` 均在独立 Shadow DOM 中原样挂载，仅加载目标插件自己的 `page.style`
 *    并透传宿主 8 个标准 `--cx-page-*` 变量及完整 `HostExtensionPageApi`。
 */

import {
  EXTENSION_ID,
  RIGHT_TAB_ID,
  normalizeSettings,
  sortAndFilterDockPlugins,
} from "../shared/schema.mjs";
import { createTranslator, detectLocale, pickLocalized } from "../shared/i18n.mjs";
import {
  RIGHT_DOCK_ICON_DATA_URL,
  createExternalIcon,
  createPuzzleIcon,
  createRefreshIcon,
  createSlidersIcon,
} from "../shared/icons.mjs";
import {
  cloneJson,
  fetchExtensionSettings,
  fetchExtensionsSnapshot,
  invokeExtensionBackend,
  isRevisionConflictError,
  resolveExtensionAssetUrl,
  saveExtensionSettings,
  subscribeHostExtensionsChanged,
} from "../shared/extensions-rpc.mjs";

const PAGE_STYLE_LOAD_TIMEOUT_MS = 1600;

/** 探测当前宿主浅/深色主题。 */
function detectColorScheme(container, doc) {
  const hostAttr = container?.closest?.("[data-cx-color-scheme]")?.getAttribute("data-cx-color-scheme");
  if (hostAttr === "dark" || hostAttr === "light") return hostAttr;
  if (
    doc?.body?.hasAttribute("data-ds-dark-theme") ||
    doc?.documentElement?.hasAttribute("data-ds-dark-theme")
  ) {
    return "dark";
  }
  const win = doc?.defaultView;
  if (win?.matchMedia?.("(prefers-color-scheme: dark)")?.matches) return "dark";
  return "light";
}

/** 从快照条目提取可用于右侧栏同屏浏览的 `page` 插件摘要。 */
export function extractEmbeddablePlugins(snapshot, locale, doc) {
  const list = Array.isArray(snapshot?.extensions) ? snapshot.extensions : [];
  const embeddable = [];
  const webOnly = [];

  for (const item of list) {
    if (!item || item.id === EXTENSION_ID) continue;
    const manifest = item.manifest;
    if (!manifest) continue;
    const iconUrl = manifest.icon ? resolveExtensionAssetUrl(item, manifest.icon, doc) : null;
    if (manifest.page?.entry) {
      const title =
        pickLocalized(manifest.page.title, locale) ||
        pickLocalized(manifest.name, locale) ||
        item.id;
      embeddable.push({
        id: item.id,
        activationId: item.activationId,
        digest: item.digest,
        settingsRevision: item.settingsRevision ?? 0,
        version: manifest.version || "",
        title,
        description: pickLocalized(manifest.description, locale) || "",
        iconUrl,
        page: manifest.page,
        hasBackend: Boolean(manifest.backend),
      });
    } else if (manifest.web) {
      const title = pickLocalized(manifest.name, locale) || item.id;
      webOnly.push({
        id: item.id,
        title,
        iconUrl,
      });
    }
  }

  return { embeddable, webOnly };
}

/** 等待 Shadow DOM 内目标插件样式表加载（带超时保护，不阻塞挂载）。 */
function waitStylesheet(linkEl, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      linkEl.removeEventListener("load", done);
      linkEl.removeEventListener("error", done);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, PAGE_STYLE_LOAD_TIMEOUT_MS);
    linkEl.addEventListener("load", done, { once: true });
    linkEl.addEventListener("error", done, { once: true });
    signal?.addEventListener("abort", done, { once: true });
  });
}

/**
 * 为目标插件构造符合规范的 `HostExtensionPageApi` v1 并挂载至独立 Shadow DOM。
 * 绝不注入本插件的任何视觉覆盖规则，确保目标插件保持原 UI 与原样式。
 */
async function mountIsolatedPluginPage({
  stageEl,
  plugin,
  doc,
  getLocale,
  onLocaleSubscribe,
  getColorScheme,
  onColorSchemeSubscribe,
  t,
  parentSignal,
}) {
  const controller = new AbortController();
  const { signal } = controller;
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
      return { dispose() {} };
    }
    parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }

  const hostEl = doc.createElement("div");
  hostEl.className = "bp-plugin-shadow-host";
  hostEl.dataset.bpHostedPlugin = plugin.id;
  hostEl.lang = getLocale();
  hostEl.style.colorScheme = getColorScheme();
  hostEl.setAttribute("data-color-scheme", getColorScheme());
  hostEl.setAttribute("data-locale", getLocale());

  const shadow = hostEl.attachShadow({ mode: "open" });

  // 仅声明 Shadow Root 容器自身盒模型，不干预目标插件内部的任何颜色、字体或控件样式。
  const boxStyle = doc.createElement("style");
  boxStyle.textContent =
    ":host{display:block;width:100%;min-width:0;min-height:100%;box-sizing:border-box;}" +
    ".cx-page-mount{width:100%;min-width:0;min-height:100%;box-sizing:border-box;}";
  shadow.append(boxStyle);

  let styleLink = null;
  if (plugin.page.style) {
    styleLink = doc.createElement("link");
    styleLink.rel = "stylesheet";
    styleLink.href = resolveExtensionAssetUrl(plugin, plugin.page.style, doc);
    shadow.append(styleLink);
  }

  const mountRoot = doc.createElement("div");
  mountRoot.className = "cx-page-mount";
  shadow.append(mountRoot);

  stageEl.replaceChildren(hostEl);

  const localeListeners = new Set();
  const schemeListeners = new Set();
  const storageListeners = new Set();
  let settingsRevision = typeof plugin.settingsRevision === "number" ? plugin.settingsRevision : -1;
  let notifiedRevision = settingsRevision;
  let pluginDisposer = null;
  let cleaned = false;

  const guard = () => signal.throwIfAborted();
  const safely = (label, fn) => {
    try {
      void Promise.resolve(fn()).catch((err) =>
        console.error(`[better-plugins] hosted ${label} failed (${plugin.id})`, err),
      );
    } catch (err) {
      console.error(`[better-plugins] hosted ${label} failed (${plugin.id})`, err);
    }
  };

  const readPluginSettings = async () => {
    guard();
    const res = await fetchExtensionSettings(plugin.id, plugin.activationId, signal, doc);
    guard();
    if (typeof res?.settingsRevision === "number") {
      settingsRevision = Math.max(settingsRevision, res.settingsRevision);
    }
    return res;
  };

  const notifyStorage = (values, rev) => {
    if (signal.aborted || rev < settingsRevision || rev <= notifiedRevision) return;
    settingsRevision = notifiedRevision = rev;
    for (const cb of [...storageListeners]) {
      if (signal.aborted) break;
      safely("storage.onChange", () => cb(cloneJson(values || {})));
    }
  };

  const unsubLocale = onLocaleSubscribe((nextLocale) => {
    if (signal.aborted) return;
    hostEl.lang = nextLocale;
    hostEl.setAttribute("data-locale", nextLocale);
    for (const cb of [...localeListeners]) {
      if (signal.aborted) break;
      safely("onLocaleChange", () => cb(nextLocale));
    }
  });

  const unsubScheme = onColorSchemeSubscribe((nextScheme) => {
    if (signal.aborted) return;
    hostEl.style.colorScheme = nextScheme;
    hostEl.setAttribute("data-color-scheme", nextScheme);
    for (const cb of [...schemeListeners]) {
      if (signal.aborted) break;
      safely("onColorSchemeChange", () => cb(nextScheme));
    }
  });

  const unsubExtEvents = subscribeHostExtensionsChanged(
    doc,
    () => {
      if (signal.aborted || storageListeners.size === 0) return;
      void readPluginSettings()
        .then((latest) => {
          if (latest && typeof latest.settingsRevision === "number") {
            notifyStorage(latest.values, latest.settingsRevision);
          }
        })
        .catch(() => undefined);
    },
    signal,
  );

  const hostedApi = {
    id: plugin.id,
    apiVersion: 1,
    hostTarget: "web",
    get locale() {
      return getLocale();
    },
    onLocaleChange(listener) {
      guard();
      localeListeners.add(listener);
      return () => localeListeners.delete(listener);
    },
    get colorScheme() {
      return getColorScheme();
    },
    onColorSchemeChange(listener) {
      guard();
      schemeListeners.add(listener);
      return () => schemeListeners.delete(listener);
    },
    signal,
    assets: {
      async url(relPath) {
        guard();
        return resolveExtensionAssetUrl(plugin, relPath, doc);
      },
    },
    storage: {
      async get() {
        const res = await readPluginSettings();
        return cloneJson(res?.values || {});
      },
      async set(values) {
        guard();
        const copy = cloneJson(values || {});
        if (settingsRevision < 0) await readPluginSettings();
        const doWrite = () =>
          saveExtensionSettings(plugin.id, plugin.activationId, settingsRevision, copy, signal, doc);
        let saved;
        try {
          saved = await doWrite();
        } catch (err) {
          if (!isRevisionConflictError(err)) throw err;
          await readPluginSettings();
          saved = await doWrite();
        }
        guard();
        if (saved && typeof saved.settingsRevision === "number") {
          notifyStorage(saved.values, saved.settingsRevision);
        }
        return cloneJson(saved?.values || copy);
      },
      onChange(listener) {
        guard();
        storageListeners.add(listener);
        return () => storageListeners.delete(listener);
      },
    },
    backend: {
      async invoke(method, params) {
        guard();
        if (!plugin.hasBackend) {
          throw new Error(t("right.noBackend", { id: plugin.id }));
        }
        const res = await invokeExtensionBackend(
          plugin.id,
          plugin.activationId,
          method,
          params,
          signal,
          doc,
        );
        guard();
        return res;
      },
    },
  };

  const dispose = () => {
    if (cleaned) return;
    cleaned = true;
    parentSignal?.removeEventListener("abort", onParentAbort);
    if (!signal.aborted) controller.abort();
    unsubLocale();
    unsubScheme();
    unsubExtEvents();
    localeListeners.clear();
    schemeListeners.clear();
    storageListeners.clear();
    const fn = pluginDisposer;
    pluginDisposer = null;
    if (typeof fn === "function") {
      safely("disposer", fn);
    }
    hostEl.remove();
  };

  try {
    if (styleLink) {
      await waitStylesheet(styleLink, signal);
    }
    guard();
    const entryUrl = resolveExtensionAssetUrl(plugin, plugin.page.entry, doc);
    const mod = await import(/* @vite-ignore */ entryUrl);
    guard();
    if (typeof mod?.mount !== "function") {
      throw new Error(`Extension "${plugin.id}" page entry does not export mount(root, api)`);
    }
    const cleanup = await mod.mount(mountRoot, hostedApi);
    if (typeof cleanup === "function") {
      if (cleaned || signal.aborted) {
        safely("disposer", cleanup);
      } else {
        pluginDisposer = cleanup;
      }
    }
  } catch (error) {
    dispose();
    throw error;
  }

  return { dispose };
}

/**
 * 创建右侧栏「插件」原生标签控制器。
 */
export function createRightPluginDockController({
  api,
  doc,
  getSettings,
  updateSettings,
  onPluginCatalogChange,
}) {
  let unregisterTab = null;
  let lastRegisteredKey = null;
  let cachedPlugins = [];
  let cachedWebOnly = [];
  const activeViewUpdaters = new Set();

  async function refreshCatalog(signal) {
    try {
      const locale = detectLocale(doc);
      const snapshot = await fetchExtensionsSnapshot(signal || api.signal, doc);
      if (api.signal.aborted) return;
      const { embeddable, webOnly } = extractEmbeddablePlugins(snapshot, locale, doc);
      cachedPlugins = embeddable;
      cachedWebOnly = webOnly;
      onPluginCatalogChange?.({ embeddable, webOnly });
      for (const updater of [...activeViewUpdaters]) {
        updater({ reason: "catalog" });
      }
    } catch (error) {
      if (!api.signal.aborted) {
        console.debug("[better-plugins] snapshot refresh skipped", error);
      }
    }
  }

  function openPlugin(pluginId) {
    if (!api.rightSidebar || typeof api.rightSidebar.openTab !== "function") return false;
    const settings = normalizeSettings(getSettings());
    if (!settings.enableRightSidebarDock) return false;
    try {
      return api.rightSidebar.openTab(RIGHT_TAB_ID, {
        revealIfOpened: true,
        params: pluginId ? { pluginId } : undefined,
      });
    } catch {
      return false;
    }
  }

  function openMainPluginsCenter() {
    const btn = doc.querySelector('[data-cx-region="sidebar"] [data-sidebar-entry="codexhost-plugins"]');
    if (btn instanceof HTMLElement) {
      btn.click();
    }
  }

  function renderRightSidebarTab(container, tabContext) {
    const viewController = new AbortController();
    const viewSignal = viewController.signal;
    const onTabAbort = () => viewController.abort();
    tabContext.signal.addEventListener("abort", onTabAbort, { once: true });

    let currentLocale = detectLocale(doc);
    let currentScheme = detectColorScheme(container, doc);
    let activePluginId =
      typeof tabContext.params?.pluginId === "string" && tabContext.params.pluginId.trim()
        ? tabContext.params.pluginId.trim()
        : normalizeSettings(getSettings()).rightDockLastPluginId || "";
    let mountedKey = null;
    let activeMount = null;
    let mountSeq = 0;
    let configOpen = false;
    let loadingPluginId = null;

    const localeSubscribers = new Set();
    const schemeSubscribers = new Set();

    const root = doc.createElement("div");
    root.className = "bp-dock-root";
    root.dataset.colorScheme = currentScheme;
    container.replaceChildren(root);

    const header = doc.createElement("div");
    header.className = "bp-dock-bar";

    const tabsTrack = doc.createElement("div");
    tabsTrack.className = "bp-dock-tabs";
    tabsTrack.setAttribute("role", "tablist");

    tabsTrack.addEventListener(
      "wheel",
      (event) => {
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && tabsTrack.scrollWidth > tabsTrack.clientWidth) {
          tabsTrack.scrollLeft += event.deltaY;
          event.preventDefault();
        }
      },
      { passive: false, signal: viewSignal },
    );

    const actions = doc.createElement("div");
    actions.className = "bp-dock-actions";

    const reloadBtn = doc.createElement("button");
    reloadBtn.type = "button";
    reloadBtn.className = "bp-dock-icon-btn";
    reloadBtn.append(createRefreshIcon(doc, 14));

    const configBtn = doc.createElement("button");
    configBtn.type = "button";
    configBtn.className = "bp-dock-icon-btn";
    configBtn.append(createSlidersIcon(doc, 14));

    const centerBtn = doc.createElement("button");
    centerBtn.type = "button";
    centerBtn.className = "bp-dock-icon-btn";
    centerBtn.append(createExternalIcon(doc, 14));

    actions.append(reloadBtn, configBtn, centerBtn);
    header.append(tabsTrack, actions);

    const configDrawer = doc.createElement("div");
    configDrawer.className = "bp-dock-config";
    configDrawer.hidden = true;

    const stage = doc.createElement("div");
    stage.className = "bp-dock-stage";

    root.append(header, configDrawer, stage);

    const t = (key, vars) => createTranslator(currentLocale)(key, vars);

    const updateStaticLabels = () => {
      tabsTrack.setAttribute("aria-label", t("right.switcherLabel"));
      reloadBtn.title = t("right.reload");
      reloadBtn.setAttribute("aria-label", t("right.reload"));
      configBtn.title = t("right.openSettings");
      configBtn.setAttribute("aria-label", t("right.openSettings"));
      centerBtn.title = t("right.openPluginsCenter");
      centerBtn.setAttribute("aria-label", t("right.openPluginsCenter"));
    };

    const syncDynamicTabTitle = (plugin) => {
      if (typeof tabContext.setTitle !== "function") return;
      const settings = normalizeSettings(getSettings());
      if (settings.rightDockShowDynamicTitle && plugin) {
        tabContext.setTitle(plugin.title);
      } else {
        tabContext.setTitle(null);
      }
    };

    const unmountActivePlugin = () => {
      mountSeq += 1;
      mountedKey = null;
      loadingPluginId = null;
      if (activeMount) {
        const prev = activeMount;
        activeMount = null;
        prev.dispose();
      }
    };

    const renderEmptyState = (hasHiddenPlugins) => {
      unmountActivePlugin();
      syncDynamicTabTitle(null);
      const box = doc.createElement("div");
      box.className = "bp-dock-empty";

      const glyph = doc.createElement("div");
      glyph.className = "bp-dock-empty-glyph";
      glyph.append(createPuzzleIcon(doc, 26));

      const heading = doc.createElement("h3");
      heading.className = "bp-dock-empty-title";
      heading.textContent = t("right.emptyTitle");

      const desc = doc.createElement("p");
      desc.className = "bp-dock-empty-desc";
      desc.textContent = hasHiddenPlugins ? t("right.emptyHiddenHint") : t("right.emptyDesc");

      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "bp-btn-secondary";
      btn.textContent = hasHiddenPlugins ? t("right.openSettings") : t("right.openPluginsCenter");
      btn.addEventListener("click", () => {
        if (hasHiddenPlugins) {
          configOpen = true;
          renderConfigDrawer();
        } else {
          openMainPluginsCenter();
        }
      });

      box.append(glyph, heading, desc, btn);
      stage.replaceChildren(box);
    };

    const renderErrorState = (plugin, error) => {
      const box = doc.createElement("div");
      box.className = "bp-dock-error";
      box.setAttribute("role", "alert");

      const title = doc.createElement("p");
      title.className = "bp-dock-error-title";
      title.textContent = `${t("right.loadFailed")} (${plugin.title})`;

      const detail = doc.createElement("p");
      detail.className = "bp-dock-error-detail";
      detail.textContent = error instanceof Error ? error.message : String(error || "");

      const retry = doc.createElement("button");
      retry.type = "button";
      retry.className = "bp-btn-secondary";
      retry.textContent = t("right.retry");
      retry.addEventListener("click", () => {
        mountedKey = null;
        void ensureActivePluginMounted(true);
      });

      box.append(title, detail, retry);
      stage.replaceChildren(box);
    };

    const getVisiblePlugins = () => {
      const settings = normalizeSettings(getSettings());
      return sortAndFilterDockPlugins(cachedPlugins, settings, { includeHidden: false });
    };

    const renderConfigDrawer = () => {
      configDrawer.hidden = !configOpen;
      configBtn.classList.toggle("is-active", configOpen);
      if (!configOpen) {
        configDrawer.replaceChildren();
        return;
      }

      const settings = normalizeSettings(getSettings());
      const hiddenSet = new Set(settings.rightDockHiddenIds);
      const allSorted = sortAndFilterDockPlugins(cachedPlugins, settings, { includeHidden: true });

      const wrap = doc.createElement("div");
      wrap.className = "bp-dock-config-inner";

      const head = doc.createElement("div");
      head.className = "bp-dock-config-head";

      const headTitle = doc.createElement("span");
      headTitle.className = "bp-dock-config-title";
      headTitle.textContent = t("right.configTitle");

      const doneBtn = doc.createElement("button");
      doneBtn.type = "button";
      doneBtn.className = "bp-link-btn";
      doneBtn.textContent = t("right.configDone");
      doneBtn.addEventListener("click", () => {
        configOpen = false;
        renderConfigDrawer();
      });

      head.append(headTitle, doneBtn);
      wrap.append(head);

      const list = doc.createElement("div");
      list.className = "bp-dock-config-list";

      for (const plugin of allSorted) {
        const label = doc.createElement("label");
        label.className = "bp-dock-config-row";

        const checkbox = doc.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = !hiddenSet.has(plugin.id);
        checkbox.addEventListener("change", () => {
          const cur = normalizeSettings(getSettings());
          const nextHidden = new Set(cur.rightDockHiddenIds);
          if (checkbox.checked) nextHidden.delete(plugin.id);
          else nextHidden.add(plugin.id);
          void updateSettings({ ...cur, rightDockHiddenIds: [...nextHidden] });
        });

        const iconWrap = doc.createElement("span");
        iconWrap.className = "bp-pill-icon";
        if (plugin.iconUrl) {
          const img = doc.createElement("img");
          img.src = plugin.iconUrl;
          img.alt = "";
          img.width = 14;
          img.height = 14;
          iconWrap.append(img);
        } else {
          iconWrap.append(createPuzzleIcon(doc, 14));
        }

        const name = doc.createElement("span");
        name.className = "bp-dock-config-name";
        name.textContent = plugin.title;

        label.append(checkbox, iconWrap, name);
        list.append(label);
      }

      wrap.append(list);

      const reachableWebOnly = cachedWebOnly.filter((item) =>
        Boolean(
          doc.querySelector(
            `[data-cx-region="sidebar"] [data-sidebar-entry^="cx-ext-panel:${CSS.escape(item.id)}:"]`,
          ),
        ),
      );
      if (reachableWebOnly.length > 0) {
        const subHead = doc.createElement("div");
        subHead.className = "bp-dock-config-subhead";
        subHead.textContent = t("right.webOnlySection");

        const subHint = doc.createElement("p");
        subHint.className = "bp-dock-config-hint";
        subHint.textContent = t("right.webOnlyHint");

        const chipRow = doc.createElement("div");
        chipRow.className = "bp-dock-webonly-row";
        for (const item of reachableWebOnly) {
          const jumpBtn = doc.createElement("button");
          jumpBtn.type = "button";
          jumpBtn.className = "bp-chip-btn";
          jumpBtn.textContent = item.title;
          jumpBtn.addEventListener("click", () => {
            const realBtn = doc.querySelector(
              `[data-cx-region="sidebar"] [data-sidebar-entry^="cx-ext-panel:${CSS.escape(item.id)}:"]`,
            );
            if (realBtn instanceof HTMLElement) realBtn.click();
          });
          chipRow.append(jumpBtn);
        }
        wrap.append(subHead, subHint, chipRow);
      }

      configDrawer.replaceChildren(wrap);
    };

    const renderTabsBar = (visiblePlugins) => {
      tabsTrack.replaceChildren();
      for (const plugin of visiblePlugins) {
        const selected = plugin.id === activePluginId;
        const tabBtn = doc.createElement("button");
        tabBtn.type = "button";
        tabBtn.className = selected ? "bp-dock-tab is-active" : "bp-dock-tab";
        tabBtn.setAttribute("role", "tab");
        tabBtn.setAttribute("aria-selected", String(selected));
        tabBtn.dataset.bpDockTab = plugin.id;
        tabBtn.title = plugin.title;

        const iconBox = doc.createElement("span");
        iconBox.className = "bp-pill-icon";
        if (plugin.iconUrl) {
          const img = doc.createElement("img");
          img.src = plugin.iconUrl;
          img.alt = "";
          img.width = 15;
          img.height = 15;
          img.draggable = false;
          iconBox.append(img);
        } else {
          iconBox.append(createPuzzleIcon(doc, 14));
        }

        const label = doc.createElement("span");
        label.className = "bp-dock-tab-label";
        label.textContent = plugin.title;

        tabBtn.append(iconBox, label);
        tabBtn.addEventListener("click", () => {
          if (activePluginId === plugin.id && mountedKey) return;
          activePluginId = plugin.id;
          const cur = normalizeSettings(getSettings());
          if (cur.rightDockLastPluginId !== plugin.id) {
            void updateSettings({ ...cur, rightDockLastPluginId: plugin.id });
          }
          renderTabsBar(getVisiblePlugins());
          void ensureActivePluginMounted(false);
        });

        tabsTrack.append(tabBtn);
        if (selected) {
          tabBtn.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      }
    };

    const ensureActivePluginMounted = async (forceReload) => {
      if (viewSignal.aborted) return;
      const visiblePlugins = getVisiblePlugins();
      if (visiblePlugins.length === 0) {
        renderTabsBar([]);
        renderEmptyState(cachedPlugins.length > 0);
        return;
      }

      let target = visiblePlugins.find((p) => p.id === activePluginId);
      if (!target) {
        target = visiblePlugins[0];
        activePluginId = target.id;
      }

      renderTabsBar(visiblePlugins);
      syncDynamicTabTitle(target);

      const nextKey = `${target.id}:${target.activationId}:${target.digest}`;
      if (!forceReload && mountedKey === nextKey && activeMount) {
        return;
      }

      unmountActivePlugin();
      const seq = ++mountSeq;
      loadingPluginId = target.id;

      const loadingEl = doc.createElement("div");
      loadingEl.className = "bp-dock-loading";
      loadingEl.setAttribute("role", "status");
      loadingEl.textContent = t("right.loading");
      stage.replaceChildren(loadingEl);

      try {
        const handle = await mountIsolatedPluginPage({
          stageEl: stage,
          plugin: target,
          doc,
          getLocale: () => currentLocale,
          onLocaleSubscribe: (cb) => {
            localeSubscribers.add(cb);
            return () => localeSubscribers.delete(cb);
          },
          getColorScheme: () => currentScheme,
          onColorSchemeSubscribe: (cb) => {
            schemeSubscribers.add(cb);
            return () => schemeSubscribers.delete(cb);
          },
          t,
          parentSignal: viewSignal,
        });
        if (seq !== mountSeq || viewSignal.aborted) {
          handle.dispose();
          return;
        }
        activeMount = handle;
        mountedKey = nextKey;
        loadingPluginId = null;
      } catch (error) {
        if (seq !== mountSeq || viewSignal.aborted) return;
        loadingPluginId = null;
        renderErrorState(target, error);
      }
    };

    reloadBtn.addEventListener(
      "click",
      () => {
        void refreshCatalog(viewSignal).then(() => ensureActivePluginMounted(true));
      },
      { signal: viewSignal },
    );

    configBtn.addEventListener(
      "click",
      () => {
        configOpen = !configOpen;
        renderConfigDrawer();
      },
      { signal: viewSignal },
    );

    centerBtn.addEventListener("click", openMainPluginsCenter, { signal: viewSignal });

    const stopParams = tabContext.onParamsChange((nextParams) => {
      const requested =
        typeof nextParams?.pluginId === "string" ? nextParams.pluginId.trim() : "";
      if (!requested || requested === activePluginId) return;
      activePluginId = requested;
      const cur = normalizeSettings(getSettings());
      if (cur.rightDockLastPluginId !== requested) {
        void updateSettings({ ...cur, rightDockLastPluginId: requested });
      }
      void ensureActivePluginMounted(false);
    });

    const syncAppearance = () => {
      const nextLocale = detectLocale(doc);
      if (nextLocale !== currentLocale) {
        currentLocale = nextLocale;
        updateStaticLabels();
        for (const cb of [...localeSubscribers]) {
          try {
            cb(nextLocale);
          } catch {
            // 忽略目标插件回调异常。
          }
        }
        void refreshCatalog(viewSignal);
      }
      const nextScheme = detectColorScheme(container, doc);
      if (nextScheme !== currentScheme) {
        currentScheme = nextScheme;
        root.dataset.colorScheme = nextScheme;
        for (const cb of [...schemeSubscribers]) {
          try {
            cb(nextScheme);
          } catch {
            // 忽略目标插件回调异常。
          }
        }
      }
    };

    const hostThemeNode = container.closest?.("[data-cx-color-scheme]") || doc.body;
    const appearanceObserver = new MutationObserver(syncAppearance);
    if (hostThemeNode) {
      appearanceObserver.observe(hostThemeNode, {
        attributes: true,
        attributeFilter: ["data-cx-color-scheme", "data-ds-dark-theme", "lang"],
      });
    }
    if (doc.documentElement && doc.documentElement !== hostThemeNode) {
      appearanceObserver.observe(doc.documentElement, {
        attributes: true,
        attributeFilter: ["lang", "data-ds-dark-theme"],
      });
    }

    const viewUpdater = () => {
      if (viewSignal.aborted) return;
      updateStaticLabels();
      if (configOpen) renderConfigDrawer();
      const target = getVisiblePlugins().find((p) => p.id === activePluginId);
      syncDynamicTabTitle(target || null);
      if (loadingPluginId === null) {
        void ensureActivePluginMounted(false);
      }
    };
    activeViewUpdaters.add(viewUpdater);

    updateStaticLabels();
    if (cachedPlugins.length > 0) {
      void ensureActivePluginMounted(false);
    } else {
      const loadingEl = doc.createElement("div");
      loadingEl.className = "bp-dock-loading";
      loadingEl.textContent = t("right.loading");
      stage.replaceChildren(loadingEl);
      void refreshCatalog(viewSignal).then(() => ensureActivePluginMounted(false));
    }

    return () => {
      tabContext.signal.removeEventListener("abort", onTabAbort);
      if (!viewSignal.aborted) viewController.abort();
      activeViewUpdaters.delete(viewUpdater);
      appearanceObserver.disconnect();
      stopParams();
      unmountActivePlugin();
      if (typeof tabContext.setTitle === "function") {
        tabContext.setTitle(null);
      }
      root.remove();
    };
  }

  function syncRegistration() {
    if (api.signal.aborted) return;
    const settings = normalizeSettings(getSettings());
    const hasApi = Boolean(api.rightSidebar && typeof api.rightSidebar.registerTab === "function");
    const desiredKey =
      hasApi && settings.enableRightSidebarDock
        ? `on:${settings.pinRightSidebarStrip ? "pin" : "nopin"}`
        : "off";

    if (desiredKey !== lastRegisteredKey) {
      if (unregisterTab) {
        const disposePrev = unregisterTab;
        unregisterTab = null;
        disposePrev();
      }
      lastRegisteredKey = desiredKey;
      if (desiredKey !== "off") {
        unregisterTab = api.rightSidebar.registerTab({
          id: RIGHT_TAB_ID,
          title: { en: "Plugins", "zh-CN": "插件" },
          description: {
            en: "Browse enabled plugin pages side by side with your conversation",
            "zh-CN": "在会话旁原样浏览已启用的插件独立页，阅读报告时随时对照",
          },
          icon: RIGHT_DOCK_ICON_DATA_URL,
          showInGuide: true,
          pinInStrip: settings.pinRightSidebarStrip,
          keepMounted: true,
          multiple: false,
          render: renderRightSidebarTab,
        });
      }
    }

    for (const updater of [...activeViewUpdaters]) {
      updater({ reason: "settings" });
    }
  }

  const unsubEvents = subscribeHostExtensionsChanged(
    doc,
    () => {
      void refreshCatalog();
    },
    api.signal,
  );

  void refreshCatalog();
  syncRegistration();

  return {
    syncSettings: syncRegistration,
    refreshCatalog,
    openPlugin,
    getPlugins: () => [...cachedPlugins],
    dispose() {
      unsubEvents();
      if (unregisterTab) {
        const fn = unregisterTab;
        unregisterTab = null;
        fn();
      }
      activeViewUpdaters.clear();
    },
  };
}
