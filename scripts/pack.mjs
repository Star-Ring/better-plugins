#!/usr/bin/env node
/**
 * 打包与清单校验脚本：
 * 1. 校验 manifest.json（manifestVersion: 2）、入口文件存在性及图标/截图体积上限；
 * 2. 打包生成根级包含 manifest.json 的标准 .zip 发行包（输出为 better-plugins-<version>.zip）。
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, rm, stat } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const MANIFEST_PATH = path.join(ROOT, "manifest.json");

const LIMITS = {
  icon: 128 * 1024,
  screenshot: 512 * 1024,
  screenshotsTotal: 2 * 1024 * 1024,
  zip: 64 * 1024 * 1024,
};

const ID_PATTERN = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
const VALID_CATEGORIES = new Set([
  "appearance",
  "interface",
  "workflow",
  "analytics",
  "integrations",
  "tools",
]);

async function assertFile(relPath) {
  const full = path.join(ROOT, relPath);
  const info = await stat(full);
  if (!info.isFile()) {
    throw new Error(`期望为文件：${relPath}`);
  }
  return info.size;
}

async function main() {
  const manifest = JSON.parse(await readFile(MANIFEST_PATH, "utf8"));

  if (manifest.manifestVersion !== 2) {
    throw new Error("manifestVersion 必须为 2");
  }
  if (!ID_PATTERN.test(manifest.id || "") || manifest.id.length > 128) {
    throw new Error(`扩展 id 不符合规范：${manifest.id}`);
  }
  if (!manifest.name?.en?.trim() || !manifest.name?.["zh-CN"]?.trim()) {
    throw new Error("name 必须同时包含非空 en 与 zh-CN");
  }
  if (!manifest.description?.en?.trim() || !manifest.description?.["zh-CN"]?.trim()) {
    throw new Error("description 必须同时包含非空 en 与 zh-CN");
  }
  if (!Array.isArray(manifest.categories) || manifest.categories.length === 0) {
    throw new Error("categories 不能为空");
  }
  for (const cat of manifest.categories) {
    if (!VALID_CATEGORIES.has(cat)) {
      throw new Error(`非法分类：${cat}`);
    }
  }

  // 校验声明的前端入口文件均存在
  for (const entryPath of [
    manifest.page?.entry,
    manifest.page?.style,
    manifest.web?.entry,
    manifest.web?.style,
  ]) {
    if (entryPath) await assertFile(entryPath);
  }

  const includePaths = ["manifest.json", "README.md", "shared", "web", "page"];

  if (manifest.icon) {
    const iconBytes = await assertFile(manifest.icon);
    if (iconBytes > LIMITS.icon) {
      throw new Error(`图标超出 128 KiB 限制：${manifest.icon} (${iconBytes} B)`);
    }
    includePaths.push(manifest.icon);
  }

  let totalShotBytes = 0;
  const screenshots = Array.isArray(manifest.screenshots) ? manifest.screenshots : [];
  if (screenshots.length > 4) {
    throw new Error(`screenshots 最多 4 张，当前为 ${screenshots.length}`);
  }
  for (const shot of screenshots) {
    const bytes = await assertFile(shot);
    if (bytes > LIMITS.screenshot) {
      throw new Error(`单张截图超出 512 KiB 限制：${shot} (${bytes} B)`);
    }
    totalShotBytes += bytes;
    if (!includePaths.includes(shot)) includePaths.push(shot);
  }
  if (totalShotBytes > LIMITS.screenshotsTotal) {
    throw new Error(`截图总大小超出 2 MiB 限制：${totalShotBytes} B`);
  }

  const outDir = path.resolve(ROOT, "..");
  const zipName = `${manifest.id}-${manifest.version}.zip`;
  const zipPath = path.join(outDir, zipName);
  await rm(zipPath, { force: true });

  execFileSync("zip", ["-rq", zipPath, ...includePaths, "-x", "*.DS_Store", "*/.DS_Store"], {
    cwd: ROOT,
    stdio: "inherit",
  });

  const zipBuf = await readFile(zipPath);
  if (zipBuf.length > LIMITS.zip) {
    throw new Error(`ZIP 超出 64 MiB 限制：${zipBuf.length} B`);
  }
  const sha256 = createHash("sha256").update(zipBuf).digest("hex");
  const listing = execFileSync("unzip", ["-l", zipPath], { encoding: "utf8" });

  console.log(`\n✅ 打包完成：${zipPath}`);
  console.log(`   大小：${(zipBuf.length / 1024).toFixed(1)} KiB`);
  console.log(`   SHA-256：${sha256}\n`);
  console.log(listing);
}

main().catch((error) => {
  console.error("❌ 打包校验失败:", error?.message || error);
  process.exit(1);
});
