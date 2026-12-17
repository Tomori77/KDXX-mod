/* 口袋修仙 · Mod 编辑台 —— 备份（本地服务优先，浏览器 IndexedDB 兜底）与目录句柄记忆 */
(function () {
  const ME = (window.ME = window.ME || {});
  const IDB_NAME = "kdxx-mod-editor";
  const IDB_VERSION = 1;

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("IndexedDB 不可用"));
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
        if (!db.objectStoreNames.contains("backups")) db.createObjectStore("backups");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(store, key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readonly");
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbSet(store, key, value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbDel(store, key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function nowStamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  }

  async function apiJson(url, options) {
    const res = await fetch(url, options);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && data.ok === false) throw new Error(data.error || "请求失败");
    return data;
  }

  async function serverAvailable() {
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      if (!res.ok) return null;
      const data = await res.json();
      return data && data.ok ? data : null;
    } catch (e) {
      return null;
    }
  }

  async function idbEnsureBackup(payload) {
    const key = payload.modKey || "unknown-mod";
    let list = (await idbGet("backups", key)) || [];
    if (!Array.isArray(list)) list = [];
    if (list.length > 0) {
      const latest = list[list.length - 1];
      return {
        ok: true,
        mode: "browser",
        created: false,
        existing: true,
        modKey: key,
        backupRoot: "浏览器本地备份（IndexedDB）",
        modDir: "浏览器本地备份 / " + key,
        snapshot: latest.snap,
        createdAt: latest.createdAt,
        fileCount: Object.keys(latest.files || {}).length,
        reason: latest.reason || "auto",
      };
    }
    const snap = nowStamp();
    const item = {
      snap,
      createdAt: new Date().toISOString(),
      reason: payload.reason || "auto",
      modId: payload.modId || "",
      modName: payload.modName || "",
      version: payload.version || "",
      files: payload.files || {},
    };
    list.push(item);
    await idbSet("backups", key, list);
    return {
      ok: true,
      mode: "browser",
      created: true,
      existing: false,
      modKey: key,
      backupRoot: "浏览器本地备份（IndexedDB）",
      modDir: "浏览器本地备份 / " + key,
      snapshot: snap,
      createdAt: item.createdAt,
      fileCount: Object.keys(item.files).length,
      reason: item.reason,
    };
  }

  async function ensureBackup(payload) {
    try {
      const data = await apiJson("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, force: false, reason: "auto" }),
      });
      data.mode = "server";
      return data;
    } catch (e) {
      return await idbEnsureBackup(payload);
    }
  }

  async function manualBackup(payload) {
    try {
      const data = await apiJson("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, force: true, reason: "manual" }),
      });
      data.mode = "server";
      return data;
    } catch (e) {
      const key = payload.modKey || "unknown-mod";
      let list = (await idbGet("backups", key)) || [];
      if (!Array.isArray(list)) list = [];
      const snap = nowStamp();
      const item = {
        snap,
        createdAt: new Date().toISOString(),
        reason: "manual",
        modId: payload.modId || "",
        modName: payload.modName || "",
        version: payload.version || "",
        files: payload.files || {},
      };
      list.push(item);
      await idbSet("backups", key, list);
      return {
        ok: true,
        mode: "browser",
        created: true,
        modKey: key,
        backupRoot: "浏览器本地备份（IndexedDB）",
        modDir: "浏览器本地备份 / " + key,
        snapshot: snap,
        createdAt: item.createdAt,
        fileCount: Object.keys(item.files).length,
        reason: "manual",
      };
    }
  }

  async function listBackups(modKey) {
    try {
      const data = await apiJson(`/api/backups?mod=${encodeURIComponent(modKey)}`);
      data.mode = "server";
      return data;
    } catch (e) {
      const list = (await idbGet("backups", modKey)) || [];
      const snapshots = (Array.isArray(list) ? list : []).map((x) => ({
        snap: x.snap,
        createdAt: x.createdAt,
        reason: x.reason,
        fileCount: Object.keys(x.files || {}).length,
        modName: x.modName || "",
        version: x.version || "",
      }));
      return {
        ok: true,
        mode: "browser",
        modKey,
        backupRoot: "浏览器本地备份（IndexedDB）",
        modDir: "浏览器本地备份 / " + modKey,
        snapshots,
      };
    }
  }

  async function getSnapshot(modKey, snap) {
    try {
      const data = await apiJson(`/api/backup-snapshot?mod=${encodeURIComponent(modKey)}&snap=${encodeURIComponent(snap)}`);
      data.mode = "server";
      return data;
    } catch (e) {
      const list = (await idbGet("backups", modKey)) || [];
      const found = (Array.isArray(list) ? list : []).find((x) => x.snap === snap);
      if (!found) throw new Error("找不到该备份快照");
      return { ok: true, mode: "browser", files: found.files || {}, meta: found };
    }
  }

  async function saveHandle(handle) {
    try {
      await idbSet("kv", "modHandle", handle);
    } catch (e) {
      /* ignore */
    }
  }

  async function getSavedHandle() {
    try {
      return await idbGet("kv", "modHandle");
    } catch (e) {
      return null;
    }
  }

  async function saveLastModInfo(info) {
    try {
      await idbSet("kv", "lastModInfo", info);
    } catch (e) {
      /* ignore */
    }
  }

  async function getLastModInfo() {
    try {
      return await idbGet("kv", "lastModInfo");
    } catch (e) {
      return null;
    }
  }

  ME.backup = {
    serverAvailable,
    ensureBackup,
    manualBackup,
    listBackups,
    getSnapshot,
    saveHandle,
    getSavedHandle,
    saveLastModInfo,
    getLastModInfo,
    nowStamp,
  };
})();
