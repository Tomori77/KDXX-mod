/* 口袋修仙 · 道具编辑器 —— 词条模板目录
 * 每个模板 = 一组可填字段 + build(params) -> 生成官方正式字段的效果片段。
 * 所有模板均依据 Item-Editor/docs 与现有 Mod 已验证写法整理。
 */
(function () {
  const ED = (window.ED = window.ED || {});
  const n = (v, d = 0) => {
    if (v === "" || v === null || v === undefined) return d;
    const x = Number(v);
    return Number.isFinite(x) ? x : d;
  };
  const bName = (id) => ED.buffLabel(id);
  const pct = (v) => {
    const x = Math.round(n(v) * 1000) / 10;
    return `${x}%`;
  };
  const tagIf = (cond, s) => (cond ? s : "");

  const buffField = (key, label, def, hint = "") => ({
    key,
    label,
    type: "buff",
    default: def,
    hint,
  });

  /* ---------------- 主动招式执行器模板 ---------------- */
  const activeTemplates = [
    {
      id: "active-damage",
      name: "主动 · 固定伤害",
      tag: "实测",
      summary: "长按释放，对敌方造成固定数值伤害。",
      fields: [
        { key: "amount", label: "伤害数值", type: "number", default: 20, min: 0, step: 1 },
        { key: "repeatCount", label: "重复次数", type: "number", default: 1, min: 1, step: 1, hint: "填 1 表示不重复" },
      ],
      build(p) {
        const amount = n(p.amount, 20);
        const rc = Math.max(1, n(p.repeatCount, 1));
        const ex = {
          trigger: "onActiveSpellCast",
          type: "damageHealth",
          amount,
          targetActor: "enemy",
          support: "battleOnly",
        };
        if (rc > 1) ex.repeatCount = rc;
        return {
          executor: ex,
          desc: { text: `对敌方造成 ${amount} 点伤害${rc > 1 ? `，重复 ${rc} 次` : ""}`, scope: "battleOnly" },
        };
      },
    },
    {
      id: "active-damage-per-stack",
      name: "主动 · 按目标层数额外伤害",
      tag: "实测",
      summary: "基础伤害之外，目标每有 1 层指定 Buff 再追加伤害（可设层数上限）。",
      fields: [
        { key: "baseAmount", label: "基础伤害", type: "number", default: 20, min: 0, step: 1 },
        buffField("buffId", "目标 Buff", "frost"),
        { key: "valuePerStack", label: "每层层数额外伤害", type: "number", default: 20, min: 0, step: 1 },
        { key: "maxStacks", label: "最多计入层数", type: "number", default: 1, min: 0, step: 1, hint: "填 0 表示不设上限" },
      ],
      build(p) {
        const base = n(p.baseAmount, 20);
        const v = n(p.valuePerStack, 20);
        const max = n(p.maxStacks, 0);
        const ex = {
          trigger: "onActiveSpellCast",
          type: "damageHealth",
          amount: base,
          targetActor: "enemy",
          support: "battleOnly",
          amountPerTargetBuffStack: {
            buffId: p.buffId || "frost",
            valuePerStack: v,
          },
        };
        if (max > 0) ex.amountPerTargetBuffStack.maxStacks = max;
        return {
          executor: ex,
          desc: {
            text: `对敌方造成 ${base} 点伤害，目标每有 1 层${bName(p.buffId)}额外造成 ${v} 点伤害${max > 0 ? `（至多按 ${max} 层计算）` : ""}`,
            scope: "battleOnly",
          },
        };
      },
    },
    {
      id: "active-remove-self-buff",
      name: "主动 · 清除自身 Buff",
      tag: "实测",
      summary: "清除自身指定 Buff 的层数；填 18000 即可视为清空。",
      fields: [
        buffField("buffId", "要清除的 Buff", "dew"),
        { key: "amount", label: "清除层数", type: "number", default: 18000, min: 1, step: 1, hint: "18000 ≈ 全部清空" },
      ],
      build(p) {
        const amount = Math.max(1, n(p.amount, 18000));
        return {
          executor: {
            trigger: "onActiveSpellCast",
            type: "removeBuffStacks",
            targetActor: "self",
            buffId: p.buffId || "dew",
            amount,
            support: "common",
          },
          desc: {
            text: amount >= 10000 ? `清除自身的全部${bName(p.buffId)}` : `清除自身 ${amount} 层${bName(p.buffId)}`,
            scope: null,
          },
        };
      },
    },
    {
      id: "active-buff-gain",
      name: "主动 · 获得 / 给予 Buff",
      tag: "实测",
      summary: "主动为自身叠加 Buff，或给敌方施加减益 Buff。",
      fields: [
        buffField("buffId", "Buff", "dew"),
        { key: "amount", label: "层数", type: "number", default: 10, min: 1, step: 1 },
        {
          key: "targetActor",
          label: "对象",
          type: "select",
          default: "self",
          options: [
            { value: "self", label: "自身" },
            { value: "enemy", label: "敌方" },
          ],
        },
      ],
      build(p) {
        const enemy = p.targetActor === "enemy";
        return {
          executor: {
            trigger: "onActiveSpellCast",
            type: "buffGain",
            buffId: p.buffId || "dew",
            amount: n(p.amount, 10),
            targetActor: enemy ? "enemy" : "self",
            support: enemy ? "battleOnly" : "common",
          },
          desc: {
            text: `${enemy ? "给予敌方" : "获得"} ${n(p.amount, 10)} 层${bName(p.buffId)}`,
            scope: enemy ? "battleOnly" : null,
          },
        };
      },
    },
    {
      id: "active-buff-by-enemy-stack",
      name: "主动 · 按敌方层数获得 Buff",
      tag: "实测",
      summary: "按敌方指定 Buff 的层数折算，为自身获得另一 Buff（不消耗敌方层数）。",
      fields: [
        buffField("buffId", "自身获得的 Buff", "com.tomori77.shenyipin.core:hunyuan"),
        buffField("enemyBuffId", "读取的敌方 Buff", "com.tomori77.shenyipin.core:lunyin"),
        { key: "multiplier", label: "敌方每层折算", type: "number", default: 0.5, min: 0, step: 0.01 },
      ],
      build(p) {
        const m = n(p.multiplier, 0.5);
        return {
          executor: {
            trigger: "onActiveSpellCast",
            type: "buffGain",
            buffId: p.buffId || "com.tomori77.shenyipin.core:hunyuan",
            amount: 0,
            targetActor: "self",
            amountExpression: {
              constant: 0,
              rounding: "floor",
              terms: [
                {
                  source: "buffStacks",
                  buffId: p.enemyBuffId || "com.tomori77.shenyipin.core:lunyin",
                  targetActor: "enemy",
                  multiplier: m,
                },
              ],
            },
            support: "common",
          },
          desc: {
            text: `获得${bName(p.buffId)}，层数为敌方${bName(p.enemyBuffId)}层数 × ${m}`,
            scope: "battleOnly",
          },
        };
      },
    },
    {
      id: "active-item-status",
      name: "主动 · 改变道具状态",
      tag: "实测",
      summary: "使敌方或自身道具冻结 / 加速 / 减速 / 禁用一段时间（全袋填 9007199254740991）。",
      fields: [
        {
          key: "status",
          label: "状态",
          type: "select",
          default: "freeze",
          options: ED.statuses,
        },
        {
          key: "targetActor",
          label: "对象",
          type: "select",
          default: "enemy",
          options: [
            { value: "enemy", label: "敌方" },
            { value: "self", label: "自身" },
          ],
        },
        {
          key: "amountMode",
          label: "影响件数",
          type: "select",
          default: "all",
          options: [
            { value: "all", label: "全部道具（全袋）" },
            { value: "one", label: "1 件" },
          ],
        },
        { key: "durationSec", label: "持续（秒）", type: "number", default: 5, min: 0.1, step: 0.1 },
      ],
      build(p) {
        const enemy = p.targetActor !== "self";
        const all = p.amountMode !== "one";
        const amount = all ? 9007199254740991 : 1;
        const dur = n(p.durationSec, 5);
        return {
          executor: {
            trigger: "onActiveSpellCast",
            type: "itemRuntimeStatus",
            itemRuntimeStatus: p.status || "freeze",
            amount,
            targetActor: enemy ? "enemy" : "self",
            targetSelection: "all",
            durationSec: dur,
            support: enemy ? "battleOnly" : "common",
          },
          desc: {
            text: `使${enemy ? "敌方" : "自身"}${all ? "全部" : " 1 件"}道具${ED.statusLabel(p.status)} ${dur} 秒`,
            scope: enemy ? "battleOnly" : null,
          },
        };
      },
    },
    {
      id: "active-mirror",
      name: "主动 · 镜像敌方获得的 Buff",
      tag: "实测",
      summary: "持续时间内复制敌方获得的增益效果（同官方 800201 万象明衡写法）。",
      fields: [
        { key: "amount", label: "层数 / 份数", type: "number", default: 1, min: 1, step: 1 },
        { key: "durationSec", label: "持续（秒）", type: "number", default: 10, min: 1, step: 1 },
        { key: "fixedBuffStar", label: "固定星级", type: "number", default: 1, min: 0, step: 1 },
      ],
      build(p) {
        return {
          executor: {
            trigger: "onActiveSpellCast",
            type: "temporaryEnemyBuffGainMirror",
            amount: n(p.amount, 1),
            durationSec: n(p.durationSec, 10),
            fixedBuffStar: n(p.fixedBuffStar, 1),
            support: "battleOnly",
          },
          desc: {
            text: `镜像敌方获得的增益效果（按 ${n(p.fixedBuffStar, 1)} 星），持续 ${n(p.durationSec, 10)} 秒`,
            scope: "battleOnly",
          },
        };
      },
    },
    {
      id: "active-invulnerability",
      name: "主动 · 短暂无敌",
      tag: "规范",
      summary: "获得短暂无敌，持续指定时间。",
      fields: [
        { key: "amount", label: "层数 / 次数", type: "number", default: 1, min: 1, step: 1 },
        { key: "durationSec", label: "持续（秒）", type: "number", default: 5, min: 1, step: 1 },
      ],
      build(p) {
        return {
          executor: {
            trigger: "onActiveSpellCast",
            type: "temporaryInvulnerability",
            amount: n(p.amount, 1),
            durationSec: n(p.durationSec, 5),
            support: "common",
          },
          desc: { text: `获得无敌，持续 ${n(p.durationSec, 5)} 秒`, scope: null },
        };
      },
    },
    {
      id: "active-cooldown-reduce",
      name: "主动 · 缩短主动冷却",
      tag: "规范",
      summary: "按比例或毫秒数缩短主动招式冷却。",
      fields: [
        {
          key: "mode",
          label: "方式",
          type: "select",
          default: "deltaRatio",
          options: [
            { value: "deltaRatio", label: "按比例（0–1）" },
            { value: "deltaMs", label: "按毫秒" },
          ],
        },
        {
          key: "value",
          label: "数值",
          type: "number",
          default: 0.5,
          min: 0,
          step: 0.01,
          showIf: (p) => p.mode !== "deltaMs",
        },
        {
          key: "valueMs",
          label: "毫秒数",
          type: "number",
          default: 1000,
          min: 0,
          step: 100,
          showIf: (p) => p.mode === "deltaMs",
        },
      ],
      build(p) {
        const byMs = p.mode === "deltaMs";
        const ex = {
          trigger: "onActiveSpellCast",
          type: "reduceActiveSpellCooldown",
          support: "common",
        };
        if (byMs) ex.deltaMs = n(p.valueMs, 1000);
        else ex.deltaRatio = n(p.value, 0.5);
        return {
          executor: ex,
          desc: {
            text: byMs ? `使主动招式冷却缩短 ${n(p.valueMs, 1000)} 毫秒` : `使主动招式冷却缩短 ${pct(p.value)}`,
            scope: null,
          },
        };
      },
    },
    {
      id: "active-cultivation-multiplier",
      name: "主动 · 修炼获取倍率提升",
      tag: "需实测",
      summary: "短时间提升修炼获取倍率。",
      fields: [
        { key: "amount", label: "倍率数值", type: "number", default: 2, min: 0, step: 0.1 },
        { key: "durationSec", label: "持续（秒）", type: "number", default: 10, min: 1, step: 1 },
      ],
      build(p) {
        return {
          executor: {
            trigger: "onActiveSpellCast",
            type: "temporaryAllCultivationGainMultiplier",
            amount: n(p.amount, 2),
            durationSec: n(p.durationSec, 10),
            support: "cultivationOnly",
          },
          desc: {
            text: `修炼获取倍率提升为 ${n(p.amount, 2)} 倍，持续 ${n(p.durationSec, 10)} 秒`,
            scope: "cultivationOnly",
          },
        };
      },
    },
    {
      id: "active-reset-rotation",
      name: "主动 · 重置所有轮转进度",
      tag: "规范",
      summary: "重置所有道具的轮转进度。",
      fields: [{ key: "amount", label: "次数 / 数值", type: "number", default: 1, min: 0, step: 1, hint: "schema 必填，通常保持 1" }],
      build(p) {
        return {
          executor: {
            trigger: "onActiveSpellCast",
            type: "resetAllItemRotationProgress",
            amount: n(p.amount, 1),
            support: "common",
          },
          desc: { text: "重置所有道具的轮转进度", scope: null },
        };
      },
    },
  ];

  /* ---------------- 周期 / 轮转词条模板（每条生成一个周期根） ---------------- */
  const periodicTemplates = [
    {
      id: "periodic-apply-buff",
      name: "周期 · 施加 Buff",
      tag: "实测",
      summary: "轮转时定时为自身叠加 Buff，或给敌方施加减益。",
      fields: [
        buffField("buffId", "Buff", "dew"),
        { key: "count", label: "层数", type: "number", default: 30, min: 1, step: 1 },
        {
          key: "targetActor",
          label: "对象",
          type: "select",
          default: "self",
          options: [
            { value: "self", label: "自身" },
            { value: "enemy", label: "敌方" },
          ],
        },
      ],
      build(p) {
        const enemy = p.targetActor === "enemy";
        const ex = {
          trigger: "onPeriodicPulse",
          type: "applyBuff",
          buffId: p.buffId || "dew",
          count: n(p.count, 30),
        };
        if (enemy) {
          ex.targetActor = "enemy";
          ex.polarity = "detrimental";
          ex.support = "battleOnly";
        } else {
          ex.support = "common";
        }
        return {
          executors: [ex],
          desc: {
            text: `${enemy ? "给予敌方" : "获得"} ${n(p.count, 30)} 层${bName(p.buffId)}`,
            scope: enemy ? "battleOnly" : null,
          },
        };
      },
    },
    {
      id: "periodic-damage",
      name: "周期 · 对敌伤害",
      tag: "实测",
      summary: "轮转时定时对敌方造成伤害。",
      fields: [{ key: "amount", label: "伤害数值", type: "number", default: 10, min: 0, step: 1 }],
      build(p) {
        const amt = n(p.amount, 10);
        return {
          executors: [
            {
              trigger: "onPeriodicPulse",
              type: "battleDamageHealth",
              amount: amt,
              targetActor: "enemy",
              support: "battleOnly",
            },
          ],
          desc: { text: `对敌方造成 ${amt} 点伤害`, scope: "battleOnly" },
        };
      },
    },
    {
      id: "periodic-damage-per-stack",
      name: "周期 · 按目标层数伤害",
      tag: "实测",
      summary: "轮转时按目标指定 Buff 层数结算伤害，可再乘以自身某 Buff 层数。",
      fields: [
        { key: "baseAmount", label: "基础伤害", type: "number", default: 0, min: 0, step: 1 },
        buffField("buffId", "目标的 Buff", "frost"),
        { key: "valuePerStack", label: "每层层数额外伤害", type: "number", default: 10, min: 0, step: 1 },
        { key: "maxStacks", label: "最多计入层数", type: "number", default: 0, min: 0, step: 1, hint: "填 0 表示不设上限" },
        { key: "multiplySourceBuff", label: "再乘以自身 Buff（可留空）", type: "buff", default: "", hint: "留空表示不乘算" },
      ],
      build(p) {
        const base = n(p.baseAmount, 0);
        const v = n(p.valuePerStack, 10);
        const max = n(p.maxStacks, 0);
        const ex = {
          trigger: "onPeriodicPulse",
          executionStage: "rootSettlement",
          type: "battleDamageHealth",
          amount: base,
          targetActor: "enemy",
          support: "battleOnly",
          amountPerTargetBuffStack: { buffId: p.buffId || "frost", valuePerStack: v },
        };
        if (max > 0) ex.amountPerTargetBuffStack.maxStacks = max;
        if (p.multiplySourceBuff) ex.multiplyBySourceBuffStacks = p.multiplySourceBuff;
        return {
          executors: [ex],
          desc: {
            text: `对敌方造成 ${base} 点伤害，目标每有 1 层${bName(p.buffId)}额外造成 ${v} 点伤害${max > 0 ? `（至多 ${max} 层）` : ""}${p.multiplySourceBuff ? `，并乘以自身${bName(p.multiplySourceBuff)}层数` : ""}`,
            scope: "battleOnly",
          },
        };
      },
    },
    {
      id: "periodic-consume-convert",
      name: "周期 · 消耗层数转化 Buff",
      tag: "实测",
      summary: "轮转时按比例消耗一方 Buff 层数，转化为另一方的 Buff（向下取整）。",
      fields: [
        {
          key: "consumeFrom",
          label: "消耗对象",
          type: "select",
          default: "enemy",
          options: [
            { value: "enemy", label: "敌方" },
            { value: "self", label: "自身" },
          ],
        },
        buffField("sourceBuffId", "被消耗的 Buff", "frost"),
        { key: "consumeRatio", label: "消耗比例（0–1）", type: "number", default: 0.5, min: 0, max: 1, step: 0.05 },
        buffField("targetBuffId", "获得的 Buff", "com.tomori77.shenyipin.core:hunyuan"),
        { key: "countPerStack", label: "每消耗 1 层获得", type: "number", default: 1, min: 0, step: 0.1 },
      ],
      build(p) {
        const enemy = p.consumeFrom !== "self";
        const ratio = n(p.consumeRatio, 0.5);
        const cps = n(p.countPerStack, 1);
        return {
          executors: [
            {
              trigger: "onPeriodicPulse",
              type: "consumeBuffStacks",
              sourceBuffId: p.sourceBuffId || "frost",
              ...(enemy ? { consumeTargetActor: "enemy" } : {}),
              consumeRatio: ratio,
              consumeRounding: "floor",
              selfBuffGainPerStack: {
                buffId: p.targetBuffId || "com.tomori77.shenyipin.core:hunyuan",
                countPerStack: cps,
                scaling: "fixed",
                applyConversionMultiplier: true,
              },
              support: enemy ? "battleOnly" : "common",
            },
          ],
          desc: {
            text: `消耗${enemy ? "敌方" : "自身"} ${pct(ratio)} 的${bName(p.sourceBuffId)}（向下取整），每消耗 1 层获得 ${cps} 层${bName(p.targetBuffId)}`,
            scope: enemy ? "battleOnly" : null,
          },
        };
      },
    },
    {
      id: "periodic-stat-regen",
      name: "周期 · 按自身层数回复属性",
      tag: "实测",
      summary: "轮转时按自身指定 Buff 层数回复气血 / 体力 / 法力（不消耗层数）。",
      fields: [
        buffField("buffId", "读取的自身 Buff", "dew"),
        {
          key: "stat",
          label: "回复属性",
          type: "select",
          default: "health",
          options: [
            { value: "health", label: "气血" },
            { value: "stamina", label: "体力" },
            { value: "mana", label: "法力" },
          ],
        },
        { key: "multiplier", label: "每层回复量", type: "number", default: 4, min: 0, step: 1 },
      ],
      build(p) {
        const m = n(p.multiplier, 4);
        return {
          executors: [
            {
              trigger: "onPeriodicPulse",
              type: "modifyPlayerPrimaryStat",
              stat: p.stat || "health",
              delta: 0,
              support: "common",
              amountExpression: {
                constant: 0,
                rounding: "floor",
                terms: [{ source: "buffStacks", buffId: p.buffId || "dew", multiplier: m }],
              },
            },
          ],
          desc: {
            text: `每层${bName(p.buffId)}回复 ${m} 点${ED.statLabel(p.stat)}（不消耗${bName(p.buffId)}）`,
            scope: null,
          },
        };
      },
    },
  ];

  /* ---------------- 触发词条模板 ---------------- */
  const triggeredTemplates = [
    {
      id: "trig-buff-gain-cultivation",
      name: "触发 · 获得 Buff 时按层得修为",
      tag: "实测",
      summary: "单次获得指定 Buff 达到门槛时，按本次获得层数获取修为。",
      fields: [
        buffField("eventBuffId", "监听的 Buff", "dew"),
        { key: "minEventBuffGain", label: "单次最少获得层数", type: "number", default: 20, min: 1, step: 1 },
        { key: "perStack", label: "每层获得修为", type: "number", default: 6, min: 0, step: 1 },
      ],
      build(p) {
        const min = Math.max(1, n(p.minEventBuffGain, 20));
        const ps = n(p.perStack, 6);
        return {
          kind: "triggered",
          body: {
            triggeredEffect: {
              trigger: "onBuffGain",
              eventBuffId: p.eventBuffId || "dew",
              minEventBuffGain: min,
              type: "gainCultivation",
              amount: 0,
              amountPerEventBuffStack: ps,
            },
          },
          label: `单次获得至少 ${min} 层${bName(p.eventBuffId)}时，每层获得 ${ps} 点修为。`,
        };
      },
    },
    {
      id: "trig-buff-gain-apply-buff",
      name: "触发 · 获得 Buff 时按层叠加另一 Buff",
      tag: "实测",
      summary: "单次获得指定 Buff 达到门槛时，按本次获得层数折算为另一 Buff。",
      fields: [
        buffField("eventBuffId", "监听的 Buff", "condensedMetal"),
        { key: "minEventBuffGain", label: "单次最少获得层数", type: "number", default: 20, min: 1, step: 1 },
        buffField("buffId", "获得的 Buff", "com.tomori77.shenyipin.core:hunyuan"),
        { key: "perStack", label: "每层折算新 Buff 层数", type: "number", default: 0.05, min: 0, step: 0.01 },
        {
          key: "targetActor",
          label: "对象",
          type: "select",
          default: "self",
          options: [
            { value: "self", label: "自身" },
            { value: "enemy", label: "敌方" },
          ],
        },
      ],
      build(p) {
        const enemy = p.targetActor === "enemy";
        const min = Math.max(1, n(p.minEventBuffGain, 20));
        const ps = n(p.perStack, 0.05);
        const te = {
          trigger: "onBuffGain",
          eventBuffId: p.eventBuffId || "condensedMetal",
          minEventBuffGain: min,
          type: "applyBuff",
          buffId: p.buffId || "com.tomori77.shenyipin.core:hunyuan",
          countPerEventBuffStack: ps,
          support: enemy ? "battleOnly" : "common",
        };
        if (enemy) te.targetActor = "enemy";
        return {
          kind: "triggered",
          body: { triggeredEffect: te },
          label: `单次获得至少 ${min} 层${bName(p.eventBuffId)}时，每层${enemy ? "给予敌方" : "获得"} ${ps} 层${bName(p.buffId)}。`,
        };
      },
    },
    {
      id: "trig-buff-gain-damage-by-stack",
      name: "触发 · 获得 Buff 时按层数造成伤害",
      tag: "实测",
      summary: "单次获得指定 Buff 达到门槛时，读取自身 / 敌方另一 Buff 层数对敌方造成伤害。",
      fields: [
        buffField("eventBuffId", "监听的 Buff", "dew"),
        { key: "minEventBuffGain", label: "单次最少获得层数", type: "number", default: 20, min: 1, step: 1 },
        buffField("readBuffId", "读取层数的 Buff", "dew"),
        {
          key: "readTarget",
          label: "读取对象",
          type: "select",
          default: "self",
          options: [
            { value: "self", label: "自身" },
            { value: "enemy", label: "敌方" },
          ],
        },
        { key: "multiplier", label: "每层造成伤害", type: "number", default: 2, min: 0, step: 1 },
        { key: "scalingBag", label: "再乘以背包道具数量", type: "checkbox", default: false },
        { key: "adjacentSource", label: "仅监听相邻道具的获取", type: "checkbox", default: false },
      ],
      build(p) {
        const enemyRead = p.readTarget === "enemy";
        const min = Math.max(1, n(p.minEventBuffGain, 20));
        const m = n(p.multiplier, 2);
        const ex = {
          trigger: "onBuffGain",
          eventBuffId: p.eventBuffId || "dew",
          minEventBuffGain: min,
          type: "battleDamageHealth",
          amount: 0,
          targetActor: "enemy",
          support: "battleOnly",
          amountExpression: {
            constant: 0,
            rounding: "floor",
            terms: [
              {
                source: "buffStacks",
                buffId: p.readBuffId || "dew",
                ...(enemyRead ? { targetActor: "enemy" } : {}),
                multiplier: m,
              },
            ],
          },
        };
        if (p.scalingBag) ex.scaling = { mode: "count", source: "bagItems" };
        if (p.adjacentSource) ex.eventSource = { target: { type: "adjacent" } };
        return {
          kind: "eventEffect",
          body: { executors: [ex] },
          label: `单次获得至少 ${min} 层${bName(p.eventBuffId)}时，按${enemyRead ? "敌方" : "自身"}${bName(p.readBuffId)}层数 × ${m} <battle>对敌方造成伤害</battle>${p.scalingBag ? "（再乘以背包道具数量）" : ""}。`,
        };
      },
    },
    {
      id: "trig-buff-consumed-cultivation",
      name: "触发 · 消耗 Buff 时按层得修为",
      tag: "实测",
      summary: "每消耗 1 层指定 Buff 获取修为；修炼期需要有真实的消耗端。",
      notes: ["修炼期必须存在真实消耗该 Buff 的效果，否则本监听不会触发。"],
      fields: [
        buffField("eventBuffId", "被消耗的 Buff", "dew"),
        { key: "perStack", label: "每消耗 1 层获得修为", type: "number", default: 6, min: 0, step: 1 },
      ],
      build(p) {
        const ps = n(p.perStack, 6);
        return {
          kind: "triggered",
          body: {
            triggeredEffect: {
              trigger: "onBuffConsumed",
              eventBuffId: p.eventBuffId || "dew",
              type: "gainCultivation",
              amount: 0,
              amountPerEventBuffStack: ps,
            },
          },
          label: `每消耗 1 层${bName(p.eventBuffId)}时，获得 ${ps} 点修为。`,
        };
      },
    },
    {
      id: "trig-breakthrough-cap",
      name: "触发 · 功法突破时永久提升 Buff 上限",
      tag: "实测",
      summary: "功法每突破一层，指定 Buff 的层数上限永久增加（只加上限，不产修为）。",
      fields: [
        buffField("buffId", "Buff", "dew"),
        { key: "delta", label: "上限增加量", type: "number", default: 5, min: 1, step: 1 },
      ],
      build(p) {
        const d = n(p.delta, 5);
        return {
          kind: "triggered",
          body: {
            triggeredEffect: {
              trigger: "onScriptureLayerBreakthrough",
              type: "increaseBuffStackCap",
              buffId: p.buffId || "dew",
              delta: d,
              eventSource: { target: { type: "self" } },
              support: "cultivationOnly",
            },
          },
          label: `突破功法层数时，${bName(p.buffId)}层数上限永久 +${d}。`,
        };
      },
    },
    {
      id: "trig-incoming-heal",
      name: "触发 · 受伤后按比例回血",
      tag: "需实测",
      summary: "受到伤害后，按本次伤害的一定比例回复气血（近似减伤，挡不住致死）。",
      notes: ["属于受伤后回血近似减伤：无法阻挡致死伤害，也会受禁疗影响。"],
      fields: [
        { key: "ratio", label: "回复比例（0–1）", type: "number", default: 0.5, min: 0, max: 1, step: 0.05 },
      ],
      build(p) {
        const r = n(p.ratio, 0.5);
        return {
          kind: "triggered",
          body: {
            triggeredEffect: {
              trigger: "onIncomingHealthDamage",
              type: "modifyPlayerPrimaryStat",
              stat: "health",
              delta: 0,
              support: "battleOnly",
              amountExpression: {
                constant: 0,
                rounding: "floor",
                terms: [{ source: "eventAmount", multiplier: r }],
              },
            },
          },
          label: `<battle>受到伤害后，回复本次伤害的 ${pct(r)} 气血</battle>。`,
        };
      },
    },
  ];

  /* ---------------- 被动词条模板 ---------------- */
  const passiveTemplates = [
    {
      id: "passive-buff-cap",
      name: "被动 · Buff 层数上限提升",
      tag: "实测",
      summary: "常驻提升指定 Buff 的层数上限。",
      fields: [
        buffField("buffId", "Buff", "dew"),
        { key: "value", label: "上限增加量", type: "number", default: 20, min: 1, step: 1 },
      ],
      build(p) {
        const v = n(p.value, 20);
        return {
          kind: "passive",
          body: {
            passiveEffect: {
              type: "buffStackCapBonus",
              buffId: p.buffId || "dew",
              value: v,
            },
          },
          label: `${bName(p.buffId)}层数上限 +${v}。`,
        };
      },
    },
    {
      id: "passive-buff-cap-growth",
      name: "被动 · 成长型 Buff 上限（单局成长）",
      tag: "实测",
      summary: "当自身 / 周围道具获取指定 Buff 时，永久或单局提升另一 Buff 的层数上限（有封顶）。",
      fields: [
        buffField("targetBuffId", "提升上限的 Buff", "dew"),
        buffField("watchBuffId", "监听的 Buff", "com.tomori77.shenyipin.core:hunyuan"),
        { key: "initialValue", label: "初始加成", type: "number", default: 0, min: 0, step: 1 },
        { key: "delta", label: "每次成长增加", type: "number", default: 10, min: 1, step: 1 },
        { key: "maxValue", label: "成长上限", type: "number", default: 60, min: 0, step: 1 },
        {
          key: "lifecycle",
          label: "生效周期",
          type: "select",
          default: "singleGame",
          options: [
            { value: "singleGame", label: "单局" },
            { value: "permanent", label: "永久" },
          ],
        },
        { key: "adjacentOnly", label: "仅监听相邻道具获取", type: "checkbox", default: true },
      ],
      build(p) {
        const delta = n(p.delta, 10);
        const maxV = n(p.maxValue, 60);
        const init = n(p.initialValue, 0);
        const adj = !!p.adjacentOnly;
        const src = adj ? "周围道具" : "自身";
        const text = `${src}获取${bName(p.watchBuffId)}时，${bName(p.targetBuffId)}层数上限 +${delta}（至多 ${maxV}）。`;
        const growth = {
          lifecycle: p.lifecycle === "permanent" ? "permanent" : "singleGame",
          support: "common",
          trigger: "onBuffGain",
          eventBuffId: p.watchBuffId || "com.tomori77.shenyipin.core:hunyuan",
          ...(adj ? { eventSource: { target: { type: "adjacent" } } } : {}),
          bindings: [
            {
              path: "passiveEffect.value",
              delta,
              maxValue: maxV,
              label: `${bName(p.targetBuffId)}层数上限`,
              textOccurrence: 0,
            },
          ],
        };
        return {
          kind: "passive",
          body: {
            passiveEffect: {
              type: "buffStackCapBonus",
              buffId: p.targetBuffId || "dew",
              value: init,
              label: text,
            },
            growth,
          },
          label: text,
        };
      },
    },
  ];

  /* ---------------- 功法词条模板（自动复制到每一层） ---------------- */
  const scriptureTemplates = [
    {
      id: "sc-buff-gain-cultivation",
      name: "功法 · 获得 Buff 时按层得修为",
      tag: "实测",
      summary: "单次获得指定 Buff 达到门槛时，按本次获得层数获取修为。",
      fields: [
        buffField("eventBuffId", "监听的 Buff", "dew"),
        { key: "minEventBuffGain", label: "单次最少获得层数", type: "number", default: 20, min: 1, step: 1 },
        { key: "perStack", label: "每层获得修为", type: "number", default: 6, min: 0, step: 1 },
      ],
      build: triggeredTemplates.find((t) => t.id === "trig-buff-gain-cultivation").build,
    },
    {
      id: "sc-buff-gain-apply-buff",
      name: "功法 · 获得 Buff 时按层叠加另一 Buff",
      tag: "实测",
      summary: "单次获得指定 Buff 达到门槛时，按本次获得层数折算为另一 Buff。",
      fields: [
        buffField("eventBuffId", "监听的 Buff", "condensedMetal"),
        { key: "minEventBuffGain", label: "单次最少获得层数", type: "number", default: 20, min: 1, step: 1 },
        buffField("buffId", "获得的 Buff", "com.tomori77.shenyipin.core:hunyuan"),
        { key: "perStack", label: "每层折算新 Buff 层数", type: "number", default: 0.05, min: 0, step: 0.01 },
        {
          key: "targetActor",
          label: "对象",
          type: "select",
          default: "self",
          options: [
            { value: "self", label: "自身" },
            { value: "enemy", label: "敌方" },
          ],
        },
      ],
      build: triggeredTemplates.find((t) => t.id === "trig-buff-gain-apply-buff").build,
    },
    {
      id: "sc-breakthrough-cap",
      name: "功法 · 突破时永久提升 Buff 上限",
      tag: "实测",
      summary: "每突破一层，指定 Buff 的层数上限永久增加。",
      fields: [
        buffField("buffId", "Buff", "dew"),
        { key: "delta", label: "上限增加量", type: "number", default: 5, min: 1, step: 1 },
      ],
      build: triggeredTemplates.find((t) => t.id === "trig-breakthrough-cap").build,
    },
    {
      id: "sc-buff-gain-damage",
      name: "功法 · 获得 Buff 时按层造成伤害",
      tag: "实测",
      summary: "单次获得指定 Buff 达到门槛时，读取 Buff 层数对敌方造成伤害。",
      fields: [
        buffField("eventBuffId", "监听的 Buff", "dew"),
        { key: "minEventBuffGain", label: "单次最少获得层数", type: "number", default: 20, min: 1, step: 1 },
        buffField("readBuffId", "读取层数的 Buff", "dew"),
        {
          key: "readTarget",
          label: "读取对象",
          type: "select",
          default: "self",
          options: [
            { value: "self", label: "自身" },
            { value: "enemy", label: "敌方" },
          ],
        },
        { key: "multiplier", label: "每层造成伤害", type: "number", default: 2, min: 0, step: 1 },
        { key: "scalingBag", label: "再乘以背包道具数量", type: "checkbox", default: false },
        { key: "adjacentSource", label: "仅监听相邻道具的获取", type: "checkbox", default: false },
      ],
      build: triggeredTemplates.find((t) => t.id === "trig-buff-gain-damage-by-stack").build,
    },
    {
      id: "sc-passive-cap",
      name: "功法 · 被动提升 Buff 上限",
      tag: "实测",
      summary: "常驻提升指定 Buff 的层数上限。",
      fields: [
        buffField("buffId", "Buff", "dew"),
        { key: "value", label: "上限增加量", type: "number", default: 20, min: 1, step: 1 },
      ],
      build: passiveTemplates.find((t) => t.id === "passive-buff-cap").build,
    },
    {
      id: "sc-passive-cap-growth",
      name: "功法 · 成长型 Buff 上限（单局成长）",
      tag: "实测",
      summary: "当自身 / 周围道具获取指定 Buff 时，提升另一 Buff 的层数上限（有封顶）。",
      fields: [
        buffField("targetBuffId", "提升上限的 Buff", "dew"),
        buffField("watchBuffId", "监听的 Buff", "com.tomori77.shenyipin.core:hunyuan"),
        { key: "initialValue", label: "初始加成", type: "number", default: 0, min: 0, step: 1 },
        { key: "delta", label: "每次成长增加", type: "number", default: 10, min: 1, step: 1 },
        { key: "maxValue", label: "成长上限", type: "number", default: 60, min: 0, step: 1 },
        {
          key: "lifecycle",
          label: "生效周期",
          type: "select",
          default: "singleGame",
          options: [
            { value: "singleGame", label: "单局" },
            { value: "permanent", label: "永久" },
          ],
        },
        { key: "adjacentOnly", label: "仅监听相邻道具获取", type: "checkbox", default: true },
      ],
      build: passiveTemplates.find((t) => t.id === "passive-buff-cap-growth").build,
    },
    {
      id: "sc-custom",
      name: "功法 · 自定义层内效果（JSON）",
      tag: "高级",
      summary: "直接粘贴一条官方效果根 JSON，将自动复制进每一层并重写唯一 id。",
      fields: [
        {
          key: "raw",
          label: "效果根 JSON",
          type: "textarea",
          rows: 9,
          default: `{
  "id": "custom-layer-effect",
  "kind": "passive",
  "label": "露水层数上限 +10。",
  "passiveEffect": {
    "type": "buffStackCapBonus",
    "buffId": "dew",
    "value": 10
  }
}`,
          hint: "只填单条效果根对象；id 会按层自动改写，其余字段原样保留。",
        },
      ],
      build(p) {
        return { raw: p.raw || "", label: null };
      },
    },
  ];

  const customTemplate = {
    id: "custom-root",
    name: "自定义效果根（JSON）",
    tag: "高级",
    summary: "直接粘贴一条效果根对象（或数组），适合模板未覆盖的官方组合。",
    fields: [
      {
        key: "raw",
        label: "效果根 JSON",
        type: "textarea",
        rows: 10,
        default: `{
  "id": "custom-effect-1",
  "kind": "passive",
  "label": "露水层数上限 +10。",
  "passiveEffect": {
    "type": "buffStackCapBonus",
    "buffId": "dew",
    "value": 10
  }
}`,
        hint: "仅接受合法官方字段；不确定字段拼写时请优先用左侧内置词条。",
      },
    ],
    build(p) {
      return { raw: p.raw || "" };
    },
  };

  ED.groups = [
    { id: "active", label: "主动招式", hint: "多个主动词条会合并进同一条 eventEffect 主动根，共用根上的冷却。" },
    { id: "periodic", label: "周期 / 轮转", hint: "每条会生成一条独立的 periodicPulse 周期根，可分别设置间隔与条件。" },
    { id: "triggered", label: "触发监听", hint: "事件触发类效果；注意已证伪组合不会提供。" },
    { id: "passive", label: "被动效果", hint: "常驻生效，写在道具根效果列表；功法中请用功法词条。" },
    { id: "scripture", label: "功法词条", hint: "仅功法类道具可用，点击后自动复制进每一层功法效果。" },
    { id: "custom", label: "自定义", hint: "高级 JSON 直接编辑，需自行对照官方 schema。" },
  ];

  ED.templates = {
    active: activeTemplates,
    periodic: periodicTemplates,
    triggered: triggeredTemplates,
    passive: passiveTemplates,
    scripture: scriptureTemplates,
    custom: [customTemplate],
  };

  ED.findTemplate = (id) => {
    for (const g of Object.keys(ED.templates)) {
      const t = ED.templates[g].find((x) => x.id === id);
      if (t) return t;
    }
    return null;
  };

  ED.templateGroup = (id) => {
    for (const g of Object.keys(ED.templates)) {
      if (ED.templates[g].some((x) => x.id === id)) return g;
    }
    return null;
  };

  ED.defaultParams = (tpl) => {
    const p = {};
    for (const f of tpl.fields || []) p[f.key] = f.default;
    return p;
  };
})();
