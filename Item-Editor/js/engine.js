/* 口袋修仙 · 道具编辑器 —— 状态、成品 JSON 构建与内置校验 */
(function () {
  const ED = (window.ED = window.ED || {});
  const n = (v, d = 0) => {
    if (v === "" || v === null || v === undefined) return d;
    const x = Number(v);
    return Number.isFinite(x) ? x : d;
  };
  const trim = (s) => (typeof s === "string" ? s.trim() : "");

  let uidCounter = 0;
  ED.newUid = () => `u${Date.now().toString(36)}${(uidCounter++).toString(36)}`;
  ED.newBase = () => {
    const s = Math.random().toString(36).replace(/[^a-z0-9]/g, "");
    return (s + "fx").slice(0, 5).padStart(3, "a");
  };

  ED.emptyScaling = () => ({
    enabled: false,
    source: "adjacentItems",
    countDivisor: 1,
    minCount: 0,
    maxCount: 0,
    buffId: "dew",
    buffTarget: "self",
    elements: [],
  });

  ED.emptyReq = () => ({
    thresholds: [],
    primaryEnabled: false,
    primaryStat: "health",
    primaryComparator: "lessThan",
    primaryMode: "ratio",
    primaryRatio: 0.5,
    primaryAmount: 100,
    unharmed: false,
  });

  ED.createState = () => ({
    base: ED.newBase(),
    seq: 0,
    meta: {
      name: "",
      description: "",
      numericId: 890001,
      iconBasename: "",
      category: "spell",
      grade: "common",
      element: "none",
      rows: 1,
      cols: 1,
      tags: "",
      isPublished: true,
      isObtainable: true,
      price: "",
      baseElements: [],
      features: "",
      channels: [],
      uniquePerSave: false,
    },
    spell: {
      sourceScriptureNumericId: 190001,
      unlockLayer: 2,
      rewardKind: "choice",
      triggerMode: "active",
      role: "offense",
    },
    active: null,
    periodic: [],
    triggered: [],
    passive: [],
    custom: [],
    scripture: {
      layerCount: 3,
      baseCultivation: 100,
      cultivationStep: 100,
      targetOffset: 0,
      timeLimitSec: 60,
      cooldownSec: 15,
      affixes: [],
    },
  });

  ED.nextRootId = (state, tag) => {
    state.seq = (state.seq || 0) + 1;
    return `fx-${state.base}-${tag}${state.seq}`;
  };

  /* ---------------- 标签与文案辅助 ---------------- */
  const COMP_LABEL = {
    atLeast: "至少",
    atMost: "至多",
    atCap: "达到上限",
    greaterThan: "大于",
    lessThan: "小于",
  };

  function describeReq(req) {
    if (!req) return "";
    const parts = [];
    for (const t of req.thresholds || []) {
      if (!t || !t.buffId) continue;
      parts.push(`${ED.buffLabel(t.buffId)}${COMP_LABEL[t.comparator] || t.comparator} ${n(t.count)} 层`);
    }
    if (req.primaryEnabled) {
      const val = req.primaryMode === "ratio" ? `${Math.round(n(req.primaryRatio) * 1000) / 10}%` : `${n(req.primaryAmount)} 点`;
      parts.push(`${ED.statLabel(req.primaryStat)}${COMP_LABEL[req.primaryComparator] || req.primaryComparator} ${val}`);
    }
    if (req.unharmed) parts.push("本场战斗未受伤");
    return parts.join(" 且 ");
  }

  function buildReq(req) {
    if (!req) return null;
    const out = {};
    const th = (req.thresholds || [])
      .filter((t) => t && t.buffId)
      .map((t) => ({
        buffId: t.buffId,
        comparator: t.comparator || "atLeast",
        count: Math.max(0, n(t.count)),
      }));
    if (th.length) out.buffStackThresholds = th;
    if (req.primaryEnabled) {
      out.primaryStatThreshold = {
        stat: req.primaryStat || "health",
        comparator: req.primaryComparator || "lessThan",
        ...(req.primaryMode === "ratio"
          ? { ratio: Math.min(1, Math.max(0, n(req.primaryRatio, 0.5))) }
          : { amount: Math.max(0, n(req.primaryAmount, 1)) }),
      };
    }
    if (req.unharmed) out.unharmedThisBattle = true;
    return Object.keys(out).length ? out : null;
  }

  function scalingSourceText(s) {
    if (s.source === "buffStacks") return `${ED.buffLabel(s.buffId)}层数`;
    return (ED.scalingSources.find((x) => x.value === s.source) || {}).label || s.source;
  }

  function buildScaling(s) {
    if (!s || !s.enabled) return null;
    const out = { mode: "count", source: s.source || "bagItems" };
    if (s.source === "buffStacks") {
      if (s.buffId) out.buffId = s.buffId;
      if (s.buffTarget === "enemy") out.targetActor = "enemy";
    }
    const div = n(s.countDivisor, 1);
    if (div > 0 && div !== 1) out.countDivisor = div;
    if (n(s.minCount) > 0) out.minCount = n(s.minCount);
    if (n(s.maxCount) > 0) out.maxCount = n(s.maxCount);
    if (s.source !== "buffStacks" && Array.isArray(s.elements) && s.elements.length) {
      out.elements = s.elements.slice();
    }
    return out;
  }

  function scalingLabel(s) {
    const src = scalingSourceText(s);
    const div = n(s.countDivisor, 1);
    const elems =
      s.source !== "buffStacks" && s.elements && s.elements.length
        ? `，仅计${s.elements.map((e) => ED.elementLabel(e)).join("、")}属性`
        : "";
    return `按${src}缩放${div !== 1 ? `，每 ${div} 计 1` : ""}${elems}`;
  }

  function scopeText(desc) {
    if (!desc) return "";
    const text = desc.text || "";
    if (desc.battleOnly || desc.scope === "battleOnly") return `<battle>${text}</battle>`;
    if (desc.scope === "cultivationOnly") return `<cultivation>${text}</cultivation>`;
    return text;
  }

  function withExecutionStage(ex) {
    if (ex.executionStage) return ex;
    const { trigger, ...rest } = ex;
    return { trigger, executionStage: "rootSettlement", ...rest };
  }

  function activeDesc(tpl, entry, state) {
    const r = tpl.build(entry.params || {}, state);
    return { executor: r.executor, desc: r.desc };
  }

  function periodicDesc(tpl, entry, state) {
    const r = tpl.build(entry.params || {}, state);
    return { executors: r.executors || [], desc: r.desc };
  }

  function autoActiveLabel(entry, state) {
    const parts = [];
    for (const e of entry.executors || []) {
      const tpl = ED.findTemplate(e.templateId);
      if (!tpl) continue;
      const r = activeDesc(tpl, e, state);
      if (r.desc) parts.push(scopeText(r.desc));
    }
    const cond = describeReq(entry.requirements);
    return `长按释放：${cond ? `条件为${cond}时，` : ""}${parts.join("；")}${parts.length ? "。" : ""}`;
  }

  function autoPeriodicLabel(entry, state) {
    const tpl = ED.findTemplate(entry.templateId);
    if (!tpl) return "";
    const r = periodicDesc(tpl, entry, state);
    const cond = describeReq(entry.requirements);
    const sc = buildScaling(entry.scaling);
    return `轮转时：${cond ? `${cond}时，` : ""}${scopeText(r.desc)}${sc ? `（${scalingLabel(entry.scaling)}）` : ""}。`;
  }

  /* 供界面实时显示自动文案 */
  ED.autoLabel = {
    active(state) {
      return state.active ? autoActiveLabel(state.active, state) : "";
    },
    periodic(entry, state) {
      return autoPeriodicLabel(entry, state);
    },
    executor(entry, state) {
      const tpl = ED.findTemplate(entry.templateId);
      if (!tpl) return "";
      const r = activeDesc(tpl, entry, state);
      return r.desc ? scopeText(r.desc) : "";
    },
    template(entry, state) {
      const tpl = ED.findTemplate(entry.templateId);
      if (!tpl) return "";
      if (tpl.id === "sc-custom" || tpl.id === "custom-root") {
        try {
          const obj = JSON.parse((entry.params && entry.params.raw) || "");
          const arr = Array.isArray(obj) ? obj : [obj];
          return arr
            .map((x) => (x && typeof x.label === "string" ? x.label : ""))
            .filter(Boolean)
            .join("；");
        } catch (e) {
          return "";
        }
      }
      const r = tpl.build(entry.params || {}, state);
      return (r && r.label) || "";
    },
  };

  /* ---------------- 解析自定义 JSON ---------------- */
  function normalizeRawRoots(raw, fallbackIdBase, issues, forceIdFn) {
    const out = [];
    const text = trim(raw);
    if (!text) {
      issues.push({ level: "error", scope: "自定义效果", message: "自定义效果根 JSON 不能为空。" });
      return out;
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      issues.push({ level: "error", scope: "自定义效果", message: `JSON 解析失败：${err.message}` });
      return out;
    }
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    arr.forEach((obj, i) => {
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
        issues.push({ level: "error", scope: "自定义效果", message: "自定义效果根必须是 JSON 对象（或对象数组）。" });
        return;
      }
      const fallback = arr.length > 1 ? `${fallbackIdBase}-${i + 1}` : fallbackIdBase;
      const id = forceIdFn ? forceIdFn(i) : typeof obj.id === "string" && obj.id ? obj.id : fallback;
      const { id: _oldId, kind, label, ...rest } = obj;
      const root = { id };
      if (kind !== undefined) root.kind = kind;
      if (label !== undefined) root.label = label;
      Object.assign(root, rest);
      out.push(root);
    });
    return out;
  }

  function buildScriptureRoot(state, issues) {
    const s = state.scripture;
    const count = Math.min(128, Math.max(1, Math.floor(n(s.layerCount, 1))));
    const affixes = s.affixes || [];
    const layers = [];
    for (let i = 1; i <= count; i++) {
      const effList = [];
      for (const affix of affixes) {
        const tpl = ED.findTemplate(affix.templateId);
        if (!tpl) continue;
        if (affix.layerScope === "from" && i < n(affix.fromLayer, 1)) continue;
        if (tpl.id === "sc-custom") {
          const roots = normalizeRawRoots(affix.params && affix.params.raw, `${affix.rootId}-L${i}`, issues, (k) =>
            arrCount(affix.params && affix.params.raw) > 1 ? `${affix.rootId}-${k + 1}-L${i}` : `${affix.rootId}-L${i}`
          );
          for (const r of roots) {
            if (!r.label) r.label = trim(affix.labelOverride) || `第 ${i} 层自定义效果`;
            effList.push(r);
          }
        } else {
          const r = tpl.build(affix.params || {}, state);
          if (!r || r.raw !== undefined) continue;
          const root = {
            id: `${affix.rootId}-L${i}`,
            kind: r.kind,
            label: trim(affix.labelOverride) || r.label || "",
            ...(r.body || {}),
          };
          effList.push(root);
        }
      }
      let layer;
      if (i === 1) {
        layer = { effects: { effectList: effList }, breakthroughCooldownSec: Math.max(0, n(s.cooldownSec, 15)) };
      } else {
        const reqVal = n(s.baseCultivation, 100) + (i - 2) * n(s.cultivationStep, 100);
        const target = reqVal + n(s.targetOffset, 0);
        layer = {
          requirements: { requiredCultivation: reqVal },
          breakthroughTargetProgress: target,
          breakthroughTimeLimitSec: Math.max(0, n(s.timeLimitSec, 60)),
          breakthroughCooldownSec: Math.max(0, n(s.cooldownSec, 15)),
          effects: { effectList: effList },
        };
      }
      layers.push(layer);
    }
    const progId = `fx-${state.base}-prog`;
    return {
      id: progId,
      kind: "scriptureProgression",
      label: `${trim(state.meta.name) || "功法"}·层级与突破`,
      scriptureProgression: { layers },
    };
  }

  function arrCount(raw) {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p.length : 1;
    } catch (e) {
      return 1;
    }
  }

  /* ---------------- 构建最终道具 JSON ---------------- */
  ED.build = (state) => {
    const issues = [];
    const m = state.meta;
    const item = {};
    item.numericId = Math.floor(n(m.numericId, 0));
    item.iconBasename = trim(m.iconBasename);
    item.name = trim(m.name);
    item.description = trim(m.description);
    item.isPublished = !!m.isPublished;
    item.isObtainable = !!m.isObtainable;
    item.category = m.category;
    item.grade = m.grade;
    item.element = m.element;
    if (Array.isArray(m.baseElements) && m.baseElements.length) item.baseElements = m.baseElements.slice();
    const rows = Math.max(1, Math.floor(n(m.rows, 1)));
    const cols = Math.max(1, Math.floor(n(m.cols, 1)));
    item.shape = Array.from({ length: rows }, () => Array.from({ length: cols }, () => 1));
    item.tags = trim(m.tags)
      ? trim(m.tags)
          .split(/[,，\s]+/)
          .map((x) => x.trim())
          .filter(Boolean)
      : [];
    if (String(m.price).trim() !== "" && Number.isFinite(Number(m.price)) && Number(m.price) >= 0) {
      item.price = Number(m.price);
    }
    if (Array.isArray(m.channels) && m.channels.length) {
      const dist = { channels: m.channels.slice() };
      if (m.uniquePerSave) dist.uniquePerSave = true;
      item.distribution = dist;
    }
    const feats = trim(m.features)
      ? trim(m.features)
          .split(/[,，\s]+/)
          .map((x) => x.trim())
          .filter(Boolean)
      : [];
    if (feats.length) item.features = feats;

    if (m.category === "spell") {
      const sp = state.spell;
      item.spell = {
        sourceScriptureNumericId: Math.floor(n(sp.sourceScriptureNumericId, 0)),
        unlockLayer: Math.floor(n(sp.unlockLayer, 2)),
        rewardKind: sp.rewardKind || "choice",
        triggerMode: sp.triggerMode || "active",
        role: sp.role || "offense",
      };
    }

    let effectList = [];
    if (m.category === "scripture") {
      effectList.push(buildScriptureRoot(state, issues));
    } else {
      if (state.active) {
        const act = state.active;
        const executors = [];
        for (const e of act.executors || []) {
          const tpl = ED.findTemplate(e.templateId);
          if (!tpl) continue;
          const r = activeDesc(tpl, e, state);
          if (r.executor) {
            // 主动根不额外补 executionStage
            executors.push(r.executor);
          }
        }
        const root = {
          id: act.rootId,
          kind: "eventEffect",
          label: trim(act.labelOverride) || autoActiveLabel(act, state),
          active: { cooldownSec: Math.max(0, n(act.cooldownSec, 5)) },
        };
        const req = buildReq(act.requirements);
        if (req) root.activationRequirements = req;
        root.executors = executors;
        if (executors.length || act.executors.length === 0) effectList.push(root);
      }
      for (const entry of state.periodic || []) {
        const tpl = ED.findTemplate(entry.templateId);
        if (!tpl) continue;
        const r = periodicDesc(tpl, entry, state);
        const sc = buildScaling(entry.scaling);
        const executors = [];
        for (const ex of r.executors || []) {
          if (sc && ex.type !== "consumeBuffStacks") executors.push(withExecutionStage(ex));
          else executors.push(ex);
        }
        const pulse = { intervalSec: Math.max(0, n(entry.intervalSec, 6)) };
        if (sc) pulse.scaling = sc;
        const req = buildReq(entry.requirements);
        if (req) pulse.activationRequirements = req;
        effectList.push({
          id: entry.rootId,
          kind: "periodicPulse",
          label: trim(entry.labelOverride) || autoPeriodicLabel(entry, state),
          periodicPulse: pulse,
          executors,
        });
      }
      for (const entry of state.triggered || []) {
        const tpl = ED.findTemplate(entry.templateId);
        if (!tpl) continue;
        const r = tpl.build(entry.params || {}, state);
        if (!r || !r.kind) continue;
        effectList.push({
          id: entry.rootId,
          kind: r.kind,
          label: trim(entry.labelOverride) || r.label || "",
          ...(r.body || {}),
        });
      }
      for (const entry of state.passive || []) {
        const tpl = ED.findTemplate(entry.templateId);
        if (!tpl) continue;
        const r = tpl.build(entry.params || {}, state);
        if (!r || !r.kind) continue;
        effectList.push({
          id: entry.rootId,
          kind: r.kind,
          label: trim(entry.labelOverride) || r.label || "",
          ...(r.body || {}),
        });
      }
      for (const entry of state.custom || []) {
        const tpl = ED.findTemplate("custom-root");
        const roots = normalizeRawRoots(entry.params && entry.params.raw, entry.rootId, issues);
        const arr = Array.isArray(entry.params && entry.params.raw) ? entry.params.raw : null;
        void arr;
        // 若为数组但未带 id，补唯一后缀
        roots.forEach((root) => effectList.push(root));
      }
    }

    item.effectList = effectList;
    return { file: { mode: "add", item }, issues };
  };

  /* ---------------- 内置校验 ---------------- */
  const ID_RE = /^[a-z][A-Za-z0-9._:#/-]*$/;
  const ICON_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

  function walkExecutors(roots, fn) {
    for (const root of roots) {
      if (!root || typeof root !== "object") continue;
      if (Array.isArray(root.executors)) {
        root.executors.forEach((ex) => ex && fn(ex, root));
      }
      if (root.triggeredEffect && typeof root.triggeredEffect === "object") {
        fn(root.triggeredEffect, root);
      }
      if (root.kind === "scriptureProgression" && root.scriptureProgression && Array.isArray(root.scriptureProgression.layers)) {
        const layerRoots = [];
        for (const layer of root.scriptureProgression.layers) {
          const list = (layer.effects && layer.effects.effectList) || [];
          layerRoots.push(...list);
        }
        walkExecutors(layerRoots, fn);
      }
    }
  }

  function collectRoots(item) {
    if (item.category === "scripture") {
      const prog = (item.effectList || []).find((r) => r && r.kind === "scriptureProgression");
      if (!prog) return [];
      const roots = [];
      const layers = (prog.scriptureProgression && prog.scriptureProgression.layers) || [];
      layers.forEach((layer, idx) => {
        for (const r of (layer.effects && layer.effects.effectList) || []) roots.push(r);
      });
      return roots;
    }
    return item.effectList || [];
  }

  ED.validate = (state, built, usedIds) => {
    const issues = [...((built && built.issues) || [])];
    const E = (scope, message) => issues.push({ level: "error", scope, message });
    const W = (scope, message) => issues.push({ level: "warn", scope, message });
    const T = (scope, message) => issues.push({ level: "tip", scope, message });
    const item = built.file.item;
    const m = state.meta;
    const used = new Set((usedIds || []).map((x) => Number(x)));

    if (!item.name) E("道具基础", "道具名称不能为空。");
    if (!item.description) E("道具基础", "道具描述不能为空（建议只写世界观 / 风味文案）。");
    else if (/\d|伤害|层数|冷却|概率|持续/.test(item.description)) {
      W("道具基础", "描述里出现了数字或机制词：按规范 description 只写风味，不写数值与玩法结果。");
    }
    if (item.numericId !== m.numericId || !Number.isInteger(m.numericId) || m.numericId <= 0) {
      E("道具基础", "编号必须是正整数。");
    } else {
      const range = ED.categoryRange(m.category);
      if (range && (m.numericId < range[0] || m.numericId > range[1])) {
        E("道具基础", `编号 ${m.numericId} 不在「${ED.categoryLabel(m.category)}」号段 ${range[0]}–${range[1]} 内。`);
      }
      if (used.has(m.numericId)) E("道具基础", `编号 ${m.numericId} 已被当前 Mod 占用，请点击「取下一个」更换。`);
    }
    if (!item.iconBasename) E("道具基础", "图标标识 iconBasename 不能为空。");
    else if (!ICON_RE.test(item.iconBasename)) {
      E("道具基础", "图标标识只能包含英文字母、数字、下划线、连字符，且以字母或数字开头（不含扩展名与路径）。");
    }
    if (!item.tags.length) T("道具基础", "tags 为空：可以为空数组，但建议加 1–2 个标签方便检索。");

    /* 招式配置 */
    if (m.category === "spell") {
      const sp = item.spell;
      if (!Number.isInteger(sp.sourceScriptureNumericId) || sp.sourceScriptureNumericId <= 0) {
        E("招式配置", "来源功法编号 sourceScriptureNumericId 必须是正整数。");
      } else if (used.size && sp.sourceScriptureNumericId >= 190001 && sp.sourceScriptureNumericId <= 199999 && !used.has(sp.sourceScriptureNumericId)) {
        W("招式配置", `来源功法 ${sp.sourceScriptureNumericId} 未在当前读取的 Mod 编号中出现，请确认功法存在。`);
      }
      if (!Number.isInteger(sp.unlockLayer) || sp.unlockLayer < 2) {
        E("招式配置", "解锁层数 unlockLayer 必须 ≥ 2（第 1 层不授予招式）。");
      }
      const hasActive = !!state.active && (state.active.executors || []).length > 0;
      const hasPeriodic = (state.periodic || []).length > 0;
      if (sp.triggerMode === "active" && !hasActive) {
        W("招式配置", "triggerMode 为主动长按，但尚未添加任何主动招式效果。");
      }
      if (sp.triggerMode !== "active" && hasActive) {
        W("招式配置", `存在主动效果根，但 triggerMode 为「${sp.triggerMode}」；主动招式通常应设为 active。`);
      }
      if (sp.triggerMode === "active" && hasPeriodic) {
        W("招式配置", "triggerMode 为主动长按，但同时存在周期/轮转效果根；若以轮转为主请改 triggerMode 为 rotation。");
      }
      if (sp.triggerMode === "rotation" && !hasPeriodic) {
        W("招式配置", "triggerMode 为轮转，但尚未添加周期 / 轮转效果。");
      }
    }

    /* 自定义解析隐患 */
    if (m.category !== "scripture") {
      for (const entry of state.custom || []) {
        // 解析错误已由 build 记录
        void entry;
      }
    }

    /* 根与执行器检查 */
    const roots = collectRoots(item);
    const allIds = [];
    const seenExecCount = { n: 0 };
    for (const root of roots) {
      if (!root || typeof root !== "object") {
        E("效果根", "存在无效效果根。");
        continue;
      }
      if (typeof root.id !== "string" || !ID_RE.test(root.id)) {
        E("效果根", `效果 id「${root.id || ""}」不合法：需以 a-z 小写字母开头，仅含字母数字 . _ : # / -。`);
      } else {
        allIds.push(root.id);
      }
      if (!trim(root.label)) E("效果根", `效果 ${root.id || "(无 id)"} 缺少非空 label（玩家看到的文案）。`);
      if (!root.kind) E("效果根", `效果 ${root.id || "(无 id)"} 缺少 kind。`);
      if (root.kind === "effectNote") W("效果根", "effectNote 已废弃：仅作说明，不产生机制。");
      if (root.kind === "eventEffect") {
        const exs = root.executors || [];
        if (!exs.length) {
          if (state.active && root.id === state.active.rootId) E("主动招式", "主动根已创建，但还没有添加任何主动词条。");
          else E("效果根", `eventEffect ${root.id} 的 executors 为空。`);
        }
        const hasActiveField = !!root.active;
        if (hasActiveField && !(n(root.active.cooldownSec) > 0)) {
          E("主动招式", `主动根 ${root.id} 的 active.cooldownSec 必须大于 0。`);
        }
        if (hasActiveField) {
          const supports = exs.map((x) => x && x.support).filter(Boolean);
          if (exs.length && supports.length === exs.length && supports.every((s) => s === "battleOnly")) {
            W("主动招式", `主动根 ${root.id} 全部执行器均为 battleOnly：修炼期整条失效；消耗 / 自身项应写 common。`);
          }
          for (const ex of exs) {
            if (!ex) continue;
            if (ex.type === "consumeBuffStacks") {
              W("主动招式", "已证伪：主动根内独立 consumeBuffStacks 实测易整条不结算；清空 Buff 用 removeBuffStacks，加 Buff 用 buffGain。");
            }
            if (ex.type === "applyBuff") {
              W("主动招式", "已证伪：主动根内 applyBuff 实测易不结算；加 Buff 请改用 buffGain。");
            }
            if (ex.type === "modifyPlayerPrimaryStat" && n(ex.delta) < 0) {
              W("主动招式", "已证伪：主动根内负向 modifyPlayerPrimaryStat 不会扣血。");
            }
          }
        }
      }
      if (root.kind === "periodicPulse") {
        if (!(n(root.periodicPulse && root.periodicPulse.intervalSec) > 0)) {
          E("周期效果", `周期根 ${root.id} 的 intervalSec 必须大于 0。`);
        }
        if (!(root.executors || []).length) E("周期效果", `周期根 ${root.id} 的 executors 为空。`);
        const hasScaling = !!(root.periodicPulse && root.periodicPulse.scaling);
        for (const ex of root.executors || []) {
          if (!ex) continue;
          if (hasScaling && ex.type === "applyBuff" && ex.executionStage !== "rootSettlement") {
            E("周期效果", `周期根 ${root.id} 启用了容器级 scaling：applyBuff 必须带 executionStage:"rootSettlement"，否则只生效一份。`);
          }
          if (ex.type === "buffGain" && ex.amountExpression) {
            E("周期效果", `已证伪：周期根内 buffGain 不支持 amountExpression（仅 onActiveSpellCast 可用）。`);
          }
        }
      }
      if (root.kind === "triggered" && !root.triggeredEffect) {
        E("触发效果", `triggered 根 ${root.id} 缺少 triggeredEffect 对象。`);
      }
      if (root.kind === "passive" && !root.passiveEffect) {
        E("被动效果", `passive 根 ${root.id} 缺少 passiveEffect 对象。`);
      }
      if (root.kind === "scriptureProgression") {
        const layers = (root.scriptureProgression && root.scriptureProgression.layers) || [];
        if (!Number.isInteger(state.scripture.layerCount) || state.scripture.layerCount < 1 || state.scripture.layerCount > 128) {
          E("功法配置", "功法层数必须为 1–128 的整数。");
        }
        if (!layers.length) E("功法配置", "功法至少需要 1 层。");
        if (layers.length > 128) E("功法配置", "功法层数不能超过 128 层。");
        layers.forEach((layer, idx) => {
          const li = idx + 1;
          if (li >= 2) {
            if (!layer.requirements || !(n(layer.requirements.requiredCultivation) > 0)) {
              E("功法配置", `第 ${li} 层 requirements.requiredCultivation 必须为正数。`);
            }
            if (!(n(layer.breakthroughTargetProgress) > 0)) {
              E("功法配置", `第 ${li} 层 breakthroughTargetProgress 必须为正数（第 2 层起必填）。`);
            }
            if (!(n(layer.breakthroughTimeLimitSec) > 0)) {
              E("功法配置", `第 ${li} 层 breakthroughTimeLimitSec 必须为正数（第 2 层起必填）。`);
            }
          }
          if (n(layer.breakthroughCooldownSec) < 0) E("功法配置", `第 ${li} 层 breakthroughCooldownSec 不能为负。`);
          const list = (layer.effects && layer.effects.effectList) || [];
          if (!list.length && (state.scripture.affixes || []).length) {
            W("功法配置", `第 ${li} 层没有任何效果（可能是层范围筛选导致）。`);
          }
          list.forEach((r) => {
            if (r && typeof r.id === "string") allIds.push(r.id);
            if (r && !trim(r.label)) E("功法配置", `第 ${li} 层效果 ${r.id || ""} 缺少非空 label。`);
          });
        });
        if (!(state.scripture.affixes || []).length) {
          W("功法配置", "当前功法还没有添加任何功法词条，各层效果为空。");
        }
      }
    }

    // 根级 id 重复检查（根级 + 功法层内一起检查，更严格）
    const idCount = {};
    allIds.forEach((id) => (idCount[id] = (idCount[id] || 0) + 1));
    Object.keys(idCount).forEach((id) => {
      if (idCount[id] > 1) E("效果 id", `效果 id「${id}」重复出现 ${idCount[id]} 次；同列表内必须唯一。`);
    });

    // 执行器通用检查
    const itemRoots =
      m.category === "scripture"
        ? []
        : item.effectList;
    const forCheck = m.category === "scripture" ? roots : itemRoots;
    walkExecutors(forCheck, (ex, root) => {
      if (!ex || typeof ex !== "object") return;
      if (ex.type === "itemRuntimeStatus") {
        if (ex.amount === undefined) {
          E("执行器校验", `效果 ${root.id || ""} 的 itemRuntimeStatus 缺少 amount；主动路径必须显式填写（全袋 9007199254740991），否则整条静默丢弃。`);
        }
        const allowed = ["haste", "slow", "freeze", "disabled"];
        if (!allowed.includes(ex.itemRuntimeStatus)) {
          E("执行器校验", `效果 ${root.id || ""} 的 itemRuntimeStatus 取值不合法（可用：haste / slow / freeze / disabled）。`);
        }
      }
      if (ex.type === "consumeBuffStacks" && !ex.support) {
        E("执行器校验", `效果 ${root.id || ""} 的独立 consumeBuffStacks 必须显式写 support，否则运行时会崩溃。`);
      }
      if ((ex.type === "damageHealth" || ex.type === "battleDamageHealth") && ex.targetActor === "enemy") {
        if (ex.support && ex.support !== "battleOnly") {
          W("执行器校验", `效果 ${root.id || ""} 对敌伤害的 support 为 ${ex.support}，按规范应为 battleOnly。`);
        }
      }
      if (ex.type === "amountPerTargetBuffStack") {
        // placeholder never triggered
      }
    });

    // 递归扫描已证伪字段
    const scanDeprecated = (obj, path) => {
      if (!obj || typeof obj !== "object") return;
      if (Array.isArray(obj)) {
        obj.forEach((v, i) => scanDeprecated(v, `${path}[${i}]`));
        return;
      }
      for (const k of Object.keys(obj)) {
        if (k === "activeCast") W("已证伪字段", `字段 activeCast 已废弃（${path}），请改用 active.cooldownSec + onActiveSpellCast。`);
        if (k === "buffGains" && path.includes("periodicPulse")) {
          W("已证伪字段", "periodicPulse.buffGains 已废弃，请改用 executors[] + trigger:onPeriodicPulse。");
        }
        if (k === "consumeSourceBuffStacks") W("已证伪字段", "旧名 consumeSourceBuffStacks 已废弃，请改用 consumeSourceBuffStacksPerTriggeredDamage。");
        if (k === "eventBuffIds") W("已证伪字段", "eventBuffIds 数组不支持，一个 Buff 一条监听（用 eventBuffId）。");
        if (k === "starOverrides" && path === "item") W("已证伪字段", "starOverrides 只能挂在单条效果根上，不能放道具顶层。");
        if (k === "amountPerTargetBuffStack") {
          const trg = obj.trigger;
          if (trg && trg !== "onPeriodicPulse" && trg !== "onActiveSpellCast") {
            W("已证伪字段", `amountPerTargetBuffStack 仅支持 onPeriodicPulse（battleDamageHealth）或 onActiveSpellCast（damageHealth），当前 trigger=${trg}。`);
          }
        }
        if (k === "onOtherItemStartEffect" || obj.trigger === "onOtherItemStartEffect") {
          // handled below once per object
        }
        scanDeprecated(obj[k], `${path}.${k}`);
      }
      if (obj.trigger === "onOtherItemStartEffect" && path.includes("periodicPulse")) {
        W("已证伪字段", "onOtherItemStartEffect 仅开局触发，不能当轮转监听。");
      }
      if (obj.trigger === "onItemUse" && obj.eventSource && obj.eventSource.useKind === "rotation") {
        W("已证伪写法", "onItemUse + useKind:\"rotation\" 实测不触发；轮转请用 periodicPulse + onPeriodicPulse。");
      }
      if (obj.trigger === "onIncomingHealthDamage" && obj.type === "battleDamageHealth" && obj.targetActor === "self") {
        W("已证伪写法", "onIncomingHealthDamage + 自身伤害实测会打到敌方。");
      }
    };
    scanDeprecated(item, "item");

    // 体积与提示
    const jsonSize = JSON.stringify(built.file).length;
    if (jsonSize > 1024 * 1024) E("文件大小", "单个 JSON 超过 1 MiB，游戏将拒绝加载。");
    if (!issues.some((x) => x.level === "error")) {
      T("验证提示", "内置检查未发现阻断问题；请再运行 validate-mod.ps1 并完全重启游戏做实机验证。");
    }
    return issues;
  };

  /* 统计信息 */
  ED.statsOf = (built) => {
    const item = built.file.item;
    let roots = 0;
    let executors = 0;
    if (item.category === "scripture") {
      const prog = (item.effectList || []).find((r) => r.kind === "scriptureProgression");
      const layers = (prog && prog.scriptureProgression && prog.scriptureProgression.layers) || [];
      roots = 1;
      layers.forEach((l) => {
        const list = (l.effects && l.effects.effectList) || [];
        list.forEach((r) => {
          if (r.executors) executors += r.executors.length;
          if (r.triggeredEffect) executors += 1;
        });
      });
      return { roots, executors, layers: layers.length, bytes: JSON.stringify(built.file).length };
    }
    roots = (item.effectList || []).length;
    (item.effectList || []).forEach((r) => {
      if (r.executors) executors += r.executors.length;
      if (r.triggeredEffect) executors += 1;
    });
    return { roots, executors, layers: 0, bytes: JSON.stringify(built.file).length };
  };
})();
