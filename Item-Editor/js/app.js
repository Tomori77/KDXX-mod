/* 口袋修仙 · 道具编辑器 —— 界面交互与导出 */
(function () {
  const ED = window.ED;
  const $ = (id) => document.getElementById(id);
  const n = (v, d = 0) => {
    if (v === "" || v === null || v === undefined) return d;
    const x = Number(v);
    return Number.isFinite(x) ? x : d;
  };

  const STORAGE_KEY = "kdxx.itemEditor.v1";

  /* ---------------- DOM 辅助 ---------------- */
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) {
      for (const k of Object.keys(props)) {
        const v = props[k];
        if (v === null || v === undefined) continue;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "html") node.innerHTML = v;
        else if (k === "style" && typeof v === "string") node.style.cssText = v;
        else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === "checked" || k === "disabled" || k === "selected" || k === "value" || k === "type") node[k] = v;
        else node.setAttribute(k, v);
      }
    }
    for (const c of children) {
      if (c === null || c === undefined || c === false) continue;
      if (Array.isArray(c)) c.forEach((x) => x && node.append(x));
      else if (typeof c === "string" || typeof c === "number") node.append(document.createTextNode(String(c)));
      else node.append(c);
    }
    return node;
  }

  function makeField(labelText, control, opts = {}) {
    const wrap = el("div", { class: "field" + (opts.span2 ? " span-2" : "") });
    const lab = el("span", { class: "field-label" });
    lab.append(el("span", {}, labelText));
    if (opts.req) lab.append(el("span", { class: "req", text: "*" }));
    wrap.append(lab, control);
    if (opts.hint) wrap.append(el("div", { class: "field-hint", text: opts.hint }));
    return wrap;
  }

  function tagClass(tag) {
    if (tag === "实测") return "tag verified";
    if (tag === "需实测") return "tag test";
    if (tag === "高级") return "tag advanced";
    return "tag spec";
  }

  /* ---------------- 状态与持久化 ---------------- */
  function normalizeState(raw) {
    const def = ED.createState();
    if (!raw || typeof raw !== "object") return def;
    const out = { ...def, ...raw };
    out.meta = { ...def.meta, ...(raw.meta || {}) };
    out.spell = { ...def.spell, ...(raw.spell || {}) };
    out.scripture = { ...def.scripture, ...(raw.scripture || {}) };
    out.scripture.affixes = Array.isArray(raw.scripture && raw.scripture.affixes) ? raw.scripture.affixes : [];
    out.periodic = (raw.periodic || []).map((e) => ({
      ...e,
      scaling: { ...ED.emptyScaling(), ...(e.scaling || {}) },
      requirements: { ...ED.emptyReq(), ...(e.requirements || {}) },
    }));
    out.triggered = raw.triggered || [];
    out.passive = raw.passive || [];
    out.custom = raw.custom || [];
    if (raw.active) {
      out.active = {
        ...raw.active,
        requirements: { ...ED.emptyReq(), ...(raw.active.requirements || {}) },
        executors: raw.active.executors || [],
      };
    } else out.active = null;
    return out;
  }

  let state = ED.createState();
  let usedIds = [];
  let ownIds = new Set();
  let modInfo = null;
  let modDirHandle = null;
  let libGroup = "all";
  let libSearch = "";
  let pendingScrollUid = null;
  let forceScrollTop = false;
  let lastJsonText = "";

  function persist() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ state, usedIds, ownIds: [...ownIds], modInfo, savedAt: Date.now() })
      );
    } catch (e) {
      /* 忽略存储配额问题 */
    }
  }

  function loadPersisted() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const obj = JSON.parse(raw);
        state = normalizeState(obj.state);
        usedIds = Array.isArray(obj.usedIds) ? obj.usedIds.map(Number).filter(Number.isFinite) : [];
        ownIds = new Set((obj.ownIds || []).map(Number));
        modInfo = obj.modInfo || null;
      }
    } catch (e) {
      state = ED.createState();
      modInfo = null;
    }
    if (!state.meta.iconBasename && !state.meta.name && !state.meta.description) {
      state.meta.numericId = nextAvailableId(state.meta.category, usedIds);
      state.meta.iconBasename = `item-${state.meta.numericId}`;
    }
  }

  /* 记住已打开的 Mod 文件夹句柄（IndexedDB 支持持久化 FileSystemDirectoryHandle） */
  const IDB_NAME = "kdxx-item-editor";
  function idbOpen() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("IndexedDB 不可用"));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains("kv")) req.result.createObjectStore("kv");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbSetHandle(handle) {
    const db = await idbOpen();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put(handle, "modHandle");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  async function idbGetHandle() {
    const db = await idbOpen();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("kv", "readonly");
      const req = tx.objectStore("kv").get("modHandle");
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  function nextAvailableId(cat, used) {
    const range = ED.categoryRange(cat) || [1, 999999];
    const set = new Set((used || []).map(Number));
    for (let i = range[0]; i <= range[1]; i++) {
      if (!set.has(i)) return i;
    }
    return range[0];
  }

  function validateUsed() {
    return usedIds.filter((id) => !ownIds.has(Number(id)));
  }

  /* ---------------- 提示与弹窗 ---------------- */
  function toast(msg, type = "ok", ms = 2800) {
    const box = $("toasts");
    if (!box) return;
    const t = el("div", { class: "toast" + (type === "warn" ? " warn" : type === "error" ? " error" : ""), text: msg });
    box.append(t);
    setTimeout(() => {
      t.classList.add("out");
      setTimeout(() => t.remove(), 280);
    }, ms);
  }

  function openHelp() {
    const root = $("modal-root");
    root.innerHTML = "";
    const close = () => (root.innerHTML = "");
    const modal = el(
      "div",
      { class: "modal" },
      el("h2", { text: "使用说明 · 口袋修仙道具编辑器" }),
      el("p", { class: "modal-sub", text: "所有词条均依据 Item-Editor/docs 与现有 Mod 已验证写法整理，全中文界面。" }),
      el("h4", { text: "四步出一件成品" }),
      el(
        "ol",
        {},
        el("li", { html: "在中间「① 道具基础」填写名称、描述、类别、品阶、元素等；编号按类别号段自动分配，也可以点「打开 Mod 文件夹」读取整个 Mod 包（manifest、道具数量与全部已占用编号）后取下一个可用编号。" }),
        el("li", { html: "在左侧「词条库」点击词条拼装。主动词条会合并进同一条主动根；周期词条每条生成一条独立的周期根；触发 / 被动各自成根；功法类道具会自动切换为「功法词条」，添加后复制进每一层。" }),
        el("li", { html: "随时看右侧「成品预览」与「校验结果」。红色 = 会阻断加载或运行时失效的问题；橙色 = 已知风险与规范提醒；青色 = 提示。" }),
        el("li", { html: "点「保存到 Mod 目录」：如果已打开 Mod 文件夹会直接写入该包对应 <code>items/&lt;编号&gt;.json</code>；否则弹出文件夹选择，选择 <code>Shen-Yi-Pin\\package\\com.tomori77.shenyipin</code>（含 manifest.json 的包目录）。缺失的 runtime / release 图标会自动生成占位图；也可用「下载 .json」手动放入 items 目录。" })
      ),
      el("h4", { text: "打开 Mod 文件夹与用 AI 发布" }),
      el("p", { html: "点顶栏「打开 Mod 文件夹」，选择包含 <code>manifest.json</code> 的包根目录（例如 <code>Shen-Yi-Pin\\package\\com.tomori77.shenyipin</code>）。编辑器会读取 Mod 名称 / 版本 / 道具数量与全部占用编号，并在顶栏显示已打开的 Mod；之后保存无需重复选择文件夹。" }),
      el("p", { html: "编辑完成并保存后，点预览区右上角「发布说明」，会生成一段包含 Mod 信息、道具编号与校验状态的中文指令。把它发给 AI，AI 会按本仓库的 <code>交接文档.md</code> / <code>PROJECT.md</code> 规则协助更新 <code>manifest.version</code> 与 <code>saveCompatibility.contentRevision</code>、运行 <code>tools\\validate.ps1</code> 验证、同步坊市 / 工坊文案与 changenote；只有在你明确确认后才会执行 <code>deploy.ps1</code> / 上传工坊等对外操作。" }),
      el("h4", { text: "已内置的防坑处理" }),
      el(
        "ul",
        {},
        el("li", { text: "主动 itemRuntimeStatus 模板强制写 amount（全袋 9007199254740991），避免整条静默丢弃。" }),
        el("li", { text: "周期根启用容器级 scaling 时，自动为 applyBuff / 伤害执行器补 executionStage:\"rootSettlement\"。" }),
        el("li", { text: "清自身 Buff 用 removeBuffStacks（amount 18000），加 Buff 用 buffGain；不提供已证伪的主动 consumeBuffStacks / applyBuff 模板。" }),
        el("li", { text: "功法词条自动逐层复制并生成每层唯一的 effect id；第 2 层起自动补 requiredCultivation、breakthroughTargetProgress、breakthroughTimeLimitSec。" }),
        el("li", { text: "内置校验会对已证伪字段（activeCast、periodicPulse.buffGains、eventBuffIds、onItemUse+rotation、主动负向属性等）给出提醒。" })
      ),
      el("h4", { text: "完成后" }),
      el(
        "p",
        { html: "在命令行运行 <code>pwsh -File .\\tools\\validate.ps1</code>（在 Shen-Yi-Pin 目录下）确认 exit 0、loaded=true、issues=0、runtimeIssues=0；然后完全重启游戏实机测试。本编辑器不会修改 manifest.version / contentRevision，也不会部署或上传工坊。若需坊市上架，记得手动添加 bazaars 货签。" }
      ),
      el("h4", { text: "词条标签" }),
      el("p", { html: "<span class='tag verified'>实测</span> 实机验证可用 · <span class='tag spec'>规范</span> 官方字段规范 · <span class='tag test'>需实测</span> 校验可通过但需实机确认 · <span class='tag advanced'>高级</span> 直接编辑官方 JSON。" }),
      el("div", { class: "modal-actions" }, el("button", { class: "btn gold", type: "button", onclick: close }, "知道了"))
    );
    const mask = el("div", { class: "modal-mask", onclick: (e) => e.target === mask && close() }, modal);
    root.append(mask);
  }

  /* ---------------- 衍生数据渲染 ---------------- */
  function highlightJson(str) {
    const esc = str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return esc.replace(
      /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(?:\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
      (m) => {
        let cls = "j-num";
        if (m.startsWith('"')) cls = m.endsWith(":") ? "j-key" : "j-str";
        else if (m === "true" || m === "false") cls = "j-bool";
        else if (m === "null") cls = "j-null";
        return `<span class="${cls}">${m}</span>`;
      }
    );
  }

  function renderDerived() {
    const built = ED.build(state);
    const issues = ED.validate(state, built, validateUsed());
    const seen = new Set();
    const deduped = issues.filter((i) => {
      const k = i.level + "|" + i.message;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

    const item = built.file.item;
    lastJsonText = JSON.stringify(built.file, null, 2) + "\n";
    $("preview-file").textContent = `items/${item.numericId || "未编号"}.json`;
    const st = ED.statsOf(built);
    const stats = $("preview-stats");
    stats.innerHTML = "";
    stats.append(
      el("span", { class: "stat-chip" }, "效果根", el("b", { text: String(st.roots) })),
      el("span", { class: "stat-chip" }, "执行器", el("b", { text: String(st.executors) })),
      ...(item.category === "scripture" ? [el("span", { class: "stat-chip" }, "功法层数", el("b", { text: String(st.layers) }))] : []),
      el("span", { class: "stat-chip" }, "体积", el("b", { text: `${st.bytes} B` }))
    );
    $("json-preview").innerHTML = highlightJson(JSON.stringify(built.file, null, 2));

    const list = $("issues-list");
    list.innerHTML = "";
    const sorted = deduped.slice().sort((a, b) => {
      const order = { error: 0, warn: 1, tip: 2 };
      return (order[a.level] ?? 3) - (order[b.level] ?? 3);
    });
    const errs = deduped.filter((i) => i.level === "error").length;
    const warns = deduped.filter((i) => i.level === "warn").length;
    const summary = $("issues-summary");
    if (errs) {
      summary.textContent = `错误 ${errs} · 提醒 ${warns}`;
      summary.style.color = "var(--red)";
    } else if (warns) {
      summary.textContent = `无阻断错误 · 提醒 ${warns}`;
      summary.style.color = "var(--orange)";
    } else {
      summary.textContent = "内置检查通过";
      summary.style.color = "var(--jade)";
    }
    if (!sorted.length) {
      list.append(el("div", { class: "issue-empty", text: "没有校验问题。" }));
    } else {
      for (const it of sorted) {
        list.append(
          el(
            "div",
            { class: "issue-item " + it.level },
            el("span", { class: "issue-scope", text: it.scope || "提示" }),
            el("span", { text: it.message })
          )
        );
      }
    }
    persist();
  }

  /* ---------------- 自动文案刷新 ---------------- */
  function findEntryByUid(uid) {
    if (state.active) {
      if (uid === "active") return { entry: state.active, kind: "active" };
      for (const e of state.active.executors || []) if (e.uid === uid) return { entry: e, kind: "executor" };
    }
    const lists = [
      [state.periodic, "periodic"],
      [state.triggered, "template"],
      [state.passive, "template"],
      [state.custom, "template"],
      [state.scripture.affixes, "template"],
    ];
    for (const [arr, kind] of lists) {
      for (const e of arr || []) if (e.uid === uid) return { entry: e, kind };
    }
    return null;
  }

  function autoLabelForUid(uid) {
    const rec = findEntryByUid(uid);
    if (!rec) return "";
    if (rec.kind === "active") return ED.autoLabel.active(state);
    if (rec.kind === "periodic") return ED.autoLabel.periodic(rec.entry, state);
    if (rec.kind === "executor") return ED.autoLabel.executor(rec.entry, state);
    return ED.autoLabel.template(rec.entry, state);
  }

  function refreshAutoLabels() {
    document.querySelectorAll("[data-auto]").forEach((node) => {
      const uid = node.getAttribute("data-auto");
      const text = autoLabelForUid(uid);
      node.textContent = text || "（暂无自动文案）";
    });
    document.querySelectorAll("[data-auto-ph]").forEach((input) => {
      const uid = input.getAttribute("data-auto-ph");
      const text = autoLabelForUid(uid);
      input.setAttribute("placeholder", text ? `留空自动生成：${text}` : "留空自动生成");
    });
  }

  function refreshCustomStatus() {
    document.querySelectorAll("[data-parse]").forEach((node) => {
      const uid = node.getAttribute("data-parse");
      const rec = findEntryByUid(uid);
      if (!rec) return;
      const raw = (rec.entry.params && rec.entry.params.raw) || "";
      const msgNode = document.querySelector(`[data-parse-msg="${uid}"]`);
      if (!String(raw).trim()) {
        node.textContent = "JSON 为空";
        node.className = "tag advanced";
        if (msgNode) msgNode.textContent = "";
        return;
      }
      try {
        JSON.parse(raw);
        node.textContent = "JSON 合法";
        node.className = "tag verified";
        if (msgNode) {
          msgNode.textContent = "";
          msgNode.style.color = "";
        }
      } catch (e) {
        node.textContent = "JSON 解析失败";
        node.className = "tag test";
        if (msgNode) {
          msgNode.textContent = `解析失败：${e.message}`;
          msgNode.style.color = "var(--red)";
        }
      }
    });
  }

  function refreshDynamic() {
    refreshAutoLabels();
    refreshCustomStatus();
    renderDerived();
    drawIconPreview();
  }

  /* ---------------- 图标生成（占位图） ---------------- */
  function shapeOf(meta) {
    return {
      rows: Math.max(1, Math.min(12, Math.floor(n(meta.rows, 1)))),
      cols: Math.max(1, Math.min(12, Math.floor(n(meta.cols, 1)))),
    };
  }

  function drawPlaceholderOnCanvas(canvas, meta, cell) {
    const { rows, cols } = shapeOf(meta);
    canvas.width = cols * cell;
    canvas.height = rows * cell;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const colors = ED.elementColors[meta.element] || ED.elementColors.none;
    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, colors[0]);
    grad.addColorStop(1, colors[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(1, cell * 0.018);
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    for (let r = cell * 0.3; r < Math.max(canvas.width, canvas.height) * 0.8; r += cell * 0.26) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = "rgba(255,255,255,0.4)";
    ctx.lineWidth = Math.max(2, cell * 0.035);
    const lw = ctx.lineWidth;
    ctx.strokeRect(lw / 2, lw / 2, canvas.width - lw, canvas.height - lw);

    const ch = (meta.name || "").trim()[0] || "器";
    const fs = Math.min(canvas.width, canvas.height) * 0.5;
    ctx.fillStyle = "rgba(20,14,6,0.82)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${fs}px "KaiTi","STKaiti","Microsoft YaHei",serif`;
    ctx.shadowColor = "rgba(255,255,255,0.28)";
    ctx.shadowBlur = cell * 0.06;
    ctx.fillText(ch, cx, cy + fs * 0.03);
    ctx.shadowBlur = 0;

    const elLabel = ED.elementLabel(meta.element);
    if (elLabel && elLabel !== "无") {
      ctx.font = `600 ${Math.max(10, cell * 0.14)}px "Microsoft YaHei",sans-serif`;
      ctx.fillStyle = "rgba(20,14,6,0.6)";
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.fillText(elLabel, canvas.width - cell * 0.09, canvas.height - cell * 0.07);
    }
  }

  function drawIconPreview() {
    const canvas = $("icon-preview-canvas");
    if (!canvas) return;
    drawPlaceholderOnCanvas(canvas, state.meta, 48);
  }

  function iconBlob(meta, cell) {
    return new Promise((resolve) => {
      const canvas = document.createElement("canvas");
      drawPlaceholderOnCanvas(canvas, meta, cell);
      canvas.toBlob((blob) => resolve(blob), "image/png");
    });
  }

  function ensureIconName() {
    if (!state.meta.iconBasename) {
      state.meta.iconBasename = `item-${state.meta.numericId}`;
    }
    return state.meta.iconBasename;
  }

  async function downloadPlaceholderIcons() {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(state.meta.iconBasename || "")) {
      toast("请先填写合法的图标标识（英文 / 数字 / 下划线 / 连字符）。", "warn");
      return;
    }
    const base = state.meta.iconBasename;
    const { rows, cols } = shapeOf(state.meta);
    const releaseCell = Math.min(256, Math.floor(2048 / Math.max(rows, cols)));
    const jobs = [
      { blob: await iconBlob(state.meta, 128), name: `${base}-runtime.png` },
      { blob: await iconBlob(state.meta, releaseCell), name: `${base}-release.png` },
    ];
    for (const j of jobs) {
      if (!j.blob) continue;
      const url = URL.createObjectURL(j.blob);
      const a = el("a", { href: url, download: j.name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      await new Promise((r) => setTimeout(r, 220));
    }
    toast("已下载占位图标：请把 -runtime.png 放入 icons/runtime/，-release.png 放入 icons/release/（重命名去掉后缀）。", "ok", 4200);
  }

  /* ---------------- 字段渲染 ---------------- */
  function buffSelect(value, onChange, allowEmpty = false) {
    const sel = el("select");
    if (allowEmpty) sel.append(el("option", { value: "", text: "（不选）" }));
    const groups = [];
    for (const b of ED.buffs) if (!groups.includes(b.group)) groups.push(b.group);
    for (const g of groups) {
      const og = el("optgroup", { label: g });
      for (const b of ED.buffs.filter((x) => x.group === g)) {
        og.append(el("option", { value: b.value, text: b.label }));
      }
      sel.append(og);
    }
    sel.value = value && ED.buffs.some((b) => b.value === value) ? value : allowEmpty ? "" : ED.buffs[0].value;
    sel.addEventListener("change", () => onChange(sel.value));
    return sel;
  }

  function simpleSelect(options, value, onChange) {
    const sel = el("select");
    for (const o of options) sel.append(el("option", { value: o.value, text: o.label }));
    sel.value = value;
    sel.addEventListener("change", () => onChange(sel.value));
    return sel;
  }

  function checkboxControl(checked, labelText, onChange) {
    const input = el("input", { type: "checkbox", checked: !!checked });
    input.addEventListener("change", () => onChange(input.checked));
    return el("label", { class: "check" }, input, el("span", { text: labelText }));
  }

  function renderParamFields(tpl, entry) {
    const grid = el("div", { class: "entry-fields" });
    for (const f of tpl.fields || []) {
      if (f.showIf && !f.showIf(entry.params || {})) continue;
      const isWide = f.type === "textarea" || f.span2;
      const wrap = el("div", { class: "field" + (isWide ? " span-2" : "") });
      if (f.type !== "checkbox") wrap.append(el("span", { class: "field-label", text: f.label }));
      let control;
      if (f.type === "select") {
        control = simpleSelect(f.options || [], entry.params[f.key], (v) => {
          entry.params[f.key] = v;
          redrawComposerKeepScroll();
        });
      } else if (f.type === "buff") {
        const allowEmpty = f.default === "";
        control = buffSelect(entry.params[f.key], (v) => {
          entry.params[f.key] = v;
          redrawComposerKeepScroll();
        }, allowEmpty);
      } else if (f.type === "checkbox") {
        control = checkboxControl(!!entry.params[f.key], f.label, (v) => {
          entry.params[f.key] = v;
          redrawComposerKeepScroll();
        });
        // checkbox 自带文字，移除上方重复标签视觉冗余（保留可读）
      } else if (f.type === "textarea") {
        control = el("textarea", { rows: f.rows || 8, spellcheck: "false" });
        control.value = entry.params[f.key] ?? f.default ?? "";
        control.addEventListener("input", () => {
          entry.params[f.key] = control.value;
          refreshDynamic();
        });
      } else if (f.type === "number") {
        control = el("input", { type: "number", value: entry.params[f.key] ?? f.default ?? 0 });
        if (f.min !== undefined) control.min = f.min;
        if (f.max !== undefined) control.max = f.max;
        if (f.step !== undefined) control.step = f.step;
        control.addEventListener("input", () => {
          entry.params[f.key] = control.value === "" ? "" : Number(control.value);
          refreshDynamic();
        });
      } else {
        control = el("input", { type: "text", value: entry.params[f.key] ?? f.default ?? "" });
        if (f.placeholder) control.placeholder = f.placeholder;
        control.addEventListener("input", () => {
          entry.params[f.key] = control.value;
          refreshDynamic();
        });
      }
      wrap.append(control);
      if (f.hint) wrap.append(el("div", { class: "field-hint", text: f.hint }));
      grid.append(wrap);
    }
    return grid;
  }

  function labelBlock(entry, autoKey) {
    const box = el("div", { class: "field span-2", style: "gap:5px;" });
    box.append(el("span", { class: "field-label", text: "根效果文案（留空自动生成）" }));
    const input = el("input", { type: "text", value: entry.labelOverride || "", "data-auto-ph": autoKey });
    input.addEventListener("input", () => {
      entry.labelOverride = input.value;
      refreshDynamic();
    });
    box.append(input);
    box.append(el("div", { class: "field-hint", text: "玩家看到的文案；留空则按词条参数自动生成。可手动改写，但数值必须与参数保持一致。" }));
    const auto = el("div", { class: "auto-label", "data-auto": autoKey });
    box.append(auto);
    return box;
  }

  /* ---------------- 条件门槛编辑器 ---------------- */
  function buildReqEditor(req) {
    const details = el("details", { class: "more" });
    details.append(el("summary", {}, "条件门槛（可选）", el("span", { class: "sub", text: "留空表示无条件" })));
    const body = el("div", { class: "more-body" });
    body.append(el("div", { class: "field-hint", text: "条件不满足时整条效果不生效；门槛必须可达（例如基础上限 20 层时，atLeast 21 需先提升上限）。" }));

    const thList = el("div", { style: "display:flex;flex-direction:column;gap:6px;margin:8px 0;" });
    req.thresholds = req.thresholds || [];
    req.thresholds.forEach((t, idx) => {
      const row = el("div", { class: "threshold-row" });
      const buffSel = buffSelect(t.buffId, (v) => {
        t.buffId = v;
        refreshDynamic();
      });
      buffSel.className = "th-buff";
      const compSel = simpleSelect(
        [
          { value: "atLeast", label: "至少 ≥" },
          { value: "atMost", label: "至多 ≤" },
          { value: "atCap", label: "达到上限" },
        ],
        t.comparator || "atLeast",
        (v) => {
          t.comparator = v;
          refreshDynamic();
        }
      );
      compSel.className = "th-comp";
      const count = el("input", { type: "number", value: t.count ?? 0, min: 0, step: 1 });
      count.className = "th-count";
      count.addEventListener("input", () => {
        t.count = count.value === "" ? 0 : Number(count.value);
        refreshDynamic();
      });
      const del = el("button", { class: "icon-only-btn", type: "button", title: "删除该门槛", text: "×" });
      del.addEventListener("click", () => {
        req.thresholds.splice(idx, 1);
        redrawComposerKeepScroll();
      });
      row.append(buffSel, compSel, el("span", { class: "field-hint", text: "层" }), count, del);
      thList.append(row);
    });
    body.append(thList);
    const addBtn = el("button", { class: "btn small", type: "button", text: "＋ 添加 Buff 层数门槛" });
    addBtn.addEventListener("click", () => {
      req.thresholds.push({ buffId: "dew", comparator: "atLeast", count: 20 });
      redrawComposerKeepScroll();
    });
    body.append(addBtn);

    // 属性门槛
    const pRow = el("div", { style: "margin-top:10px;display:flex;flex-direction:column;gap:6px;" });
    pRow.append(
      checkboxControl(!!req.primaryEnabled, "启用属性门槛", (v) => {
        req.primaryEnabled = v;
        redrawComposerKeepScroll();
      })
    );
    if (req.primaryEnabled) {
      const row = el("div", { class: "threshold-row" });
      row.append(
        simpleSelect(ED.stats, req.primaryStat || "health", (v) => {
          req.primaryStat = v;
          refreshDynamic();
        }),
        simpleSelect(ED.comparators, req.primaryComparator || "lessThan", (v) => {
          req.primaryComparator = v;
          refreshDynamic();
        }),
        simpleSelect(
          [
            { value: "ratio", label: "按比例" },
            { value: "amount", label: "按数值" },
          ],
          req.primaryMode || "ratio",
          (v) => {
            req.primaryMode = v;
            redrawComposerKeepScroll();
          }
        )
      );
      if (req.primaryMode === "ratio") {
        const val = el("input", { type: "number", value: req.primaryRatio ?? 0.5, min: 0, max: 1, step: 0.05 });
        val.style.width = "86px";
        val.addEventListener("input", () => {
          req.primaryRatio = val.value === "" ? 0 : Number(val.value);
          refreshDynamic();
        });
        row.append(val);
      } else {
        const val = el("input", { type: "number", value: req.primaryAmount ?? 100, min: 0, step: 1 });
        val.style.width = "86px";
        val.addEventListener("input", () => {
          req.primaryAmount = val.value === "" ? 0 : Number(val.value);
          refreshDynamic();
        });
        row.append(val);
      }
      pRow.append(row);
    }
    pRow.append(
      checkboxControl(!!req.unharmed, "本场战斗未受伤", (v) => {
        req.unharmed = v;
        refreshDynamic();
      })
    );
    body.append(pRow);
    details.append(body);
    return details;
  }

  /* ---------------- 容器级 scaling 编辑器 ---------------- */
  function buildScalingEditor(entry) {
    const s = entry.scaling;
    const details = el("details", { class: "more" });
    details.append(el("summary", {}, "容器级 scaling（按数量缩放）", el("span", { class: "sub", text: s.enabled ? "已启用" : "未启用" })));
    const body = el("div", { class: "more-body" });
    body.append(
      checkboxControl(!!s.enabled, "启用容器级缩放（作用于本周期根的全部执行器）", (v) => {
        s.enabled = v;
        redrawComposerKeepScroll();
      })
    );
    if (s.enabled) {
      const grid = el("div", { class: "entry-subfields", style: "margin-top:8px;" });
      grid.append(
        makeField(
          "缩放来源",
          simpleSelect(ED.scalingSources, s.source, (v) => {
            s.source = v;
            redrawComposerKeepScroll();
          })
        ),
        makeField(
          "除数 countDivisor",
          (() => {
            const inp = el("input", { type: "number", value: s.countDivisor ?? 1, min: 0.1, step: 1 });
            inp.addEventListener("input", () => {
              s.countDivisor = inp.value === "" ? 1 : Number(inp.value);
              refreshDynamic();
            });
            return inp;
          })(),
          { hint: "填 1 表示不除" }
        ),
        makeField("最小计数 minCount", (() => {
          const inp = el("input", { type: "number", value: s.minCount ?? 0, min: 0, step: 1 });
          inp.addEventListener("input", () => {
            s.minCount = inp.value === "" ? 0 : Number(inp.value);
            refreshDynamic();
          });
          return inp;
        })(), { hint: "0 表示不设" }),
        makeField("最大计数 maxCount", (() => {
          const inp = el("input", { type: "number", value: s.maxCount ?? 0, min: 0, step: 1 });
          inp.addEventListener("input", () => {
            s.maxCount = inp.value === "" ? 0 : Number(inp.value);
            refreshDynamic();
          });
          return inp;
        })(), { hint: "0 表示不设" })
      );
      if (s.source === "buffStacks") {
        grid.append(
          makeField(
            "缩放的 Buff",
            buffSelect(s.buffId || "dew", (v) => {
              s.buffId = v;
              refreshDynamic();
            })
          ),
          makeField(
            "读取对象",
            simpleSelect(
              [
                { value: "self", label: "自身（默认）" },
                { value: "enemy", label: "敌方" },
              ],
              s.buffTarget || "self",
              (v) => {
                s.buffTarget = v;
                refreshDynamic();
              }
            )
          )
        );
      } else {
        const elemWrap = el("div", { class: "field span-2" });
        elemWrap.append(el("span", { class: "field-label", text: "仅计入指定属性（可多选，留空 = 不计属性）" }));
        const chips = el("div", { class: "chip-checks" });
        for (const e of ED.elements) {
          if (e.value === "none") continue;
          const active = Array.isArray(s.elements) && s.elements.includes(e.value);
          const chip = el("label", { class: "chip-check" + (active ? " on" : "") });
          const cb = el("input", { type: "checkbox", checked: active });
          cb.addEventListener("change", () => {
            s.elements = s.elements || [];
            if (cb.checked) {
              if (!s.elements.includes(e.value)) s.elements.push(e.value);
            } else {
              s.elements = s.elements.filter((x) => x !== e.value);
            }
            chip.classList.toggle("on", cb.checked);
            refreshDynamic();
          });
          chip.append(cb, el("span", { text: e.label }));
          chips.append(chip);
        }
        elemWrap.append(chips);
        grid.append(elemWrap);
      }
      body.append(grid);
      body.append(
        el("div", {
          class: "info-box",
          style: "margin-top:8px;",
          text: '启用容器级 scaling 时，编辑器会自动为 applyBuff / 伤害执行器补 executionStage:"rootSettlement"（独立 consumeBuffStacks 不补），避免只生效一份。',
        })
      );
    }
    details.append(body);
    return details;
  }

  /* ---------------- 基础信息区 ---------------- */
  function buildBasicSection() {
    const m = state.meta;
    const grid = el("div", { class: "form-grid" });

    // 名称
    const nameInput = el("input", { type: "text", id: "meta-name", value: m.name, placeholder: "例如：引露、沧浪指、五纬轮转典" });
    nameInput.addEventListener("input", () => {
      m.name = nameInput.value;
      refreshDynamic();
    });
    grid.append(makeField("道具名称", nameInput, { req: true, span2: false }));

    // 类别
    const catSel = el("select", { id: "meta-category" });
    for (const c of ED.categories) catSel.append(el("option", { value: c.value, text: c.label }));
    catSel.value = m.category;
    catSel.addEventListener("change", () => {
      m.category = catSel.value;
      const range = ED.categoryRange(m.category);
      if (!range || m.numericId < range[0] || m.numericId > range[1]) {
        m.numericId = nextAvailableId(m.category, usedIds);
      }
      if (!m.iconBasename || /^item-\d+$/.test(m.iconBasename)) {
        m.iconBasename = `item-${m.numericId}`;
      }
      if (m.category === "scripture") {
        libGroup = "all";
        if (state.spell && !state.spell.triggerMode) state.spell.triggerMode = "conditional";
      }
      pendingScrollUid = null;
      forceScrollTop = true;
      renderAll();
    });
    grid.append(makeField("道具类别", catSel, { req: true, hint: `号段：${ED.rangeText(m.category)}` }));

    // 品阶
    grid.append(
      makeField(
        "品阶",
        simpleSelect(ED.grades, m.grade, (v) => {
          m.grade = v;
          refreshDynamic();
        }),
        { req: true }
      )
    );

    // 元素
    grid.append(
      makeField(
        "元素",
        simpleSelect(ED.elements, m.element, (v) => {
          m.element = v;
          drawIconPreview();
          refreshDynamic();
        }),
        { req: true }
      )
    );

    // 编号
    const numInput = el("input", { type: "number", id: "meta-numeric", value: m.numericId, min: 1, step: 1 });
    numInput.addEventListener("input", () => {
      const val = numInput.value === "" ? 0 : Math.floor(Number(numInput.value));
      m.numericId = val;
      if (!m.iconBasename || /^item-\d+$/.test(m.iconBasename)) {
        m.iconBasename = m.numericId ? `item-${m.numericId}` : m.iconBasename;
        const iconInp = $("meta-icon");
        if (iconInp) iconInp.value = m.iconBasename;
      }
      refreshDynamic();
    });
    const nextBtn = el("button", { class: "btn small", type: "button", text: "取下一个" });
    nextBtn.addEventListener("click", () => {
      m.numericId = nextAvailableId(m.category, usedIds);
      if (!m.iconBasename || /^item-\d+$/.test(m.iconBasename)) m.iconBasename = `item-${m.numericId}`;
      redrawComposerKeepScroll();
      toast(`已分配下一个可用编号：${m.numericId}`, "ok", 1800);
    });
    const scanBtn = el("button", { class: "btn small", type: "button", text: "打开 Mod 文件夹" });
    scanBtn.addEventListener("click", openModFolder);
    grid.append(
      makeField(
        "道具编号",
        el("div", { class: "input-row" }, numInput, nextBtn, scanBtn),
        { req: true, hint: `号段 ${ED.rangeText(m.category)}；编号包内永久唯一，已删除编号不复用` }
      )
    );

    // 图标
    const iconPrev = el("div", { class: "icon-preview" }, el("canvas", { id: "icon-preview-canvas" }));
    const iconInput = el("input", { type: "text", id: "meta-icon", value: m.iconBasename, placeholder: "英文 / 数字 / _ / -" });
    iconInput.addEventListener("input", () => {
      m.iconBasename = iconInput.value;
      refreshDynamic();
    });
    const dlIconBtn = el("button", { class: "btn small", type: "button", text: "下载占位图标" });
    dlIconBtn.addEventListener("click", downloadPlaceholderIcons);
    const iconRight = el("div", { style: "display:flex;flex-direction:column;gap:6px;flex:1;min-width:0;" });
    iconRight.append(iconInput, el("div", {}, dlIconBtn));
    const iconRow = el("div", { class: "icon-row" }, iconPrev, iconRight);
    grid.append(
      makeField("图标标识", iconRow, {
        req: true,
        hint: "不含扩展名与路径；保存到 Mod 目录会自动补齐缺失的 runtime / release 占位图",
      })
    );

    // 形状
    const { rows, cols } = shapeOf(m);
    const rowInput = el("input", { type: "number", value: rows, min: 1, max: 12, step: 1 });
    const colInput = el("input", { type: "number", value: cols, min: 1, max: 12, step: 1 });
    const shapePrev = el("div", { class: "shape-preview", id: "shape-preview" });
    shapePrev.style.gridTemplateColumns = `repeat(${Math.min(cols, 8)}, 16px)`;
    renderShapePreviewCells(shapePrev, rows, cols);
    const updateShape = () => {
      const r = Math.max(1, Math.min(12, Math.floor(n(rowInput.value, 1))));
      const c = Math.max(1, Math.min(12, Math.floor(n(colInput.value, 1))));
      m.rows = r;
      m.cols = c;
      shapePrev.style.gridTemplateColumns = `repeat(${Math.min(c, 8)}, 16px)`;
      renderShapePreviewCells(shapePrev, r, c);
      refreshDynamic();
    };
    rowInput.addEventListener("input", updateShape);
    colInput.addEventListener("input", updateShape);
    const shapeRow = el(
      "div",
      { class: "shape-row" },
      el("div", { class: "shape-inputs" }, el("div", { class: "mini-field" }, el("span", { text: "行" }), rowInput), el("div", { class: "mini-field" }, el("span", { text: "列" }), colInput)),
      shapePrev
    );
    grid.append(makeField("占格形状", shapeRow, { hint: "必须是完整矩形（全 1）；默认 1 行 1 列" }));

    // 标签
    const tagsInput = el("input", { type: "text", id: "meta-tags", value: m.tags, placeholder: "逗号分隔，如：神一品, 水, 招式" });
    tagsInput.addEventListener("input", () => {
      m.tags = tagsInput.value;
      refreshDynamic();
    });
    grid.append(makeField("标签", tagsInput, { hint: "仅作检索标签，不产生机制" }));

    // 描述
    const descInput = el("textarea", { id: "meta-description", class: "plain", rows: 3, placeholder: "只写世界观 / 风味文案，例如：沧溟帝水经第二层招式。凝露为指，一指出而沧浪随行。" });
    descInput.value = m.description;
    descInput.addEventListener("input", () => {
      m.description = descInput.value;
      refreshDynamic();
    });
    grid.append(makeField("道具描述", descInput, { req: true, span2: true, hint: "只写风味，不写数值、条件与玩法结果（机制文案请写到效果根文案）" }));

    // 发布 / 可获得
    const checks = el(
      "div",
      { class: "check-row span-2" },
      checkboxControl(!!m.isPublished, "对外展示", (v) => {
        m.isPublished = v;
        refreshDynamic();
      }),
      checkboxControl(!!m.isObtainable, "可获取", (v) => {
        m.isObtainable = v;
        refreshDynamic();
      })
    );
    grid.append(checks);

    // 更多可选字段
    const more = el("details", { class: "more" });
    more.append(el("summary", {}, "更多可选字段（基础元素 / 特性 / 价格 / 投放渠道）"));
    const mGrid = el("div", { class: "form-grid more-body" });

    const baseWrap = el("div", { class: "field span-2" });
    baseWrap.append(el("span", { class: "field-label", text: "基础元素（复合 / 多灵根需求，可多选）" }));
    const baseChips = el("div", { class: "chip-checks" });
    for (const e of ED.elements) {
      if (e.value === "none") continue;
      const on = (m.baseElements || []).includes(e.value);
      const chip = el("label", { class: "chip-check" + (on ? " on" : "") });
      const cb = el("input", { type: "checkbox", checked: on });
      cb.addEventListener("change", () => {
        m.baseElements = m.baseElements || [];
        if (cb.checked) {
          if (!m.baseElements.includes(e.value)) m.baseElements.push(e.value);
        } else {
          m.baseElements = m.baseElements.filter((x) => x !== e.value);
        }
        chip.classList.toggle("on", cb.checked);
        refreshDynamic();
      });
      chip.append(cb, el("span", { text: e.label }));
      baseChips.append(chip);
    }
    baseWrap.append(baseChips);
    mGrid.append(baseWrap);

    const featsInput = el("input", { type: "text", value: m.features || "", placeholder: "如：artifact, weapon（逗号分隔）" });
    featsInput.addEventListener("input", () => {
      m.features = featsInput.value;
      refreshDynamic();
    });
    mGrid.append(makeField("特性（复用官方 token）", featsInput, { hint: "自造 token 不产生能力；官方如 artifact / alchemyFurnace / weapon / armor / shield" }));

    const priceInput = el("input", { type: "number", value: m.price ?? "", min: 0, step: 1, placeholder: "可留空" });
    priceInput.addEventListener("input", () => {
      m.price = priceInput.value;
      refreshDynamic();
    });
    mGrid.append(makeField("价格（可选）", priceInput));

    const chWrap = el("div", { class: "field span-2" });
    chWrap.append(el("span", { class: "field-label", text: "投放渠道（可多选）" }));
    const chChips = el("div", { class: "chip-checks" });
    for (const c of ED.channels) {
      const on = (m.channels || []).includes(c.value);
      const chip = el("label", { class: "chip-check" + (on ? " on" : "") });
      const cb = el("input", { type: "checkbox", checked: on });
      cb.addEventListener("change", () => {
        m.channels = m.channels || [];
        if (cb.checked) {
          if (!m.channels.includes(c.value)) m.channels.push(c.value);
        } else {
          m.channels = m.channels.filter((x) => x !== c.value);
        }
        chip.classList.toggle("on", cb.checked);
        refreshDynamic();
      });
      chip.append(cb, el("span", { text: c.label }));
      chChips.append(chip);
    }
    chWrap.append(chChips);
    chWrap.append(el("div", { class: "field-hint", text: "仅声明投放渠道，不等于真实投放；坊市上架仍需手动修改 bazaars 货签。" }));
    mGrid.append(chWrap);

    mGrid.append(
      checkboxControl(!!m.uniquePerSave, "每份存档唯一", (v) => {
        m.uniquePerSave = v;
        refreshDynamic();
      })
    );
    more.append(mGrid);

    const body = el("div", { class: "section-body" }, grid, more);
    return makeSection(1, "道具基础", body);
  }

  function renderShapePreviewCells(container, rows, cols) {
    container.innerHTML = "";
    const maxShow = 8;
    const r = Math.min(rows, maxShow);
    const c = Math.min(cols, maxShow);
    for (let i = 0; i < r * c; i++) container.append(el("div", { class: "shape-cell" }));
  }

  function makeSection(step, title, body, opts = {}) {
    const sec = el("div", { class: "section-card", id: opts.id || undefined });
    const head = el("div", { class: "section-head" });
    const titleBox = el("div", { class: "section-title" });
    titleBox.append(el("span", { class: "step-badge" + (opts.jade ? " jade" : ""), text: String(step) }), el("h3", { text: title }));
    head.append(titleBox);
    if (opts.right) head.append(opts.right);
    sec.append(head, body);
    return sec;
  }

  /* ---------------- 招式配置区 ---------------- */
  function buildSpellSection(step) {
    const sp = state.spell;
    const grid = el("div", { class: "form-grid" });

    const srcInput = el("input", { type: "number", value: sp.sourceScriptureNumericId, min: 1, step: 1 });
    srcInput.addEventListener("input", () => {
      sp.sourceScriptureNumericId = srcInput.value === "" ? 0 : Number(srcInput.value);
      refreshDynamic();
    });
    grid.append(makeField("来源功法编号", srcInput, { req: true, hint: "必须指向真实存在的功法编号" }));

    const layerInput = el("input", { type: "number", value: sp.unlockLayer, min: 2, step: 1 });
    layerInput.addEventListener("input", () => {
      sp.unlockLayer = layerInput.value === "" ? 0 : Number(layerInput.value);
      refreshDynamic();
    });
    grid.append(makeField("解锁层数", layerInput, { req: true, hint: "必须 ≥ 2（第 1 层不授予招式）" }));

    grid.append(
      makeField(
        "奖励类型",
        simpleSelect(ED.rewardKinds, sp.rewardKind, (v) => {
          sp.rewardKind = v;
          refreshDynamic();
        }),
        { req: true, hint: "同层不可混用 fixed 与 choice" }
      )
    );
    grid.append(
      makeField(
        "触发方式",
        simpleSelect(ED.triggerModes, sp.triggerMode, (v) => {
          sp.triggerMode = v;
          refreshDynamic();
        }),
        { req: true }
      )
    );
    grid.append(
      makeField(
        "定位",
        simpleSelect(ED.roles, sp.role, (v) => {
          sp.role = v;
          refreshDynamic();
        }),
        { req: true }
      )
    );

    const autoBtn = el("button", { class: "btn small", type: "button", text: "按当前效果自动设置触发方式" });
    autoBtn.addEventListener("click", () => {
      if (state.active && (state.active.executors || []).length) sp.triggerMode = "active";
      else if ((state.periodic || []).length) sp.triggerMode = "rotation";
      else if ((state.triggered || []).length || (state.passive || []).length) sp.triggerMode = "conditional";
      else sp.triggerMode = "active";
      redrawComposerKeepScroll();
      toast(`已将触发方式设为「${ED.triggerModes.find((x) => x.value === sp.triggerMode).label}」`);
    });
    grid.append(makeField("快捷操作", autoBtn, { hint: "存在主动根 → active；仅周期根 → rotation；仅触发 / 被动 → conditional" }));

    const body = el("div", { class: "section-body" });
    body.append(
      el("div", { class: "info-box", style: "margin-bottom:11px;", text: "招式类道具必须绑定一门功法（sourceScriptureNumericId）与解锁层数（≥2）。主动长按需使用 eventEffect + active.cooldownSec + onActiveSpellCast；轮转招式使用 periodicPulse 周期根。" }),
      grid
    );
    return makeSection(step, "招式配置", body, { id: "sec-spell" });
  }

  /* ---------------- 功法配置区 ---------------- */
  function buildScriptureSection(step) {
    const s = state.scripture;
    const grid = el("div", { class: "form-grid" });

    const bindNum = (key, label, opts = {}) => {
      const inp = el("input", { type: "number", value: s[key], min: opts.min ?? 0, step: opts.step ?? 1 });
      inp.addEventListener("input", () => {
        s[key] = inp.value === "" ? "" : Number(inp.value);
        refreshDynamic();
      });
      return makeField(label, inp, opts);
    };

    grid.append(
      bindNum("layerCount", "功法层数（1–128）", { req: true, min: 1, hint: "每层的效果列表由下方功法词条自动生成并逐层复制" }),
      bindNum("baseCultivation", "第 2 层所需修为", { req: true, min: 1, hint: "requirements.requiredCultivation 起始值" }),
      bindNum("cultivationStep", "每层所需修为递增", { min: 0, hint: "第 N 层所需 = 起始值 + (N-2) × 递增" }),
      bindNum("targetOffset", "突破目标增量", { min: 0, hint: "breakthroughTargetProgress = 所需修为 + 增量" }),
      bindNum("timeLimitSec", "突破时限（秒）", { req: true, min: 1, hint: "第 2 层起必填，breakthroughTimeLimitSec" }),
      bindNum("cooldownSec", "突破冷却（秒）", { min: 0, hint: "每层 breakthroughCooldownSec" })
    );
    const body = el("div", { class: "section-body" });
    body.append(
      el("div", { class: "info-box", style: "margin-bottom:11px;", text: "功法运行时以「当前层」的 effects.effectList 替换根上效果，所以监听 / 被动 / 突破奖励必须写进每一层。本编辑器会把「功法词条」自动复制进每一层，并生成每层唯一的 effect id；第 2 层起自动补齐突破目标与时限。" }),
      grid
    );
    return makeSection(step, "功法配置", body, { id: "sec-scripture", jade: true });
  }

  /* ---------------- 主动招式区 ---------------- */
  function buildActiveSection(step) {
    const body = el("div", { class: "section-body" });
    if (!state.active) {
      body.append(
        el("div", {
          class: "empty-hint",
          html: "尚未添加主动效果。<br>点击左侧「<b>主动招式</b>」词条，会自动创建一条主动根（<b>eventEffect + active.cooldownSec + onActiveSpellCast</b>），多个主动词条会合并进同一条根共用冷却。",
        })
      );
      return makeSection(step, "主动招式编排", body, { id: "sec-active" });
    }
    const act = state.active;
    const card = el("div", { class: "entry-card", "data-entry-uid": "active" });
    const cdInput = el("input", { type: "number", value: act.cooldownSec, min: 0.1, step: 0.5 });
    cdInput.style.width = "72px";
    cdInput.addEventListener("input", () => {
      act.cooldownSec = cdInput.value === "" ? 0 : Number(cdInput.value);
      refreshDynamic();
    });
    const head = el("div", { class: "entry-head" });
    head.append(
      el(
        "div",
        { class: "entry-title" },
        el("strong", { text: "主动招式根" }),
        el("span", { class: "tag spec", text: "eventEffect" }),
        el("span", { class: "id-chip", text: act.rootId })
      ),
      el(
        "div",
        { class: "entry-actions" },
        el("span", { class: "field-hint", text: "冷却(秒)" }),
        cdInput,
        (() => {
          const b = el("button", { class: "icon-only-btn", type: "button", title: "删除整条主动根", text: "×" });
          b.addEventListener("click", () => {
            if (!confirm("确定删除整条主动招式根及其全部主动词条吗？")) return;
            state.active = null;
            redrawComposerKeepScroll();
          });
          return b;
        })()
      )
    );

    const inner = el("div", { class: "entry-body" });
    inner.append(labelBlock(act, "active"), buildReqEditor(act.requirements));

    if (!(act.executors || []).length) {
      inner.append(el("div", { class: "empty-hint", html: "主动根还没有执行器，请继续点击左侧「<b>主动招式</b>」词条。" }));
    }
    (act.executors || []).forEach((ex) => {
      const tpl = ED.findTemplate(ex.templateId);
      if (!tpl) return;
      const exCard = el("div", { class: "entry-card", "data-entry-uid": ex.uid });
      const exHead = el("div", { class: "entry-head" });
      const del = el("button", { class: "icon-only-btn", type: "button", title: "移除该主动词条", text: "×" });
      del.addEventListener("click", () => {
        state.active.executors = state.active.executors.filter((x) => x.uid !== ex.uid);
        redrawComposerKeepScroll();
      });
      exHead.append(
        el(
          "div",
          { class: "entry-title" },
          el("strong", { text: tpl.name }),
          el("span", { class: tagClass(tpl.tag), text: tpl.tag })
        ),
        el("div", { class: "entry-actions" }, del)
      );
      const exBody = el("div", { class: "entry-body" });
      exBody.append(renderParamFields(tpl, ex));
      exBody.append(el("div", { class: "auto-label", "data-auto": ex.uid }));
      if (tpl.notes) tpl.notes.forEach((note) => exBody.append(el("div", { class: "note-box", text: note })));
      exCard.append(exHead, exBody);
      inner.append(exCard);
    });
    card.append(head, inner);
    body.append(card);
    return makeSection(step, "主动招式编排", body, { id: "sec-active" });
  }

  /* ---------------- 周期 / 轮转区 ---------------- */
  function buildPeriodicSection(step) {
    const body = el("div", { class: "section-body" });
    if (!state.periodic.length) {
      body.append(
        el("div", {
          class: "empty-hint",
          html: "尚未添加周期 / 轮转效果。<br>点击左侧「<b>周期 / 轮转</b>」词条，每条会生成一条独立的 <b>periodicPulse</b> 周期根，可分别设置间隔、条件门槛与容器级 scaling。",
        })
      );
      return makeSection(step, "周期 / 轮转效果", body, { id: "sec-periodic" });
    }
    state.periodic.forEach((entry) => {
      const tpl = ED.findTemplate(entry.templateId);
      if (!tpl) return;
      const card = el("div", { class: "entry-card", "data-entry-uid": entry.uid });
      const ivInput = el("input", { type: "number", value: entry.intervalSec, min: 0.1, step: 1 });
      ivInput.style.width = "72px";
      ivInput.addEventListener("input", () => {
        entry.intervalSec = ivInput.value === "" ? 0 : Number(ivInput.value);
        refreshDynamic();
      });
      const del = el("button", { class: "icon-only-btn", type: "button", title: "删除该周期根", text: "×" });
      del.addEventListener("click", () => {
        state.periodic = state.periodic.filter((x) => x.uid !== entry.uid);
        redrawComposerKeepScroll();
      });
      const head = el("div", { class: "entry-head" });
      head.append(
        el(
          "div",
          { class: "entry-title" },
          el("strong", { text: tpl.name }),
          el("span", { class: tagClass(tpl.tag), text: tpl.tag }),
          el("span", { class: "id-chip", text: entry.rootId })
        ),
        el("div", { class: "entry-actions" }, el("span", { class: "field-hint", text: "间隔(秒)" }), ivInput, del)
      );
      const inner = el("div", { class: "entry-body" });
      inner.append(labelBlock(entry, entry.uid));
      inner.append(renderParamFields(tpl, entry));
      if (tpl.notes) tpl.notes.forEach((note) => inner.append(el("div", { class: "note-box", text: note })));
      inner.append(buildScalingEditor(entry));
      inner.append(buildReqEditor(entry.requirements));
      card.append(head, inner);
      body.append(card);
    });
    return makeSection(step, "周期 / 轮转效果", body, { id: "sec-periodic" });
  }

  /* ---------------- 触发 / 被动区 ---------------- */
  function buildTemplateSection(step, title, listKey, emptyText, id) {
    const body = el("div", { class: "section-body" });
    const list = state[listKey] || [];
    if (!list.length) {
      body.append(el("div", { class: "empty-hint", html: emptyText }));
      return makeSection(step, title, body, { id });
    }
    list.forEach((entry) => {
      const tpl = ED.findTemplate(entry.templateId);
      if (!tpl) return;
      const card = el("div", { class: "entry-card", "data-entry-uid": entry.uid });
      const del = el("button", { class: "icon-only-btn", type: "button", title: "删除该效果根", text: "×" });
      del.addEventListener("click", () => {
        state[listKey] = list.filter((x) => x.uid !== entry.uid);
        redrawComposerKeepScroll();
      });
      const head = el("div", { class: "entry-head" });
      head.append(
        el(
          "div",
          { class: "entry-title" },
          el("strong", { text: tpl.name }),
          el("span", { class: tagClass(tpl.tag), text: tpl.tag }),
          el("span", { class: "id-chip", text: entry.rootId })
        ),
        el("div", { class: "entry-actions" }, del)
      );
      const inner = el("div", { class: "entry-body" });
      inner.append(labelBlock(entry, entry.uid));
      inner.append(renderParamFields(tpl, entry));
      if (tpl.notes) tpl.notes.forEach((note) => inner.append(el("div", { class: "note-box", text: note })));
      card.append(head, inner);
      body.append(card);
    });
    return makeSection(step, title, body, { id });
  }

  /* ---------------- 自定义效果根区 ---------------- */
  function buildCustomSection(step) {
    const body = el("div", { class: "section-body" });
    if (!state.custom.length) {
      body.append(
        el("div", {
          class: "empty-hint",
          html: "尚未添加自定义效果根。<br>点击左侧「<b>自定义</b>」词条可粘贴一条官方效果根 JSON（或对象数组）。不确定字段拼写时请优先使用内置词条。",
        })
      );
      return makeSection(step, "自定义效果根（JSON）", body, { id: "sec-custom" });
    }
    state.custom.forEach((entry, idx) => {
      const card = el("div", { class: "entry-card", "data-entry-uid": entry.uid });
      const del = el("button", { class: "icon-only-btn", type: "button", title: "删除该自定义根", text: "×" });
      del.addEventListener("click", () => {
        state.custom = state.custom.filter((x) => x.uid !== entry.uid);
        redrawComposerKeepScroll();
      });
      const fmtBtn = el("button", { class: "btn tiny", type: "button", text: "格式化" });
      fmtBtn.addEventListener("click", () => {
        try {
          const obj = JSON.parse(entry.params.raw);
          entry.params.raw = JSON.stringify(obj, null, 2);
          redrawComposerKeepScroll();
          toast("已格式化 JSON");
        } catch (e) {
          toast(`JSON 解析失败：${e.message}`, "error");
        }
      });
      const head = el("div", { class: "entry-head" });
      head.append(
        el(
          "div",
          { class: "entry-title" },
          el("strong", { text: `自定义效果根 #${idx + 1}` }),
          el("span", { class: "tag advanced", text: "高级" }),
          el("span", { class: "id-chip", text: entry.rootId }),
          el("span", { class: "tag advanced", "data-parse": entry.uid, text: "JSON 合法" })
        ),
        el("div", { class: "entry-actions" }, fmtBtn, del)
      );
      const inner = el("div", { class: "entry-body" });
      const ta = el("textarea", { rows: 11, spellcheck: "false", placeholder: "粘贴官方效果根 JSON（对象或对象数组）" });
      ta.value = entry.params.raw || "";
      ta.addEventListener("input", () => {
        entry.params.raw = ta.value;
        refreshDynamic();
      });
      inner.append(ta);
      inner.append(el("div", { class: "field-hint", "data-parse-msg": entry.uid }));
      inner.append(el("div", { class: "auto-label", "data-auto": entry.uid }));
      inner.append(el("div", { class: "field-hint", text: "id 若省略会自动使用上方编号；多条根时用对象数组。label 必填；已证伪字段会在右侧校验中提示。" }));
      card.append(head, inner);
      body.append(card);
    });
    return makeSection(step, "自定义效果根（JSON）", body, { id: "sec-custom" });
  }

  /* ---------------- 功法词条区 ---------------- */
  function buildScriptureAffixSection(step) {
    const body = el("div", { class: "section-body" });
    if (!state.scripture.affixes.length) {
      body.append(
        el("div", {
          class: "empty-hint",
          html: "尚未添加功法词条。<br>左侧词条库已切换为「<b>功法词条</b>」；添加的词条会自动复制进每一层 effects.effectList，并生成每层唯一 effect id。",
        })
      );
      return makeSection(step, "功法层内词条", body, { id: "sec-scripture-affix" });
    }
    state.scripture.affixes.forEach((affix) => {
      const tpl = ED.findTemplate(affix.templateId);
      if (!tpl) return;
      const card = el("div", { class: "entry-card", "data-entry-uid": affix.uid });
      const del = el("button", { class: "icon-only-btn", type: "button", title: "删除该功法词条", text: "×" });
      del.addEventListener("click", () => {
        state.scripture.affixes = state.scripture.affixes.filter((x) => x.uid !== affix.uid);
        redrawComposerKeepScroll();
      });
      const head = el("div", { class: "entry-head" });
      head.append(
        el(
          "div",
          { class: "entry-title" },
          el("strong", { text: tpl.name }),
          el("span", { class: tagClass(tpl.tag), text: tpl.tag }),
          el("span", { class: "id-chip", text: `${affix.rootId}-L*` })
        ),
        el("div", { class: "entry-actions" }, del)
      );
      const inner = el("div", { class: "entry-body" });

      const scopeRow = el("div", { class: "threshold-row" });
      scopeRow.append(
        simpleSelect(
          [
            { value: "all", label: "复制到全部层" },
            { value: "from", label: "从指定层起" },
          ],
          affix.layerScope || "all",
          (v) => {
            affix.layerScope = v;
            redrawComposerKeepScroll();
          }
        )
      );
      if (affix.layerScope === "from") {
        const fromInput = el("input", { type: "number", value: affix.fromLayer || 1, min: 1, max: n(state.scripture.layerCount, 1), step: 1 });
        fromInput.style.width = "78px";
        fromInput.addEventListener("input", () => {
          affix.fromLayer = fromInput.value === "" ? 1 : Number(fromInput.value);
          refreshDynamic();
        });
        scopeRow.append(el("span", { class: "field-hint", text: "起始层" }), fromInput, el("span", { class: "field-hint", text: "层" }));
      }
      inner.append(scopeRow);
      inner.append(labelBlock(affix, affix.uid));
      inner.append(renderParamFields(tpl, affix));
      if (tpl.notes) tpl.notes.forEach((note) => inner.append(el("div", { class: "note-box", text: note })));
      card.append(head, inner);
      body.append(card);
    });
    return makeSection(step, "功法层内词条", body, { id: "sec-scripture-affix", jade: true });
  }

  /* ---------------- 渲染主编辑区 ---------------- */
  function renderComposer() {
    const c = $("composer");
    if (!c) return;
    c.innerHTML = "";
    let step = 1;
    c.append(buildBasicSection());
    const isScripture = state.meta.category === "scripture";
    if (state.meta.category === "spell") {
      step++;
      c.append(buildSpellSection(step));
    }
    if (isScripture) {
      step++;
      c.append(buildScriptureSection(step));
      step++;
      c.append(buildScriptureAffixSection(step));
    } else {
      step++;
      c.append(buildActiveSection(step));
      step++;
      c.append(buildPeriodicSection(step));
      step++;
      c.append(buildTemplateSection(step, "触发效果", "triggered", "尚未添加触发效果。<br>点击左侧「<b>触发监听</b>」词条添加事件触发类效果。", "sec-triggered"));
      step++;
      c.append(buildTemplateSection(step, "被动效果", "passive", "尚未添加被动效果。<br>点击左侧「<b>被动效果</b>」词条添加常驻被动。", "sec-passive"));
      step++;
      c.append(buildCustomSection(step));
    }
  }

  /* ---------------- 词条库 ---------------- */
  function visibleGroups() {
    if (state.meta.category === "scripture") return ED.groups.filter((g) => g.id === "scripture");
    return ED.groups.filter((g) => g.id !== "scripture");
  }

  function renderLibrary() {
    const groups = visibleGroups();
    if (libGroup !== "all" && !groups.some((g) => g.id === libGroup)) libGroup = "all";
    $("lib-sub").textContent = state.meta.category === "scripture" ? "当前为功法：词条会自动复制进每一层" : "点击词条即拼入道具";

    const tabs = $("lib-tabs");
    tabs.innerHTML = "";
    const makeTab = (val, label) => {
      const b = el("button", { class: "lib-tab" + (libGroup === val ? " active" : ""), type: "button", text: label });
      b.addEventListener("click", () => {
        libGroup = val;
        renderLibrary();
      });
      return b;
    };
    tabs.append(makeTab("all", "全部"));
    for (const g of groups) tabs.append(makeTab(g.id, g.label));

    const list = $("lib-list");
    list.innerHTML = "";
    const q = libSearch.trim().toLowerCase();
    let any = false;
    for (const g of groups) {
      if (libGroup !== "all" && g.id !== libGroup) continue;
      const tpls = (ED.templates[g.id] || []).filter((t) => {
        if (!q) return true;
        return `${t.name} ${t.summary} ${g.label}`.toLowerCase().includes(q);
      });
      if (!tpls.length) continue;
      any = true;
      list.append(el("div", { class: "lib-group-title", text: g.label }));
      if (libGroup === g.id && g.hint) list.append(el("div", { class: "lib-hint", text: g.hint }));
      for (const tpl of tpls) {
        const card = el("button", { class: "affix-card", type: "button" });
        const row1 = el("div", { class: "row1" });
        row1.append(el("span", { class: "name", text: tpl.name }), el("span", { class: tagClass(tpl.tag), text: tpl.tag }));
        card.append(row1, el("div", { class: "summary", text: tpl.summary }), el("span", { class: "add-mark", text: "＋ 添加" }));
        card.addEventListener("click", () => addTemplate(tpl, g.id));
        list.append(card);
      }
    }
    if (!any) list.append(el("div", { class: "empty-hint", text: "没有匹配的词条，换个关键词试试。" }));
  }

  function addTemplate(tpl, group) {
    let newUid = null;
    if (group === "active") {
      if (!state.active) {
        state.active = {
          uid: "active",
          rootId: ED.nextRootId(state, "active"),
          cooldownSec: 5,
          labelOverride: "",
          requirements: ED.emptyReq(),
          executors: [],
        };
      }
      newUid = ED.newUid();
      state.active.executors.push({ uid: newUid, templateId: tpl.id, params: ED.defaultParams(tpl) });
      toast(`已添加「${tpl.name}」到主动招式根`);
    } else if (group === "periodic") {
      newUid = ED.newUid();
      state.periodic.push({
        uid: newUid,
        rootId: ED.nextRootId(state, "pulse"),
        templateId: tpl.id,
        params: ED.defaultParams(tpl),
        intervalSec: 6,
        labelOverride: "",
        scaling: ED.emptyScaling(),
        requirements: ED.emptyReq(),
      });
      toast(`已添加周期词条「${tpl.name}」`);
    } else if (group === "triggered") {
      newUid = ED.newUid();
      state.triggered.push({
        uid: newUid,
        rootId: ED.nextRootId(state, "trig"),
        templateId: tpl.id,
        params: ED.defaultParams(tpl),
        labelOverride: "",
      });
      toast(`已添加触发词条「${tpl.name}」`);
    } else if (group === "passive") {
      newUid = ED.newUid();
      state.passive.push({
        uid: newUid,
        rootId: ED.nextRootId(state, "pass"),
        templateId: tpl.id,
        params: ED.defaultParams(tpl),
        labelOverride: "",
      });
      toast(`已添加被动词条「${tpl.name}」`);
    } else if (group === "scripture") {
      newUid = ED.newUid();
      state.scripture.affixes.push({
        uid: newUid,
        rootId: ED.nextRootId(state, "layer"),
        templateId: tpl.id,
        params: ED.defaultParams(tpl),
        labelOverride: "",
        layerScope: "all",
        fromLayer: 1,
      });
      toast(`已添加功法词条「${tpl.name}」，将复制进每一层`);
    } else if (group === "custom") {
      newUid = ED.newUid();
      state.custom.push({
        uid: newUid,
        rootId: ED.nextRootId(state, "custom"),
        templateId: "custom-root",
        params: ED.defaultParams(tpl),
      });
      toast("已添加自定义效果根");
    }
    if (!newUid) return;
    pendingScrollUid = newUid;
    renderAll();
  }

  function renderAll() {
    const c = $("composer");
    const top = c ? c.scrollTop : 0;
    renderComposer();
    renderLibrary();
    refreshAutoLabels();
    refreshCustomStatus();
    if (c) c.scrollTop = forceScrollTop ? 0 : top;
    forceScrollTop = false;
    renderDerived();
    drawIconPreview();
    if (pendingScrollUid) {
      const uid = pendingScrollUid;
      pendingScrollUid = null;
      setTimeout(() => {
        const node = document.querySelector(`[data-entry-uid="${uid}"]`);
        if (node) node.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }, 40);
    }
  }

  function redrawComposerKeepScroll() {
    const c = $("composer");
    const top = c ? c.scrollTop : 0;
    renderComposer();
    refreshAutoLabels();
    refreshCustomStatus();
    if (c) c.scrollTop = top;
    renderDerived();
    drawIconPreview();
  }

  /* ---------------- 复制 / 下载 / 保存到 Mod ---------------- */
  async function copyText(text, okMessage) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMessage);
      return true;
    } catch (e) {
      const ta = el("textarea", { style: "position:fixed;left:-9999px;top:0;" });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      try {
        document.execCommand("copy");
        toast(okMessage);
        ta.remove();
        return true;
      } catch (err) {
        toast("复制失败，请手动选择文本复制。", "error");
        ta.remove();
        return false;
      }
    }
  }

  async function copyJson() {
    const text = lastJsonText || JSON.stringify(ED.build(state).file, null, 2) + "\n";
    await copyText(text, "已复制完整 JSON 到剪贴板");
  }

  async function copyPublishPrompt() {
    const built = ED.build(state);
    const item = built.file.item;
    const issues = ED.validate(state, built, validateUsed());
    const errs = issues.filter((i) => i.level === "error").length;
    const warns = issues.filter((i) => i.level === "warn").length;
    const modLine = modInfo
      ? `${modInfo.name || modInfo.id || modInfo.dirName || "已打开 Mod"}（${modInfo.id || "未知 id"}）${modInfo.version ? " v" + modInfo.version : ""}，文件夹：${modInfo.dirName || ""}，道具目录：${modInfo.itemsPath || "items"}`
      : "尚未在编辑器中打开 Mod 文件夹（请在请求中写明目标包路径）";
    const checkLine = errs
      ? `存在 ${errs} 个阻断错误、${warns} 个提醒（请先修复错误）`
      : warns
        ? `无阻断错误，${warns} 个提醒`
        : "内置检查通过";
    const prompt = [
      "【Mod 发布请求】",
      `目标 Mod 包：${modLine}`,
      `本次道具：${item.name || "（未命名）"}，编号 ${item.numericId || "（未编号）"}，类别：${ED.categoryLabel(item.category)}，文件：items/${item.numericId || "未编号"}.json`,
      `编辑器内置校验：${checkLine}`,
      "",
      "请按本仓库规则协助发布本次改动：",
      "1. 检查新增 / 修改内容，并运行 Shen-Yi-Pin\\tools\\validate.ps1（或对应包目录下的 tools\\validate.ps1），确认 exit 0、loaded=true、issues=0、runtimeIssues=0；有问题逐条修复后再继续。",
      "2. 按仓库文档（交接文档.md、PROJECT.md 等）判断并更新 manifest.json 的 version 与 saveCompatibility.contentRevision；如涉及坊市上架、工坊文案或 changenote，一并同步修改。",
      "3. 先完成校验与本地准备，列出将要改动 / 部署的文件与验证结果；在我明确确认前，不要上传工坊、不要部署到游戏目录、不要 git 提交或推送。",
    ].join("\n");
    await copyText(prompt, "已复制发布说明，可直接粘贴给 AI 继续发布流程");
  }

  function downloadJson() {
    const built = ED.build(state);
    const text = JSON.stringify(built.file, null, 2) + "\n";
    const filename = `${built.file.item.numericId || "item"}.json`;
    const blob = new Blob([text], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = el("a", { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    ownIds.add(Number(state.meta.numericId));
    persist();
    renderDerived();
    toast(`已下载 ${filename}：请放入 Mod 的 items 目录`);
  }

  async function saveToModDir() {
    const built = ED.build(state);
    const issues = ED.validate(state, built, validateUsed());
    const errs = issues.filter((i) => i.level === "error").length;
    if (errs && !confirm(`当前存在 ${errs} 个校验错误，仍要写入 Mod 目录吗？建议先修正。`)) return;
    const text = JSON.stringify(built.file, null, 2) + "\n";
    let dir = null;
    if (modDirHandle) {
      try {
        let perm = typeof modDirHandle.queryPermission === "function" ? await modDirHandle.queryPermission({ mode: "readwrite" }) : "granted";
        if (perm !== "granted" && typeof modDirHandle.requestPermission === "function") {
          perm = await modDirHandle.requestPermission({ mode: "readwrite" });
        }
        if (perm === "granted") dir = modDirHandle;
      } catch (e) {
        /* 回退到重新选择 */
      }
    }
    if (!dir) {
      if (!window.showDirectoryPicker) {
        downloadJson();
        toast("当前浏览器不支持目录写入，已改为下载 JSON。", "warn");
        return;
      }
      try {
        dir = await window.showDirectoryPicker({ id: "kdxx-mod-package", mode: "readwrite" });
      } catch (e) {
        if (e && e.name === "AbortError") return;
        toast("无法打开目录：" + e.message, "error");
        return;
      }
    }
    let modRoot = null;
    let itemsDir = null;
    let manifestParsed = null;
    let itemsPathVal = "items";
    try {
      const mf = await dir.getFileHandle("manifest.json");
      const file = await mf.getFile();
      const manifest = JSON.parse(await file.text());
      manifestParsed = manifest;
      modRoot = dir;
      itemsPathVal = (manifest.domains && manifest.domains.items && manifest.domains.items.path) || "items";
      itemsDir = await dir.getDirectoryHandle(itemsPathVal, { create: true });
      if (!manifest.domains || !manifest.domains.items) {
        toast("manifest.json 里没有声明 domains.items，仍尝试写入 items 目录。", "warn");
      }
    } catch (e) {
      modRoot = null;
    }
    if (!itemsDir) {
      const ok = confirm(
        `所选目录里没有 manifest.json。\n\n将直接把 ${state.meta.numericId}.json 写入该目录。\n请确认你选的是 Mod 包的 items 目录（或包含 manifest.json 的包根目录）。\n\n继续？`
      );
      if (!ok) return;
      itemsDir = dir;
    }
    let exists = false;
    try {
      await itemsDir.getFileHandle(`${state.meta.numericId}.json`);
      exists = true;
    } catch (e) {
      /* 不存在 */
    }
    if (exists && !confirm(`items 目录中已存在 ${state.meta.numericId}.json，是否覆盖？`)) return;

    try {
      const fh = await itemsDir.getFileHandle(`${state.meta.numericId}.json`, { create: true });
      const w = await fh.createWritable();
      await w.write(text);
      await w.close();
    } catch (e) {
      toast("写入 JSON 失败：" + e.message, "error", 5000);
      return;
    }

    ownIds.add(Number(state.meta.numericId));
    if (modRoot && manifestParsed) {
      const prev = modInfo && modInfo.id === manifestParsed.id ? modInfo : null;
      modDirHandle = dir;
      try {
        await idbSetHandle(dir);
      } catch (e) {
        /* 忽略 IndexedDB 失败 */
      }
      modInfo = {
        id: manifestParsed.id || "",
        name: manifestParsed.name || dir.name,
        version: manifestParsed.version || "",
        contentRevision:
          manifestParsed.saveCompatibility && manifestParsed.saveCompatibility.contentRevision !== undefined
            ? manifestParsed.saveCompatibility.contentRevision
            : null,
        itemsPath: itemsPathVal,
        dirName: dir.name,
        itemCount: prev && typeof prev.itemCount === "number" ? prev.itemCount + (exists ? 0 : 1) : null,
        openedAt: Date.now(),
      };
      renderModBadge();
    }
    let iconNote = "";
    if (modRoot && state.meta.iconBasename && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(state.meta.iconBasename)) {
      try {
        const iconsRoot = await modRoot.getDirectoryHandle("icons", { create: true });
        const rtDir = await iconsRoot.getDirectoryHandle("runtime", { create: true });
        const relDir = await iconsRoot.getDirectoryHandle("release", { create: true });
        const hasAny = async (d, base) => {
          for (const ext of [".png", ".webp"]) {
            try {
              await d.getFileHandle(base + ext);
              return true;
            } catch (e) {
              /* continue */
            }
          }
          return false;
        };
        const { rows, cols } = shapeOf(state.meta);
        const base = state.meta.iconBasename;
        const rtHas = await hasAny(rtDir, base);
        const relHas = await hasAny(relDir, base);
        if (!rtHas) {
          const blob = await iconBlob(state.meta, 128);
          if (blob) {
            const f = await rtDir.getFileHandle(base + ".png", { create: true });
            const wr = await f.createWritable();
            await wr.write(blob);
            await wr.close();
            iconNote += "runtime 占位图";
          }
        }
        if (!relHas) {
          const cell = Math.min(256, Math.floor(2048 / Math.max(rows, cols)));
          const blob = await iconBlob(state.meta, cell);
          if (blob) {
            const f = await relDir.getFileHandle(base + ".png", { create: true });
            const wr = await f.createWritable();
            await wr.write(blob);
            await wr.close();
            iconNote += (iconNote ? "、" : "") + "release 占位图";
          }
        }
        if (!iconNote) iconNote = "图标已存在，未覆盖";
      } catch (e) {
        iconNote = "图标写入失败：" + e.message;
      }
    } else if (state.meta.iconBasename && !modRoot) {
      iconNote = "未识别到 manifest.json，未写入图标";
    }

    persist();
    renderDerived();
    toast(`已保存 items/${state.meta.numericId}.json${iconNote ? `；图标：${iconNote}` : ""}`, "ok", 4200);
  }

  /* ---------------- 打开 Mod 文件夹 ---------------- */
  async function readModPackage(dir) {
    let manifest = null;
    try {
      const mf = await dir.getFileHandle("manifest.json");
      manifest = JSON.parse(await (await mf.getFile()).text());
    } catch (e) {
      manifest = null;
    }
    if (!manifest) {
      return {
        ok: false,
        error: "所选文件夹里没有 manifest.json。请选择 Mod 包根目录，例如 Shen-Yi-Pin\\package\\com.tomori77.shenyipin（或 Shen-Yi-Pin-Core 的前置包目录）。",
      };
    }
    if (!manifest.domains || !manifest.domains.items) {
      return { ok: false, error: "该 Mod 的 manifest.json 未声明 items 道具域（不是道具包，无法打开道具列表）。" };
    }
    const itemsPath = (manifest.domains.items && manifest.domains.items.path) || "items";
    let itemsDir;
    try {
      itemsDir = await dir.getDirectoryHandle(itemsPath);
    } catch (e) {
      return { ok: false, error: `找不到道具目录 ${itemsPath}/，请确认这是有效的 Mod 包根目录。` };
    }
    const ids = [];
    let itemCount = 0;
    for await (const [name, handle] of itemsDir.entries()) {
      if (handle.kind !== "file" || !name.endsWith(".json")) continue;
      try {
        const j = JSON.parse(await (await handle.getFile()).text());
        const id = j.numericId ?? (j.item && j.item.numericId);
        if (Number.isFinite(Number(id))) ids.push(Number(id));
        itemCount++;
      } catch (e) {
        /* 忽略无法解析的文件 */
      }
    }
    return { ok: true, manifest, itemsPath, ids: [...new Set(ids)].sort((a, b) => a - b), itemCount };
  }

  function renderModBadge() {
    const badge = $("mod-badge");
    if (!badge) return;
    if (!modInfo) {
      badge.hidden = true;
      badge.textContent = "";
      return;
    }
    badge.hidden = false;
    const ver = modInfo.version ? ` v${modInfo.version}` : "";
    const count = typeof modInfo.itemCount === "number" ? ` · ${modInfo.itemCount} 件` : "";
    badge.textContent = `Mod：${modInfo.name || modInfo.id || modInfo.dirName || "已打开"}${ver}${count}`;
    badge.title = `已打开 Mod 包：${modInfo.id || "（未识别）"}\n文件夹：${modInfo.dirName || ""}\n道具路径：${modInfo.itemsPath || "items"}\n\n点击可重新打开 Mod 文件夹`;
  }

  async function restoreModHandle() {
    renderModBadge();
    if (!modInfo) return;
    try {
      const handle = await idbGetHandle();
      if (handle) modDirHandle = handle;
    } catch (e) {
      /* IndexedDB 不可用则下次保存时重新选择目录 */
    }
  }

  async function openModFolder() {
    if (window.showDirectoryPicker) {
      let dir;
      try {
        dir = await window.showDirectoryPicker({ id: "kdxx-mod-package", mode: "readwrite" });
      } catch (e) {
        if (e && e.name === "AbortError") return;
        toast("打开失败：" + e.message, "error");
        return;
      }
      const res = await readModPackage(dir);
      if (!res.ok) {
        toast(res.error, "error", 5200);
        return;
      }
      usedIds = res.ids;
      modDirHandle = dir;
      modInfo = {
        id: res.manifest.id || "",
        name: res.manifest.name || dir.name,
        version: res.manifest.version || "",
        contentRevision:
          res.manifest.saveCompatibility && res.manifest.saveCompatibility.contentRevision !== undefined
            ? res.manifest.saveCompatibility.contentRevision
            : null,
        itemsPath: res.itemsPath,
        dirName: dir.name,
        itemCount: res.itemCount,
        openedAt: Date.now(),
      };
      try {
        await idbSetHandle(dir);
      } catch (e) {
        /* 忽略 IndexedDB 失败 */
      }
      persist();
      renderAll();
      renderModBadge();
      const next = nextAvailableId(state.meta.category, usedIds);
      toast(
        `已打开 Mod「${modInfo.name}」${modInfo.version ? "v" + modInfo.version : ""}：读取 ${usedIds.length} 个占用编号、${res.itemCount} 个道具文件；保存将直接写入 ${res.itemsPath}/。当前类别下一个可用编号：${next}`,
        "ok",
        5200
      );
      return;
    }
    $("folder-input").click();
  }

  function applyUsedIds(ids, info) {
    usedIds = [...new Set(ids.map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
    if (info) modInfo = info;
    persist();
    renderAll();
    renderModBadge();
    const next = nextAvailableId(state.meta.category, usedIds);
    toast(`已读取 ${usedIds.length} 个占用编号；当前类别下一个可用编号：${next}`, "ok", 4200);
  }

  $("folder-input").addEventListener("change", async (e) => {
    const files = [...(e.target.files || [])];
    const items = files.filter((f) => f.name.endsWith(".json") && f.webkitRelativePath.replace(/\\/g, "/").includes("/items/"));
    const use = items.length ? items : files.filter((f) => f.name.endsWith(".json"));
    const ids = [];
    for (const f of use) {
      try {
        const j = JSON.parse(await f.text());
        const id = j.numericId ?? (j.item && j.item.numericId);
        if (Number.isFinite(Number(id))) ids.push(Number(id));
      } catch (err) {
        /* ignore */
      }
    }
    e.target.value = "";
    applyUsedIds(ids);
  });

  /* ---------------- 新建 / 初始化 ---------------- */
  function newItem() {
    const hasContent = state.meta.name || state.meta.description || (state.active && state.active.executors.length) || state.periodic.length || state.triggered.length || state.passive.length || state.custom.length || state.scripture.affixes.length;
    if (hasContent && !confirm("新建道具会清空当前正在编辑的内容，确定继续？")) return;
    const def = ED.createState();
    def.meta.numericId = nextAvailableId(def.meta.category, usedIds);
    def.meta.iconBasename = `item-${def.meta.numericId}`;
    state = normalizeState(def);
    libGroup = "all";
    libSearch = "";
    $("lib-search").value = "";
    pendingScrollUid = null;
    forceScrollTop = true;
    persist();
    renderAll();
    toast("已新建空白道具");
  }

  function bindStaticControls() {
    $("btn-help").addEventListener("click", openHelp);
    $("btn-new").addEventListener("click", newItem);
    $("btn-scan").addEventListener("click", openModFolder);
    $("btn-save-top").addEventListener("click", saveToModDir);
    $("btn-save-mod").addEventListener("click", saveToModDir);
    $("btn-copy").addEventListener("click", copyJson);
    $("btn-copy-2").addEventListener("click", copyJson);
    $("btn-download").addEventListener("click", downloadJson);
    $("btn-download-2").addEventListener("click", downloadJson);
    $("btn-prompt").addEventListener("click", copyPublishPrompt);
    $("mod-badge").addEventListener("click", openModFolder);
    $("lib-search").addEventListener("input", (e) => {
      libSearch = e.target.value;
      renderLibrary();
    });
  }

  function init() {
    loadPersisted();
    bindStaticControls();
    renderAll();
    restoreModHandle();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
