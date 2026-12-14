/* 口袋修仙 · 道具编辑器 —— 基础数据与枚举（全部中文展示） */
(function () {
  const ED = (window.ED = window.ED || {});

  ED.categories = [
    { value: "spell", label: "招式", range: [890001, 899999] },
    { value: "scripture", label: "功法", range: [190001, 199999] },
    { value: "pill", label: "丹药", range: [390001, 399999] },
    { value: "implement", label: "法宝", range: [490001, 499999] },
    { value: "machinery", label: "机关", range: [490001, 499999] },
    { value: "chest", label: "宝箱", range: [490001, 499999] },
    { value: "material", label: "材料", range: [590001, 599999] },
    { value: "recipe", label: "丹方", range: [290001, 299999] },
    { value: "formation", label: "阵法", range: [690001, 699999] },
    { value: "rune", label: "符箓", range: [790001, 799999] },
    { value: "talisman", label: "护符", range: [790001, 799999] },
    { value: "throwable", label: "投掷物", range: [990001, 999999] },
    { value: "spiritBeast", label: "灵兽", range: [1190001, 1199999] },
  ];

  ED.categoryLabel = (v) => (ED.categories.find((c) => c.value === v) || {}).label || v;
  ED.categoryRange = (v) => (ED.categories.find((c) => c.value === v) || {}).range || null;

  ED.grades = [
    { value: "common", label: "凡品" },
    { value: "spirit", label: "灵品" },
    { value: "mystic", label: "玄品" },
    { value: "earth", label: "地品" },
    { value: "heaven", label: "天品" },
    { value: "immortal", label: "仙品" },
  ];

  ED.elements = [
    { value: "metal", label: "金" },
    { value: "wood", label: "木" },
    { value: "water", label: "水" },
    { value: "fire", label: "火" },
    { value: "earth", label: "土" },
    { value: "thunder", label: "雷" },
    { value: "light", label: "光" },
    { value: "ice", label: "冰" },
    { value: "wind", label: "风" },
    { value: "dark", label: "暗" },
    { value: "none", label: "无" },
  ];
  ED.elementLabel = (v) => (ED.elements.find((e) => e.value === v) || {}).label || v;

  ED.rewardKinds = [
    { value: "choice", label: "择一奖励" },
    { value: "fixed", label: "固定奖励" },
    { value: "supplemental", label: "补充奖励" },
  ];

  ED.triggerModes = [
    { value: "active", label: "主动长按" },
    { value: "rotation", label: "轮转" },
    { value: "conditional", label: "条件触发" },
  ];

  ED.roles = [
    { value: "offense", label: "攻击" },
    { value: "defense", label: "防御" },
    { value: "control", label: "控制" },
    { value: "movement", label: "移动" },
    { value: "combo", label: "连携" },
    { value: "support", label: "辅助" },
  ];

  ED.channels = [
    { value: "bazaar", label: "坊市" },
    { value: "scriptureSpellReward", label: "功法招式奖励" },
    { value: "alchemyCrafting", label: "炼丹" },
    { value: "forging", label: "炼器" },
  ];

  ED.stats = [
    { value: "health", label: "气血" },
    { value: "stamina", label: "体力" },
    { value: "mana", label: "法力" },
    { value: "spiritSense", label: "神识" },
    { value: "bloodEssence", label: "精血" },
  ];
  ED.statLabel = (v) => (ED.stats.find((s) => s.value === v) || {}).label || v;

  ED.comparators = [
    { value: "atLeast", label: "至少（≥）" },
    { value: "atMost", label: "至多（≤）" },
    { value: "atCap", label: "达到上限" },
    { value: "greaterThan", label: "大于（>）" },
    { value: "lessThan", label: "小于（<）" },
  ];

  ED.statuses = [
    { value: "haste", label: "加速" },
    { value: "slow", label: "减速" },
    { value: "freeze", label: "冻结" },
    { value: "disabled", label: "禁用" },
  ];
  ED.statusLabel = (v) => (ED.statuses.find((s) => s.value === v) || {}).label || v;

  ED.scalingSources = [
    { value: "bagItems", label: "背包道具数量" },
    { value: "adjacentItems", label: "相邻道具数量" },
    { value: "adjacentDistinctElements", label: "相邻不同属性道具数" },
    { value: "alchemyFurnaceContents", label: "炼丹炉内物品数" },
    { value: "largestItemRotationElapsedSeconds", label: "最长道具轮转已过秒数" },
    { value: "buffStacks", label: "指定 Buff 层数" },
  ];

  /* 官方 Buff + 神一品前置包自定义 Buff */
  ED.buffs = [
    { value: "dew", label: "露水", group: "官方" },
    { value: "heat", label: "炎热", group: "官方" },
    { value: "condensedMetal", label: "凝金", group: "官方" },
    { value: "regeneration", label: "再生", group: "官方" },
    { value: "heavy", label: "蓄势", group: "官方" },
    { value: "armor", label: "护甲", group: "官方" },
    { value: "sturdy", label: "坚硬", group: "官方" },
    { value: "dodge", label: "闪避", group: "官方" },
    { value: "burning", label: "灼烧", group: "官方" },
    { value: "poison", label: "中毒", group: "官方" },
    { value: "cold", label: "寒冷", group: "官方" },
    { value: "frost", label: "冰霜", group: "官方" },
    { value: "antiHeal", label: "禁疗", group: "官方" },
    { value: "paralysis", label: "麻痹", group: "官方" },
    { value: "com.tomori77.shenyipin.core:hunyuan", label: "混元（神一品·前置）", group: "神一品前置" },
    { value: "com.tomori77.shenyipin.core:shouyu", label: "守御（神一品·前置）", group: "神一品前置" },
    { value: "com.tomori77.shenyipin.core:lunyin", label: "轮印（神一品·前置）", group: "神一品前置" },
  ];

  ED.buffLabel = (id) => {
    if (!id) return "（空）";
    const b = ED.buffs.find((x) => x.value === id);
    return b ? b.label.replace(/（.*?）/g, "") : id;
  };

  /* 元素配色（用于占位图标与界面点缀） */
  ED.elementColors = {
    metal: ["#e8dcc0", "#8a7a58"],
    wood: ["#69c98a", "#1f5e3a"],
    water: ["#5db3e8", "#173f66"],
    fire: ["#f08a5d", "#6e2318"],
    earth: ["#c69a5b", "#5b3a1a"],
    thunder: ["#d9c95a", "#5f4f12"],
    light: ["#fff1b8", "#8a6a2a"],
    ice: ["#b9e6f2", "#35607a"],
    wind: ["#9fe0c8", "#2a5c4d"],
    dark: ["#8b7bb5", "#241a3d"],
    none: ["#c9c2b2", "#4d473c"],
  };

  /* 号段提示 */
  ED.rangeText = (cat) => {
    const r = ED.categoryRange(cat);
    return r ? `${r[0]} – ${r[1]}` : "—";
  };
})();
