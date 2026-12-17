/* 口袋修仙 · Mod 编辑台 —— 读取 Mod 包、建立保真模型、检查与写回 */
(function () {
  const ME = (window.ME = window.ME || {});
  const T = () => ME.t;

  const MAX_DEPTH = 8;
  const MAX_JSON_BYTES = 8 * 1024 * 1024;
  const SKIP_DIRS = new Set([".git", "node_modules", "backups", "_backups", "mod-staging"]);

  function isImageName(name) {
    return /\.(png|jpe?g|webp|bmp)$/i.test(name);
  }

  function isCoverName(name) {
    return /(cover|preview|封面|banner)/i.test(name) && isImageName(name);
  }

  function baseNameWithoutExt(name) {
    return name.replace(/\.[^.]+$/, "");
  }

  function stripBom(text) {
    return typeof text === "string" ? text.replace(/^\uFEFF/, "") : "";
  }

  function normalizeRel(p) {
    return String(p || "").replace(/\\/g, "/").replace(/^\/+/, "");
  }

  async function readTextFromHandle(handle) {
    const file = await handle.getFile();
    if (typeof file.size === "number" && file.size > MAX_JSON_BYTES) {
      throw new Error(`文件超过 ${Math.round(MAX_JSON_BYTES / 1024 / 1024)}MB，已跳过`);
    }
    return await file.text();
  }

  async function readJsonEntry(handle, relPath, state) {
    const name = relPath.split("/").pop();
    let rawText = "";
    let parseError = null;
    let data = null;
    try {
      rawText = await readTextFromHandle(handle);
    } catch (e) {
      parseError = e && e.message ? e.message : String(e);
    }
    if (!parseError) {
      try {
        data = JSON.parse(stripBom(rawText));
      } catch (e) {
        parseError = e && e.message ? e.message : String(e);
      }
    }
    const entry = {
      path: relPath,
      name,
      handle,
      rawText,
      text: stripBom(rawText),
      data,
      parseError,
      originalJson: parseError ? null : JSON.stringify(data),
      originalText: rawText,
      originalParseError: parseError,
      isManifest: relPath === "manifest.json",
    };
    state.jsonFiles.push(entry);
    return entry;
  }

  async function walkDirectory(dirHandle, prefix, depth, state) {
    let iterator;
    try {
      if (typeof dirHandle.entries === "function") iterator = dirHandle.entries();
      else if (typeof dirHandle.values === "function") iterator = dirHandle.values();
      else return;
    } catch (e) {
      return;
    }
    try {
      for await (const item of iterator) {
        let name, handle;
        if (Array.isArray(item)) {
          [name, handle] = item;
        } else {
          handle = item;
          name = handle.name;
        }
        if (!name || !handle) continue;
        if (name.startsWith(".")) continue;
        const rel = prefix ? `${prefix}/${name}` : name;
        if (handle.kind === "directory") {
          if (SKIP_DIRS.has(name)) continue;
          if (prefix === "" && name === "icons") {
            state.iconDirHandle = handle;
            state.iconDirPath = rel;
            continue;
          }
          if (depth < MAX_DEPTH) {
            await walkDirectory(handle, rel, depth + 1, state);
          }
        } else if (handle.kind === "file") {
          state.nonJsonFiles.push({ path: rel, name, handle });
          if (name.toLowerCase().endsWith(".json")) {
            const entry = await readJsonEntry(handle, rel, state);
            if (prefix === "" && entry && entry.isManifest) {
              state.manifestFile = entry;
            }
          }
          if (prefix === "" && isCoverName(name)) {
            state.coverCandidates.push({ path: rel, name, handle, priority: 0 });
          }
        }
      }
    } catch (e) {
      state.warnings.push(`遍历目录 ${prefix || "根目录"} 时出错：${e && e.message ? e.message : e}`);
    }
  }

  async function scanIcons(iconDirHandle, iconDirPath, state) {
    if (!iconDirHandle) return;
    async function walk(dir, prefix, depth) {
      if (depth > 5) return;
      try {
        const iterator = typeof dir.entries === "function" ? dir.entries() : dir.values();
        for await (const item of iterator) {
          let name, handle;
          if (Array.isArray(item)) [name, handle] = item;
          else { handle = item; name = handle.name; }
          if (!name || !handle) continue;
          const rel = prefix ? `${prefix}/${name}` : name;
          if (handle.kind === "directory") {
            await walk(handle, rel, depth + 1);
          } else if (handle.kind === "file") {
            const fullPath = `${iconDirPath}/${rel}`;
            state.iconFiles.push({ path: fullPath, name, handle });
            state.iconHandles.set(fullPath, handle);
            const lowerRel = rel.toLowerCase();
            const lowerName = name.toLowerCase();
            if (isCoverName(name) || /(^|\/)(cover|preview|封面|banner)[^/]*$/.test(lowerRel)) {
              state.coverCandidates.push({ path: fullPath, name, handle, priority: 1 });
            }
            if (isImageName(name)) {
              const base = baseNameWithoutExt(name);
              const slot = lowerRel.startsWith("runtime/")
                ? "runtime"
                : lowerRel.startsWith("release/")
                  ? "release"
                  : "other";
              if (!state.icons.byBasename.has(base)) {
                state.icons.byBasename.set(base, { runtime: null, release: null, other: null });
              }
              const rec = state.icons.byBasename.get(base);
              if (!rec[slot]) rec[slot] = fullPath;
            }
          }
        }
      } catch (e) {
        state.warnings.push(`读取图标目录 ${prefix || ""} 时出错：${e && e.message ? e.message : e}`);
      }
    }
    await walk(iconDirHandle, "", 0);
  }

  function detectItemWrapper(file) {
    const d = file.data;
    if (!d || typeof d !== "object" || Array.isArray(d)) return null;
    if (d.item && typeof d.item === "object" && !Array.isArray(d.item)) {
      return {
        wrapper: "mode-item",
        mode: typeof d.mode === "string" ? d.mode : "",
        item: d.item,
        numericId: d.item.numericId,
      };
    }
    if (d.mode === "delete" && d.numericId !== undefined) {
      return { wrapper: "delete", mode: "delete", item: null, numericId: d.numericId };
    }
    if (d.numericId !== undefined || d.name !== undefined || d.category !== undefined) {
      return {
        wrapper: "direct",
        mode: typeof d.mode === "string" ? d.mode : "",
        item: d,
        numericId: d.numericId,
      };
    }
    return null;
  }

  function inferCategory(item, numericId) {
    if (item && typeof item.category === "string" && item.category) return item.category;
    if (item && item.spell && typeof item.spell === "object") return "spell";
    const id = Number(numericId);
    if (Number.isFinite(id)) {
      if (id >= 890001 && id <= 899999) return "spell";
      if (id >= 190001 && id <= 199999) return "scripture";
      if (id >= 390001 && id <= 399999) return "pill";
      if (id >= 590001 && id <= 599999) return "material";
      if (id >= 290001 && id <= 299999) return "recipe";
    }
    return "unknown";
  }

  function reindex(model) {
    const manifest = model.manifest;
    const domains = manifest && typeof manifest.domains === "object" && manifest.domains ? manifest.domains : {};
    const itemsPath = normalizeRel((domains.items && domains.items.path) || "items");
    const bazaarsPath = normalizeRel((domains.bazaars && domains.bazaars.path) || "bazaars");
    const buffsPath = normalizeRel((domains.buffs && domains.buffs.path) || "buffs");

    model.domains = { itemsPath, bazaarsPath, buffsPath, raw: domains };

    // 动态读取本包 Buff 定义，补充中文名
    for (const file of model.jsonFiles) {
      if (file.parseError || !file.data) continue;
      if (!file.path.startsWith(`${buffsPath}/`)) continue;
      const collect = (obj) => {
        if (!obj || typeof obj !== "object" || Array.isArray(obj)) return;
        if (typeof obj.id === "string" && typeof obj.label === "string") {
          ME.t.registerBuff(obj.id, obj.label);
        }
      };
      if (Array.isArray(file.data)) file.data.forEach(collect);
      else collect(file.data);
    }

    const usedItemFiles = new Set();
    const usedStallFiles = new Set();
    const items = [];
    const stalls = [];
    const otherFiles = [];

    for (const file of model.jsonFiles) {
      if (file.isManifest) continue;
      const inItems = file.path.startsWith(`${itemsPath}/`) && file.path.endsWith(".json");
      const inBazaars = file.path.startsWith(`${bazaarsPath}/`) && file.path.endsWith(".json");

      if (inItems) {
        if (file.parseError) {
          otherFiles.push({ file, note: "道具文件 JSON 无法解析" });
          continue;
        }
        const detected = detectItemWrapper(file);
        if (!detected) {
          otherFiles.push({ file, note: "道具目录中的文件结构未识别" });
          continue;
        }
        usedItemFiles.add(file.path);
        if (detected.wrapper === "delete") {
          items.push({
            file,
            item: null,
            wrapper: "delete",
            mode: "delete",
            isDelete: true,
            numericId: Number(detected.numericId),
            category: "__delete",
            name: `删除声明 #${detected.numericId}`,
            iconBasename: "",
            grade: "",
            element: "",
            tags: [],
            searchText: `删除声明 ${detected.numericId}`.toLowerCase(),
          });
          continue;
        }
        const item = detected.item;
        const numericId = Number(detected.numericId);
        const category = inferCategory(item, numericId);
        const name = typeof item.name === "string" ? item.name : `（未命名 #${detected.numericId ?? "?"}）`;
        const tags = Array.isArray(item.tags) ? item.tags.filter((x) => typeof x === "string") : [];
        items.push({
          file,
          item,
          wrapper: detected.wrapper,
          mode: detected.mode,
          isDelete: false,
          numericId: Number.isFinite(numericId) ? numericId : null,
          category,
          name,
          iconBasename: typeof item.iconBasename === "string" ? item.iconBasename : "",
          grade: typeof item.grade === "string" ? item.grade : "",
          element: typeof item.element === "string" ? item.element : "",
          tags,
          searchText: [name, detected.numericId, category, item.grade, item.element, ...tags].join(" ").toLowerCase(),
        });
        continue;
      }

      if (inBazaars) {
        if (file.parseError) {
          otherFiles.push({ file, note: "坊市文件 JSON 无法解析" });
          continue;
        }
        if (!file.data || typeof file.data !== "object" || Array.isArray(file.data)) {
          otherFiles.push({ file, note: "坊市文件结构未识别" });
          continue;
        }
        usedStallFiles.add(file.path);
        const d = file.data;
        const offers = Array.isArray(d.offers) ? d.offers : [];
        stalls.push({
          file,
          data: d,
          id: typeof d.id === "string" ? d.id : file.path,
          name: typeof d.name === "string" ? d.name : file.name,
          npcName: typeof d.npcName === "string" ? d.npcName : "",
          offerCount: offers.length,
          searchText: [d.id, d.name, d.npcName, d.description].filter(Boolean).join(" ").toLowerCase(),
        });
        continue;
      }

      otherFiles.push({ file, note: "" });
    }

    // 排序：按编号，删除声明放最后
    items.sort((a, b) => {
      if (a.isDelete !== b.isDelete) return a.isDelete ? 1 : -1;
      const an = a.numericId == null ? Number.MAX_SAFE_INTEGER : a.numericId;
      const bn = b.numericId == null ? Number.MAX_SAFE_INTEGER : b.numericId;
      return an - bn;
    });
    stalls.sort((a, b) => String(a.id).localeCompare(String(b.id), "zh-CN"));

    // 图标：补充扩展名候选与缺失检查
    const iconMap = new Map();
    for (const [base, rec] of model.icons.byBasename.entries()) {
      iconMap.set(base, rec);
    }

    const byCategory = new Map();
    for (const entry of items) {
      const cat = entry.category || "unknown";
      if (!byCategory.has(cat)) byCategory.set(cat, []);
      byCategory.get(cat).push(entry);
    }

    model.items = items;
    model.stalls = stalls;
    model.otherFiles = otherFiles;
    model.byCategory = byCategory;
    model.usedItemFiles = usedItemFiles;
    model.usedStallFiles = usedStallFiles;
    model.iconMap = iconMap;
    model.itemByNumericId = new Map();
    for (const entry of items) {
      if (!entry.isDelete && entry.numericId != null) model.itemByNumericId.set(entry.numericId, entry);
    }
    model.spells = items.filter((x) => !x.isDelete && (x.category === "spell" || x.item.spell));
    model.scriptures = items.filter((x) => !x.isDelete && (x.category === "scripture" || hasScriptureProgression(x.item)));

    return model;
  }

  function hasScriptureProgression(item) {
    return !!(item && Array.isArray(item.effectList) && item.effectList.some((e) => e && e.kind === "scriptureProgression"));
  }

  function computeStats(model) {
    const stats = {
      itemCount: 0,
      deleteCount: 0,
      scriptureCount: 0,
      spellCount: 0,
      stallCount: model.stalls.length,
      jsonFileCount: model.jsonFiles.length,
      otherFileCount: model.otherFiles.length,
      iconCount: model.iconFiles.length,
      categoryCounts: {},
      parseErrors: model.jsonFiles.filter((f) => f.parseError).length,
    };
    for (const entry of model.items) {
      if (entry.isDelete) {
        stats.deleteCount++;
        continue;
      }
      stats.itemCount++;
      stats.categoryCounts[entry.category] = (stats.categoryCounts[entry.category] || 0) + 1;
      if (entry.category === "scripture" || hasScriptureProgression(entry.item)) stats.scriptureCount++;
      if (entry.category === "spell" || (entry.item && entry.item.spell)) stats.spellCount++;
    }
    model.stats = stats;
    return stats;
  }

  function analyze(model) {
    const issues = [];
    const add = (level, title, detail, path) => {
      issues.push({ level, title, detail, path: path || "" });
    };
    if (!model.manifest) {
      add("error", "manifest.json 缺失或无法解析", "无法读取 Mod 基础信息，请先在「其他文件」中修复 manifest.json。", "manifest.json");
    } else {
      if (!model.manifest.domains || !model.manifest.domains.items) {
        add("warn", "manifest 未声明 items 内容域", "仍会尝试按默认 items/ 目录读取，但游戏可能不会加载道具。", "manifest.json");
      }
      if (!model.manifest.id) add("warn", "manifest 缺少 id", "Mod 标识为空。", "manifest.json");
    }

    for (const file of model.jsonFiles) {
      if (file.parseError) {
        add("error", "JSON 解析失败", `${file.path}：${file.parseError}`, file.path);
      }
    }

    const seenIds = new Map();
    for (const entry of model.items) {
      if (entry.isDelete) continue;
      const id = entry.numericId;
      if (id == null) {
        add("warn", "道具缺少编号", `${entry.file.path} 没有 numericId。`, entry.file.path);
      } else if (seenIds.has(id)) {
        add("error", "道具编号重复", `编号 ${id} 同时出现在 ${seenIds.get(id)} 和 ${entry.file.path}。`, entry.file.path);
      } else {
        seenIds.set(id, entry.file.path);
      }
      const item = entry.item || {};
      if (!item.name) add("warn", "道具缺少名称", `${entry.file.path}`, entry.file.path);
      if (!item.category) add("warn", "道具缺少类别", `${entry.file.path}，已归入「未分类」。`, entry.file.path);
      else if (!ME.t.isKnownEnumValue("category", item.category)) {
        add("warn", "发现未识别道具类别", `${entry.file.path}：category = ${item.category}（已按原值保留）。`, entry.file.path);
      }
      if (item.iconBasename) {
        const base = String(item.iconBasename);
        if (!model.icons.byBasename.has(base)) {
          add("warn", "缺少图标文件", `${entry.file.path} 引用图标「${base}」，但 icons/ 下未找到对应图片。`, entry.file.path);
        } else {
          const rec = model.icons.byBasename.get(base);
          if (!rec.runtime) add("info", "缺少 runtime 图标", `${entry.file.path} 的图标「${base}」缺少 runtime 版本（游戏内列表可能不显示）。`, entry.file.path);
          if (!rec.release) add("info", "缺少 release 图标", `${entry.file.path} 的图标「${base}」缺少 release 版本。`, entry.file.path);
        }
      }
      if (entry.category === "spell" || item.spell) {
        const spell = item.spell;
        if (spell && typeof spell === "object") {
          const src = Number(spell.sourceScriptureNumericId);
          if (Number.isFinite(src) && !model.itemByNumericId.has(src)) {
            add("warn", "招式来源功法不存在", `${entry.file.path}（${entry.name}）绑定功法 ${src}，但当前 Mod 中未找到该功法。`, entry.file.path);
          }
        } else if (entry.category === "spell") {
          add("info", "招式缺少 spell 配置", `${entry.file.path} 类别为 spell，但没有 spell 字段。`, entry.file.path);
        }
      }
      if (entry.category === "scripture" && !hasScriptureProgression(item)) {
        add("warn", "功法缺少功法进度", `${entry.file.path}（${entry.name}）没有 scriptureProgression 效果。`, entry.file.path);
      }
      if (Array.isArray(item.effectList)) {
        item.effectList.forEach((eff, idx) => {
          if (!eff || typeof eff !== "object") return;
          if (eff.kind && !ME.t.isKnownEnumValue("effectKind", eff.kind)) {
            add("info", "发现未识别效果类型", `${entry.file.path} 第 ${idx + 1} 条效果：kind = ${eff.kind}（已保留原值，可在界面编辑）。`, entry.file.path);
          }
        });
      }
    }

    for (const stall of model.stalls) {
      const offers = Array.isArray(stall.data.offers) ? stall.data.offers : [];
      offers.forEach((offer, idx) => {
        if (!offer || typeof offer !== "object") return;
        const tid = Number(offer.templateNumericId);
        if (Number.isFinite(tid) && !model.itemByNumericId.has(tid)) {
          add("warn", "货签引用的道具不存在", `${stall.file.path} 第 ${idx + 1} 个货签引用道具 ${tid}，但当前 Mod 中未找到。`, stall.file.path);
        }
        if (offer.cost && offer.cost.type === "item") {
          const cid = Number(offer.cost.templateNumericId);
          if (Number.isFinite(cid) && !model.itemByNumericId.has(cid)) {
            add("warn", "易物成本道具不存在", `${stall.file.path} 第 ${idx + 1} 个货签的成本引用道具 ${cid}，但当前 Mod 中未找到。`, stall.file.path);
          }
        }
      });
    }

    // 未知字段统计（信息级）
    let unknownKeyCount = 0;
    const unknownKeySet = new Set();
    const knownEnumKeys = new Set(Object.keys({
      category: 1, grade: 1, element: 1, channel: 1, channels: 1, mode: 1, kind: 1, trigger: 1,
      support: 1, targetActor: 1, eventActor: 1, targetSelection: 1, targetScope: 1, source: 1,
      comparator: 1, stat: 1, rounding: 1, consumeRounding: 1, polarity: 1, consumeOn: 1,
      executionStage: 1, operation: 1, mitigation: 1, itemRuntimeStatus: 1, lifecycle: 1,
      rewardKind: 1, triggerMode: 1, role: 1, requiredRealmId: 1, features: 1, baseElements: 1, elements: 1,
    }));
    const unknownEnumValues = new Map();
    const visit = (obj, depth, parentKey) => {
      if (!obj || typeof obj !== "object" || depth > 12) return;
      if (Array.isArray(obj)) {
        obj.forEach((v) => visit(v, depth + 1, parentKey));
        return;
      }
      for (const [k, v] of Object.entries(obj)) {
        if (k === "label" || k === "description" || k === "text" || k === "name") {
          // 跳过长文本值
        }
        // 依赖表的键是任意 Mod 标识，不算未识别字段
        if (!ME.t.isKnownKey(k) && parentKey !== "dependencies") {
          unknownKeyCount++;
          unknownKeySet.add(k);
        }
        if (typeof v === "string" && knownEnumKeys.has(k)) {
          let enumName = ME.t.enumNameFor(k);
          if (k === "mode" && ME.t.isKnownEnumValue("scalingMode", v)) enumName = "scalingMode";
          if (enumName && !ME.t.isKnownEnumValue(enumName, v)) {
            const key = `${k}=${v}`;
            unknownEnumValues.set(key, (unknownEnumValues.get(key) || 0) + 1);
          }
        }
        if (v && typeof v === "object") visit(v, depth + 1, k);
      }
    };
    for (const file of model.jsonFiles) {
      if (!file.parseError && file.data) visit(file.data, 0, "");
    }
    if (unknownKeyCount > 0) {
      add("info", "发现未识别字段（已保留原样）", `共 ${unknownKeyCount} 处、${unknownKeySet.size} 个不同字段：${[...unknownKeySet].slice(0, 12).join("、")}${unknownKeySet.size > 12 ? "…" : ""}。编辑器会完整保留，并可在字段编辑区直接修改。`);
    }
    if (unknownEnumValues.size > 0) {
      add("info", "发现未识别枚举值（已保留原值）", [...unknownEnumValues.entries()].slice(0, 10).map(([k, c]) => `${k} ×${c}`).join("；") + (unknownEnumValues.size > 10 ? "…" : "") + "。");
    }

    return issues;
  }

  async function scanMod(dirHandle) {
    const state = {
      manifestFile: null,
      jsonFiles: [],
      nonJsonFiles: [],
      iconFiles: [],
      iconHandles: new Map(),
      iconDirHandle: null,
      iconDirPath: "icons",
      coverCandidates: [],
      icons: { byBasename: new Map() },
      warnings: [],
    };

    await walkDirectory(dirHandle, "", 0, state);
    await scanIcons(state.iconDirHandle, state.iconDirPath, state);

    if (!state.manifestFile) {
      return {
        ok: false,
        error: "所选文件夹里没有 manifest.json。请选择 Mod 包根目录（例如 Shen-Yi-Pin\\package\\com.tomori77.shenyipin）。",
      };
    }

    const manifestFile = state.manifestFile;
    let manifest = null;
    if (!manifestFile.parseError && manifestFile.data && typeof manifestFile.data === "object") {
      manifest = manifestFile.data;
    }

    const model = {
      ok: true,
      dirHandle,
      folderName: dirHandle.name || "",
      manifestFile,
      manifest,
      manifestParseError: manifestFile.parseError || null,
      jsonFiles: state.jsonFiles,
      nonJsonFiles: state.nonJsonFiles,
      iconFiles: state.iconFiles,
      iconHandles: state.iconHandles,
      icons: state.icons,
      coverCandidates: state.coverCandidates.sort((a, b) => a.priority - b.priority),
      warnings: state.warnings,
      openedAt: Date.now(),
    };
    model.modKey = (manifest && manifest.id) || dirHandle.name || "unknown-mod";

    reindex(model);
    computeStats(model);
    model.issues = analyze(model);
    return model;
  }

  function refreshModel(model) {
    // manifest 可能刚在原始 JSON 中被修复或修改，先同步基础信息
    if (model.manifestFile) {
      const mf = model.manifestFile;
      model.manifestParseError = mf.parseError || null;
      model.manifest = !model.manifestParseError && mf.data && typeof mf.data === "object" && !Array.isArray(mf.data) ? mf.data : null;
      model.modKey = (model.manifest && model.manifest.id) || model.folderName || "unknown-mod";
    }
    reindex(model);
    computeStats(model);
    model.issues = analyze(model);
    return model;
  }

  function fileTextForDisk(file) {
    if (file.parseError && file.data == null) return file.rawText || "";
    return JSON.stringify(file.data, null, 2) + "\n";
  }

  function isFileDirty(file) {
    if (file.parseError && file.data == null) {
      return (file.rawText || "") !== (file.originalText || "");
    }
    return JSON.stringify(file.data) !== file.originalJson;
  }

  function dirtyFiles(model) {
    return model.jsonFiles.filter((f) => isFileDirty(f));
  }

  async function resolveFileHandle(rootHandle, relPath) {
    const parts = normalizeRel(relPath).split("/").filter(Boolean);
    let dir = rootHandle;
    for (let i = 0; i < parts.length - 1; i++) {
      dir = await dir.getDirectoryHandle(parts[i]);
    }
    return await dir.getFileHandle(parts[parts.length - 1]);
  }

  async function writeTextFile(rootHandle, relPath, text) {
    const fh = await resolveFileHandle(rootHandle, relPath);
    const writable = await fh.createWritable();
    await writable.write(text);
    await writable.close();
  }

  function markSaved(file) {
    if (file.parseError && file.data == null) {
      file.originalText = file.rawText || "";
    } else {
      file.originalJson = JSON.stringify(file.data);
      file.originalText = fileTextForDisk(file);
    }
    file.originalParseError = file.parseError || null;
  }

  async function backupPayload(model) {
    const files = {};
    for (const file of model.jsonFiles) {
      files[file.path] = file.parseError && file.data == null ? (file.rawText || "") : fileTextForDisk(file);
    }
    return {
      modKey: model.modKey,
      modId: (model.manifest && model.manifest.id) || "",
      modName: (model.manifest && model.manifest.name) || model.folderName || model.modKey,
      version: (model.manifest && model.manifest.version) || "",
      folderName: model.folderName || "",
      files,
    };
  }

  ME.scan = {
    scanMod,
    refreshModel,
    analyze,
    hasScriptureProgression,
    fileTextForDisk,
    isFileDirty,
    dirtyFiles,
    resolveFileHandle,
    writeTextFile,
    markSaved,
    backupPayload,
    baseNameWithoutExt,
    isImageName,
  };
})();
