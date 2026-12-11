/**
 * 更好的插件（better-plugins）单元测试（基于 Node 原生 node:test，无需外部依赖）。
 * 覆盖：manifest.json 契约与统一标识、配置归一化、左栏/顶栏排序与三态、挂件静默、双语文案。
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import {
  BADGE_STYLE,
  DEFAULT_SETTINGS,
  EXTENSION_ID,
  MORE_MODE,
  PLUGIN_CENTER_TAB_ID,
  VISIBILITY,
  classifySidebarEntry,
  getEntryVisibility,
  getPluginTabVisibility,
  isWidgetHidden,
  normalizeEntryVisibility,
  normalizeLocalDevPaths,
  normalizeSettings,
  parsePluginTabButtonId,
  reorderIdList,
  sortAndFilterDockPlugins,
  sortItemsByOrder,
  withEntryVisibility,
  withPluginTabVisibility,
} from "../shared/schema.mjs";
import { createTranslator, normalizeLocale, pickLocalized } from "../shared/i18n.mjs";
import { extractEmbeddablePlugins } from "../web/right-plugin-dock.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

test("manifest.json 满足 manifestVersion 2 规范且全仓统一为 better-plugins", async () => {
  const manifest = JSON.parse(await readFile(path.join(ROOT, "manifest.json"), "utf8"));
  assert.equal(manifest.manifestVersion, 2);
  assert.equal(manifest.id, "better-plugins");
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.author, "Star-Ring");
  assert.equal(manifest.repository, "https://github.com/Star-Ring/better-plugins");
  assert.equal(EXTENSION_ID, "better-plugins");
  assert.equal(manifest.name.en, "Better Plugins");
  assert.equal(manifest.name["zh-CN"], "更好的插件");
  assert.equal(manifest.page.title.en, "Better Plugins");
  assert.equal(manifest.page.title["zh-CN"], "更好的插件");
  assert.ok(manifest.description.en.length > 0 && manifest.description["zh-CN"].length > 0);
  assert.ok(manifest.details.en.length > 0 && manifest.details["zh-CN"].length > 0);
  assert.deepEqual(manifest.categories, ["interface", "workflow"]);
  assert.equal(manifest.backend, undefined);
  assert.equal(manifest.widget, undefined);
  assert.equal(manifest.settingsSchema, undefined);
  assert.equal(manifest.page.apiVersion, 1);
  assert.equal(manifest.web.apiVersion, 1);

  const webCss = await readFile(path.join(ROOT, "web/style.css"), "utf8");
  assert.ok(webCss.includes("data-cx-ext-better-plugins-widget-muted"));
  assert.ok(webCss.includes("data-cx-ext-better-plugins-nav-ord-0"));
  assert.ok(webCss.includes("data-cx-ext-better-plugins-tab-ord-0"));
  assert.equal(webCss.includes("sidebar-plugin-dock"), false);
  assert.equal(webCss.includes("plugin-enhancer"), false);
});

test("本地目录不含宿主拒绝导入的不支持文件后缀（如 .gitkeep）", async () => {
  const allowedSuffix = /\.(?:js|mjs|cjs|css|json|png|jpe?g|webp|gif|woff2|md|txt|svg|ts|tsx|ya?ml)$/iu;
  const allowedBase = /^(?:licen[cs]e|notice|\.gitignore|\.gitattributes)$/iu;
  const badFiles = [];

  async function scan(dir, relPrefix = "") {
    for (const ent of await readdir(dir, { withFileTypes: true })) {
      if (ent.name === ".DS_Store" || ent.name === ".git") continue;
      const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        await scan(full, rel);
      } else if (!allowedSuffix.test(rel) && !allowedBase.test(ent.name)) {
        badFiles.push(rel);
      }
    }
  }
  await scan(ROOT);
  assert.deepEqual(badFiles, []);
});

test("classifySidebarEntry 能准确区分官方入口与插件入口", () => {
  const official = classifySidebarEntry("codexhost-plugins");
  assert.equal(official.isPlugin, false);
  assert.equal(official.extensionId, null);

  const pluginPanel = classifySidebarEntry("cx-ext-panel:skill-duck:main:duck");
  assert.equal(pluginPanel.isPlugin, true);
  assert.equal(pluginPanel.extensionId, "skill-duck");
  assert.equal(pluginPanel.placement, "main");
  assert.equal(pluginPanel.contributionId, "duck");
});

test("normalizeSettings、三态可见性与本地路径归一化正确", () => {
  const defaults = normalizeSettings(null);
  assert.equal(defaults.showPluginBadge, true);
  assert.equal(defaults.pinRightSidebarStrip, true);
  assert.equal(defaults.enableMoreMenu, true);
  assert.equal(defaults.muteAllWidgets, false);
  assert.equal(defaults.enablePluginTabBarEnhance, true);
  assert.equal(defaults.pluginBadgeStyle, BADGE_STYLE.ICON);
  assert.equal(defaults.moreMenuMode, MORE_MODE.POPOVER);
  assert.deepEqual(defaults.leftNavOrder, []);
  assert.deepEqual(defaults.hiddenWidgetIds, []);
  assert.deepEqual(defaults.pluginTabOrder, []);
  assert.deepEqual(defaults.localDevPaths, {});

  const folded = withEntryVisibility(defaults, "codexhost-roles", VISIBILITY.MORE);
  assert.equal(getEntryVisibility(folded, "codexhost-roles"), VISIBILITY.MORE);
  const restored = withEntryVisibility(folded, "codexhost-roles", VISIBILITY.SHOW);
  assert.equal(restored.entryVisibility["codexhost-roles"], undefined);

  assert.deepEqual(normalizeEntryVisibility({ a: "more", b: "show", c: "bad" }), { a: "more" });
  assert.deepEqual(
    normalizeLocalDevPaths({ "better-plugins": "  /Users/dev/better-plugins  ", bad: "   " }),
    { "better-plugins": "/Users/dev/better-plugins" },
  );
});

test("左侧导航与顶栏切页的排序工具与插件中心锁定保护正确", () => {
  const ids = ["a", "b", "c"];
  assert.deepEqual(reorderIdList(ids, "b", -1), ["b", "a", "c"]);
  assert.deepEqual(reorderIdList(ids, "b", 1), ["a", "c", "b"]);
  assert.deepEqual(reorderIdList(ids, "a", -1), ["a", "b", "c"]);

  const items = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  assert.deepEqual(
    sortItemsByOrder(items, ["c", "a"]).map((x) => x.id),
    ["c", "a", "b", "d"],
  );

  // 「插件中心」始终锁定为 show，无法被隐藏或折叠
  const attemptHideCenter = withPluginTabVisibility(
    DEFAULT_SETTINGS,
    PLUGIN_CENTER_TAB_ID,
    VISIBILITY.HIDE,
  );
  assert.equal(getPluginTabVisibility(attemptHideCenter, PLUGIN_CENTER_TAB_ID), VISIBILITY.SHOW);

  const foldedTab = withPluginTabVisibility(DEFAULT_SETTINGS, "focus-pomodoro", VISIBILITY.MORE);
  assert.equal(getPluginTabVisibility(foldedTab, "focus-pomodoro"), VISIBILITY.MORE);

  assert.deepEqual(parsePluginTabButtonId(":r1:-center"), {
    id: PLUGIN_CENTER_TAB_ID,
    isCenter: true,
  });
  assert.deepEqual(parsePluginTabButtonId(":r1:-page-focus-pomodoro"), {
    id: "focus-pomodoro",
    isCenter: false,
  });
  assert.equal(parsePluginTabButtonId("unrelated-id"), null);
});

test("isWidgetHidden 正确响应全局专注静默与逐项隐藏", () => {
  assert.equal(isWidgetHidden(DEFAULT_SETTINGS, "focus-pomodoro"), false);
  assert.equal(
    isWidgetHidden({ ...DEFAULT_SETTINGS, muteAllWidgets: true }, "focus-pomodoro"),
    true,
  );
  assert.equal(
    isWidgetHidden({ ...DEFAULT_SETTINGS, hiddenWidgetIds: ["text-generator"] }, "text-generator"),
    true,
  );
  assert.equal(
    isWidgetHidden({ ...DEFAULT_SETTINGS, hiddenWidgetIds: ["text-generator"] }, "focus-pomodoro"),
    false,
  );
});

test("sortAndFilterDockPlugins 与 extractEmbeddablePlugins 排除自身并区分能力", () => {
  const plugins = [
    { id: "skill-duck", title: "技能鸭" },
    { id: "focus-pomodoro", title: "专注番茄钟" },
    { id: "second-brain", title: "第二大脑" },
  ];
  const settings = {
    ...DEFAULT_SETTINGS,
    rightDockHiddenIds: ["focus-pomodoro"],
    rightDockOrder: ["second-brain", "skill-duck"],
  };
  assert.deepEqual(
    sortAndFilterDockPlugins(plugins, settings).map((p) => p.id),
    ["second-brain", "skill-duck"],
  );

  const fakeDoc = { baseURI: "http://127.0.0.1:4418/" };
  const snapshot = {
    extensions: [
      {
        id: EXTENSION_ID,
        activationId: "act-self",
        digest: "dig-self",
        manifest: {
          name: { en: "Better Plugins", "zh-CN": "更好的插件" },
          page: { apiVersion: 1, entry: "page/index.mjs" },
        },
      },
      {
        id: "focus-pomodoro",
        activationId: "act-1",
        digest: "dig-1",
        manifest: {
          version: "1.0.0",
          name: { en: "Pomodoro", "zh-CN": "专注番茄钟" },
          description: { en: "Timer", "zh-CN": "计时器" },
          icon: "assets/icon.png",
          page: { apiVersion: 1, entry: "page/index.mjs", style: "page/style.css" },
        },
      },
      {
        id: "ch-context",
        activationId: "act-2",
        digest: "dig-2",
        manifest: {
          version: "1.2.0",
          name: { en: "Context Insights", "zh-CN": "上下文洞察" },
          web: { apiVersion: 1, entry: "web/index.mjs" },
        },
      },
    ],
  };

  const { embeddable, webOnly } = extractEmbeddablePlugins(snapshot, "zh-CN", fakeDoc);
  assert.equal(embeddable.length, 1);
  assert.equal(embeddable[0].id, "focus-pomodoro");
  assert.equal(webOnly.length, 1);
  assert.equal(webOnly[0].id, "ch-context");
});

test("i18n 语言归一化、插值与双语解析正常", () => {
  assert.equal(normalizeLocale("zh-Hans-CN"), "zh-CN");
  assert.equal(normalizeLocale("en-US"), "en");
  assert.equal(pickLocalized({ en: "Better Plugins", "zh-CN": "更好的插件" }, "zh-CN"), "更好的插件");
  const tZh = createTranslator("zh-CN");
  assert.equal(tZh("page.reloadSuccess", { version: "1.0.0" }), "已重载 v1.0.0");
});
