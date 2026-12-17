/* 口袋修仙 · Mod 编辑台 —— 通用字段编辑器（保留未识别字段与未知枚举值） */
(function () {
  const ME = (window.ME = window.ME || {});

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
        else if (k === "dataset" && typeof v === "object") Object.assign(node.dataset, v);
        else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === "checked" || k === "disabled" || k === "selected" || k === "value" || k === "type" || k === "open") node[k] = v;
        else node.setAttribute(k, v);
      }
    }
    for (const c of children) {
      if (c === null || c === undefined || c === false) continue;
      if (Array.isArray(c)) c.forEach((x) => x !== null && x !== undefined && x !== false && node.append(typeof x === "object" ? x : document.createTextNode(String(x))));
      else if (typeof c === "string" || typeof c === "number") node.append(document.createTextNode(String(c)));
      else node.append(c);
    }
    return node;
  }

  ME.ui = ME.ui || { el };
  ME.ui.el = el;

  const MULTI_ENUMS = {
    channels: "channel",
    baseElements: "element",
    elements: "element",
    features: "feature",
  };

  const LONG_TEXT_KEYS = new Set(["description", "label", "text", "effectText", "note", "flavor"]);

  function isPlainObject(v) {
    return v && typeof v === "object" && !Array.isArray(v);
  }

  function deepClone(v) {
    try {
      return JSON.parse(JSON.stringify(v));
    } catch (e) {
      return v;
    }
  }

  function sortedKeys(obj) {
    const keys = Object.keys(obj);
    const known = [];
    const unknown = [];
    for (const k of keys) {
      if (ME.t.isKnownKey(k)) known.push(k);
      else unknown.push(k);
    }
    known.sort((a, b) => ME.t.keyOrder(a, b));
    unknown.sort((a, b) => a.localeCompare(b, "zh-CN"));
    return [...known, ...unknown];
  }

  function labelNode(key) {
    const known = ME.t.isKnownKey(key);
    const wrap = el("span", { class: "field-label-text" });
    wrap.append(el("span", { class: "zh-label", text: ME.t.keyLabel(key) }));
    wrap.append(el("code", { class: "raw-key", text: key, title: `原始字段名：${key}` }));
    if (!known) {
      wrap.append(el("span", { class: "unknown-badge", text: "未识别字段 · 保留原样", title: "编辑器没有该字段的中文词条，但仍可编辑并会原样保存" }));
    }
    return wrap;
  }

  function buffOptions() {
    return Object.keys(ME.t.buffs).map((value) => ({ value, label: ME.t.buffs[value] }));
  }

  function resolveEnumNameFor(key, value) {
    // scaling.mode 与文件包装器 mode 共用字段名，但取值体系不同
    if (key === "mode") {
      if (value !== undefined && value !== null && value !== "" && ME.t.isKnownEnumValue("scalingMode", value)) return "scalingMode";
      return "mode";
    }
    const mapped = ME.t.enumNameFor(key);
    if (mapped) return mapped;
    if (key === "type") {
      // type 在不同结构里含义不同：成本类型 / 目标类型 / 选择方式 / 运行状态 / 执行器类型等，按当前值推断
      const candidates = ["costType", "targetType", "targetSelection", "itemRuntimeStatus", "executorType"];
      if (value !== undefined && value !== null && value !== "") {
        for (const name of candidates) {
          if (ME.t.isKnownEnumValue(name, value)) return name;
        }
      }
      return "executorType";
    }
    return null;
  }

  function getSelectOptions(key, value) {
    if (key === "buffId" || key === "eventBuffId" || key === "sourceBuffId" || key === "buffIds") {
      return buffOptions();
    }
    const enumName = resolveEnumNameFor(key, value);
    if (enumName) return ME.t.enumOptions(enumName);
    return null;
  }

  function enumSelect(key, value, onChange) {
    const options = getSelectOptions(key, value);
    if (!options) return null;
    const select = el("select", { class: "field-input" });
    let found = false;
    for (const opt of options) {
      if (opt.value === value) found = true;
      const o = el("option", { value: opt.value, text: opt.label });
      if (opt.value === value) o.selected = true;
      select.append(o);
    }
    if (!found) {
      const raw = String(value);
      const o = el("option", { value: raw, text: `未识别：${raw}（保留原值）` });
      o.selected = true;
      select.append(o);
      select.classList.add("has-unknown");
    }
    select.addEventListener("change", () => {
      onChange(select.value);
      select.classList.toggle("has-unknown", !options.some((x) => x.value === select.value));
    });
    return select;
  }

  function primitiveControl(key, value, ctx, path, onSet) {
    if (typeof value === "boolean") {
      const label = el("label", { class: "switch-label" });
      const input = el("input", { type: "checkbox", checked: value });
      input.addEventListener("change", () => onSet(input.checked));
      label.append(input, el("span", { text: value ? "是" : "否" }));
      input.addEventListener("change", () => {
        label.querySelector("span").textContent = input.checked ? "是" : "否";
      });
      return label;
    }

    if (typeof value === "number") {
      const input = el("input", { class: "field-input num-input", type: "number", step: "any", value: String(value) });
      input.addEventListener("input", () => {
        const raw = input.value.trim();
        if (raw === "" || !Number.isFinite(Number(raw))) {
          input.classList.add("invalid");
          return;
        }
        input.classList.remove("invalid");
        onSet(Number(raw));
      });
      input.addEventListener("blur", () => {
        if (input.classList.contains("invalid")) {
          input.value = String(ctx.getCurrent());
          input.classList.remove("invalid");
        }
      });
      return input;
    }

    if (typeof value === "string") {
      const sel = enumSelect(key, value, onSet);
      if (sel) return sel;
      if (key === "color") {
        const wrap = el("div", { class: "color-field" });
        const color = el("input", { type: "color", value: /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#888888" });
        const text = el("input", { class: "field-input mono-input", type: "text", value });
        color.addEventListener("input", () => {
          text.value = color.value;
          onSet(color.value);
        });
        text.addEventListener("input", () => {
          const v = text.value.trim();
          if (/^#[0-9a-fA-F]{6}$/.test(v)) color.value = v;
          onSet(text.value);
        });
        wrap.append(color, text);
        return wrap;
      }
      const long = LONG_TEXT_KEYS.has(key) || value.length > 80 || value.includes("\n");
      if (long) {
        const ta = el("textarea", { class: "field-input textarea", rows: Math.min(8, Math.max(2, Math.ceil(value.length / 46) || 2)) });
        ta.value = value;
        ta.addEventListener("input", () => onSet(ta.value));
        return ta;
      }
      const input = el("input", { class: "field-input", type: "text", value });
      input.addEventListener("input", () => onSet(input.value));
      return input;
    }

    if (value === null) {
      const wrap = el("div", { class: "null-field" });
      wrap.append(el("span", { class: "null-text", text: "null（空值）" }));
      const btn = el("button", { class: "mini-btn", type: "button", text: "设为文本" });
      btn.addEventListener("click", () => onSet(""));
      wrap.append(btn);
      return wrap;
    }

    const pre = el("pre", { class: "raw-value", text: JSON.stringify(value) });
    return pre;
  }

  function makeEnumMulti(holder, key, enumName, ctx) {
    const arr = Array.isArray(holder[key]) ? holder[key] : [];
    const opts = ME.t.enumOptions(enumName);
    const wrap = el("div", { class: "chip-group" });
    const knownVals = new Set(opts.map((o) => o.value));
    const extras = arr.filter((v) => !knownVals.has(v));
    const all = [...opts, ...extras.map((v) => ({ value: v, label: `未识别：${v}（保留原值）`, unknown: true }))];
    for (const opt of all) {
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
        ctx.onChange();
      });
      label.append(input, el("span", { text: opt.label }));
      wrap.append(label);
    }
    return wrap;
  }

  const NEW_ARRAY_KEYS = new Set([
    "effectList", "executors", "offers", "layers", "tags", "features", "channels",
    "baseElements", "elements", "buffIds", "terms", "buffStackThresholds",
    "includeNodeIds", "excludeNodeIds", "shape",
  ]);
  const NEW_OBJECT_KEYS = new Set([
    "triggeredEffect", "periodicPulse", "active", "passiveEffect", "scriptureProgression",
    "requirements", "activationRequirements", "spell", "distribution", "cost",
    "officialVenues", "effects", "eventSource", "target", "amountExpression",
    "scaling", "saveCompatibility", "domains", "compatibility", "dependencies", "spiritPower",
  ]);

  function newFieldValue(key) {
    if (NEW_ARRAY_KEYS.has(key)) return key === "shape" ? [[1]] : [];
    if (NEW_OBJECT_KEYS.has(key)) return {};
    return "";
  }

  function defaultValueForKey(key) {
    if (key === "shape") return [1];
    if (key === "buffStackThresholds") return { buffId: "dew", comparator: "atLeast", count: 1 };
    if (key === "terms") return { source: "buffStacks", buffId: "dew", targetActor: "self", multiplier: 1 };
    if (key === "executors") return { trigger: "onActiveSpellCast", type: "applyBuff", buffId: "dew", amount: 1 };
    if (key === "buffIds" || key === "elements" || key === "baseElements" || key === "channels" || key === "features") return "dew";
    if (key === "tags") return "";
    return {};
  }

  function renderArrayEditorInto(wrap, getArr, setArr, key, ctx, path) {
    const arr = Array.isArray(getArr()) ? getArr() : [];
    const rerender = () => {
      wrap.innerHTML = "";
      renderArrayEditorInto(wrap, getArr, setArr, key, ctx, path);
    };

    if (arr.length === 0) {
      wrap.append(el("div", { class: "empty-hint", text: "空列表" }));
    }

    arr.forEach((item, index) => {
      if (Array.isArray(item)) {
        // 嵌套数组（例如占格形状 shape: [[1]]）继续递归编辑
        const card = el("div", { class: "array-item-card" });
        const head = el("div", { class: "array-item-head" });
        head.append(el("span", { class: "array-index", text: `#${index + 1}（嵌套列表）` }));
        const delBtn = el("button", { class: "mini-btn danger", type: "button", text: "删除" });
        delBtn.addEventListener("click", () => {
          if (!confirm(`确定删除「${ME.t.keyLabel(key)}」的第 ${index + 1} 项吗？`)) return;
          const cur = getArr();
          cur.splice(index, 1);
          setArr(cur);
          ctx.onChange();
          rerender();
        });
        head.append(delBtn);
        card.append(head);
        const body = el("div", { class: "array-item-body" });
        renderArrayEditorInto(
          body,
          () => item,
          (newArr) => {
            const cur = getArr();
            cur[index] = newArr;
            setArr(cur);
            ctx.onChange();
          },
          key,
          ctx,
          `${path}[${index}]`
        );
        card.append(body);
        wrap.append(card);
      } else if (isPlainObject(item)) {
        const card = el("div", { class: "array-item-card" });
        const head = el("div", { class: "array-item-head" });
        head.append(el("span", { class: "array-index", text: `#${index + 1}` }));
        const delBtn = el("button", { class: "mini-btn danger", type: "button", text: "删除" });
        delBtn.addEventListener("click", () => {
          if (!confirm(`确定删除「${ME.t.keyLabel(key)}」的第 ${index + 1} 项吗？`)) return;
          const cur = getArr();
          cur.splice(index, 1);
          setArr(cur);
          ctx.onChange();
          rerender();
        });
        head.append(delBtn);
        card.append(head);
        const body = el("div", { class: "array-item-body" });
        renderObjectFields(body, item, ctx, { path: `${path}[${index}]`, allowRemove: false });
        card.append(body);
        wrap.append(card);
      } else {
        const row = el("div", { class: "array-prim-row" });
        const ctl = primitiveControl(key, item, { getCurrent: () => getArr()[index] }, `${path}[${index}]`, (val) => {
          const cur = getArr();
          cur[index] = val;
          setArr(cur);
          ctx.onChange();
        });
        row.append(ctl);
        const delBtn = el("button", { class: "mini-btn danger", type: "button", text: "删除" });
        delBtn.addEventListener("click", () => {
          const cur = getArr();
          cur.splice(index, 1);
          setArr(cur);
          ctx.onChange();
          rerender();
        });
        row.append(delBtn);
        wrap.append(row);
      }
    });

    const addBtn = el("button", { class: "mini-btn", type: "button", text: "+ 添加一项" });
    addBtn.addEventListener("click", () => {
      const cur = Array.isArray(getArr()) ? getArr() : [];
      let next;
      if (cur.length > 0) {
        const last = cur[cur.length - 1];
        next = isPlainObject(last) || Array.isArray(last) ? deepClone(last) : last;
      } else {
        next = defaultValueForKey(key);
      }
      cur.push(next);
      setArr(cur);
      ctx.onChange();
      rerender();
    });
    wrap.append(addBtn);
  }

  function renderArray(container, holder, key, ctx, path) {
    const wrap = el("div", { class: "array-editor" });
    renderArrayEditorInto(
      wrap,
      () => (Array.isArray(holder[key]) ? holder[key] : []),
      (newArr) => {
        holder[key] = newArr;
      },
      key,
      ctx,
      path
    );
    return wrap;
  }

  function renderObjectFields(container, obj, ctx, options = {}) {
    const opts = {
      path: options.path || "",
      exclude: options.exclude || null,
      root: !!options.root,
    };
    if (!isPlainObject(obj)) {
      container.append(el("div", { class: "empty-hint", text: "不是对象，无法按字段展开。" }));
      return;
    }
    const keys = sortedKeys(obj).filter((k) => !(opts.exclude && opts.exclude.has(k)));
    if (keys.length === 0) {
      container.append(el("div", { class: "empty-hint", text: "没有可显示的字段" }));
    }

    for (const key of keys) {
      const value = obj[key];
      const row = el("div", { class: "field-row" + (isPlainObject(value) || Array.isArray(value) ? " field-row-block" : "") });
      const labelWrap = el("div", { class: "field-label" });
      labelWrap.append(labelNode(key));
      row.append(labelWrap);

      const controlWrap = el("div", { class: "field-control" });

      const setValue = (newVal) => {
        obj[key] = newVal;
        ctx.onChange();
      };

      if (Array.isArray(value)) {
        if (MULTI_ENUMS[key]) {
          controlWrap.append(makeEnumMulti(obj, key, MULTI_ENUMS[key], ctx));
          row.append(controlWrap);
          container.append(row);
          continue;
        }
        if (key === "tags") {
          const input = el("input", { class: "field-input", type: "text", value: value.join("，") });
          input.placeholder = "多个标签用逗号分隔";
          input.addEventListener("input", () => {
            const parts = input.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
            obj[key] = parts;
            ctx.onChange();
          });
          controlWrap.append(input);
          row.append(controlWrap);
          container.append(row);
          continue;
        }
        const details = el("details", { class: "field-details", open: true });
        const summary = el("summary", { class: "details-summary" });
        summary.append(el("span", { class: "summary-title", text: `${ME.t.keyLabel(key)}（${value.length} 项）` }));
        details.append(summary);
        const body = el("div", { class: "details-body" });
        const renderBody = () => {
          body.innerHTML = "";
          body.append(renderArray(body, obj, key, { ...ctx, rerender: () => renderBody() }, `${opts.path}.${key}`));
        };
        renderBody();
        details.append(body);
        controlWrap.append(details);
        row.append(controlWrap);
        container.append(row);
        continue;
      }

      if (isPlainObject(value)) {
        const details = el("details", { class: "field-details", open: true });
        const summary = el("summary", { class: "details-summary" });
        summary.append(el("span", { class: "summary-title", text: `${ME.t.keyLabel(key)}` }));
        summary.append(el("span", { class: "summary-count", text: `${Object.keys(value).length} 个字段` }));
        details.append(summary);
        const body = el("div", { class: "details-body" });
        const renderBody = () => {
          body.innerHTML = "";
          renderObjectFields(body, value, { ...ctx, rerender: () => renderBody() }, { path: `${opts.path}.${key}` });
          // 添加字段
          const addRow = el("div", { class: "add-field-row" });
          const keyInput = el("input", { class: "field-input mini", type: "text", placeholder: "添加字段名（如 amount）" });
          const addBtn = el("button", { class: "mini-btn", type: "button", text: "添加字段" });
          addBtn.addEventListener("click", () => {
            const nk = keyInput.value.trim();
            if (!nk) return;
            if (Object.prototype.hasOwnProperty.call(value, nk)) {
              alert("该字段已存在");
              return;
            }
            value[nk] = newFieldValue(nk);
            ctx.onChange();
            renderBody();
          });
          addRow.append(keyInput, addBtn);
          body.append(addRow);
        };
        renderBody();
        details.append(body);
        controlWrap.append(details);
        row.append(controlWrap);
        container.append(row);
        continue;
      }

      const ctl = primitiveControl(key, value, { getCurrent: () => obj[key] }, `${opts.path}.${key}`, setValue);
      controlWrap.append(ctl);
      row.append(controlWrap);
      container.append(row);
    }
  }

  function renderObject(container, obj, opts = {}) {
    const ctx = {
      onChange: opts.onChange || (() => {}),
      rerender: opts.rerender || null,
    };
    renderObjectFields(container, obj, ctx, opts);
  }

  ME.fields = {
    renderObject,
    renderObjectFields,
    enumSelect,
    labelNode,
    primitiveControl,
    sortedKeys,
    deepClone,
    newFieldValue,
  };
})();
