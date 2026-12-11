/**
 * 统一矢量图标与 Data URL 资源（无外链、匹配 CodexHost 原生线性风格）。
 */

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * 右侧栏「插件」标签与「开始」页胶囊图标（data:image/svg+xml，符合宿主图标白名单）。
 * 配色参考右侧栏内置胶囊图标的柔彩双层描边风格。
 */
export const RIGHT_DOCK_ICON_DATA_URL =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">' +
      '<rect x="2.6" y="3.2" width="18.8" height="17.6" rx="4.4" fill="#6366f1" fill-opacity="0.13" stroke="#5b5ce6" stroke-width="1.75"/>' +
      '<path d="M9.4 3.4v17.2" stroke="#5b5ce6" stroke-width="1.5" stroke-opacity="0.72"/>' +
      '<rect x="5" y="7" width="2.2" height="2.2" rx="0.7" fill="#5b5ce6"/>' +
      '<rect x="5" y="11" width="2.2" height="2.2" rx="0.7" fill="#5b5ce6" fill-opacity="0.65"/>' +
      '<rect x="5" y="15" width="2.2" height="2.2" rx="0.7" fill="#5b5ce6" fill-opacity="0.4"/>' +
      '<path d="M13.3 9.2h4.4a1.1 1.1 0 0 1 1.1 1.1v1.1a1.3 1.3 0 0 1 0 2.4v1.1a1.1 1.1 0 0 1-1.1 1.1h-4.4a1.1 1.1 0 0 1-1.1-1.1v-4.6a1.1 1.1 0 0 1 1.1-1.1Z" fill="#5b5ce6" fill-opacity="0.22" stroke="#5b5ce6" stroke-width="1.45" stroke-linejoin="round"/>' +
      "</svg>",
  );

/** 创建安全 SVG 元素节点。 */
export function createSvgIcon(doc, paths, { size = 16, viewBox = "0 0 16 16", strokeWidth = 1.45 } = {}) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(strokeWidth));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  for (const item of paths) {
    const el = doc.createElementNS(SVG_NS, item.tag || "path");
    for (const [k, v] of Object.entries(item)) {
      if (k === "tag") continue;
      el.setAttribute(k, String(v));
    }
    svg.append(el);
  }
  return svg;
}

/** 左侧与顶栏「更多」三点图标。 */
export function createMoreEntryIcon(doc, size = 16) {
  return createSvgIcon(
    doc,
    [
      { tag: "circle", cx: 3.5, cy: 8, r: 1.1, fill: "currentColor", stroke: "none" },
      { tag: "circle", cx: 8, cy: 8, r: 1.1, fill: "currentColor", stroke: "none" },
      { tag: "circle", cx: 12.5, cy: 8, r: 1.1, fill: "currentColor", stroke: "none" },
    ],
    { size },
  );
}

/** 极简拼图图标（用于标识插件来源与默认插件占位图标）。 */
export function createPuzzleIcon(doc, size = 14) {
  return createSvgIcon(
    doc,
    [
      {
        d: "M6.2 2.4a1.3 1.3 0 1 1 2.6 0v.6h2.2a1 1 0 0 1 1 1v2.2h.6a1.3 1.3 0 1 1 0 2.6H12V11a1 1 0 0 1-1 1H8.8v-.5a1.3 1.3 0 1 0-2.6 0v.5H4a1 1 0 0 1-1-1V8.8h.5a1.3 1.3 0 1 0 0-2.6H3V4a1 1 0 0 1 1-1h2.2v-.6Z",
      },
    ],
    { size, strokeWidth: 1.3 },
  );
}

/** 右箭头（浮层展开指示）。 */
export function createChevronRightIcon(doc, size = 14) {
  return createSvgIcon(doc, [{ d: "M6 3.75L10.25 8L6 12.25" }], { size, strokeWidth: 1.45 });
}

/** 下箭头（内联折叠与顶栏更多指示）。 */
export function createChevronDownIcon(doc, size = 14) {
  return createSvgIcon(doc, [{ d: "M3.75 6L8 10.25L12.25 6" }], { size, strokeWidth: 1.45 });
}

/** 滑块 / 自定义设置图标（14px 下清晰利落的横向调节杆）。 */
export function createSlidersIcon(doc, size = 14) {
  return createSvgIcon(
    doc,
    [
      { d: "M2.5 4.25h2.25M8.25 4.25h5.25" },
      { tag: "circle", cx: 6.5, cy: 4.25, r: 1.5 },
      { d: "M2.5 8h6.25M12.25 8h1.25" },
      { tag: "circle", cx: 10.5, cy: 8, r: 1.5 },
      { d: "M2.5 11.75h2.25M8.25 11.75h5.25" },
      { tag: "circle", cx: 6.5, cy: 11.75, r: 1.5 },
    ],
    { size, strokeWidth: 1.35 },
  );
}

/** 刷新 / 热重载图标。 */
export function createRefreshIcon(doc, size = 14) {
  return createSvgIcon(
    doc,
    [
      { d: "M13 8a5 5 0 1 1-1.35-3.42" },
      { d: "M13 3.2v2.7h-2.7" },
    ],
    { size, strokeWidth: 1.4 },
  );
}

/** 外链 / 打开主工作区图标。 */
export function createExternalIcon(doc, size = 14) {
  return createSvgIcon(
    doc,
    [
      { d: "M9.5 2.75h3.75v3.75" },
      { d: "M7.5 8.5l5.75-5.75" },
      { d: "M11.75 9.25v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" },
    ],
    { size, strokeWidth: 1.35 },
  );
}

/** 侧栏分屏打开图标。 */
export function createSplitDockIcon(doc, size = 14) {
  return createSvgIcon(
    doc,
    [
      { tag: "rect", x: 2.25, y: 2.75, width: 11.5, height: 10.5, rx: 2 },
      { d: "M9.25 2.75v10.5" },
    ],
    { size, strokeWidth: 1.35 },
  );
}

/** 勾选图标。 */
export function createCheckIcon(doc, size = 14) {
  return createSvgIcon(doc, [{ d: "M3.25 8.25L6.5 11.5L12.75 4.75" }], { size, strokeWidth: 1.6 });
}

/** 左返回箭头。 */
export function createArrowLeftIcon(doc, size = 14) {
  return createSvgIcon(doc, [{ d: "M10.25 3.75L6 8l4.25 4.25" }], { size, strokeWidth: 1.5 });
}

/** 眼睛隐藏 / 专注静默图标。 */
export function createEyeOffIcon(doc, size = 14) {
  return createSvgIcon(
    doc,
    [
      { d: "M2.25 2.25l11.5 11.5" },
      { d: "M6.5 6.6a2 2 0 0 0 2.9 2.9" },
      { d: "M4.1 4.8C2.8 5.7 2 7 1.75 8c.9 2.5 3.3 4.25 6.25 4.25 1.1 0 2.1-.25 3-.7" },
      { d: "M12.5 10.5c.8-.7 1.4-1.5 1.75-2.5-.9-2.5-3.3-4.25-6.25-4.25-.5 0-1 .06-1.45.17" },
    ],
    { size, strokeWidth: 1.35 },
  );
}

/** 眼睛可见图标。 */
export function createEyeIcon(doc, size = 14) {
  return createSvgIcon(
    doc,
    [
      { d: "M1.75 8C2.65 5.5 5.05 3.75 8 3.75S13.35 5.5 14.25 8c-.9 2.5-3.3 4.25-6.25 4.25S2.65 10.5 1.75 8Z" },
      { tag: "circle", cx: 8, cy: 8, r: 1.85 },
    ],
    { size, strokeWidth: 1.35 },
  );
}

/** 复制图标。 */
export function createCopyIcon(doc, size = 14) {
  return createSvgIcon(
    doc,
    [
      { tag: "rect", x: 5.5, y: 5.5, width: 7.5, height: 7.5, rx: 1.5 },
      { d: "M3.5 10.5H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5" },
    ],
    { size, strokeWidth: 1.35 },
  );
}
