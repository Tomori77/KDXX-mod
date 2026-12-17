/* 口袋修仙 · Mod 编辑台 —— 界面交互、编辑、保存与备份流程 */
(function () {
  const ME = window.ME;
  const { el } = ME.ui;
  const T = ME.t;
  const $ = (id) => document.getElementById(id);

  const state = {
    model: null,
    serverInfo: null,
    nav: { type: "welcome" },
    selected: null, // { kind: "item" | "stall" | "file" | "manifest", path }
    tab: "form",
    search: "",
    backupStatus: null,
    coverUrl: null,
    coverOverride: null,
    coverIsOverride: false,
    iconCache: new Map(),
    iconPromises: new Map(),
    rawDraft: new Map(),
    rawErrors: new Map(),
    indexTimer: null,
    backupsData: null,
  };

  /* ---------------- 基础工具 ---------------- */

  function hasOwn(obj, k) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, k);
  }

  function isPlainObject(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }

  function shortLabel(text, max) {
    const s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    return s.length > max ? s.slice(0, max) + "…" : s;
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function fmtTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }

  function reasonLabel(reason) {
    if (reason === "auto") return "自动备份（首次打开）";
    if (reason === "manual") return "手动备份";
    if (reason === "pre-restore") return "恢复前自动备份";
    return reason || "备份";
  }

  function setOrDelete(obj, key, value) {
    if (value === undefined) delete obj[key];
    else obj[key] = value;
  }

  function badge(text, cls, title) {
    const b = el("span", { class: "badge" + (cls ? " " + cls : ""), text: String(text) });
    if (title) b.title = title;
    return b;
  }

  function catLabel(cat) {
    if (cat === "__delete") return "删除声明";
    if (cat === "unknown") return "未分类（缺少/未知类别）";
    return T.categoryLabel(cat);
  }

  function catSort(a, b) {
    if (a === "__delete") return 1;
    if (b === "__delete") return -1;
    const order = T.categoryOrder();
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    const va = ia < 0 ? 100 : ia;
    const vb = ib < 0 ? 100 : ib;
    if (va !== vb) return va - vb;
    return catLabel(a).localeCompare(catLabel(b), "zh-CN");
  }

  function toast(message, type, ms) {
    const node = el("div", { class: "toast" + (type && type !== "ok" ? " " + type : ""), text: String(message) });
    $("toasts").append(node);
    setTimeout(() => {
      node.classList.add("out");
      setTimeout(() => node.remove(), 300);
    }, ms || (type === "error" ? 5200 : 3200));
  }

  function showLoading(text) {
    $("loading-text").textContent = text || "处理中…";
    $("loading").hidden = false;
  }

  function hideLoading() {
    $("loading").hidden = true;
  }

  /* ---------------- 弹窗 ---------------- */

  function openModal(opts) {
    const root = $("modal-root");
    const backdrop = el("div", { class: "modal-backdrop" });
    const modal = el("div", { class: "modal" + (opts.wide ? " wide" : "") });
    const head = el("div", { class: "modal-head" });
    head.append(el("h3", { text: opts.title || "" }));
    const closeBtn = el("button", { class: "modal-close", type: "button", text: "×", title: "关闭" });
    head.append(closeBtn);

    const body = el("div", { class: "modal-body" });
    if (typeof opts.body === "string") body.innerHTML = opts.body;
    else if (opts.body) body.append(opts.body);

    const actionsEl = el("div", { class: "modal-actions" });
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener("keydown", onKey);
      backdrop.remove();
      if (opts.onClose) opts.onClose();
    };
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    closeBtn.addEventListener("click", close);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close();
    });
    document.addEventListener("keydown", onKey);

    (opts.actions || []).forEach((a) => {
      const btn = el("button", { class: "btn " + (a.class || ""), type: "button", text: a.label });
      btn.addEventListener("click", () => {
        try {
          const res = a.onClick ? a.onClick(close) : undefined;
          if (res && typeof res.then === "function") res.catch((e) => toast("操作失败：" + (e && e.message ? e.message : e), "error"));
        } catch (e) {
          toast("操作失败：" + (e && e.message ? e.message : e), "error");
        }
        if (a.closeOnClick !== false) close();
      });
      actionsEl.append(btn);
    });

    modal.append(head, body);
    if ((opts.actions || []).length) modal.append(actionsEl);
    backdrop.append(modal);
    root.append(backdrop);
    return { close, bodyEl: body, modal };
  }

  function confirmDialog(title, bodyNode, opts) {
    const o = opts || {};
    return new Promise((resolve) => {
      let settled = false;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        resolve(v);
      };
      openModal({
        title,
        body: bodyNode,
        actions: [
          { label: "取消", class: "ghost", onClick: () => finish(false) },
          { label: o.confirmLabel || "确认", class: o.danger ? "danger" : "gold", onClick: () => finish(true) },
        ],
        onClose: () => finish(false),
      });
    });
  }

  function alertDialog(title, bodyNode, opts) {
    const o = opts || {};
    return openModal({
      title,
      body: bodyNode,
      wide: !!o.wide,
      actions: [{ label: o.confirmLabel || "知道了", class: "gold" }],
    });
  }

  /* ---------------- 启动与环境检查 ---------------- */

  async function init() {
    bindEvents();
    checkResume();
    const info = await ME.backup.serverAvailable();
    state.serverInfo = info;
    const env = $("welcome-env");
    if (info) {
      env.textContent = `本地备份服务已连接 · 备份目录：${info.backupRoot}`;
      env.style.color = "var(--jade)";
      env.style.background = "var(--jade-dim)";
    } else {
      env.textContent = "未检测到本地备份服务：直接打开 index.html 时无法写入同级「Mod-Editor-备份」文件夹；请双击 Mod-Editor\\启动.bat 启动。";
      env.hidden = false;
    }
    if (!window.showDirectoryPicker) {
      env.hidden = false;
      env.textContent = "当前浏览器不支持直接读写文件夹：请使用 Edge 或 Chrome，通过 Mod-Editor\\启动.bat 打开页面。";
    }
  }

  function bindEvents() {
    $("btn-open").addEventListener("click", pickMod);
    $("btn-open-welcome").addEventListener("click", pickMod);
    $("btn-resume").addEventListener("click", resumeMod);
    $("btn-save").addEventListener("click", openSaveDialog);
    $("btn-backup").addEventListener("click", () => navigate({ type: "backups" }));
    $("btn-help").addEventListener("click", showHelp);
    $("mod-badge").addEventListener("click", () => navigate({ type: "overview" }));
    $("cover-input").addEventListener("change", onCoverInput);
    window.addEventListener("beforeunload", (e) => {
      if (state.model && ME.scan.dirtyFiles(state.model).length > 0) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
  }

  async function checkResume() {
    try {
      const handle = await ME.backup.getSavedHandle();
      const info = await ME.backup.getLastModInfo();
      if (handle && info && info.modName) {
        const btn = $("btn-resume");
        btn.hidden = false;
        btn.textContent = `继续上次：${info.modName}${info.version ? " v" + info.version : ""}`;
      }
    } catch (e) {
      /* ignore */
    }
  }

  function showUnsupported() {
    alertDialog(
      "无法直接读写文件夹",
      "<p>当前浏览器不支持 <code>showDirectoryPicker</code>（File System Access API），因此无法读取并写回 Mod 文件夹。</p><p>请使用 <span class='modal-strong'>Edge 或 Chrome</span>，双击 <code>Mod-Editor\\启动.bat</code> 后通过本地地址打开。</p>"
    );
  }

  async function ensurePermission(handle) {
    const opts = { mode: "readwrite" };
    try {
      if (typeof handle.queryPermission === "function") {
        if ((await handle.queryPermission(opts)) === "granted") return true;
      }
      if (typeof handle.requestPermission === "function") {
        return (await handle.requestPermission(opts)) === "granted";
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  async function pickMod() {
    if (!window.showDirectoryPicker) return showUnsupported();
    let dirHandle;
    try {
      dirHandle = await window.showDirectoryPicker({ id: "kdxx-mod-editor", mode: "readwrite" });
    } catch (e) {
      if (e && e.name === "AbortError") return;
      toast("无法打开文件夹：" + (e && e.message ? e.message : e), "error");
      return;
    }
    await openDir(dirHandle);
  }

  async function resumeMod() {
    if (!window.showDirectoryPicker) return showUnsupported();
    let handle;
    try {
      handle = await ME.backup.getSavedHandle();
    } catch (e) {
      handle = null;
    }
    if (!handle) return toast("没有找到上次打开的 Mod 记录，请重新选择文件夹。", "warn");
    const ok = await ensurePermission(handle);
    if (!ok) return toast("没有获得该文件夹的读写权限，请重新选择 Mod 文件夹。", "error");
    await openDir(handle);
  }

  function revokeOldUrls() {
    for (const url of state.iconCache.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch (e) {
        /* ignore */
      }
    }
    state.iconCache.clear();
    state.iconPromises.clear();
    if (state.coverUrl && state.coverUrl.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(state.coverUrl);
      } catch (e) {
        /* ignore */
      }
    }
  }

  async function openDir(dirHandle) {
    showLoading("正在读取 Mod 包…");
    try {
      const scan = await ME.scan.scanMod(dirHandle);
      if (!scan.ok) {
        hideLoading();
        alertDialog("无法读取该文件夹", `<p>${scan.error || "未知错误"}</p><p>请选择包含 <code>manifest.json</code> 的 Mod 包根目录。</p>`);
        return;
      }
      revokeOldUrls();
      state.rawDraft.clear();
      state.rawErrors.clear();
      state.tab = "form";
      state.search = "";
      state.selected = null;
      state.backupsData = null;
      state.model = scan;
      ME.scan.refreshModel(scan);
      state.coverUrl = null;
      state.coverIsOverride = false;
      state.coverOverride = readCoverOverride(scan.modKey);

      await ME.backup.saveHandle(dirHandle);
      await ME.backup.saveLastModInfo({
        modKey: scan.modKey,
        modName: (scan.manifest && scan.manifest.name) || scan.folderName || scan.modKey,
        version: (scan.manifest && scan.manifest.version) || "",
        folderName: scan.folderName || "",
        openedAt: new Date().toISOString(),
      });

      let status;
      try {
        const payload = await ME.scan.backupPayload(scan);
        status = await ME.backup.ensureBackup(payload);
      } catch (e) {
        status = { ok: false, error: e && e.message ? e.message : String(e) };
      }
      state.backupStatus = status;
      state.nav = { type: "overview" };
      $("welcome").hidden = true;
      $("workspace").hidden = false;
      renderAll();
      loadCoverAsync();
      hideLoading();
      showBackupReminder(status);
      if (scan.warnings && scan.warnings.length) {
        toast("读取时有 " + scan.warnings.length + " 条提示，详情见总览检查结果。", "warn", 4200);
      }
    } catch (e) {
      hideLoading();
      alertDialog("读取 Mod 失败", `<p>${e && e.message ? e.message : e}</p>`);
    }
  }

  function showBackupReminder(status) {
    const wrap = el("div");
    const isBrowser = status && status.mode === "browser";
    const failed = !status || !status.ok;
    const icon = el("div", { class: "backup-icon-big" + (isBrowser || failed ? " warn" : ""), text: failed ? "!" : isBrowser ? "!" : "✓" });
    wrap.append(icon);

    if (failed) {
      wrap.append(el("p", { class: "modal-strong", text: "备份检查没有成功" }));
      wrap.append(el("p", { text: status && status.error ? status.error : "未能读取或创建备份，请检查备份目录权限。" }));
      wrap.append(el("p", { text: "建议先不要修改；可点击「查看备份」或重新打开编辑器后再试。" }));
    } else if (isBrowser) {
      wrap.append(el("p", { class: "modal-strong", text: "未连接本地备份服务，已使用浏览器本地备份（IndexedDB）兜底" }));
      wrap.append(el("p", { text: status.created ? "已创建本次首次备份。" : "该 Mod 之前已有浏览器本地备份，本次未自动重复备份。" }));
      wrap.append(el("p", { text: `快照：${status.snapshot || "—"} · 时间：${fmtTime(status.createdAt)} · 文件数：${status.fileCount ?? "—"}` }));
      wrap.append(el("div", { class: "unknown-banner", text: "浏览器本地备份不会生成「Mod-Editor-备份」文件夹。请通过 Mod-Editor\\启动.bat 启动本地服务，才能按你的规则备份到与编辑器同级的备份目录。" }));
    } else {
      wrap.append(el("p", { class: "modal-strong", text: status.created ? "已自动创建首次备份" : "该 Mod 已有备份，本次未自动重复备份" }));
      wrap.append(
        el("p", {
          text: status.created
            ? "按规则：同一 Mod 只在首次打开时自动备份一次。之后每次进入仍会提醒你，可在批量修改前手动备份。"
            : "按你的规则：同一 Mod 已有备份时不会自动重复备份；每次进入仍会提醒。当前最新备份如下，建议批量修改前再手动备份一次。",
        })
      );
      wrap.append(el("div", { class: "path-box", text: `备份目录：${status.modDir || status.backupRoot || "—"}\n快照：${status.snapshot || "—"} · ${fmtTime(status.createdAt)} · ${status.fileCount ?? "—"} 个 JSON 文件` }));
    }

    const actions = [
      {
        label: "查看备份",
        onClick: () => {
          navigate({ type: "backups" });
        },
      },
      {
        label: "立即手动备份",
        onClick: async () => {
          await doManualBackup("manual");
          navigate({ type: "backups" });
        },
      },
      { label: "知道了，开始编辑", class: "gold" },
    ];
    openModal({ title: "备份提醒", body: wrap, actions });
  }

  function showHelp() {
    const html = `
      <h4>基本流程</h4>
      <ol style="padding-left:20px;margin:6px 0;">
        <li>双击 <code>Mod-Editor\\启动.bat</code>（需要 Python 3），浏览器会打开编辑台。</li>
        <li>点「打开 Mod 文件夹」，选择包含 <code>manifest.json</code> 的 Mod 包根目录并允许读写。</li>
        <li>左侧选分类 / 坊市 / 其它文件，中间列表选条目，右侧修改效果与数值。</li>
        <li>改完后点顶部「保存修改」，确认要写回的文件；也可先「备份并保存」。</li>
      </ol>
      <h4>功法与招式</h4>
      <p>功法的「功法层数」卡片可修改每层突破条件、层效果与关键数值；每层下方列出关联招式，点击招式即可直接编辑招式的效果和数值。招式页的「来源功法」也可点击跳回功法。</p>
      <h4>备份规则</h4>
      <p>首次打开一个 Mod 时，会在与编辑器同级的 <code>Mod-Editor-备份\\&lt;Mod标识&gt;\\&lt;时间戳&gt;\\</code> 自动备份全部 JSON。之后打开同一个 Mod 不会自动重复备份，但每次进入都会弹窗提醒。可随时手动备份；恢复备份前也会自动为当前状态留一份备份。</p>
      <h4>没见过的写法怎么处理</h4>
      <ul style="padding-left:20px;margin:6px 0;">
        <li>未识别的字段与枚举值不会被丢弃：界面会用「未识别字段 · 保留原样」标记，并保留原始值。</li>
        <li>所有结构都可以用通用字段编辑器修改，也提供「原始 JSON」页签直接编辑整份文件。</li>
        <li>JSON 解析失败的文件会单独列出，可在原始 JSON 页签修复后应用。</li>
        <li>总览的「检查结果」会提示缺失图标、重复编号、无效引用、未知类别/效果类型等问题。</li>
      </ul>
      <h4>安全与第一版范围</h4>
      <ul style="padding-left:20px;margin:6px 0;">
        <li>所有修改先保存在内存中，只有点「保存修改」才会写回原 Mod 文件夹；可用「放弃修改」还原单个文件，或从备份恢复。</li>
        <li>第一版只修改现有道具 / 功法 / 招式 / 坊市货摊，不提供新建或删除道具条目。</li>
        <li>「更换封面」只保存在本机浏览器中用于展示，不会写入 Mod 包。</li>
      </ul>
      <p style="color:var(--muted);">建议使用 Edge / Chrome，并避免在编辑期间用其它程序同时修改同一批 JSON 文件。</p>
    `;
    alertDialog("使用说明", html, { wide: true });
  }

  /* ---------------- 备份操作 ---------------- */

  async function doManualBackup(reason, opts) {
    const o = opts || {};
    if (!state.model) throw new Error("尚未打开 Mod");
    const payload = await ME.scan.backupPayload(state.model);
    const res = await ME.backup.manualBackup({ ...payload, reason: reason || "manual" });
    state.backupStatus = res;
    updateBackupBtn();
    if (!o.silent) {
      toast(res.mode === "server" ? `已备份：${res.snapshot}` : `已保存到浏览器本地备份：${res.snapshot}`, res.mode === "server" ? "ok" : "warn");
    }
    if (!o.noUi && (state.nav.type === "overview" || state.nav.type === "backups")) renderDetail();
    return res;
  }

  async function showSnapshotFiles(snap) {
    try {
      const data = await ME.backup.getSnapshot(state.model.modKey, snap);
      const meta = data.meta || {};
      const wrap = el("div");
      wrap.append(
        el("div", {
          class: "path-box",
          text: `快照：${meta.snap || snap}\n时间：${fmtTime(meta.createdAt)}\n原因：${reasonLabel(meta.reason)}\n版本：${meta.version || "—"}\n文件数：${Object.keys(data.files || {}).length}`,
        })
      );
      const list = el("div", { class: "backup-list" });
      Object.keys(data.files || {}).sort().forEach((path) => {
        const text = data.files[path] || "";
        const card = el("div", { class: "backup-card" });
        const main = el("div", { class: "bc-main" });
        main.append(el("div", { class: "bc-title", text: path }), el("div", { class: "bc-sub", text: `${text.length.toLocaleString()} 字符` }));
        card.append(main);
        list.append(card);
      });
      wrap.append(list);
      openModal({ title: "备份内容", body: wrap, wide: true, actions: [{ label: "关闭", class: "ghost" }] });
    } catch (e) {
      toast("读取备份内容失败：" + (e && e.message ? e.message : e), "error");
    }
  }

  async function writeFileWithCreate(rootHandle, relPath, text) {
    const parts = String(relPath).replace(/\\/g, "/").split("/").filter(Boolean);
    let dir = rootHandle;
    for (let i = 0; i < parts.length - 1; i++) {
      dir = await dir.getDirectoryHandle(parts[i], { create: true });
    }
    const fh = await dir.getFileHandle(parts[parts.length - 1], { create: true });
    const writable = await fh.createWritable();
    await writable.write(text);
    await writable.close();
  }

  async function restoreSnapshot(snap) {
    const body = el("div");
    body.append(el("p", { class: "modal-strong", text: `确定要恢复到备份快照「${snap}」吗？` }));
    body.append(el("p", { text: "将把该快照中的 JSON 文件写回原 Mod 文件夹；当前尚未保存的修改会丢失。" }));
    body.append(el("p", { text: "恢复前会先自动为当前状态创建一份备份（原因：恢复前自动备份）。" }));
    const ok = await confirmDialog("恢复备份", body, { confirmLabel: "确认恢复", danger: true });
    if (!ok) return;
    showLoading("正在恢复备份…");
    let pre = null;
    try {
      pre = await doManualBackup("pre-restore", { silent: true, noUi: true });
      const data = await ME.backup.getSnapshot(state.model.modKey, snap);
      const files = data.files || {};
      const okList = [];
      const failList = [];
      for (const rel of Object.keys(files)) {
        try {
          await writeFileWithCreate(state.model.dirHandle, rel, files[rel]);
          okList.push(rel);
        } catch (e) {
          failList.push(`${rel}：${e && e.message ? e.message : e}`);
        }
      }
      const scan = await ME.scan.scanMod(state.model.dirHandle);
      if (scan.ok) {
        ME.scan.refreshModel(scan);
        state.model = scan;
        state.rawDraft.clear();
        state.rawErrors.clear();
        state.tab = "form";
        state.nav = { type: "backups" };
        state.selected = null;
        if (pre && pre.ok) state.backupStatus = { ...pre, existing: true, created: false };
        renderAll();
      }
      hideLoading();
      const result = el("div");
      result.append(el("p", { text: `已恢复 ${okList.length} 个文件。` }));
      if (pre && pre.snapshot) result.append(el("div", { class: "path-box", text: `恢复前自动备份：${pre.snapshot}` }));
      if (failList.length) {
        result.append(el("div", { class: "unknown-banner", text: `有 ${failList.length} 个文件恢复失败：` }));
        const preEl = el("pre", { class: "raw-value", text: failList.join("\n") });
        result.append(preEl);
      }
      openModal({ title: "恢复完成", body: result, actions: [{ label: "知道了", class: "gold" }] });
    } catch (e) {
      hideLoading();
      alertDialog("恢复失败", `<p>${e && e.message ? e.message : e}</p>`);
    }
  }

  /* ---------------- 封面与图标 ---------------- */

  function coverStorageKey(modKey) {
    return "kdxx_mod_editor_cover_" + modKey;
  }

  function readCoverOverride(modKey) {
    try {
      return localStorage.getItem(coverStorageKey(modKey)) || null;
    } catch (e) {
      return null;
    }
  }

  async function loadCoverAsync() {
    const model = state.model;
    if (!model) return;
    if (state.coverOverride) {
      state.coverUrl = state.coverOverride;
      state.coverIsOverride = true;
      updateCoverViews();
      return;
    }
    state.coverIsOverride = false;
    const candidates = model.coverCandidates || [];
    for (const cand of candidates) {
      try {
        const file = await cand.handle.getFile();
        if (state.model !== model) return;
        const url = URL.createObjectURL(file);
        if (state.coverUrl && state.coverUrl.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(state.coverUrl);
          } catch (e) {
            /* ignore */
          }
        }
        state.coverUrl = url;
        updateCoverViews();
        return;
      } catch (e) {
        /* try next candidate */
      }
    }
    state.coverUrl = null;
    updateCoverViews();
  }

  function updateCoverViews() {
    renderSidebar();
    if (state.model && state.nav.type === "overview") renderDetail();
  }

  function resizeImageFile(file, maxSide, quality) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#0d1a1d";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          resolve(canvas.toDataURL("image/jpeg", quality));
        } catch (e) {
          URL.revokeObjectURL(url);
          reject(e);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("图片读取失败"));
      };
      img.src = url;
    });
  }

  async function onCoverInput() {
    const input = $("cover-input");
    const file = input.files && input.files[0];
    input.value = "";
    if (!file || !state.model) return;
    try {
      const dataUrl = await resizeImageFile(file, 1000, 0.85);
      state.coverOverride = dataUrl;
      state.coverIsOverride = true;
      state.coverUrl = dataUrl;
      try {
        localStorage.setItem(coverStorageKey(state.model.modKey), dataUrl);
      } catch (e) {
        toast("封面已更换，但图片较大无法保存到浏览器本地，下次打开会恢复默认。", "warn", 4200);
      }
      updateCoverViews();
      toast("已更换封面（仅保存在本机浏览器，不会写入 Mod 包）");
    } catch (e) {
      toast("封面处理失败：" + (e && e.message ? e.message : e), "error");
    }
  }

  function removeCoverOverride() {
    if (!state.model) return;
    try {
      localStorage.removeItem(coverStorageKey(state.model.modKey));
    } catch (e) {
      /* ignore */
    }
    state.coverOverride = null;
    state.coverIsOverride = false;
    state.coverUrl = null;
    loadCoverAsync();
    toast("已恢复默认封面");
  }

  function loadIconUrl(path) {
    if (state.iconCache.has(path)) return Promise.resolve(state.iconCache.get(path));
    if (state.iconPromises.has(path)) return state.iconPromises.get(path);
    const model = state.model;
    const handle = model && model.iconHandles.get(path);
    if (!handle) return Promise.reject(new Error("图标句柄不存在"));
    const p = handle
      .getFile()
      .then((file) => {
        const url = URL.createObjectURL(file);
        if (state.model !== model) {
          try {
            URL.revokeObjectURL(url);
          } catch (e) {
            /* ignore */
          }
          throw new Error("Mod 已切换");
        }
        state.iconCache.set(path, url);
        return url;
      })
      .catch((e) => {
        state.iconPromises.delete(path);
        throw e;
      });
    state.iconPromises.set(path, p);
    return p;
  }

  function makeIconBox(entry, cls, fallbackChar) {
    const box = el("div", { class: cls });
    const base = entry && entry.iconBasename;
    const rec = base && state.model ? state.model.iconMap.get(base) : null;
    const path = rec ? rec.runtime || rec.release || rec.other : null;
    const fallback = fallbackChar || ((entry && entry.name) || "?").slice(0, 1);
    if (!path) {
      box.textContent = fallback;
      return box;
    }
    const cached = state.iconCache.get(path);
    if (cached) {
      box.append(el("img", { src: cached, alt: "" }));
      return box;
    }
    box.textContent = fallback;
    loadIconUrl(path)
      .then((url) => {
        if (url && box.isConnected) {
          box.textContent = "";
          box.append(el("img", { src: url, alt: "" }));
        }
      })
      .catch(() => {});
    return box;
  }

  /* ---------------- 顶栏、脏状态与导航 ---------------- */

  function updateBackupBtn() {
    const btn = $("btn-backup");
    const st = state.backupStatus;
    const mode = st && st.mode;
    btn.hidden = !state.model;
    btn.className = "btn ghost backup-btn " + (mode === "server" ? "ok" : mode === "browser" ? "browser" : "bad");
    btn.textContent = mode === "server" ? "备份 ✓" : mode === "browser" ? "备份（浏览器）" : "备份 !";
    if (st && st.snapshot) btn.title = `最新备份：${st.snapshot} · ${fmtTime(st.createdAt)}（点击查看备份管理）`;
    else btn.title = "查看备份记录";
  }

  function renderTopbar() {
    const badgeEl = $("mod-badge");
    if (!state.model) {
      badgeEl.hidden = true;
      $("btn-save").disabled = true;
      $("btn-backup").hidden = true;
      return;
    }
    const man = state.model.manifest || {};
    const name = man.name || state.model.folderName || state.model.modKey;
    badgeEl.hidden = false;
    badgeEl.textContent = `${name}${man.version ? " · v" + man.version : ""}`;
    updateBackupBtn();
    updateDirtyUI();
  }

  function updateDirtyUI() {
    const model = state.model;
    const dirty = model ? ME.scan.dirtyFiles(model) : [];
    const n = dirty.length;
    const saveBtn = $("btn-save");
    const pill = $("dirty-count");
    saveBtn.disabled = n === 0;
    pill.hidden = n === 0;
    pill.textContent = String(n);
    if (model) {
      document.querySelectorAll("#list-pane [data-path]").forEach((card) => {
        const path = card.dataset.path;
        const file = model.jsonFiles.find((f) => f.path === path);
        const isDirty = file ? ME.scan.isFileDirty(file) : false;
        const dot = card.querySelector(".dirty-dot");
        if (isDirty && !dot) card.append(el("span", { class: "dirty-dot", title: "有未保存修改" }));
        else if (!isDirty && dot) dot.remove();
      });
      document.querySelectorAll("[data-revert-path]").forEach((btn) => {
        const file = model.jsonFiles.find((f) => f.path === btn.dataset.revertPath);
        btn.disabled = !file || !ME.scan.isFileDirty(file);
      });
    }
  }

  function handleFieldChange() {
    updateDirtyUI();
    scheduleChromeRefresh();
  }

  function scheduleChromeRefresh() {
    if (state.indexTimer) clearTimeout(state.indexTimer);
    state.indexTimer = setTimeout(() => {
      state.indexTimer = null;
      if (!state.model) return;
      ME.scan.refreshModel(state.model);
      updateDirtyUI();
      renderSidebar();
      if (!isWideNav()) renderList();
      refreshDetailHeaderMeta();
    }, 450);
  }

  function refreshDetailHeaderMeta() {
    // 不重建表单，只更新当前详情标题里的名称（若用户正在改名称）
    const pane = $("detail-pane");
    const titleEl = pane.querySelector(".detail-title > span:first-child");
    if (!titleEl || !state.model) return;
    const resolved = resolveSelected();
    if (resolved && resolved.kind === "item") titleEl.textContent = resolved.entry.name;
    else if (resolved && resolved.kind === "stall") titleEl.textContent = resolved.stall.name;
    else if (resolved && resolved.kind === "manifest") titleEl.textContent = (state.model.manifest && state.model.manifest.name) || "manifest.json";
  }

  function isWideNav() {
    const t = state.nav.type;
    return t === "overview" || t === "backups" || t === "manifest";
  }

  function resolveSelected() {
    const model = state.model;
    const sel = state.selected;
    if (!model || !sel) return null;
    if (sel.kind === "item") {
      const entry = model.items.find((e) => e.file.path === sel.path);
      return entry ? { kind: "item", entry } : null;
    }
    if (sel.kind === "stall") {
      const stall = model.stalls.find((s) => s.file.path === sel.path);
      return stall ? { kind: "stall", stall } : null;
    }
    if (sel.kind === "file") {
      const of = model.otherFiles.find((o) => o.file.path === sel.path);
      if (of) return { kind: "file", of };
      const file = model.jsonFiles.find((f) => f.path === sel.path);
      return file ? { kind: "file", of: { file, note: "" } } : null;
    }
    if (sel.kind === "manifest") {
      return model.manifestFile ? { kind: "manifest", file: model.manifestFile } : null;
    }
    return null;
  }

  function navigate(nav) {
    if (!state.model) return;
    state.nav = nav;
    state.selected = null;
    state.search = "";
    state.rawErrors.clear();
    if (nav.type === "category") {
      state.tab = "form";
      const arr = state.model.byCategory.get(nav.category) || [];
      if (arr.length) state.selected = { kind: "item", path: arr[0].file.path };
    } else if (nav.type === "bazaars") {
      state.tab = "form";
      if (state.model.stalls.length) state.selected = { kind: "stall", path: state.model.stalls[0].file.path };
    } else if (nav.type === "other") {
      state.tab = "form";
      if (state.model.otherFiles.length) state.selected = { kind: "file", path: state.model.otherFiles[0].file.path };
    } else if (nav.type === "manifest") {
      state.tab = "form";
      if (state.model.manifestFile) state.selected = { kind: "manifest", path: state.model.manifestFile.path };
    } else {
      state.tab = "form";
    }
    renderAll();
    const dp = $("detail-pane");
    if (dp) dp.scrollTop = 0;
  }

  function selectEntry(entry) {
    if (!entry) return;
    if (entry.isDelete) state.nav = { type: "category", category: entry.category };
    else state.nav = { type: "category", category: entry.category || "unknown" };
    state.selected = { kind: "item", path: entry.file.path };
    state.tab = "form";
    state.search = "";
    renderAll();
    const dp = $("detail-pane");
    if (dp) dp.scrollTop = 0;
  }

  function selectStall(stall) {
    state.nav = { type: "bazaars" };
    state.selected = { kind: "stall", path: stall.file.path };
    state.tab = "form";
    state.search = "";
    renderAll();
    const dp = $("detail-pane");
    if (dp) dp.scrollTop = 0;
  }

  function selectFile(path) {
    state.nav = { type: "other" };
    state.selected = { kind: "file", path };
    state.tab = "form";
    state.search = "";
    renderAll();
    const dp = $("detail-pane");
    if (dp) dp.scrollTop = 0;
  }

  function openPath(path) {
    const model = state.model;
    if (!model || !path) return;
    if (path === "manifest.json" || (model.manifestFile && path === model.manifestFile.path)) {
      navigate({ type: "manifest" });
      return;
    }
    const item = model.items.find((e) => e.file.path === path);
    if (item) return selectEntry(item);
    const stall = model.stalls.find((s) => s.file.path === path);
    if (stall) return selectStall(stall);
    const of = model.otherFiles.find((o) => o.file.path === path);
    if (of) return selectFile(path);
    const file = model.jsonFiles.find((f) => f.path === path);
    if (file) return selectFile(path);
    toast("当前 Mod 中找不到该文件：" + path, "warn");
  }

  function renderAll() {
    renderTopbar();
    renderSidebar();
    renderWorkspaceMode();
    renderList();
    renderDetail();
  }

  function renderWorkspaceMode() {
    const ws = $("workspace");
    ws.classList.toggle("wide-detail", isWideNav());
    ws.classList.toggle("no-detail", false);
  }

  /* ---------------- 侧栏 ---------------- */

  function navItem(label, count, active, onClick, dot) {
    const btn = el("button", { class: "nav-item" + (active ? " active" : ""), type: "button" });
    const left = el("span", { class: "nav-label" });
    if (dot) left.append(el("span", { class: "nav-dot" }));
    left.append(el("span", { text: label }));
    btn.append(left);
    if (count !== undefined && count !== null) btn.append(el("span", { class: "nav-count", text: String(count) }));
    btn.addEventListener("click", onClick);
    return btn;
  }

  function renderSidebar() {
    const side = $("sidebar");
    side.innerHTML = "";
    const model = state.model;
    if (!model) return;
    const man = model.manifest || {};

    // 迷你 Mod 卡片
    const mini = el("div", { class: "mod-card-mini", title: "返回 Mod 总览" });
    const top = el("div", { class: "mod-card-mini-top" });
    const cover = el("div", { class: "mod-card-mini-cover" });
    if (state.coverUrl) cover.append(el("img", { src: state.coverUrl, alt: "" }));
    else cover.textContent = (man.name || model.folderName || "修").slice(0, 1);
    const meta = el("div", { style: "min-width:0;" });
    meta.append(el("div", { class: "mod-card-mini-name", text: man.name || model.folderName || model.modKey }));
    meta.append(el("div", { class: "mod-card-mini-sub", text: `v${man.version || "—"} · ${model.folderName || ""}` }));
    top.append(cover, meta);
    mini.append(top);
    mini.addEventListener("click", () => navigate({ type: "overview" }));
    side.append(mini);

    side.append(navItem("总览", "", state.nav.type === "overview", () => navigate({ type: "overview" })));

    side.append(el("div", { class: "nav-group-title", text: "道具分类" }));
    const cats = Array.from(model.byCategory.keys()).sort(catSort);
    if (!cats.length) side.append(el("div", { class: "empty-hint", style: "padding-left:10px;", text: "没有道具" }));
    cats.forEach((cat) => {
      const arr = model.byCategory.get(cat) || [];
      const active = state.nav.type === "category" && state.nav.category === cat;
      side.append(navItem(catLabel(cat), arr.length, active, () => navigate({ type: "category", category: cat })));
    });

    side.append(el("div", { class: "nav-group-title", text: "坊市与配置" }));
    side.append(navItem("坊市货摊", model.stalls.length, state.nav.type === "bazaars", () => navigate({ type: "bazaars" })));
    side.append(navItem("Manifest 配置", "", state.nav.type === "manifest", () => navigate({ type: "manifest" })));
    side.append(navItem("其它文件", model.otherFiles.length, state.nav.type === "other", () => navigate({ type: "other" })));
    const st = state.backupStatus;
    side.append(navItem("备份管理", st && st.snapshot ? "✓" : "", state.nav.type === "backups", () => navigate({ type: "backups" })));
  }

  /* ---------------- 列表栏 ---------------- */

  function renderList() {
    const pane = $("list-pane");
    pane.innerHTML = "";
    if (!state.model || isWideNav()) return;
    const nav = state.nav;
    let title = "";
    let count = 0;
    let searchPlaceholder = "搜索名称 / 编号 / 标签…";
    if (nav.type === "category") {
      title = catLabel(nav.category);
      count = (state.model.byCategory.get(nav.category) || []).length;
    } else if (nav.type === "bazaars") {
      title = "坊市货摊";
      count = state.model.stalls.length;
      searchPlaceholder = "搜索货摊名称 / 标识 / 掌柜…";
    } else if (nav.type === "other") {
      title = "其它文件";
      count = state.model.otherFiles.length;
      searchPlaceholder = "搜索文件名 / 路径 / 备注…";
    }
    const head = el("div", { class: "list-head" });
    const titleRow = el("div", { class: "list-title-row" });
    titleRow.append(el("h3", { class: "list-title", text: title }), el("span", { class: "list-count", text: `${count} 项` }));
    head.append(titleRow);
    const search = el("input", { class: "list-search", type: "search", placeholder: searchPlaceholder, value: state.search });
    head.append(search);
    const body = el("div", { class: "list-body" });
    search.addEventListener("input", () => {
      state.search = search.value;
      renderListBody(body, nav);
    });
    pane.append(head, body);
    renderListBody(body, nav);
  }

  function renderListBody(body, nav) {
    body.innerHTML = "";
    const model = state.model;
    if (!model) return;
    const q = state.search.trim().toLowerCase();
    if (nav.type === "category") {
      let items = model.byCategory.get(nav.category) || [];
      if (q) items = items.filter((e) => (e.searchText || "").includes(q) || String(e.numericId || "").includes(q));
      if (!items.length) {
        body.append(el("div", { class: "empty-list", text: q ? "没有匹配的道具" : "该分类下没有道具" }));
        return;
      }
      items.forEach((entry) => {
        const active = state.selected && state.selected.kind === "item" && state.selected.path === entry.file.path;
        const card = el("button", { class: "item-card" + (active ? " active" : ""), type: "button", dataset: { path: entry.file.path } });
        card.append(makeIconBox(entry, "item-card-icon", entry.isDelete ? "删" : entry.name.slice(0, 1)));
        const main = el("div", { class: "item-card-main" });
        main.append(el("div", { class: "item-card-name", text: entry.name }));
        const sub = el("div", { class: "item-card-sub" });
        if (entry.isDelete) sub.append(el("span", { text: "删除声明" }));
        else {
          if (entry.grade) sub.append(el("span", { text: T.gradeLabel(entry.grade) }));
          if (entry.element) sub.append(el("span", { text: T.elementLabel(entry.element) }));
          if (entry.item && entry.item.spell) {
            const src = entry.item.spell.sourceScriptureNumericId;
            const sp = src != null ? model.itemByNumericId.get(Number(src)) : null;
            if (sp) sub.append(el("span", { text: "功法：" + sp.name }));
          }
          if (entry.item && Array.isArray(entry.item.effectList)) sub.append(el("span", { text: `效果 ${entry.item.effectList.length}` }));
        }
        main.append(sub);
        card.append(main);
        card.append(el("span", { class: "item-card-id", text: entry.numericId != null ? "#" + entry.numericId : "—" }));
        if (ME.scan.isFileDirty(entry.file)) card.append(el("span", { class: "dirty-dot", title: "有未保存修改" }));
        card.addEventListener("click", () => {
          state.selected = { kind: "item", path: entry.file.path };
          state.tab = "form";
          renderList();
          renderDetail();
          $("detail-pane").scrollTop = 0;
        });
        body.append(card);
      });
      return;
    }
    if (nav.type === "bazaars") {
      let stalls = model.stalls.slice();
      if (q) stalls = stalls.filter((s) => (s.searchText || "").includes(q));
      if (!stalls.length) {
        body.append(el("div", { class: "empty-list", text: q ? "没有匹配的货摊" : "没有坊市货摊文件" }));
        return;
      }
      stalls.forEach((stall) => {
        const active = state.selected && state.selected.kind === "stall" && state.selected.path === stall.file.path;
        const card = el("button", { class: "item-card" + (active ? " active" : ""), type: "button", dataset: { path: stall.file.path } });
        const icon = el("div", { class: "item-card-icon", text: "市" });
        card.append(icon);
        const main = el("div", { class: "item-card-main" });
        main.append(el("div", { class: "item-card-name", text: stall.name }));
        main.append(el("div", { class: "item-card-sub" }, el("span", { text: stall.npcName || "未设置掌柜" }), el("span", { text: `${stall.offerCount} 个货签` })));
        card.append(main);
        if (ME.scan.isFileDirty(stall.file)) card.append(el("span", { class: "dirty-dot", title: "有未保存修改" }));
        card.addEventListener("click", () => {
          state.selected = { kind: "stall", path: stall.file.path };
          state.tab = "form";
          renderList();
          renderDetail();
          $("detail-pane").scrollTop = 0;
        });
        body.append(card);
      });
      return;
    }
    if (nav.type === "other") {
      let files = model.otherFiles.slice();
      if (q) files = files.filter((o) => `${o.file.path} ${o.note || ""}`.toLowerCase().includes(q));
      if (!files.length) {
        body.append(el("div", { class: "empty-list", text: q ? "没有匹配的文件" : "没有其它文件" }));
        return;
      }
      files.forEach((of) => {
        const active = state.selected && state.selected.kind === "file" && state.selected.path === of.file.path;
        const card = el("button", { class: "item-card" + (active ? " active" : ""), type: "button", dataset: { path: of.file.path } });
        card.append(el("div", { class: "item-card-icon", text: "文" }));
        const main = el("div", { class: "item-card-main" });
        main.append(el("div", { class: "item-card-name", text: of.file.name }));
        const subText = of.note || (of.file.parseError ? "JSON 解析失败" : of.file.path);
        main.append(el("div", { class: "item-card-sub" }, el("span", { text: subText })));
        card.append(main);
        if (ME.scan.isFileDirty(of.file)) card.append(el("span", { class: "dirty-dot", title: "有未保存修改" }));
        card.addEventListener("click", () => {
          state.selected = { kind: "file", path: of.file.path };
          state.tab = "form";
          renderList();
          renderDetail();
          $("detail-pane").scrollTop = 0;
        });
        body.append(card);
      });
    }
  }

  /* ---------------- 详情通用 ---------------- */

  function rerenderDetailKeepScroll() {
    const pane = $("detail-pane");
    const top = pane.scrollTop;
    renderDetail();
    pane.scrollTop = top;
  }

  function makeSection(title, hint) {
    const card = el("section", { class: "section-card" });
    const head = el("div", { class: "section-head" });
    const h = el("h3", { text: title });
    head.append(h);
    if (hint) head.append(el("span", { class: "section-hint", text: hint }));
    card.append(head);
    const body = el("div", { class: "section-body" });
    card.append(body);
    return { card, body, head };
  }

  function makeDetailHeader(pane, cfg) {
    const header = el("div", { class: "detail-header" });
    if (cfg.iconNode) header.append(cfg.iconNode);
    const wrap = el("div", { class: "detail-title-wrap" });
    const title = el("h2", { class: "detail-title" });
    title.append(el("span", { text: cfg.title || "" }));
    (cfg.badges || []).forEach((b) => {
      if (b) title.append(b);
    });
    wrap.append(title);
    const sub = el("div", { class: "detail-sub" });
    (cfg.sub || []).forEach((x) => {
      if (x) sub.append(x);
    });
    if (sub.childNodes.length) wrap.append(sub);
    header.append(wrap);
    if (cfg.actions && cfg.actions.length) {
      const actions = el("div", { class: "detail-actions" });
      cfg.actions.forEach((a) => actions.append(a));
      header.append(actions);
    }
    pane.append(header);
    if (cfg.tabs) {
      const tabs = el("div", { class: "tabs" });
      cfg.tabs.forEach((t) => {
        const b = el("button", { class: "tab-btn" + (t.id === cfg.activeTab ? " active" : ""), type: "button", text: t.label });
        b.addEventListener("click", () => {
          if (t.id === cfg.activeTab) return;
          state.tab = t.id;
          renderDetail();
        });
        tabs.append(b);
      });
      pane.append(tabs);
    }
  }

  function buildRevertButton(file) {
    const btn = el("button", {
      class: "btn small",
      type: "button",
      text: "放弃修改",
      title: "把此文件恢复为本次打开时的内容（未保存的修改会丢失）",
    });
    btn.dataset.revertPath = file.path;
    btn.disabled = !ME.scan.isFileDirty(file);
    btn.addEventListener("click", () => revertFile(file));
    return btn;
  }

  async function revertFile(file) {
    if (!ME.scan.isFileDirty(file)) return;
    const body = el("div");
    body.append(el("p", { class: "modal-strong", text: `确定放弃「${file.path}」的未保存修改吗？` }));
    body.append(el("p", { text: "将恢复为本次打开时的内容；如果该文件已经保存过，则恢复到最近一次保存后的内容。" }));
    const ok = await confirmDialog("放弃修改", body, { confirmLabel: "放弃修改", danger: true });
    if (!ok) return;
    if (file.originalParseError) {
      file.rawText = file.originalText || "";
      file.text = (file.originalText || "").replace(/^\uFEFF/, "");
      file.data = null;
      file.parseError = file.originalParseError;
    } else {
      try {
        file.data = JSON.parse(file.originalJson);
      } catch (e) {
        file.data = null;
      }
      file.parseError = null;
      file.rawText = JSON.stringify(file.data, null, 2) + "\n";
      file.text = file.rawText;
    }
    state.rawDraft.delete(file.path);
    state.rawErrors.delete(file.path);
    ME.scan.refreshModel(state.model);
    handleRawApplied(file);
    toast("已放弃该文件的修改");
  }

  /* ---------------- 详情渲染入口 ---------------- */

  function renderDetail() {
    const pane = $("detail-pane");
    pane.innerHTML = "";
    const model = state.model;
    if (!model) return;
    const nav = state.nav;
    if (nav.type === "overview") return renderOverview(pane);
    if (nav.type === "backups") return renderBackups(pane);
    if (nav.type === "manifest") return renderManifest(pane);
    if (nav.type === "category") {
      const resolved = resolveSelected();
      if (!resolved || resolved.kind !== "item") return renderPlaceholder(pane, "请选择左侧列表中的道具查看和编辑。");
      return renderItemDetail(pane, resolved.entry);
    }
    if (nav.type === "bazaars") {
      const resolved = resolveSelected();
      if (!resolved || resolved.kind !== "stall") return renderPlaceholder(pane, "请选择左侧列表中的坊市货摊查看和编辑。");
      return renderStallDetail(pane, resolved.stall);
    }
    if (nav.type === "other") {
      const resolved = resolveSelected();
      if (!resolved || resolved.kind !== "file") return renderPlaceholder(pane, "请选择左侧列表中的文件查看和编辑。");
      return renderOtherFileDetail(pane, resolved.of);
    }
    renderPlaceholder(pane, "请选择左侧内容。");
  }

  function renderPlaceholder(pane, text) {
    pane.append(el("div", { class: "empty-list", style: "padding-top:60px;", text }));
  }

  /* ---------------- 总览 ---------------- */

  function buildBackupBanner() {
    const st = state.backupStatus;
    const good = st && st.ok && st.mode === "server";
    const banner = el("div", { class: "backup-banner" + (good ? "" : " warn") });
    const main = el("div", { class: "bb-main" });
    if (st && st.ok) {
      let title;
      if (st.mode !== "server") title = "已使用浏览器本地备份（兜底）";
      else if (st.reason === "manual") title = "已创建手动备份";
      else if (st.reason === "pre-restore") title = "已创建恢复前备份";
      else title = st.created ? "首次自动备份已创建" : "该 Mod 已有备份（本次未重复自动备份）";
      main.append(el("div", { class: "bb-title", text: title }));
      const sub =
        st.mode === "server"
          ? `最新快照 ${st.snapshot || "—"} · ${fmtTime(st.createdAt)} · ${st.fileCount ?? "—"} 个文件 · 位置：${st.modDir || st.backupRoot || ""}`
          : `最新快照 ${st.snapshot || "—"} · ${fmtTime(st.createdAt)} · ${st.fileCount ?? "—"} 个文件（IndexedDB，建议用 启动.bat 打开以写入本地备份文件夹）`;
      main.append(el("div", { class: "bb-sub", text: sub }));
    } else {
      main.append(el("div", { class: "bb-title", text: "备份状态未知" }));
      main.append(el("div", { class: "bb-sub", text: (st && st.error) || "尚未完成备份检查，请手动备份。" }));
    }
    banner.append(main);
    const acts = el("div", { class: "detail-actions" });
    const b1 = el("button", { class: "btn small", type: "button", text: "查看备份" });
    b1.addEventListener("click", () => navigate({ type: "backups" }));
    const b2 = el("button", { class: "btn small gold", type: "button", text: "手动备份" });
    b2.addEventListener("click", () => {
      doManualBackup("manual").catch((e) => toast("备份失败：" + (e && e.message ? e.message : e), "error"));
    });
    acts.append(b1, b2);
    banner.append(acts);
    return banner;
  }

  function renderOverview(pane) {
    const model = state.model;
    const man = model.manifest || {};
    const hero = el("div", { class: "overview-hero" });

    const coverCard = el("div", { class: "cover-card" });
    if (state.coverUrl) {
      coverCard.append(el("img", { src: state.coverUrl, alt: "Mod 封面" }));
    } else {
      const fb = el("div", { class: "cover-fallback" });
      fb.append(el("div", { class: "cover-seal", text: (man.name || model.folderName || "修").slice(0, 1) }));
      fb.append(el("div", { class: "cover-title", text: man.name || model.folderName || model.modKey }));
      coverCard.append(fb);
    }
    const coverActions = el("div", { class: "cover-actions" });
    const changeBtn = el("button", { class: "btn", type: "button", text: "更换封面" });
    changeBtn.addEventListener("click", () => $("cover-input").click());
    coverActions.append(changeBtn);
    if (state.coverIsOverride) {
      const rmBtn = el("button", { class: "btn", type: "button", text: "恢复默认" });
      rmBtn.addEventListener("click", removeCoverOverride);
      coverActions.append(rmBtn);
    }
    coverCard.append(coverActions);
    hero.append(coverCard);

    const info = el("div", { class: "overview-info" });
    info.append(el("h2", { text: man.name || model.folderName || "未命名 Mod" }));
    const meta = el("div", { class: "overview-meta" });
    meta.append(badge(man.id || model.modKey, "gold"));
    meta.append(badge("版本 " + (man.version || "—"), "jade"));
    meta.append(badge("Mod API " + (man.modApiVersion != null ? man.modApiVersion : "—")));
    meta.append(badge("文件夹 " + (model.folderName || "—")));
    if (man.saveCompatibility && man.saveCompatibility.contentRevision != null) meta.append(badge("内容修订 " + man.saveCompatibility.contentRevision));
    if (man.saveCompatibility && man.saveCompatibility.compatibleFrom) meta.append(badge("存档兼容 " + man.saveCompatibility.compatibleFrom));
    info.append(meta);
    if (man.description) info.append(el("p", { class: "overview-desc", text: man.description }));
    if (model.manifestParseError) {
      info.append(el("div", { class: "unknown-banner", text: "manifest.json 解析失败：" + model.manifestParseError + "（可在「Manifest 配置」的原始 JSON 中修复）" }));
    }

    const stats = model.stats;
    const statGrid = el("div", { class: "stat-grid" });
    [
      ["道具", stats.itemCount],
      ["功法", stats.scriptureCount],
      ["招式", stats.spellCount],
      ["坊市货摊", stats.stallCount],
      ["删除声明", stats.deleteCount],
      ["图标文件", stats.iconCount],
      ["JSON 文件", stats.jsonFileCount],
      ["其它文件", stats.otherFileCount],
    ].forEach(([label, value]) => {
      const c = el("div", { class: "stat-card" });
      c.append(el("div", { class: "stat-value", text: String(value != null ? value : 0) }), el("div", { class: "stat-label", text: label }));
      statGrid.append(c);
    });
    info.append(statGrid);
    hero.append(info);
    pane.append(hero);

    pane.append(buildBackupBanner());

    // 分类快捷入口
    const catSec = makeSection("道具分类", "点击分类查看并编辑对应道具");
    const grid = el("div", { class: "cat-grid" });
    const cats = Array.from(model.byCategory.keys()).sort(catSort);
    if (!cats.length) grid.append(el("div", { class: "empty-hint", text: "当前 Mod 没有道具" }));
    cats.forEach((cat) => {
      const arr = model.byCategory.get(cat) || [];
      const btn = el("button", { class: "cat-card", type: "button" });
      btn.append(el("span", { class: "cat-name", text: catLabel(cat) }), el("span", { class: "cat-count", text: String(arr.length) }));
      btn.addEventListener("click", () => navigate({ type: "category", category: cat }));
      grid.append(btn);
    });
    catSec.body.append(grid);
    pane.append(catSec.card);

    // 检查结果
    const issues = model.issues || [];
    const issueSec = makeSection("检查结果", `${issues.length} 条提示`);
    const list = el("div", { class: "issue-list" });
    if (!issues.length) {
      list.append(el("div", { class: "empty-hint", text: "没有发现结构或引用问题。" }));
    }
    issues.slice(0, 80).forEach((issue) => {
      const row = el("div", { class: "issue-row " + issue.level });
      row.append(badge(issue.level === "error" ? "错误" : issue.level === "warn" ? "警告" : "提示", issue.level === "error" ? "red" : issue.level === "warn" ? "orange" : "blue"));
      const main = el("div", { class: "issue-main" });
      main.append(el("div", { class: "issue-title", text: issue.title }), el("div", { class: "issue-detail", text: issue.detail }));
      row.append(main);
      if (issue.path) {
        const act = el("div", { class: "issue-actions" });
        const b = el("button", { class: "btn small", type: "button", text: "定位文件" });
        b.addEventListener("click", () => openPath(issue.path));
        act.append(b);
        row.append(act);
      }
      list.append(row);
    });
    if (issues.length > 80) list.append(el("div", { class: "empty-hint", text: `还有 ${issues.length - 80} 条提示未显示，请按分类逐个检查。` }));
    issueSec.body.append(list);
    pane.append(issueSec.card);
  }

  /* ---------------- 表单控件辅助 ---------------- */

  function textInput(value, onChange, opts) {
    const o = opts || {};
    const input = el(o.multiline ? "textarea" : "input", {
      class: "field-input" + (o.mono ? " mono-input" : ""),
      value: value == null ? "" : String(value),
      placeholder: o.placeholder || "",
    });
    if (o.multiline) input.rows = o.rows || 3;
    else input.type = "text";
    input.addEventListener("input", () => onChange(input.value));
    return input;
  }

  function numberInput(value, onChange, opts) {
    const o = opts || {};
    let last = typeof value === "number" && Number.isFinite(value) ? value : null;
    const input = el("input", {
      class: "field-input num-input",
      type: "number",
      step: o.step || "any",
      value: value === undefined || value === null || value === "" ? "" : String(value),
      placeholder: o.placeholder || "",
    });
    input.addEventListener("input", () => {
      const raw = input.value.trim();
      if (raw === "" || !Number.isFinite(Number(raw))) {
        input.classList.add("invalid");
        return;
      }
      input.classList.remove("invalid");
      let n = Number(raw);
      if (o.integer) n = Math.trunc(n);
      last = n;
      onChange(n);
    });
    input.addEventListener("blur", () => {
      if (input.classList.contains("invalid")) {
        input.value = last === null ? "" : String(last);
        input.classList.remove("invalid");
      }
    });
    return input;
  }

  function selectEnum(enumName, value, onChange, opts) {
    const o = opts || {};
    const map = T.enumMap(enumName) || {};
    const select = el("select", { class: "field-input" });
    if (o.emptyOption !== false) {
      const emptyLabel = o.emptyLabel || "（未设置）";
      const emptyOpt = el("option", { value: "", text: emptyLabel });
      if (value === undefined || value === null || value === "") emptyOpt.selected = true;
      select.append(emptyOpt);
    }
    let found = false;
    Object.keys(map).forEach((val) => {
      if (val === value) found = true;
      const opt = el("option", { value: val, text: map[val] });
      if (val === value) opt.selected = true;
      select.append(opt);
    });
    if (value !== undefined && value !== null && value !== "" && !found) {
      const opt = el("option", { value: String(value), text: `未识别：${value}（保留原值）` });
      opt.selected = true;
      select.append(opt);
      select.classList.add("has-unknown");
    }
    select.addEventListener("change", () => {
      const v = select.value;
      const unknown = v !== "" && !hasOwn(map, v);
      select.classList.toggle("has-unknown", unknown);
      onChange(v === "" ? undefined : v);
    });
    return select;
  }

  function multiEnumChips(holder, key, enumName, onChange) {
    const arr = Array.isArray(holder[key]) ? holder[key] : [];
    const opts = T.enumOptions(enumName);
    const wrap = el("div", { class: "chip-group" });
    const known = new Set(opts.map((o) => o.value));
    const extras = arr.filter((v) => !known.has(v));
    const all = opts.concat(extras.map((v) => ({ value: v, label: `未识别：${v}（保留原值）`, unknown: true })));
    all.forEach((opt) => {
      const checked = arr.includes(opt.value);
      const label = el("label", { class: "chip-check" + (opt.unknown ? " unknown-chip" : "") });
      const input = el("input", { type: "checkbox", checked });
      input.addEventListener("change", () => {
        const cur = Array.isArray(holder[key]) ? holder[key].slice() : [];
        if (input.checked) {
          if (!cur.includes(opt.value)) cur.push(opt.value);
        } else {
          const idx = cur.indexOf(opt.value);
          if (idx >= 0) cur.splice(idx, 1);
        }
        holder[key] = cur;
        onChange();
      });
      label.append(input, el("span", { text: opt.label }));
      wrap.append(label);
    });
    return wrap;
  }

  function quickGrid(defs) {
    const grid = el("div", { class: "quick-grid" });
    defs.forEach((d) => {
      const f = el("div", { class: "quick-field" });
      f.append(el("label", { text: d.label }));
      f.append(
        numberInput(d.get(), (v) => {
          d.set(v);
          handleFieldChange();
        })
      );
      grid.append(f);
    });
    return grid;
  }

  function appendAddFieldRow(container, obj, afterAdd) {
    const row = el("div", { class: "add-field-row" });
    const input = el("input", { class: "field-input mini", type: "text", placeholder: "添加字段名（如 amount / unknownKey）" });
    const btn = el("button", { class: "mini-btn", type: "button", text: "添加字段" });
    const doAdd = () => {
      const nk = input.value.trim();
      if (!nk) return;
      if (hasOwn(obj, nk)) {
        alert("该字段已存在");
        return;
      }
      obj[nk] = ME.fields.newFieldValue(nk);
      handleFieldChange();
      if (afterAdd) afterAdd();
      else rerenderDetailKeepScroll();
    };
    btn.addEventListener("click", doAdd);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        doAdd();
      }
    });
    row.append(input, btn);
    container.append(row);
  }

  /* ---------------- 道具 / 功法 / 招式编辑 ---------------- */

  function findPrimaryProgression(item) {
    if (!item || !Array.isArray(item.effectList)) return null;
    const index = item.effectList.findIndex((e) => e && e.kind === "scriptureProgression");
    if (index < 0) return null;
    return { effect: item.effectList[index], index };
  }

  function spellsForScripture(entry) {
    const model = state.model;
    if (!model || !entry || entry.numericId == null) return [];
    return model.spells.filter((s) => s.item && s.item.spell && Number(s.item.spell.sourceScriptureNumericId) === Number(entry.numericId));
  }

  function spellsForLayer(entry, layerNumber) {
    return spellsForScripture(entry).filter((s) => Number(s.item.spell.unlockLayer) === Number(layerNumber));
  }

  function renderItemDetail(pane, entry) {
    if (entry.isDelete) return renderDeleteDetail(pane, entry);
    const file = entry.file;
    const item = entry.item;
    const headerIcon = makeIconBox(entry, "detail-icon", entry.name.slice(0, 1));
    const badges = [badge(T.categoryLabel(entry.category), "gold")];
    if (entry.grade) badges.push(badge(T.gradeLabel(entry.grade), "jade"));
    if (entry.element) badges.push(badge(T.elementLabel(entry.element), "blue"));
    if (entry.mode) badges.push(badge(T.enumLabel("mode", entry.mode), "muted"));
    if (item.spell) badges.push(badge("招式配置", "purple"));
    const sub = [
      el("code", { text: "#" + (entry.numericId != null ? entry.numericId : "?") }),
      el("code", { text: file.path }),
      badge(entry.wrapper === "mode-item" ? "包装结构：mode + item" : "结构：直接道具对象", "muted"),
    ];
    const actions = [buildRevertButton(file)];
    makeDetailHeader(pane, {
      iconNode: headerIcon,
      title: entry.name,
      badges,
      sub,
      actions,
      tabs: [
        { id: "form", label: "可视化编辑" },
        { id: "raw", label: "原始 JSON" },
      ],
      activeTab: state.tab,
    });
    if (state.tab === "raw") {
      renderRawTab(pane, file, () => handleRawApplied(file));
      return;
    }
    const bodyWrap = el("div");
    pane.append(bodyWrap);
    renderItemForm(bodyWrap, entry);
  }

  function renderItemForm(container, entry) {
    const item = entry.item;
    const handled = new Set();
    const basic = makeSection("基础信息", "名称、描述、类别、品阶、属性、图标与投放状态");
    const grid = el("div", { class: "form-grid" });
    const addField = (labelText, control, span2) => {
      const f = el("div", { class: "form-field" + (span2 ? " span-2" : "") });
      f.append(el("label", { text: labelText }), control);
      grid.append(f);
    };

    addField(
      "名称（name）",
      textInput(item.name || "", (v) => {
        item.name = v;
        handleFieldChange();
      }),
      true
    );
    handled.add("name");

    addField(
      "描述（description）",
      textInput(
        item.description || "",
        (v) => {
          item.description = v;
          handleFieldChange();
        },
        { multiline: true, rows: 3 }
      ),
      true
    );
    handled.add("description");

    addField(
      "类别（category）",
      selectEnum("category", item.category, (v) => {
        setOrDelete(item, "category", v);
        handleFieldChange();
      })
    );
    handled.add("category");

    addField(
      "品阶（grade）",
      selectEnum("grade", item.grade, (v) => {
        setOrDelete(item, "grade", v);
        handleFieldChange();
      })
    );
    handled.add("grade");

    addField(
      "属性（element）",
      selectEnum("element", item.element, (v) => {
        setOrDelete(item, "element", v);
        handleFieldChange();
      })
    );
    handled.add("element");

    addField(
      "图标名（iconBasename）",
      textInput(item.iconBasename || "", (v) => {
        item.iconBasename = v;
        handleFieldChange();
      }, { mono: true })
    );
    handled.add("iconBasename");

    addField(
      "编号（numericId）",
      numberInput(item.numericId, (v) => {
        item.numericId = v;
        handleFieldChange();
      }, { integer: true })
    );
    handled.add("numericId");

    addField(
      "价格（price）",
      numberInput(item.price, (v) => {
        item.price = v;
        handleFieldChange();
      })
    );
    handled.add("price");

    if (entry.wrapper === "mode-item") {
      const wrapperFile = entry.file;
      addField(
        "写入模式（文件包装器 mode）",
        selectEnum(
          "mode",
          wrapperFile.data && wrapperFile.data.mode,
          (v) => {
            if (v !== undefined) wrapperFile.data.mode = v;
            handleFieldChange();
          },
          { emptyOption: false }
        )
      );
    }

    addField(
      "标签（tags，用逗号分隔）",
      textInput(Array.isArray(item.tags) ? item.tags.join("，") : "", (v) => {
        item.tags = v
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean);
        handleFieldChange();
      })
    );
    handled.add("tags");

    const checkRow = el("div", { class: "check-row" });
    const pubLabel = el("label");
    const pubInput = el("input", { type: "checkbox", checked: !!item.isPublished });
    pubInput.addEventListener("change", () => {
      item.isPublished = pubInput.checked;
      handleFieldChange();
    });
    pubLabel.append(pubInput, el("span", { text: "已发布（isPublished）" }));
    const obtLabel = el("label");
    const obtInput = el("input", { type: "checkbox", checked: !!item.isObtainable });
    obtInput.addEventListener("change", () => {
      item.isObtainable = obtInput.checked;
      handleFieldChange();
    });
    obtLabel.append(obtInput, el("span", { text: "可获得（isObtainable）" }));
    checkRow.append(pubLabel, obtLabel);
    addField("投放状态", checkRow, true);
    handled.add("isPublished");
    handled.add("isObtainable");

    const featuresField = el("div", { class: "form-field span-2" });
    featuresField.append(el("label", { text: "特性（features）" }));
    featuresField.append(
      multiEnumChips(item, "features", "feature", () => {
        handleFieldChange();
      })
    );
    grid.append(featuresField);
    handled.add("features");

    basic.body.append(grid);
    container.append(basic.card);

    const effectList = Array.isArray(item.effectList) ? item.effectList : null;
    const prog = findPrimaryProgression(item);
    const isScripture = entry.category === "scripture" || !!prog;

    if (isScripture) {
      if (prog && prog.effect.scriptureProgression && Array.isArray(prog.effect.scriptureProgression.layers)) {
        renderScriptureLayers(container, entry, prog.effect);
      } else {
        const warn = makeSection("功法层数", "未找到 scriptureProgression.layers");
        warn.body.append(el("div", { class: "unknown-banner", text: "该功法没有可识别的 scriptureProgression.layers 结构。请检查「原始 JSON」，或使用下方效果列表/其余字段直接编辑。" }));
        container.append(warn.card);
      }
    }

    // 效果列表（功法根效果会排除 scriptureProgression 本身）
    if (effectList) {
      const excludeIdx = prog ? new Set([prog.index]) : new Set();
      const rootCount = effectList.length - (prog ? 1 : 0);
      if (!isScripture || rootCount > 0 || effectList.length === 0) {
        renderEffectList(container, item, {
          title: isScripture ? "功法根效果" : "效果列表",
          excludeIndexes: excludeIdx,
        });
      }
      handled.add("effectList");
    }

    // 招式配置
    if (isPlainObject(item.spell)) {
      renderSpellConfig(container, entry, item.spell);
      handled.add("spell");
    }

    // 其余字段
    const remainingKeys = Object.keys(item).filter((k) => !handled.has(k));
    const rest = makeSection("其余字段", "包含分布、形状、灵力池等全部原始字段；未识别字段会标记并保留");
    if (remainingKeys.length === 0) rest.body.append(el("div", { class: "empty-hint", text: "没有其它字段" }));
    else {
      ME.fields.renderObjectFields(rest.body, item, { onChange: handleFieldChange, rerender: null }, { exclude: handled });
    }
    appendAddFieldRow(rest.body, item, () => rerenderDetailKeepScroll());
    container.append(rest.card);
  }

  function renderSpellConfig(container, entry, spell) {
    const model = state.model;
    const sec = makeSection("招式配置", "来源功法、解锁层数与定位；点击下方按钮可跳转到来源功法");
    const grid = el("div", { class: "form-grid" });
    const handled = new Set();
    const addField = (labelText, control, span2) => {
      const f = el("div", { class: "form-field" + (span2 ? " span-2" : "") });
      f.append(el("label", { text: labelText }), control);
      grid.append(f);
    };

    // 来源功法选择
    const srcSelect = el("select", { class: "field-input" });
    const srcVal = spell.sourceScriptureNumericId;
    const emptyOpt = el("option", { value: "", text: "（未设置）" });
    if (srcVal === undefined || srcVal === null || srcVal === "") emptyOpt.selected = true;
    srcSelect.append(emptyOpt);
    let srcFound = false;
    model.scriptures.forEach((s) => {
      const id = Number(s.numericId);
      if (Number(srcVal) === id) srcFound = true;
      const opt = el("option", { value: String(id), text: `${s.name}（#${id}）` });
      if (Number(srcVal) === id) opt.selected = true;
      srcSelect.append(opt);
    });
    if (srcVal !== undefined && srcVal !== null && srcVal !== "" && !srcFound) {
      const opt = el("option", { value: String(srcVal), text: `未在当前 Mod 找到：#${srcVal}（保留原值）` });
      opt.selected = true;
      srcSelect.append(opt);
      srcSelect.classList.add("has-unknown");
    }
    srcSelect.addEventListener("change", () => {
      if (srcSelect.value === "") delete spell.sourceScriptureNumericId;
      else spell.sourceScriptureNumericId = Number(srcSelect.value);
      handleFieldChange();
      rerenderDetailKeepScroll();
    });
    addField("来源功法（sourceScriptureNumericId）", srcSelect);
    handled.add("sourceScriptureNumericId");

    addField(
      "解锁层数（unlockLayer）",
      numberInput(spell.unlockLayer, (v) => {
        spell.unlockLayer = v;
        handleFieldChange();
      }, { integer: true, placeholder: "如 2" })
    );
    handled.add("unlockLayer");

    addField(
      "奖励类型（rewardKind）",
      selectEnum("rewardKind", spell.rewardKind, (v) => {
        setOrDelete(spell, "rewardKind", v);
        handleFieldChange();
      })
    );
    handled.add("rewardKind");

    addField(
      "触发方式（triggerMode）",
      selectEnum("triggerMode", spell.triggerMode, (v) => {
        setOrDelete(spell, "triggerMode", v);
        handleFieldChange();
      })
    );
    handled.add("triggerMode");

    addField(
      "定位（role）",
      selectEnum("role", spell.role, (v) => {
        setOrDelete(spell, "role", v);
        handleFieldChange();
      })
    );
    handled.add("role");

    const srcEntry = srcVal !== undefined && srcVal !== null ? model.itemByNumericId.get(Number(srcVal)) : null;
    if (srcEntry && model.scriptures.includes(srcEntry)) {
      const linkWrap = el("div", { class: "form-field span-2" });
      linkWrap.append(el("label", { text: "关联跳转" }));
      const chip = el("button", { class: "spell-chip", type: "button" });
      chip.append(el("span", { text: "打开来源功法：" + srcEntry.name }), el("span", { class: "chip-id", text: "#" + srcEntry.numericId }));
      chip.addEventListener("click", () => selectEntry(srcEntry));
      linkWrap.append(chip);
      grid.append(linkWrap);
    }
    sec.body.append(grid);

    const rem = Object.keys(spell).filter((k) => !handled.has(k));
    if (rem.length) {
      sec.body.append(el("div", { class: "layer-section-title", text: "其它招式字段" }));
      ME.fields.renderObjectFields(sec.body, spell, { onChange: handleFieldChange, rerender: null }, { exclude: handled });
    }
    appendAddFieldRow(sec.body, spell, () => rerenderDetailKeepScroll());
    container.append(sec.card);
  }

  function renderScriptureLayers(container, entry, progEffect) {
    const sp = progEffect.scriptureProgression;
    const layers = sp.layers;
    const sec = makeSection("功法层数", `${layers.length} 层 · 每层可改突破条件、层效果与关键数值；关联招式可直接点开`);
    if (!layers.length) sec.body.append(el("div", { class: "empty-hint", text: "该功法没有定义层数" }));
    layers.forEach((layer, idx) => {
      if (isPlainObject(layer)) sec.body.append(buildLayerCard(entry, layer, idx));
      else sec.body.append(el("div", { class: "unknown-banner", text: `第 ${idx + 1} 层不是对象结构，请在原始 JSON 中编辑。` }));
    });
    const rem = Object.keys(sp).filter((k) => k !== "layers");
    if (rem.length) {
      sec.body.append(el("div", { class: "layer-section-title", text: "功法进度其它字段" }));
      ME.fields.renderObjectFields(sec.body, sp, { onChange: handleFieldChange, rerender: null }, { exclude: new Set(["layers"]) });
      appendAddFieldRow(sec.body, sp, () => rerenderDetailKeepScroll());
    }
    container.append(sec.card);
  }

  const QUICK_NUM_KEYS = new Set(["amountPerEventBuffStack", "amount", "delta", "valuePerStack", "countPerStack", "value", "count", "consumeRatio"]);

  function collectLayerQuickNumerics(layer) {
    const list = layer && layer.effects && Array.isArray(layer.effects.effectList) ? layer.effects.effectList : [];
    const res = [];
    list.forEach((eff, i) => {
      if (!isPlainObject(eff)) return;
      const containers = [];
      if (isPlainObject(eff.triggeredEffect)) containers.push(eff.triggeredEffect);
      if (Array.isArray(eff.executors)) {
        eff.executors.forEach((ex) => {
          if (isPlainObject(ex)) containers.push(ex);
        });
      }
      containers.forEach((obj) => {
        Object.keys(obj).forEach((k) => {
          if (!QUICK_NUM_KEYS.has(k) || typeof obj[k] !== "number") return;
          if (obj[k] === 0) return;
          res.push({
            label: `${eff.label ? shortLabel(eff.label, 16) : "效果" + (i + 1)} · ${T.keyLabel(k)}`,
            obj,
            key: k,
          });
        });
      });
    });
    return res.slice(0, 18);
  }

  function buildLayerCard(entry, layer, index) {
    const card = el("div", { class: "layer-card" });
    const head = el("div", { class: "layer-head" });
    head.append(el("span", { class: "layer-title", text: `第 ${index + 1} 层` }));
    if (layer.breakthroughTargetProgress != null) head.append(el("span", { class: "layer-badge", text: `突破目标 ${layer.breakthroughTargetProgress}` }));
    if (layer.breakthroughTimeLimitSec != null) head.append(el("span", { class: "layer-badge", text: `时限 ${layer.breakthroughTimeLimitSec}s` }));
    if (layer.breakthroughCooldownSec != null) head.append(el("span", { class: "layer-badge", text: `冷却 ${layer.breakthroughCooldownSec}s` }));
    if (layer.requirements && layer.requirements.requiredCultivation != null) {
      head.append(el("span", { class: "layer-badge", text: `需修为 ${layer.requirements.requiredCultivation}` }));
    }
    const linked = spellsForLayer(entry, index + 1);
    if (linked.length) head.append(el("span", { class: "layer-badge", text: `关联招式 ${linked.length}` }));
    card.append(head);

    const body = el("div", { class: "layer-body" });

    // 突破参数快捷修改
    const quickTop = [];
    if (hasOwn(layer, "breakthroughTargetProgress")) {
      quickTop.push({ label: "突破目标进度", get: () => layer.breakthroughTargetProgress, set: (v) => (layer.breakthroughTargetProgress = v) });
    }
    if (hasOwn(layer, "breakthroughTimeLimitSec")) {
      quickTop.push({ label: "突破时限（秒）", get: () => layer.breakthroughTimeLimitSec, set: (v) => (layer.breakthroughTimeLimitSec = v) });
    }
    if (hasOwn(layer, "breakthroughCooldownSec")) {
      quickTop.push({ label: "突破冷却（秒）", get: () => layer.breakthroughCooldownSec, set: (v) => (layer.breakthroughCooldownSec = v) });
    }
    if (quickTop.length) body.append(quickGrid(quickTop));

    // 本层关键数值（快捷）
    const quickNums = collectLayerQuickNumerics(layer);
    if (quickNums.length) {
      body.append(el("div", { class: "layer-section-title", text: "本层关键数值（快捷修改，下方层效果中也可逐项修改）" }));
      body.append(
        quickGrid(
          quickNums.map((x) => ({
            label: x.label,
            get: () => x.obj[x.key],
            set: (v) => (x.obj[x.key] = v),
          }))
        )
      );
    }

    // 关联招式
    body.append(el("div", { class: "layer-section-title", text: "关联招式" }));
    if (linked.length) {
      const row = el("div", { class: "spell-chip-row" });
      linked.forEach((sp) => {
        const chip = el("button", { class: "spell-chip", type: "button", title: "点击编辑招式：" + sp.file.path });
        chip.append(el("span", { text: sp.name }), el("span", { class: "chip-id", text: `#${sp.numericId} · 第${sp.item.spell.unlockLayer}层` }));
        chip.addEventListener("click", () => selectEntry(sp));
        row.append(chip);
      });
      body.append(row);
    } else {
      body.append(el("div", { class: "empty-hint", text: "本层没有绑定招式（招式的 spell.unlockLayer 决定所属层）" }));
    }

    // 层效果
    if (isPlainObject(layer.effects)) {
      renderEffectList(body, layer.effects, { compact: true, title: "层效果" });
    } else {
      body.append(el("div", { class: "empty-hint", text: "本层没有 effects.effectList 字段（可在下方「添加字段」中添加 effects）" }));
    }

    // 突破需求
    if (isPlainObject(layer.requirements)) {
      body.append(el("div", { class: "layer-section-title", text: "突破需求" }));
      ME.fields.renderObjectFields(body, layer.requirements, { onChange: handleFieldChange, rerender: null }, {});
      appendAddFieldRow(body, layer.requirements, () => rerenderDetailKeepScroll());
    }

    // 其它层字段
    const handledLayer = new Set(["effects", "requirements", "breakthroughTargetProgress", "breakthroughTimeLimitSec", "breakthroughCooldownSec"]);
    const remKeys = Object.keys(layer).filter((k) => !handledLayer.has(k));
    if (remKeys.length) {
      body.append(el("div", { class: "layer-section-title", text: "其它层字段" }));
      ME.fields.renderObjectFields(body, layer, { onChange: handleFieldChange, rerender: null }, { exclude: handledLayer });
    }
    appendAddFieldRow(body, layer, () => rerenderDetailKeepScroll());
    card.append(body);
    return card;
  }

  /* ---------------- 效果列表编辑器 ---------------- */

  function defaultNewEffect() {
    return {
      id: "new-effect",
      kind: "triggered",
      label: "新效果",
      triggeredEffect: { trigger: "onActiveSpellCast", type: "applyBuff", buffId: "dew", amount: 1 },
    };
  }

  function renderEffectList(container, owner, options) {
    const o = options || {};
    const listKey = o.listKey || "effectList";
    const list = Array.isArray(owner[listKey]) ? owner[listKey] : [];
    const exclude = o.excludeIndexes || new Set();
    const entries = [];
    list.forEach((eff, idx) => {
      if (!exclude.has(idx)) entries.push({ eff, idx });
    });

    const addEffect = () => {
      if (!Array.isArray(owner[listKey])) owner[listKey] = [];
      const arr = owner[listKey];
      let next;
      if (arr.length > 0) {
        next = ME.fields.deepClone(arr[arr.length - 1]);
        if (isPlainObject(next) && next.id) next.id = String(next.id) + "-copy";
      } else {
        next = defaultNewEffect();
      }
      arr.push(next);
      handleFieldChange();
      rerenderDetailKeepScroll();
    };

    let body;
    if (o.compact) {
      const row = el("div", { class: "layer-section-title" });
      row.append(el("span", { text: `${o.title || "层效果"}（${entries.length} 条）` }));
      const addBtn = el("button", { class: "mini-btn", type: "button", text: "+ 添加效果" });
      addBtn.addEventListener("click", addEffect);
      row.append(addBtn);
      container.append(row);
      body = container;
    } else {
      const sec = makeSection(o.title || "效果列表", `${entries.length} 条效果 · 数值与执行器可在每条效果内逐项修改`);
      const addBtn = el("button", { class: "btn small", type: "button", text: "+ 添加效果" });
      addBtn.addEventListener("click", addEffect);
      sec.head.append(addBtn);
      container.append(sec.card);
      body = sec.body;
    }

    if (entries.length === 0) body.append(el("div", { class: "empty-hint", text: "没有效果" }));
    entries.forEach(({ eff, idx }, displayIdx) => {
      if (!isPlainObject(eff)) {
        body.append(el("div", { class: "unknown-banner", text: `第 ${idx + 1} 条效果不是对象结构，请在原始 JSON 中编辑。` }));
        return;
      }
      body.append(buildEffectCard(list, idx, eff, displayIdx));
    });
  }

  function buildEffectCard(list, idx, eff, displayIdx) {
    const card = el("div", { class: "effect-card" });
    const head = el("div", { class: "effect-head" });
    head.append(el("span", { class: "effect-index", text: `#${displayIdx + 1}` }));
    const hasKind = typeof eff.kind === "string" && eff.kind !== "";
    const knownKind = hasKind && T.isKnownEnumValue("effectKind", eff.kind);
    const kindText = !hasKind ? "未指定类型" : knownKind ? T.enumLabel("effectKind", eff.kind) : `未识别：${eff.kind}`;
    head.append(el("span", { class: "effect-kind-badge" + (knownKind ? "" : " unknown"), text: kindText }));
    if (eff.id) head.append(el("code", { class: "effect-id", text: String(eff.id) }));
    head.append(el("span", { style: "flex:1 1 auto;" }));
    const delBtn = el("button", { class: "mini-btn danger", type: "button", text: "删除" });
    delBtn.addEventListener("click", async () => {
      const body = el("div");
      body.append(el("p", { text: `确定删除第 ${idx + 1} 条效果「${eff.label || eff.id || "未命名"}」吗？` }));
      body.append(el("p", { text: "删除只影响内存中的内容，可点击「放弃修改」还原文件，尚未写回磁盘。" }));
      const ok = await confirmDialog("删除效果", body, { confirmLabel: "删除", danger: true });
      if (!ok) return;
      list.splice(idx, 1);
      handleFieldChange();
      rerenderDetailKeepScroll();
      toast("已删除效果（尚未写回磁盘）");
    });
    head.append(delBtn);
    card.append(head);

    const body = el("div", { class: "effect-body" });
    if (hasKind && !knownKind) {
      body.append(
        el("div", {
          class: "unknown-banner",
          text: `未识别效果类型「${eff.kind}」：所有字段都会按通用结构完整保留，可直接编辑；如不确定含义，建议先备份或查阅该 Mod 的说明。`,
        })
      );
    } else if (!hasKind) {
      body.append(el("div", { class: "unknown-banner", text: "该效果没有 kind 字段：仍可编辑 label 与全部其它字段，并会原样保存。" }));
    }

    const labelRow = el("div", { class: "effect-label-row" });
    labelRow.append(el("label", { text: "效果文案（label，显示给玩家的说明）" }));
    const labelInput = el("input", { class: "field-input", type: "text", value: eff.label == null ? "" : String(eff.label), placeholder: "玩家看到的效果说明" });
    labelInput.addEventListener("input", () => {
      eff.label = labelInput.value;
      handleFieldChange();
    });
    labelRow.append(labelInput);
    body.append(labelRow);

    const quick = [];
    if (typeof eff.intervalSec === "number") quick.push({ label: "间隔（秒）", get: () => eff.intervalSec, set: (v) => (eff.intervalSec = v) });
    if (isPlainObject(eff.periodicPulse) && typeof eff.periodicPulse.intervalSec === "number") {
      quick.push({ label: "轮转间隔（秒）", get: () => eff.periodicPulse.intervalSec, set: (v) => (eff.periodicPulse.intervalSec = v) });
    }
    if (isPlainObject(eff.active) && typeof eff.active.cooldownSec === "number") {
      quick.push({ label: "冷却（秒）", get: () => eff.active.cooldownSec, set: (v) => (eff.active.cooldownSec = v) });
    }
    if (typeof eff.cooldownSec === "number") quick.push({ label: "冷却（秒）", get: () => eff.cooldownSec, set: (v) => (eff.cooldownSec = v) });
    if (quick.length) body.append(quickGrid(quick));

    const exclude = new Set(["id", "kind", "label"]);
    ME.fields.renderObjectFields(body, eff, { onChange: handleFieldChange, rerender: null }, { exclude });
    appendAddFieldRow(body, eff, () => rerenderDetailKeepScroll());
    card.append(body);
    return card;
  }

  /* ---------------- 坊市货摊编辑 ---------------- */

  function renderStallDetail(pane, stall) {
    const file = stall.file;
    const data = stall.data;
    const headerIcon = el("div", { class: "detail-icon", text: "市" });
    const badges = [badge("坊市货摊", "gold"), badge(`${stall.offerCount} 个货签`, "blue")];
    if (file.parseError) badges.push(badge("JSON 解析失败", "red"));
    const sub = [el("code", { text: stall.id }), el("code", { text: file.path })];
    const actions = [buildRevertButton(file)];
    makeDetailHeader(pane, {
      iconNode: headerIcon,
      title: stall.name,
      badges,
      sub,
      actions,
      tabs: [
        { id: "form", label: "可视化编辑" },
        { id: "raw", label: "原始 JSON" },
      ],
      activeTab: state.tab,
    });
    if (state.tab === "raw") {
      renderRawTab(pane, file, () => handleRawApplied(file));
      return;
    }

    const handled = new Set();
    const basic = makeSection("货摊信息", "名称、掌柜、描述与补货周期");
    const grid = el("div", { class: "form-grid" });
    const addField = (labelText, control, span2) => {
      const f = el("div", { class: "form-field" + (span2 ? " span-2" : "") });
      f.append(el("label", { text: labelText }), control);
      grid.append(f);
    };
    addField(
      "货摊名称（name）",
      textInput(data.name || "", (v) => {
        data.name = v;
        handleFieldChange();
      }),
      true
    );
    handled.add("name");
    addField(
      "掌柜名（npcName）",
      textInput(data.npcName || "", (v) => {
        data.npcName = v;
        handleFieldChange();
      })
    );
    handled.add("npcName");
    addField(
      "补货周期（refreshDays）",
      numberInput(data.refreshDays, (v) => {
        data.refreshDays = v;
        handleFieldChange();
      }, { integer: true })
    );
    handled.add("refreshDays");
    addField(
      "描述（description）",
      textInput(
        data.description || "",
        (v) => {
          data.description = v;
          handleFieldChange();
        },
        { multiline: true, rows: 2 }
      ),
      true
    );
    handled.add("description");
    basic.body.append(grid);
    pane.append(basic.card);

    // 货签列表
    const offers = Array.isArray(data.offers) ? data.offers : null;
    const offerSec = makeSection("货签列表（offers）", offers ? `${offers.length} 个货签 · 可直接选择模板道具并修改价格/库存` : "未找到 offers 数组");
    if (!offers) {
      offerSec.body.append(el("div", { class: "unknown-banner", text: "offers 字段不是数组，请在原始 JSON 中编辑，或使用下方其余字段查看。" }));
      pane.append(offerSec.card);
    } else {
      const addOffer = () => {
        let next;
        if (offers.length > 0) next = ME.fields.deepClone(offers[offers.length - 1]);
        else {
          next = {
            id: "new-offer",
            label: "新货签",
            templateNumericId: state.model.items.find((e) => !e.isDelete && e.numericId != null)?.numericId || 0,
            count: 1,
            stock: 1,
            restockable: true,
            cost: { type: "spiritStones", amount: 10 },
          };
        }
        if (isPlainObject(next) && next.id) next.id = String(next.id) + "-copy";
        offers.push(next);
        handleFieldChange();
        rerenderDetailKeepScroll();
      };
      const addBtn = el("button", { class: "btn small", type: "button", text: "+ 添加货签" });
      addBtn.addEventListener("click", addOffer);
      offerSec.head.append(addBtn);
      if (offers.length === 0) offerSec.body.append(el("div", { class: "empty-hint", text: "没有货签" }));
      offers.forEach((offer, idx) => {
        if (!isPlainObject(offer)) {
          offerSec.body.append(el("div", { class: "unknown-banner", text: `第 ${idx + 1} 个货签不是对象结构，请在原始 JSON 中编辑。` }));
          return;
        }
        offerSec.body.append(buildOfferCard(offers, idx, offer));
      });
      pane.append(offerSec.card);
    }
    handled.add("offers");

    // 其余字段
    const rest = makeSection("其余货摊字段", "官方坊市节点等原始字段；未识别字段会标记并保留");
    const rem = Object.keys(data).filter((k) => !handled.has(k));
    if (rem.length === 0) rest.body.append(el("div", { class: "empty-hint", text: "没有其它字段" }));
    else ME.fields.renderObjectFields(rest.body, data, { onChange: handleFieldChange, rerender: null }, { exclude: handled });
    appendAddFieldRow(rest.body, data, () => rerenderDetailKeepScroll());
    pane.append(rest.card);
  }

  function buildOfferCard(offers, idx, offer) {
    const card = el("div", { class: "effect-card" });
    const head = el("div", { class: "effect-head" });
    head.append(el("span", { class: "effect-index", text: `#${idx + 1}` }));
    if (offer.id) head.append(el("code", { class: "effect-id", text: String(offer.id) }));
    head.append(el("span", { style: "flex:1 1 auto;" }));
    const delBtn = el("button", { class: "mini-btn danger", type: "button", text: "删除" });
    delBtn.addEventListener("click", async () => {
      const body = el("div");
      body.append(el("p", { text: `确定删除货签「${offer.label || offer.id || "未命名"}」吗？` }));
      body.append(el("p", { text: "删除只影响内存，尚未写回磁盘，可用「放弃修改」还原文件。" }));
      const ok = await confirmDialog("删除货签", body, { confirmLabel: "删除", danger: true });
      if (!ok) return;
      offers.splice(idx, 1);
      handleFieldChange();
      rerenderDetailKeepScroll();
      toast("已删除货签（尚未写回磁盘）");
    });
    head.append(delBtn);
    card.append(head);

    const body = el("div", { class: "effect-body" });
    const grid = el("div", { class: "form-grid" });
    const addField = (labelText, control, span2) => {
      const f = el("div", { class: "form-field" + (span2 ? " span-2" : "") });
      f.append(el("label", { text: labelText }), control);
      grid.append(f);
    };

    addField(
      "货签文案（label）",
      textInput(offer.label || "", (v) => {
        offer.label = v;
        handleFieldChange();
      }),
      true
    );

    // 模板道具选择
    const itemSelect = el("select", { class: "field-input" });
    const emptyOpt = el("option", { value: "", text: "（未设置）" });
    if (offer.templateNumericId === undefined || offer.templateNumericId === null) emptyOpt.selected = true;
    itemSelect.append(emptyOpt);
    let found = false;
    state.model.items.forEach((e) => {
      if (e.isDelete || e.numericId == null) return;
      if (Number(offer.templateNumericId) === Number(e.numericId)) found = true;
      const opt = el("option", { value: String(e.numericId), text: `${e.name}（#${e.numericId}）` });
      if (Number(offer.templateNumericId) === Number(e.numericId)) opt.selected = true;
      itemSelect.append(opt);
    });
    if (offer.templateNumericId !== undefined && offer.templateNumericId !== null && offer.templateNumericId !== "" && !found) {
      const opt = el("option", { value: String(offer.templateNumericId), text: `未在当前 Mod 找到：#${offer.templateNumericId}（保留原值）` });
      opt.selected = true;
      itemSelect.append(opt);
      itemSelect.classList.add("has-unknown");
    }
    itemSelect.addEventListener("change", () => {
      if (itemSelect.value === "") delete offer.templateNumericId;
      else offer.templateNumericId = Number(itemSelect.value);
      handleFieldChange();
    });
    addField("模板道具（templateNumericId）", itemSelect);

    addField(
      "数量（count）",
      numberInput(offer.count, (v) => {
        offer.count = v;
        handleFieldChange();
      }, { integer: true })
    );
    addField(
      "库存（stock）",
      numberInput(offer.stock, (v) => {
        offer.stock = v;
        handleFieldChange();
      }, { integer: true })
    );

    const restockRow = el("div", { class: "check-row" });
    const rLabel = el("label");
    const rInput = el("input", { type: "checkbox", checked: !!offer.restockable });
    rInput.addEventListener("change", () => {
      offer.restockable = rInput.checked;
      handleFieldChange();
    });
    rLabel.append(rInput, el("span", { text: "可补货（restockable）" }));
    restockRow.append(rLabel);
    addField("补货", restockRow);

    // 成本
    if (!isPlainObject(offer.cost)) {
      const f = el("div", { class: "form-field span-2" });
      f.append(el("label", { text: "成本（cost）" }));
      const row = el("div", { class: "null-field" });
      row.append(el("span", { class: "null-text", text: offer.cost === undefined ? "未设置 cost 字段" : "cost 不是对象结构（" + typeof offer.cost + "）" }));
      const createBtn = el("button", { class: "mini-btn", type: "button", text: "创建 cost 对象" });
      createBtn.addEventListener("click", () => {
        offer.cost = { type: "spiritStones", amount: 0 };
        handleFieldChange();
        rerenderDetailKeepScroll();
      });
      row.append(createBtn);
      f.append(row);
      grid.append(f);
    } else {
      const cost = offer.cost;
      addField(
        "成本类型（cost.type）",
        selectEnum("costType", cost.type, (v) => {
          if (v === undefined) delete cost.type;
          else cost.type = v;
          handleFieldChange();
          rerenderDetailKeepScroll();
        })
      );
      addField(
        "成本数量（cost.amount）",
        numberInput(cost.amount, (v) => {
          cost.amount = v;
          handleFieldChange();
        })
      );
      if (cost.type === "item") {
        addField(
          "成本道具编号（cost.templateNumericId）",
          numberInput(cost.templateNumericId, (v) => {
            cost.templateNumericId = v;
            handleFieldChange();
          }, { integer: true })
        );
      }
      const handledCost = new Set(["type", "amount"]);
      if (cost.type === "item") handledCost.add("templateNumericId");
      const costRem = Object.keys(cost).filter((k) => !handledCost.has(k));
      if (costRem.length) {
        const wrap = el("div", { class: "form-field span-2" });
        wrap.append(el("label", { text: "其它成本字段" }));
        ME.fields.renderObjectFields(wrap, cost, { onChange: handleFieldChange, rerender: null }, { exclude: handledCost });
        appendAddFieldRow(wrap, cost, () => rerenderDetailKeepScroll());
        grid.append(wrap);
      }
    }
    body.append(grid);

    // 其它货签字段
    const handledOffer = new Set(["label", "templateNumericId", "count", "stock", "restockable", "cost"]);
    const rem = Object.keys(offer).filter((k) => !handledOffer.has(k));
    if (rem.length) {
      body.append(el("div", { class: "layer-section-title", text: "其它货签字段" }));
      ME.fields.renderObjectFields(body, offer, { onChange: handleFieldChange, rerender: null }, { exclude: handledOffer });
    }
    appendAddFieldRow(body, offer, () => rerenderDetailKeepScroll());
    card.append(body);
    return card;
  }

  /* ---------------- 删除声明 / Manifest / 其它文件 ---------------- */

  function renderDeleteDetail(pane, entry) {
    const file = entry.file;
    makeDetailHeader(pane, {
      iconNode: el("div", { class: "detail-icon", text: "删" }),
      title: entry.name,
      badges: [badge("删除声明", "red"), badge("只读提示", "muted")],
      sub: [el("code", { text: file.path })],
      actions: [buildRevertButton(file)],
      tabs: [
        { id: "form", label: "可视化编辑" },
        { id: "raw", label: "原始 JSON" },
      ],
      activeTab: state.tab,
    });
    if (state.tab === "raw") {
      renderRawTab(pane, file, () => handleRawApplied(file));
      return;
    }
    const sec = makeSection("删除声明", "第一版仅修改现有条目，不提供删除声明的可视化编辑");
    sec.body.append(el("p", { class: "empty-hint", text: `此文件声明删除编号 ${entry.numericId} 的道具（mode: delete）。如需调整，请在原始 JSON 中编辑，或删除该声明文件。` }));
    const btn = el("button", { class: "btn", type: "button", text: "打开原始 JSON" });
    btn.addEventListener("click", () => {
      state.tab = "raw";
      renderDetail();
    });
    sec.body.append(btn);
    pane.append(sec.card);
  }

  function renderManifest(pane) {
    const file = state.model.manifestFile;
    const man = state.model.manifest;
    if (!file) return renderPlaceholder(pane, "没有找到 manifest.json");
    const headerIcon = el("div", { class: "detail-icon", text: "卷" });
    const badges = [badge("Manifest 配置", "gold")];
    if (man && man.version) badges.push(badge("版本 " + man.version, "jade"));
    if (state.model.manifestParseError) badges.push(badge("JSON 解析失败", "red"));
    makeDetailHeader(pane, {
      iconNode: headerIcon,
      title: (man && man.name) || "manifest.json",
      badges,
      sub: [el("code", { text: file.path })],
      actions: [buildRevertButton(file)],
      tabs: [
        { id: "form", label: "可视化编辑" },
        { id: "raw", label: "原始 JSON" },
      ],
      activeTab: state.tab,
    });
    if (state.tab === "raw") {
      renderRawTab(pane, file, () => handleRawApplied(file));
      return;
    }
    if (state.model.manifestParseError || !isPlainObject(man)) {
      const sec = makeSection("manifest.json 无法解析", "修复后即可恢复总览信息");
      sec.body.append(el("div", { class: "unknown-banner", text: "manifest.json 解析失败：" + (state.model.manifestParseError || "根节点不是对象") }));
      const btn = el("button", { class: "btn gold", type: "button", text: "打开原始 JSON 修复" });
      btn.addEventListener("click", () => {
        state.tab = "raw";
        renderDetail();
      });
      sec.body.append(btn);
      pane.append(sec.card);
      return;
    }

    const handled = new Set(["id", "name", "version", "modApiVersion", "enabled", "author", "description"]);
    const basic = makeSection("基础信息", "Mod 标识、名称、版本与说明");
    const grid = el("div", { class: "form-grid" });
    const addField = (labelText, control, span2) => {
      const f = el("div", { class: "form-field" + (span2 ? " span-2" : "") });
      f.append(el("label", { text: labelText }), control);
      grid.append(f);
    };
    addField(
      "Mod 标识（id）",
      textInput(man.id || "", (v) => {
        man.id = v;
        handleFieldChange();
      }, { mono: true })
    );
    addField(
      "名称（name）",
      textInput(man.name || "", (v) => {
        man.name = v;
        handleFieldChange();
      })
    );
    addField(
      "版本（version）",
      textInput(man.version || "", (v) => {
        man.version = v;
        handleFieldChange();
      }, { mono: true })
    );
    addField(
      "Mod API 版本（modApiVersion）",
      numberInput(man.modApiVersion, (v) => {
        man.modApiVersion = v;
        handleFieldChange();
      }, { integer: true })
    );
    addField(
      "作者（author）",
      textInput(man.author || "", (v) => {
        man.author = v;
        handleFieldChange();
      })
    );
    const enabledRow = el("div", { class: "check-row" });
    const eLabel = el("label");
    const eInput = el("input", { type: "checkbox", checked: !!man.enabled });
    eInput.addEventListener("change", () => {
      man.enabled = eInput.checked;
      handleFieldChange();
    });
    eLabel.append(eInput, el("span", { text: "已启用（enabled）" }));
    enabledRow.append(eLabel);
    addField("启用状态", enabledRow);
    addField(
      "描述（description）",
      textInput(
        man.description || "",
        (v) => {
          man.description = v;
          handleFieldChange();
        },
        { multiline: true, rows: 3 }
      ),
      true
    );
    basic.body.append(grid);
    pane.append(basic.card);

    const rest = makeSection("其余 Manifest 字段", "存档兼容、依赖、内容域等全部原始字段；未识别字段会标记并保留");
    ME.fields.renderObjectFields(rest.body, man, { onChange: handleFieldChange, rerender: null }, { exclude: handled });
    appendAddFieldRow(rest.body, man, () => rerenderDetailKeepScroll());
    pane.append(rest.card);
  }

  function renderOtherFileDetail(pane, of) {
    const file = of.file;
    const headerIcon = el("div", { class: "detail-icon", text: "文" });
    const badges = [badge("其它 JSON 文件", "gold")];
    if (of.note) badges.push(badge(of.note, "orange"));
    if (file.parseError) badges.push(badge("JSON 解析失败", "red"));
    makeDetailHeader(pane, {
      iconNode: headerIcon,
      title: file.name,
      badges,
      sub: [el("code", { text: file.path })],
      actions: [buildRevertButton(file)],
      tabs: [
        { id: "form", label: "字段编辑" },
        { id: "raw", label: "原始 JSON" },
      ],
      activeTab: state.tab,
    });
    if (state.tab === "raw") {
      renderRawTab(pane, file, () => handleRawApplied(file));
      return;
    }
    if (file.parseError) {
      const sec = makeSection("JSON 解析失败", "可切换到原始 JSON 修复");
      sec.body.append(el("div", { class: "unknown-banner", text: "解析错误：" + file.parseError }));
      const btn = el("button", { class: "btn gold", type: "button", text: "切换到原始 JSON 修复" });
      btn.addEventListener("click", () => {
        state.tab = "raw";
        renderDetail();
      });
      sec.body.append(btn);
      pane.append(sec.card);
      return;
    }
    if (isPlainObject(file.data)) {
      const sec = makeSection("文件字段", "按通用字段编辑器修改；未识别字段会标记并原样保留");
      ME.fields.renderObjectFields(sec.body, file.data, { onChange: handleFieldChange, rerender: null }, {});
      appendAddFieldRow(sec.body, file.data, () => rerenderDetailKeepScroll());
      pane.append(sec.card);
    } else {
      const sec = makeSection("文件内容", "根节点不是对象");
      sec.body.append(
        el("div", {
          class: "empty-hint",
          text: Array.isArray(file.data) ? "根节点是数组，请使用「原始 JSON」页签编辑。" : "根节点是基础值，请使用「原始 JSON」页签编辑。",
        })
      );
      pane.append(sec.card);
    }
  }

  /* ---------------- 原始 JSON 编辑 ---------------- */

  function rawTextFor(file) {
    if (file.parseError && file.data == null) return file.rawText || "";
    return JSON.stringify(file.data, null, 2) + "\n";
  }

  function renderRawTab(pane, file, onApplied) {
    const sec = makeSection("原始 JSON 内容", "直接编辑整份 JSON 文件；点击「应用 JSON」只更新内存，再点顶部「保存修改」才会写回原 Mod 文件夹");
    renderRawEditor(sec.body, file, onApplied);
    pane.append(sec.card);
  }

  function renderRawEditor(container, file, onApplied) {
    const wrap = el("div", { class: "raw-editor-wrap" });
    const toolbar = el("div", { class: "raw-toolbar" });
    const applyBtn = el("button", { class: "btn small gold", type: "button", text: "应用 JSON" });
    const formatBtn = el("button", { class: "btn small", type: "button", text: "格式化" });
    const resetBtn = el("button", { class: "btn small", type: "button", text: "恢复当前内容" });
    const status = el("span", { class: "inline-hint", text: "修改后请点击「应用 JSON」；应用不会自动写回磁盘。" });
    toolbar.append(applyBtn, formatBtn, resetBtn, status);
    wrap.append(toolbar);

    const errBox = el("div", { class: "raw-error", hidden: true });
    const prevErr = state.rawErrors.get(file.path);
    if (prevErr) {
      errBox.hidden = false;
      errBox.textContent = prevErr;
    }
    wrap.append(errBox);

    const ta = el("textarea", { class: "raw-textarea", spellcheck: "false" });
    const draft = state.rawDraft.get(file.path);
    ta.value = draft !== undefined ? draft : rawTextFor(file);
    if (draft !== undefined) status.textContent = "有尚未应用的修改（草稿）";
    wrap.append(ta);

    const showErr = (msg) => {
      errBox.hidden = false;
      errBox.textContent = msg;
      state.rawErrors.set(file.path, msg);
    };
    const clearErr = () => {
      errBox.hidden = true;
      errBox.textContent = "";
      state.rawErrors.delete(file.path);
    };

    ta.addEventListener("input", () => {
      state.rawDraft.set(file.path, ta.value);
      status.textContent = "有尚未应用的修改（草稿）";
    });

    applyBtn.addEventListener("click", () => {
      const raw = ta.value;
      let parsed;
      try {
        parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
      } catch (e) {
        showErr("JSON 语法错误：" + (e && e.message ? e.message : e));
        return;
      }
      clearErr();
      file.data = parsed;
      file.parseError = null;
      file.rawText = raw;
      file.text = raw.replace(/^\uFEFF/, "");
      state.rawDraft.delete(file.path);
      ME.scan.refreshModel(state.model);
      updateDirtyUI();
      if (onApplied) onApplied();
      else renderAll();
      toast("已应用到内存，记得点击顶部「保存修改」写回原 Mod 文件夹");
    });

    formatBtn.addEventListener("click", () => {
      try {
        const parsed = JSON.parse(ta.value.replace(/^\uFEFF/, ""));
        ta.value = JSON.stringify(parsed, null, 2) + "\n";
        state.rawDraft.set(file.path, ta.value);
        clearErr();
        status.textContent = "已格式化（尚未应用）";
      } catch (e) {
        showErr("JSON 语法错误，无法格式化：" + (e && e.message ? e.message : e));
      }
    });

    resetBtn.addEventListener("click", () => {
      ta.value = rawTextFor(file);
      state.rawDraft.delete(file.path);
      clearErr();
      status.textContent = "已恢复为当前文件内容";
    });

    container.append(wrap);
  }

  function handleRawApplied(file) {
    const model = state.model;
    const itemEntry = model.items.find((e) => e.file.path === file.path);
    const stallEntry = model.stalls.find((s) => s.file.path === file.path);
    const of = model.otherFiles.find((o) => o.file.path === file.path);
    const nav = state.nav;
    if (nav.type === "category") {
      if (itemEntry) {
        state.nav = { type: "category", category: itemEntry.category };
        state.selected = { kind: "item", path: file.path };
      } else if (of) {
        state.nav = { type: "other" };
        state.selected = { kind: "file", path: file.path };
      }
    } else if (nav.type === "bazaars") {
      if (stallEntry) state.selected = { kind: "stall", path: file.path };
      else if (of) {
        state.nav = { type: "other" };
        state.selected = { kind: "file", path: file.path };
      }
    } else if (nav.type === "other") {
      if (itemEntry) {
        state.nav = { type: "category", category: itemEntry.category };
        state.selected = { kind: "item", path: file.path };
      } else if (stallEntry) {
        state.nav = { type: "bazaars" };
        state.selected = { kind: "stall", path: file.path };
      } else if (of) {
        state.selected = { kind: "file", path: file.path };
      }
    } else if (nav.type === "manifest") {
      state.selected = { kind: "manifest", path: file.path };
    }
    renderAll();
  }

  /* ---------------- 保存写回 ---------------- */

  function openSaveDialog() {
    const model = state.model;
    if (!model) return;
    const dirty = ME.scan.dirtyFiles(model);
    if (!dirty.length) return toast("没有需要保存的修改。", "warn");
    const wrap = el("div");
    wrap.append(el("p", { class: "modal-strong", text: `将把以下 ${dirty.length} 个文件写回原 Mod 文件夹：` }));
    const box = el("div", { class: "path-box", text: dirty.map((f) => f.path).join("\n") });
    wrap.append(box);
    wrap.append(el("p", { text: "写回后原文件会被覆盖；仍可通过备份管理恢复之前的快照。" }));
    wrap.append(el("p", { style: "color:var(--muted);", text: "建议批量修改前先手动备份；也可以直接点「备份并保存」。" }));

    openModal({
      title: "保存修改",
      body: wrap,
      actions: [
        { label: "取消", class: "ghost" },
        {
          label: "仅保存",
          onClick: () => {
            runSave(dirty);
          },
        },
        {
          label: "备份并保存",
          class: "gold",
          onClick: () => {
            runSave(dirty, { backupFirst: true });
          },
        },
      ],
    });
  }

  async function runSave(dirty, opts) {
    const o = opts || {};
    const model = state.model;
    if (!model || !dirty.length) return;
    showLoading(o.backupFirst ? "正在备份并写回 Mod 文件夹…" : "正在写回 Mod 文件夹…");
    try {
      if (o.backupFirst) {
        try {
          await doManualBackup("manual", { silent: true, noUi: true });
        } catch (e) {
          hideLoading();
          alertDialog("备份失败，已取消保存", `<p>${e && e.message ? e.message : e}</p><p>请检查备份目录或本地服务后再保存。</p>`);
          return;
        }
      }
      const okList = [];
      const failList = [];
      for (const file of dirty) {
        try {
          const text = ME.scan.fileTextForDisk(file);
          await ME.scan.writeTextFile(model.dirHandle, file.path, text);
          file.rawText = text;
          file.text = text.replace(/^\uFEFF/, "");
          ME.scan.markSaved(file);
          state.rawDraft.delete(file.path);
          state.rawErrors.delete(file.path);
          okList.push(file.path);
        } catch (e) {
          failList.push({ path: file.path, error: e && e.message ? e.message : String(e) });
        }
      }
      ME.scan.refreshModel(model);
      hideLoading();
      renderAll();
      if (failList.length) {
        const wrap = el("div");
        wrap.append(el("p", { class: "modal-strong", text: `成功写回 ${okList.length} 个文件，${failList.length} 个文件失败：` }));
        const pre = el("pre", { class: "raw-value", text: failList.map((f) => `${f.path}\n  ${f.error}`).join("\n\n") });
        wrap.append(pre);
        wrap.append(el("p", { text: "失败的文件修改仍保留在内存中，可检查文件夹权限后再次保存。" }));
        openModal({ title: "部分文件保存失败", body: wrap, wide: true, actions: [{ label: "知道了", class: "gold" }] });
        toast(`已保存 ${okList.length} 个文件，${failList.length} 个失败`, "error", 5200);
      } else {
        toast(`已保存 ${okList.length} 个文件到原 Mod 文件夹`);
      }
    } catch (e) {
      hideLoading();
      alertDialog("保存失败", `<p>${e && e.message ? e.message : e}</p>`);
    }
  }

  /* ---------------- 备份管理页 ---------------- */

  function renderBackups(pane) {
    const model = state.model;
    const st = state.backupStatus;
    const serverMode = st && st.mode === "server";
    makeDetailHeader(pane, {
      iconNode: el("div", { class: "detail-icon", text: "备" }),
      title: "备份管理",
      badges: [badge(serverMode ? "本地备份目录" : "浏览器本地备份", serverMode ? "jade" : "orange")],
      sub: [el("code", { text: model.modKey })],
    });

    const infoSec = makeSection("备份位置与规则", "首次打开自动备份一次；同一 Mod 后续不自动重复备份；每次进入都会提醒");
    const body = infoSec.body;
    body.append(el("div", { class: "inline-hint", text: "备份根目录（与 Mod-Editor 同级）：" }));
    body.append(el("div", { class: "path-box", text: (st && st.backupRoot) || (state.serverInfo && state.serverInfo.backupRoot) || "浏览器本地备份（IndexedDB）" }));
    body.append(el("div", { class: "inline-hint", text: "当前 Mod 的备份目录：" }));
    body.append(el("div", { class: "path-box", text: (st && st.modDir) || (serverMode ? "" : "浏览器本地备份 / " + model.modKey) }));
    if (!serverMode) {
      body.append(el("div", { class: "unknown-banner", text: "当前未连接本地备份服务，备份保存在浏览器 IndexedDB 中，不会生成同级备份文件夹。请通过 Mod-Editor\\启动.bat 启动页面。" }));
    }
    body.append(el("p", { class: "inline-hint", text: "规则：打开 Mod 时若备份目录中尚无该 Mod 的快照，会立即按时间戳创建首次自动备份；之后打开不会自动重复备份，但仍会弹窗提醒。手动备份和恢复前自动备份会创建新的时间戳快照。" }));
    const acts = el("div", { class: "detail-actions", style: "margin-top:8px;" });
    const bManual = el("button", { class: "btn gold", type: "button", text: "立即手动备份" });
    bManual.addEventListener("click", () => {
      doManualBackup("manual").catch((e) => toast("备份失败：" + (e && e.message ? e.message : e), "error"));
    });
    const bRefresh = el("button", { class: "btn", type: "button", text: "刷新列表" });
    bRefresh.addEventListener("click", () => renderDetail());
    acts.append(bManual, bRefresh);
    body.append(acts);
    pane.append(infoSec.card);

    const snapSec = makeSection("备份快照", "最新在前；恢复前会自动备份当前状态");
    const listWrap = el("div");
    snapSec.body.append(listWrap);
    pane.append(snapSec.card);
    loadBackupListInto(listWrap);
  }

  async function loadBackupListInto(container) {
    container.innerHTML = "";
    container.append(el("div", { class: "empty-hint", text: "正在读取备份列表…" }));
    try {
      const data = await ME.backup.listBackups(state.model.modKey);
      state.backupsData = data;
      container.innerHTML = "";
      if (data.mode === "browser" && state.backupStatus && state.backupStatus.mode !== "browser") {
        container.append(el("div", { class: "unknown-banner", text: "读取备份列表时回退到了浏览器本地备份。" }));
      }
      const snaps = data.snapshots || [];
      if (!snaps.length) {
        container.append(el("div", { class: "empty-hint", text: "还没有备份快照。点击上方「立即手动备份」创建一份。" }));
        return;
      }
      const list = el("div", { class: "backup-list" });
      snaps.forEach((s) => {
        const card = el("div", { class: "backup-card" });
        const main = el("div", { class: "bc-main" });
        main.append(el("div", { class: "bc-title", text: s.snap }));
        main.append(
          el("div", {
            class: "bc-sub",
            text: `${fmtTime(s.createdAt)} · ${reasonLabel(s.reason)} · ${s.fileCount != null ? s.fileCount : 0} 个 JSON 文件${s.version ? " · v" + s.version : ""}`,
          })
        );
        card.append(main);
        const acts = el("div", { class: "bc-actions" });
        const viewBtn = el("button", { class: "btn small", type: "button", text: "查看内容" });
        viewBtn.addEventListener("click", () => showSnapshotFiles(s.snap));
        const restoreBtn = el("button", { class: "btn small danger", type: "button", text: "恢复此备份" });
        restoreBtn.addEventListener("click", () => restoreSnapshot(s.snap));
        acts.append(viewBtn, restoreBtn);
        card.append(acts);
        list.append(card);
      });
      container.append(list);
    } catch (e) {
      container.innerHTML = "";
      container.append(el("div", { class: "unknown-banner", text: "读取备份列表失败：" + (e && e.message ? e.message : e) }));
    }
  }

  /* ---------------- 启动 ---------------- */

  init();
})();
