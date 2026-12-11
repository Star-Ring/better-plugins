/**
 * 同源共享 Host 扩展 RPC 封装与事件流订阅。
 * 复用 CH Web / CodexHost Desktop Shell 的 `POST api/ch/v1/rpc` 通道，
 * 支持子路径部署与 Relay 代理（基于 document.baseURI 解析相对地址）。
 */

const HOST_ASSETS_PREFIX = "/api/extensions/assets/";
const STREAM_KEY = Symbol.for("codexhost.host-extension-events.v1");
const BROADCAST_CHANNEL_NAME = "codexhost:host-extensions-events:v1";

/** 解析相对 document.baseURI 的绝对 URL。 */
export function resolveRelativeUrl(rawPath, doc = globalThis.document) {
  const baseUri = doc?.baseURI;
  if (typeof baseUri === "string" && baseUri.length > 0) {
    try {
      return new URL(String(rawPath).replace(/^\/+/u, ""), baseUri).href;
    } catch {
      // 回退到原始路径。
    }
  }
  return rawPath;
}

/** 解析指定扩展激活代次内的公开静态资源 URL。 */
export function resolveExtensionAssetUrl(identity, relPath, doc = globalThis.document) {
  const { id, activationId, digest } = identity;
  const encoded = String(relPath)
    .split("/")
    .filter((segment) => segment.length > 0)
    .map(encodeURIComponent)
    .join("/");
  const raw = `${HOST_ASSETS_PREFIX}${encodeURIComponent(id)}/${encodeURIComponent(activationId)}/${encodeURIComponent(digest)}/${encoded}`;
  return resolveRelativeUrl(raw, doc);
}

/** 调用同源 `POST api/ch/v1/rpc`。 */
export async function callHostRpc(method, params = {}, signal, doc = globalThis.document) {
  const url = resolveRelativeUrl("api/ch/v1/rpc", doc);
  const response = await fetch(url, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ method, params }),
    ...(signal ? { signal } : {}),
  });

  const payload = await response.json().catch(() => undefined);
  if (payload?.error) {
    const err = new Error(payload.error.message || `RPC error (${response.status})`);
    err.code = payload.error.code ?? response.status;
    err.status = response.status;
    throw err;
  }
  if (!response.ok) {
    const err = new Error(`HTTP ${response.status}`);
    err.code = response.status;
    err.status = response.status;
    throw err;
  }
  return payload?.result;
}

/** 获取当前已启用扩展运行态快照。 */
export async function fetchExtensionsSnapshot(signal, doc = globalThis.document) {
  return callHostRpc("codexhost/extensions/snapshot", {}, signal, doc);
}

/** 获取全部已安装扩展清单、运行态（backendState）与配置修订号。 */
export async function fetchExtensionsList(signal, doc = globalThis.document) {
  try {
    return await callHostRpc("codexhost/extensions/list", { includeOperations: true }, signal, doc);
  } catch (error) {
    if (error?.code === -32602) {
      return callHostRpc("codexhost/extensions/list", {}, signal, doc);
    }
    throw error;
  }
}

/** 启用或禁用指定已安装扩展。 */
export async function setExtensionEnabled(
  id,
  enabled,
  expectedRevision,
  signal,
  doc = globalThis.document,
) {
  const method = enabled ? "codexhost/extensions/enable" : "codexhost/extensions/disable";
  return callHostRpc(method, { id, expectedRevision }, signal, doc);
}

/** 从本机目录原地热重载（更新）指定扩展。 */
export async function updateExtensionFromLocalDir(
  id,
  expectedDigest,
  localDir,
  signal,
  doc = globalThis.document,
) {
  return callHostRpc(
    "codexhost/extensions/update",
    {
      id,
      expectedDigest,
      source: { type: "localDir", localDir: String(localDir).trim() },
    },
    signal,
    doc,
  );
}

/** 读取指定扩展的共享 Host settings.json。 */
export async function fetchExtensionSettings(id, activationId, signal, doc = globalThis.document) {
  return callHostRpc("codexhost/extensions/settings/get", { id, activationId }, signal, doc);
}

/** 写入指定扩展的共享 Host settings.json（含乐观修订号冲突检查）。 */
export async function saveExtensionSettings(
  id,
  activationId,
  expectedSettingsRevision,
  values,
  signal,
  doc = globalThis.document,
) {
  return callHostRpc(
    "codexhost/extensions/settings/set",
    { id, activationId, expectedSettingsRevision, values },
    signal,
    doc,
  );
}

/** 调用指定扩展的单实例 Node 后端方法。 */
export async function invokeExtensionBackend(
  id,
  activationId,
  method,
  params,
  signal,
  doc = globalThis.document,
) {
  const reply = await callHostRpc(
    "codexhost/extensions/backend/invoke",
    {
      id,
      activationId,
      method,
      ...(params === undefined ? {} : { params }),
    },
    signal,
    doc,
  );
  return reply?.result;
}

/** 判断是否为设置修订号冲突错误。 */
export function isRevisionConflictError(error) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /revision|conflict|stale/iu.test(message);
}

/** 深拷贝 JSON 可序列化对象。 */
export function cloneJson(value) {
  if (value === null || value === undefined || typeof value !== "object") return value;
  try {
    return structuredClone(value);
  } catch {
    return JSON.parse(JSON.stringify(value));
  }
}

/**
 * 订阅宿主扩展变更通知（复用宿主共享事件流 + 跨标签 BroadcastChannel，不额外占用 HTTP 连接）。
 */
export function subscribeHostExtensionsChanged(doc, onChanged, signal) {
  const cleanups = [];
  let disposed = false;
  const trigger = () => {
    if (disposed || signal?.aborted) return;
    try {
      onChanged();
    } catch (error) {
      console.error("[better-plugins] extensions-changed listener failed", error);
    }
  };

  // 1) 同文档复用宿主共享事件流（零额外连接）
  const sharedStream = doc?.[STREAM_KEY];
  if (sharedStream && typeof sharedStream.subscribe === "function") {
    try {
      const unsub = sharedStream.subscribe({
        onExtensionsChanged: trigger,
        onReconnect: trigger,
      });
      if (typeof unsub === "function") cleanups.push(unsub);
    } catch {
      // 忽略版本差异。
    }
  }

  // 2) 跨标签页广播兜底
  if (typeof BroadcastChannel === "function") {
    try {
      const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      const onMessage = (event) => {
        const type = event?.data?.type;
        if (type === "extensions-changed" || type === "reconnect") {
          trigger();
        }
      };
      channel.addEventListener("message", onMessage);
      cleanups.push(() => {
        channel.removeEventListener("message", onMessage);
        channel.close();
      });
    } catch {
      // 忽略受限上下文。
    }
  }

  // 3) 页面切回可见时轻量对账
  const onVisibility = () => {
    if (doc?.visibilityState === "visible") trigger();
  };
  doc?.addEventListener?.("visibilitychange", onVisibility);
  cleanups.push(() => doc?.removeEventListener?.("visibilitychange", onVisibility));

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const fn of cleanups.splice(0).reverse()) {
      try {
        fn();
      } catch {
        // 忽略清理异常。
      }
    }
  };

  if (signal) {
    if (signal.aborted) {
      dispose();
    } else {
      signal.addEventListener("abort", dispose, { once: true });
      cleanups.push(() => signal.removeEventListener("abort", dispose));
    }
  }

  return dispose;
}
