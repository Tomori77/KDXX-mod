// 按定稿设计生成岁星青萌录、镇星厚载篇、太白裂锋录及其 24 个招式 JSON
import fs from "node:fs";
import path from "node:path";

const ROOT = "D:/1orca/KDXXmod";
const PKG = path.join(ROOT, "Shen-Yi-Pin/package/com.tomori77.shenyipin");
const ITEMS = path.join(PKG, "items");

const buffName = {
  dew: "露水",
  regeneration: "再生",
  heavy: "蓄势",
  armor: "护甲",
  condensedMetal: "凝金",
};

function writeItem(file) {
  const target = path.join(ITEMS, `${file.item.numericId}.json`);
  fs.writeFileSync(target, JSON.stringify(file, null, 2) + "\n", "utf8");
  console.log("wrote", path.basename(target), file.item.name);
}

function capEffect(idSuffix, layer, buffId, delta) {
  return {
    id: idSuffix,
    kind: "triggered",
    label: `突破至第${layer}层时，${buffName[buffId]}层数上限永久 +${delta}`,
    triggeredEffect: {
      trigger: "onScriptureLayerBreakthrough",
      type: "increaseBuffStackCap",
      buffId,
      delta,
      eventSource: { target: { type: "self" } },
      support: "cultivationOnly",
    },
  };
}

function buildScripture({ numericId, name, description, element, tag, iconBasename, buffId, reqs, caps }) {
  const speeds = [4, 8, 16, 20, 20];
  const layers = [];
  for (let i = 1; i <= 5; i++) {
    const n = speeds[i - 1];
    const effs = [
      {
        id: `syp-${numericId}-L${i}-e1`,
        kind: "triggered",
        label: `每获得 1 层${buffName[buffId]}，获得 ${n} 点修为，${buffName[buffId]}满层时不再获得修为`,
        triggeredEffect: {
          trigger: "onBuffGain",
          eventBuffId: buffId,
          type: "gainCultivation",
          amount: 0,
          amountPerEventBuffStack: n,
        },
      },
      {
        id: `syp-${numericId}-L${i}-e2`,
        kind: "triggered",
        label: `每消耗 1 层${buffName[buffId]}，获得 ${n} 点修为`,
        triggeredEffect: {
          trigger: "onBuffConsumed",
          eventBuffId: buffId,
          type: "gainCultivation",
          amount: 0,
          amountPerEventBuffStack: n,
        },
      },
    ];
    if (i >= 2) {
      const [a, b] = caps[i - 2];
      effs.push(capEffect(`syp-${numericId}-L${i}-e3`, i, a[0], a[1]));
      effs.push(capEffect(`syp-${numericId}-L${i}-e4`, i, b[0], b[1]));
    }
    if (i === 1) {
      layers.push({ effects: { effectList: effs }, breakthroughCooldownSec: 15 });
    } else {
      layers.push({
        effects: { effectList: effs },
        breakthroughTargetProgress: reqs[i - 2],
        breakthroughTimeLimitSec: 60,
        breakthroughCooldownSec: 60,
        requirements: { requiredCultivation: reqs[i - 2] },
      });
    }
  }
  const rootGain = {
    id: `syp-${numericId}-root-gain`,
    kind: "triggered",
    label: `每获得 1 层${buffName[buffId]}，获得 4 点修为，${buffName[buffId]}满层时不再获得修为`,
    triggeredEffect: {
      trigger: "onBuffGain",
      eventBuffId: buffId,
      type: "gainCultivation",
      amount: 0,
      amountPerEventBuffStack: 4,
    },
  };
  writeItem({
    mode: "add",
    item: {
      numericId,
      iconBasename,
      name,
      description,
      isPublished: true,
      isObtainable: true,
      category: "scripture",
      grade: "common",
      element,
      shape: [[1]],
      tags: ["shenyipin", tag],
      distribution: { channels: ["bazaar"] },
      price: 35,
      effectList: [
        rootGain,
        {
          id: `syp-${numericId}-prog`,
          kind: "scriptureProgression",
          scriptureProgression: { layers },
        },
      ],
    },
  });
}

function makeSpell({ numericId, name, desc, element, tag, iconBasename, source, unlockLayer, triggerMode, role, effectList, spiritPower }) {
  const item = {
    numericId,
    iconBasename,
    name,
    description: desc,
    isPublished: true,
    isObtainable: true,
    category: "spell",
    grade: "common",
    element,
  };
  if (spiritPower) item.spiritPower = spiritPower;
  item.shape = [[1]];
  item.tags = ["shenyipin", tag];
  item.distribution = { channels: ["scriptureSpellReward"] };
  item.spell = { sourceScriptureNumericId: source, unlockLayer, rewardKind: "choice", triggerMode, role };
  item.effectList = effectList;
  writeItem({ mode: "add", item });
}

/* ================= 功法本体 ================= */
buildScripture({
  numericId: 190003,
  name: "神一品·岁星青萌录·残卷",
  description: "凡品木属性功法残卷。五层功法，入门即需炼气三层；第二层起每层授予两式，引露化生、以毒滋杀。",
  element: "wood",
  tag: "wood",
  iconBasename: "shenyipin-scripture-wood",
  buffId: "regeneration",
  reqs: [1000, 2000, 5000, 10000],
  caps: [
    [["regeneration", 5], ["dew", 5]],
    [["regeneration", 10], ["dew", 10]],
    [["regeneration", 20], ["dew", 15]],
    [["regeneration", 30], ["dew", 20]],
  ],
});
buildScripture({
  numericId: 190004,
  name: "神一品·镇星厚载篇·残卷",
  description: "凡品土属性功法残卷。五层功法，入门即需炼气三层；第二层起每层授予两式，积势成甲、厚土镇岳。",
  element: "earth",
  tag: "earth",
  iconBasename: "shenyipin-scripture-earth",
  buffId: "heavy",
  reqs: [1000, 3000, 7000, 12000],
  caps: [
    [["heavy", 5], ["armor", 5]],
    [["heavy", 10], ["armor", 10]],
    [["heavy", 15], ["armor", 15]],
    [["heavy", 20], ["armor", 20]],
  ],
});
buildScripture({
  numericId: 190005,
  name: "神一品·太白裂锋录·残卷",
  description: "凡品金属性功法残卷。五层功法，入门即需炼气三层；第二层起每层授予两式，凝金成锋、破甲裂坚。",
  element: "metal",
  tag: "metal",
  iconBasename: "shenyipin-scripture-metal",
  buffId: "condensedMetal",
  reqs: [1000, 2500, 6000, 11000],
  caps: [
    [["condensedMetal", 5], ["armor", 5]],
    [["condensedMetal", 10], ["armor", 10]],
    [["condensedMetal", 15], ["armor", 15]],
    [["condensedMetal", 20], ["armor", 20]],
  ],
});

/* ================= 岁星青萌录 招式 ================= */
makeSpell({
  numericId: 890019,
  name: "抽芽",
  desc: "岁星青萌录第二层招式。春气初动，雨露润根，新芽自枯枝间悄然抽出。",
  element: "wood",
  tag: "wood",
  iconBasename: "shenyipin-wood-chouya",
  source: 190003,
  unlockLayer: 2,
  triggerMode: "rotation",
  role: "support",
  effectList: [
    {
      id: "syp-890019-e1",
      kind: "periodicPulse",
      label: "轮转时：再生至多 15 层时，获得 20 层再生与 5 层露水。",
      periodicPulse: {
        intervalSec: 6,
        label: "轮转时：再生至多 15 层时，获得 20 层再生与 5 层露水。",
        activationRequirements: {
          buffStackThresholds: [{ buffId: "regeneration", comparator: "atMost", count: 15 }],
        },
      },
      executors: [
        { trigger: "onPeriodicPulse", type: "applyBuff", buffId: "regeneration", count: 20, support: "common" },
        { trigger: "onPeriodicPulse", type: "applyBuff", buffId: "dew", count: 5, support: "common" },
      ],
    },
    {
      id: "syp-890019-e2",
      kind: "periodicPulse",
      label: "轮转时：再生至少 16 层时，获得 25 层再生与 10 层露水。",
      periodicPulse: {
        intervalSec: 6,
        label: "轮转时：再生至少 16 层时，获得 25 层再生与 10 层露水。",
        activationRequirements: {
          buffStackThresholds: [{ buffId: "regeneration", comparator: "atLeast", count: 16 }],
        },
      },
      executors: [
        { trigger: "onPeriodicPulse", type: "applyBuff", buffId: "regeneration", count: 25, support: "common" },
        { trigger: "onPeriodicPulse", type: "applyBuff", buffId: "dew", count: 10, support: "common" },
      ],
    },
  ],
});

makeSpell({
  numericId: 890020,
  name: "青藤缚",
  desc: "岁星青萌录第二层招式。青藤如蛇，循气缠身，缚敌手足而渗其毒。",
  element: "wood",
  tag: "wood",
  iconBasename: "shenyipin-wood-qingteng-fu",
  source: 190003,
  unlockLayer: 2,
  triggerMode: "active",
  role: "control",
  effectList: [
    {
      id: "syp-890020-e1",
      kind: "eventEffect",
      label: "长按释放：自身露水至少 3 层时，<battle>给予敌方 12 层中毒，并使敌方全部道具减速 4 秒</battle>。",
      active: { cooldownSec: 6 },
      activationRequirements: {
        buffStackThresholds: [{ buffId: "dew", comparator: "atLeast", count: 3 }],
      },
      executors: [
        { trigger: "onActiveSpellCast", type: "buffGain", buffId: "poison", amount: 12, targetActor: "enemy", support: "battleOnly" },
        {
          trigger: "onActiveSpellCast",
          type: "itemRuntimeStatus",
          itemRuntimeStatus: "slow",
          amount: 9007199254740991,
          targetActor: "enemy",
          targetSelection: "all",
          durationSec: 4,
          support: "battleOnly",
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890021,
  name: "木灵指",
  desc: "岁星青萌录第三层招式。指尖青芒如芽，引一缕生机点向敌身，草木之毒随指力炸开。",
  element: "wood",
  tag: "wood",
  iconBasename: "shenyipin-wood-muling-zhi",
  source: 190003,
  unlockLayer: 3,
  triggerMode: "active",
  role: "offense",
  effectList: [
    {
      id: "syp-890021-e1",
      kind: "eventEffect",
      label:
        "长按释放：自身再生至少 10 层时，消耗 10 层再生，<battle>对敌方造成 25 点伤害，目标每有 1 层中毒额外造成 8 点伤害（不消耗中毒）</battle>。",
      active: { cooldownSec: 8 },
      activationRequirements: {
        buffStackThresholds: [{ buffId: "regeneration", comparator: "atLeast", count: 10 }],
      },
      executors: [
        {
          trigger: "onActiveSpellCast",
          type: "damageHealth",
          amount: 25,
          targetActor: "enemy",
          support: "battleOnly",
          amountPerTargetBuffStack: { buffId: "poison", valuePerStack: 8 },
        },
        {
          trigger: "onActiveSpellCast",
          type: "removeBuffStacks",
          targetActor: "self",
          buffId: "regeneration",
          amount: 10,
          support: "common",
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890022,
  name: "枯荣印",
  desc: "岁星青萌录第三层招式。荣极则枯，枯而复荣；以一方凋零换取另一方萌发。",
  element: "wood",
  tag: "wood",
  iconBasename: "shenyipin-wood-kurong-yin",
  source: 190003,
  unlockLayer: 3,
  triggerMode: "rotation",
  role: "support",
  effectList: [
    {
      id: "syp-890022-e1",
      kind: "periodicPulse",
      label: "轮转时：消耗自身 50% 露水（向下取整），每消耗 1 层获得 5 层再生并回复 5 点气血。",
      periodicPulse: {
        intervalSec: 10,
        label: "轮转时：消耗自身 50% 露水（向下取整），每消耗 1 层获得 5 层再生并回复 5 点气血。",
        activationRequirements: {
          buffStackThresholds: [{ buffId: "dew", comparator: "atLeast", count: 1 }],
        },
      },
      executors: [
        {
          trigger: "onPeriodicPulse",
          type: "consumeBuffStacks",
          sourceBuffId: "dew",
          consumeRatio: 0.5,
          consumeRounding: "floor",
          selfBuffGainPerStack: { buffId: "regeneration", countPerStack: 5 },
          primaryStatGainPerStack: { stat: "health", amount: 5 },
          support: "common",
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890023,
  name: "藤龙绞",
  desc: "岁星青萌录第四层招式。藤蔓化龙，缠绞成丝；敌身中毒愈深，绞杀愈烈。",
  element: "wood",
  tag: "wood",
  iconBasename: "shenyipin-wood-tenglong-jiao",
  source: 190003,
  unlockLayer: 4,
  triggerMode: "rotation",
  role: "offense",
  effectList: [
    {
      id: "syp-890023-e1",
      kind: "periodicPulse",
      label:
        "轮转时：消耗自身 30% 再生（向上取整），随后自身每有 1 层露水或再生造成 1 点额外伤害；消耗目标全部中毒，每层中毒额外造成 8 点伤害。",
      periodicPulse: {
        intervalSec: 10,
        label:
          "轮转时：消耗自身 30% 再生（向上取整），随后自身每有 1 层露水或再生造成 1 点额外伤害；消耗目标全部中毒，每层中毒额外造成 8 点伤害。",
      },
      executors: [
        {
          trigger: "onPeriodicPulse",
          type: "consumeBuffStacks",
          sourceBuffId: "regeneration",
          consumeRatio: 0.3,
          consumeRounding: "ceil",
          support: "common",
        },
        {
          trigger: "onPeriodicPulse",
          type: "battleDamageHealth",
          amount: 0,
          targetActor: "enemy",
          support: "battleOnly",
          amountExpression: {
            constant: 0,
            rounding: "floor",
            terms: [
              { source: "buffStacks", buffId: "dew", targetActor: "self", multiplier: 1 },
              { source: "buffStacks", buffId: "regeneration", targetActor: "self", multiplier: 1 },
            ],
          },
        },
        {
          trigger: "onPeriodicPulse",
          type: "consumeBuffStacks",
          sourceBuffId: "poison",
          consumeTargetActor: "enemy",
          consumeRatio: 1,
          consumeRounding: "floor",
          battleDamageHealthPerStack: 8,
          support: "battleOnly",
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890024,
  name: "春雷生",
  desc: "岁星青萌录第四层招式。春雷一震，蛰伏草木破土而出，雷光引动生机化雨。",
  element: "wood",
  tag: "wood",
  iconBasename: "shenyipin-wood-chunlei-sheng",
  source: 190003,
  unlockLayer: 4,
  triggerMode: "active",
  role: "offense",
  effectList: [
    {
      id: "syp-890024-e1",
      kind: "eventEffect",
      label: "长按释放：消耗自身 50% 再生（向上取整），获得与消耗层数相同的引雷与露水。",
      active: { cooldownSec: 12 },
      executors: [
        {
          trigger: "onActiveSpellCast",
          type: "buffGain",
          buffId: "lightningCharge",
          amount: 0,
          targetActor: "self",
          amountExpression: {
            constant: 0,
            rounding: "ceil",
            terms: [{ source: "buffStacks", buffId: "regeneration", targetActor: "self", multiplier: 0.5 }],
          },
          support: "common",
        },
        {
          trigger: "onActiveSpellCast",
          type: "buffGain",
          buffId: "dew",
          amount: 0,
          targetActor: "self",
          amountExpression: {
            constant: 0,
            rounding: "ceil",
            terms: [{ source: "buffStacks", buffId: "regeneration", targetActor: "self", multiplier: 0.5 }],
          },
          support: "common",
        },
        {
          trigger: "onActiveSpellCast",
          type: "consumeBuffStacks",
          sourceBuffId: "regeneration",
          consumeRatio: 0.5,
          consumeRounding: "ceil",
          support: "common",
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890025,
  name: "万木回春",
  desc: "岁星青萌录第五层招式。东风过处，枯木回春，万千生灵同浴生机。",
  element: "wood",
  tag: "wood",
  iconBasename: "shenyipin-wood-wanmu-huichun",
  source: 190003,
  unlockLayer: 5,
  triggerMode: "rotation",
  role: "support",
  effectList: [
    {
      id: "syp-890025-e1",
      kind: "periodicPulse",
      label: "轮转时：每有 1 层再生，给予敌方 2 层中毒（不消耗再生）。",
      periodicPulse: {
        intervalSec: 15,
        label: "轮转时：每有 1 层再生，给予敌方 2 层中毒（不消耗再生）。",
        scaling: { mode: "count", source: "buffStacks", buffId: "regeneration" },
      },
      executors: [
        {
          trigger: "onPeriodicPulse",
          executionStage: "rootSettlement",
          type: "applyBuff",
          buffId: "poison",
          count: 2,
          targetActor: "enemy",
          polarity: "detrimental",
          support: "battleOnly",
        },
      ],
    },
    {
      id: "syp-890025-e2",
      kind: "periodicPulse",
      label: "轮转时：每有 1 层露水，获得 3 层再生（不消耗露水）。",
      periodicPulse: {
        intervalSec: 15,
        label: "轮转时：每有 1 层露水，获得 3 层再生（不消耗露水）。",
        scaling: { mode: "count", source: "buffStacks", buffId: "dew" },
      },
      executors: [
        {
          trigger: "onPeriodicPulse",
          executionStage: "rootSettlement",
          type: "applyBuff",
          buffId: "regeneration",
          count: 3,
          support: "common",
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890027,
  name: "青木化生",
  desc: "岁星青萌录第五层招式。青木承岁星之息，生生不息；化雨露为生机，亦化生机为杀伐。",
  element: "wood",
  tag: "wood",
  iconBasename: "shenyipin-wood-qingmu-huasheng",
  source: 190003,
  unlockLayer: 5,
  triggerMode: "conditional",
  role: "offense",
  effectList: [
    {
      id: "syp-890027-e1",
      kind: "eventEffect",
      label:
        "单次获得至少 10 层再生时，按自身再生层数 ×3 <battle>对敌方造成伤害</battle>，本次获得再生超过 10 层的部分每层回复 2 点气血并获得 2 层坚硬。",
      executors: [
        {
          trigger: "onBuffGain",
          eventBuffId: "regeneration",
          minEventBuffGain: 10,
          eventActor: "self",
          type: "battleDamageHealth",
          amount: 0,
          targetActor: "enemy",
          support: "battleOnly",
          amountExpression: {
            constant: 0,
            rounding: "floor",
            terms: [{ source: "buffStacks", buffId: "regeneration", targetActor: "self", multiplier: 3 }],
          },
        },
        {
          trigger: "onBuffGain",
          eventBuffId: "regeneration",
          minEventBuffGain: 10,
          eventActor: "self",
          type: "modifyPlayerPrimaryStat",
          stat: "health",
          delta: 0,
          support: "common",
          amountExpression: {
            constant: -20,
            rounding: "floor",
            terms: [{ source: "eventAmount", multiplier: 2 }],
          },
        },
        {
          trigger: "onBuffGain",
          eventBuffId: "regeneration",
          minEventBuffGain: 10,
          eventActor: "self",
          type: "applyBuff",
          buffId: "sturdy",
          amountExpression: {
            constant: -20,
            rounding: "floor",
            terms: [{ source: "eventAmount", multiplier: 2 }],
          },
          targetActor: "self",
          support: "common",
        },
      ],
    },
  ],
});

/* ================= 镇星厚载篇 招式 ================= */
makeSpell({
  numericId: 890028,
  name: "聚尘",
  desc: "镇星厚载篇第二层招式。厚土聚尘，积微成山；守势渐成，坚不可摧。",
  element: "earth",
  tag: "earth",
  iconBasename: "shenyipin-earth-juchen",
  source: 190004,
  unlockLayer: 2,
  triggerMode: "rotation",
  role: "support",
  effectList: [
    {
      id: "syp-890028-e1",
      kind: "periodicPulse",
      label: "轮转时：蓄势至多 15 层时，获得 20 层蓄势。",
      periodicPulse: {
        intervalSec: 6,
        label: "轮转时：蓄势至多 15 层时，获得 20 层蓄势。",
        activationRequirements: {
          buffStackThresholds: [{ buffId: "heavy", comparator: "atMost", count: 15 }],
        },
      },
      executors: [{ trigger: "onPeriodicPulse", type: "applyBuff", buffId: "heavy", count: 20, support: "common" }],
    },
    {
      id: "syp-890028-e2",
      kind: "periodicPulse",
      label: "轮转时：蓄势至少 16 层时，获得 10 层蓄势、20 层护甲与 6 层坚硬。",
      periodicPulse: {
        intervalSec: 6,
        label: "轮转时：蓄势至少 16 层时，获得 10 层蓄势、20 层护甲与 6 层坚硬。",
        activationRequirements: {
          buffStackThresholds: [{ buffId: "heavy", comparator: "atLeast", count: 16 }],
        },
      },
      executors: [
        { trigger: "onPeriodicPulse", type: "applyBuff", buffId: "heavy", count: 10, support: "common" },
        { trigger: "onPeriodicPulse", type: "applyBuff", buffId: "armor", count: 20, support: "common" },
        { trigger: "onPeriodicPulse", type: "applyBuff", buffId: "sturdy", count: 6, support: "common" },
      ],
    },
  ],
});

makeSpell({
  numericId: 890029,
  name: "厚土指",
  desc: "镇星厚载篇第二层招式。并指如峰，厚土凝于一指，重压之下敌人筋骨欲裂。",
  element: "earth",
  tag: "earth",
  iconBasename: "shenyipin-earth-houtu-zhi",
  source: 190004,
  unlockLayer: 2,
  triggerMode: "active",
  role: "offense",
  effectList: [
    {
      id: "syp-890029-e1",
      kind: "eventEffect",
      label:
        "长按释放：自身蓄势至少 3 层时，消耗 3 层蓄势，<battle>对敌方造成 20 点伤害；每有 1 件相邻土属性道具，额外释放 1 次</battle>。",
      active: { cooldownSec: 5 },
      activationRequirements: {
        buffStackThresholds: [{ buffId: "heavy", comparator: "atLeast", count: 3 }],
      },
      executors: [
        {
          trigger: "onActiveSpellCast",
          type: "damageHealth",
          amount: 20,
          targetActor: "enemy",
          support: "battleOnly",
          additionalExecutionsPerAdjacentMatchingItem: { elements: ["earth"] },
        },
        { trigger: "onActiveSpellCast", type: "removeBuffStacks", targetActor: "self", buffId: "heavy", amount: 3, support: "common" },
      ],
    },
  ],
});

makeSpell({
  numericId: 890030,
  name: "山岳镇",
  desc: "镇星厚载篇第三层招式。山岳沉落，万钧之势镇压四方，敌人如负千钧，举步维艰。",
  element: "earth",
  tag: "earth",
  iconBasename: "shenyipin-earth-shanyue-zhen",
  source: 190004,
  unlockLayer: 3,
  triggerMode: "active",
  role: "control",
  effectList: [
    {
      id: "syp-890030-e1",
      kind: "eventEffect",
      label: "长按释放：<battle>给予敌方 20 层麻痹，并使敌方全部道具减速 5 秒</battle>。",
      active: { cooldownSec: 10 },
      executors: [
        { trigger: "onActiveSpellCast", type: "buffGain", buffId: "paralysis", amount: 20, targetActor: "enemy", support: "battleOnly" },
        {
          trigger: "onActiveSpellCast",
          type: "itemRuntimeStatus",
          itemRuntimeStatus: "slow",
          amount: 9007199254740991,
          targetActor: "enemy",
          targetSelection: "all",
          durationSec: 5,
          support: "battleOnly",
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890031,
  name: "地龙翻",
  desc: "镇星厚载篇第三层招式。地脉如龙翻身，积于身下的厚重之力骤然掀起，反撼敌阵。",
  element: "earth",
  tag: "earth",
  iconBasename: "shenyipin-earth-dilong-fan",
  source: 190004,
  unlockLayer: 3,
  triggerMode: "rotation",
  role: "offense",
  effectList: [
    {
      id: "syp-890031-e1",
      kind: "periodicPulse",
      label: "轮转时：对敌方造成自身护甲层数 ×5 的伤害（不消耗护甲）。",
      periodicPulse: {
        intervalSec: 12,
        label: "轮转时：对敌方造成自身护甲层数 ×5 的伤害（不消耗护甲）。",
      },
      executors: [
        {
          trigger: "onPeriodicPulse",
          type: "battleDamageHealth",
          amount: 0,
          targetActor: "enemy",
          support: "battleOnly",
          amountExpression: {
            constant: 0,
            rounding: "floor",
            terms: [{ source: "buffStacks", buffId: "armor", targetActor: "self", multiplier: 5 }],
          },
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890032,
  name: "镇岳啸",
  desc: "镇星厚载篇第四层招式。一声长啸如岳震，土气凝身如岳，重压之下敌阵僵滞难动。",
  element: "earth",
  tag: "earth",
  iconBasename: "shenyipin-earth-zhenyue-xiao",
  source: 190004,
  unlockLayer: 4,
  triggerMode: "active",
  role: "support",
  effectList: [
    {
      id: "syp-890032-e1",
      kind: "eventEffect",
      label: "长按释放：获得 30 层蓄势与 30 层坚硬，<battle>使敌方全部道具冻结 5 秒</battle>。",
      active: { cooldownSec: 12 },
      executors: [
        { trigger: "onActiveSpellCast", type: "buffGain", buffId: "heavy", amount: 30, targetActor: "self", support: "common" },
        { trigger: "onActiveSpellCast", type: "buffGain", buffId: "sturdy", amount: 30, targetActor: "self", support: "common" },
        {
          trigger: "onActiveSpellCast",
          type: "itemRuntimeStatus",
          itemRuntimeStatus: "freeze",
          amount: 9007199254740991,
          targetActor: "enemy",
          targetSelection: "all",
          durationSec: 5,
          support: "battleOnly",
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890033,
  name: "磐石诀",
  desc: "镇星厚载篇第四层招式。重甲如磐石生根，护体之甲层层压实，化伤为无。",
  element: "earth",
  tag: "earth",
  iconBasename: "shenyipin-earth-panshi-jue",
  source: 190004,
  unlockLayer: 4,
  triggerMode: "rotation",
  role: "defense",
  effectList: [
    {
      id: "syp-890033-e1",
      kind: "periodicPulse",
      label: "轮转时：每有 2 层护甲，获得 1 层坚硬（不消耗护甲）。",
      periodicPulse: {
        intervalSec: 10,
        label: "轮转时：每有 2 层护甲，获得 1 层坚硬（不消耗护甲）。",
        scaling: { mode: "count", source: "buffStacks", buffId: "armor", countDivisor: 2 },
      },
      executors: [
        {
          trigger: "onPeriodicPulse",
          executionStage: "rootSettlement",
          type: "applyBuff",
          buffId: "sturdy",
          count: 1,
          support: "common",
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890034,
  name: "万土成山",
  desc: "镇星厚载篇第五层招式。万土归聚，垒石成山；周围厚土皆为我用，层叠成不可撼动之岳。",
  element: "earth",
  tag: "earth",
  iconBasename: "shenyipin-earth-wantu-chengshan",
  source: 190004,
  unlockLayer: 5,
  triggerMode: "conditional",
  role: "defense",
  effectList: [
    {
      id: "syp-890034-e1",
      kind: "triggered",
      label: "相邻土属性道具使用时，获得 3 层护甲。",
      triggeredEffect: {
        trigger: "onItemUse",
        type: "applyBuff",
        buffId: "armor",
        count: 3,
        targetActor: "self",
        support: "common",
        eventSource: { target: { type: "adjacent" }, filter: { elements: ["earth"] } },
      },
    },
    {
      id: "syp-890034-e2",
      kind: "triggered",
      label: "相邻土属性道具使用时，获得 2 层蓄势。",
      triggeredEffect: {
        trigger: "onItemUse",
        type: "applyBuff",
        buffId: "heavy",
        count: 2,
        targetActor: "self",
        support: "common",
        eventSource: { target: { type: "adjacent" }, filter: { elements: ["earth"] } },
      },
    },
    {
      id: "syp-890034-e3",
      kind: "triggered",
      label: "相邻土属性道具使用时，获得 1 层坚硬。",
      triggeredEffect: {
        trigger: "onItemUse",
        type: "applyBuff",
        buffId: "sturdy",
        count: 1,
        targetActor: "self",
        support: "common",
        eventSource: { target: { type: "adjacent" }, filter: { elements: ["earth"] } },
      },
    },
  ],
});

makeSpell({
  numericId: 890036,
  name: "厚土化岳",
  desc: "镇星厚载篇第五层招式。厚土化岳，巍然镇世；一息之间，大地为盾，万敌难越。",
  element: "earth",
  tag: "earth",
  iconBasename: "shenyipin-earth-houtu-huayue",
  source: 190004,
  unlockLayer: 5,
  triggerMode: "active",
  role: "defense",
  spiritPower: { lifecycle: "singleGame", maximum: 1, initial: 1 },
  effectList: [
    {
      id: "syp-890036-e1",
      kind: "eventEffect",
      label: "长按释放：消耗 1 点灵力，消耗自身全部坚硬与护甲，获得 10 秒无敌，并使己方全部道具的轮转进度推进 3 秒。",
      active: { cooldownSec: 40 },
      spiritPowerCost: 1,
      executors: [
        { trigger: "onActiveSpellCast", type: "removeBuffStacks", targetActor: "self", buffId: "sturdy", amount: 18000, support: "common" },
        { trigger: "onActiveSpellCast", type: "removeBuffStacks", targetActor: "self", buffId: "armor", amount: 18000, support: "common" },
        {
          trigger: "onActiveSpellCast",
          type: "temporaryInvulnerability",
          amount: 1,
          durationSec: 10,
          support: "battleOnly",
        },
        {
          trigger: "onActiveSpellCast",
          type: "advanceRotationProgress",
          target: { type: "all" },
          deltaMs: 3000,
          support: "common",
        },
      ],
    },
  ],
});

/* ================= 太白裂锋录 招式 ================= */
makeSpell({
  numericId: 890037,
  name: "断金指",
  desc: "太白裂锋录第二层招式。指锋如刀，断金截铁；凝金之气随指而生，锋芒愈盛。",
  element: "metal",
  tag: "metal",
  iconBasename: "shenyipin-metal-duanjin-zhi",
  source: 190005,
  unlockLayer: 2,
  triggerMode: "rotation",
  role: "offense",
  effectList: [
    {
      id: "syp-890037-e1",
      kind: "periodicPulse",
      label: "轮转时：凝金少于 20 层时，获得 25 层凝金。",
      periodicPulse: {
        intervalSec: 6,
        label: "轮转时：凝金少于 20 层时，获得 25 层凝金。",
        activationRequirements: {
          buffStackThresholds: [{ buffId: "condensedMetal", comparator: "atMost", count: 19 }],
        },
      },
      executors: [{ trigger: "onPeriodicPulse", type: "applyBuff", buffId: "condensedMetal", count: 25, support: "common" }],
    },
    {
      id: "syp-890037-e2",
      kind: "periodicPulse",
      label: "轮转时：凝金至少 21 层时，获得 15 层凝金，并对敌方造成 10 点伤害。",
      periodicPulse: {
        intervalSec: 6,
        label: "轮转时：凝金至少 21 层时，获得 15 层凝金，并对敌方造成 10 点伤害。",
        activationRequirements: {
          buffStackThresholds: [{ buffId: "condensedMetal", comparator: "atLeast", count: 21 }],
        },
      },
      executors: [
        { trigger: "onPeriodicPulse", type: "applyBuff", buffId: "condensedMetal", count: 15, support: "common" },
        { trigger: "onPeriodicPulse", type: "battleDamageHealth", amount: 10, targetActor: "enemy", support: "battleOnly" },
      ],
    },
  ],
});

makeSpell({
  numericId: 890038,
  name: "庚金剑气",
  desc: "太白裂锋录第二层招式。一缕庚金剑气自指尖迸出，锐不可当，金石为之而裂。",
  element: "metal",
  tag: "metal",
  iconBasename: "shenyipin-metal-gengjin-jianqi",
  source: 190005,
  unlockLayer: 2,
  triggerMode: "active",
  role: "offense",
  effectList: [
    {
      id: "syp-890038-e1",
      kind: "eventEffect",
      label:
        "长按释放：自身凝金至少 3 层时，消耗 3 层凝金，<battle>对敌方造成 30 点伤害；每有 1 件相邻金属性道具，额外释放 1 次</battle>。",
      active: { cooldownSec: 5 },
      activationRequirements: {
        buffStackThresholds: [{ buffId: "condensedMetal", comparator: "atLeast", count: 3 }],
      },
      executors: [
        {
          trigger: "onActiveSpellCast",
          type: "damageHealth",
          amount: 30,
          targetActor: "enemy",
          support: "battleOnly",
          additionalExecutionsPerAdjacentMatchingItem: { elements: ["metal"] },
        },
        {
          trigger: "onActiveSpellCast",
          type: "removeBuffStacks",
          targetActor: "self",
          buffId: "condensedMetal",
          amount: 3,
          support: "common",
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890039,
  name: "白虎啸",
  desc: "太白裂锋录第三层招式。白虎长啸，金煞冲霄；啸声过处，敌之生机凝滞，伤口难愈。",
  element: "metal",
  tag: "metal",
  iconBasename: "shenyipin-metal-baihu-xiao",
  source: 190005,
  unlockLayer: 3,
  triggerMode: "active",
  role: "support",
  effectList: [
    {
      id: "syp-890039-e1",
      kind: "eventEffect",
      label: "长按释放：获得 12 层蓄势，<battle>给予敌方 20 层禁疗</battle>。",
      active: { cooldownSec: 8 },
      executors: [
        { trigger: "onActiveSpellCast", type: "buffGain", buffId: "heavy", amount: 12, targetActor: "self", support: "common" },
        { trigger: "onActiveSpellCast", type: "buffGain", buffId: "antiHeal", amount: 20, targetActor: "enemy", support: "battleOnly" },
      ],
    },
  ],
});

makeSpell({
  numericId: 890040,
  name: "金戈铁马",
  desc: "太白裂锋录第三层招式。金戈交鸣，铁马踏阵；凝金流转，养精蓄锐。",
  element: "metal",
  tag: "metal",
  iconBasename: "shenyipin-metal-jinge-tiema",
  source: 190005,
  unlockLayer: 3,
  triggerMode: "rotation",
  role: "support",
  effectList: [
    {
      id: "syp-890040-e1",
      kind: "periodicPulse",
      label: "轮转时：每有 3 层凝金，回复 1 点体力与 1 点法力（不消耗凝金）。",
      periodicPulse: {
        intervalSec: 6,
        label: "轮转时：每有 3 层凝金，回复 1 点体力与 1 点法力（不消耗凝金）。",
        scaling: { mode: "count", source: "buffStacks", buffId: "condensedMetal", countDivisor: 3 },
      },
      executors: [
        {
          trigger: "onPeriodicPulse",
          type: "modifyPlayerPrimaryStat",
          stat: "stamina",
          support: "common",
          amountExpression: { constant: 1, rounding: "floor" },
        },
        {
          trigger: "onPeriodicPulse",
          type: "modifyPlayerPrimaryStat",
          stat: "mana",
          support: "common",
          amountExpression: { constant: 1, rounding: "floor" },
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890041,
  name: "万刃归宗",
  desc: "太白裂锋录第四层招式。万刃听令，齐齐归宗；储物袋中诸宝皆化剑光，斩向敌阵。",
  element: "metal",
  tag: "metal",
  iconBasename: "shenyipin-metal-wanren-guizong",
  source: 190005,
  unlockLayer: 4,
  triggerMode: "rotation",
  role: "offense",
  effectList: [
    {
      id: "syp-890041-e1",
      kind: "periodicPulse",
      label: "轮转时：每有 2 件背包道具，对敌方造成 20 点伤害。",
      periodicPulse: {
        intervalSec: 10,
        label: "轮转时：每有 2 件背包道具，对敌方造成 20 点伤害。",
        scaling: { mode: "count", source: "bagItems", countDivisor: 2 },
      },
      executors: [
        {
          trigger: "onPeriodicPulse",
          executionStage: "rootSettlement",
          type: "battleDamageHealth",
          amount: 20,
          targetActor: "enemy",
          support: "battleOnly",
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890042,
  name: "裂天斩",
  desc: "太白裂锋录第四层招式。一剑裂天，锋芒无匹；纵有重甲护身，亦在这一斩下土崩瓦解。",
  element: "metal",
  tag: "metal",
  iconBasename: "shenyipin-metal-lietian-zhan",
  source: 190005,
  unlockLayer: 4,
  triggerMode: "active",
  role: "offense",
  effectList: [
    {
      id: "syp-890042-e1",
      kind: "eventEffect",
      label:
        "长按释放：自身凝金至少 5 层时，消耗 20% 凝金（向上取整），<battle>对敌方造成 35 点伤害，目标每有 1 层护甲额外造成 10 点伤害，目标每有 1 层坚硬额外造成 15 点伤害</battle>。",
      active: { cooldownSec: 14 },
      activationRequirements: {
        buffStackThresholds: [{ buffId: "condensedMetal", comparator: "atLeast", count: 5 }],
      },
      executors: [
        {
          trigger: "onActiveSpellCast",
          type: "damageHealth",
          amount: 35,
          targetActor: "enemy",
          support: "battleOnly",
          amountPerTargetBuffStack: { buffId: "armor", valuePerStack: 10 },
          consumeBuffStacks: [
            { targetActor: "self", buffId: "condensedMetal", consumeRatio: 0.2, consumeRounding: "ceil" },
          ],
        },
        {
          trigger: "onActiveSpellCast",
          type: "damageHealth",
          amount: 0,
          targetActor: "enemy",
          support: "battleOnly",
          amountPerTargetBuffStack: { buffId: "sturdy", valuePerStack: 15 },
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890044,
  name: "金身不坏",
  desc: "太白裂锋录第五层招式。金气淬体，筋骨如铁；凝金不散，金身不坏。",
  element: "metal",
  tag: "metal",
  iconBasename: "shenyipin-metal-jinshen-buhuai",
  source: 190005,
  unlockLayer: 5,
  triggerMode: "rotation",
  role: "defense",
  effectList: [
    {
      id: "syp-890044-e1",
      kind: "periodicPulse",
      label: "轮转时：每有 2 层凝金，获得 1 层坚硬（不消耗凝金）。",
      periodicPulse: {
        intervalSec: 12,
        label: "轮转时：每有 2 层凝金，获得 1 层坚硬（不消耗凝金）。",
        scaling: { mode: "count", source: "buffStacks", buffId: "condensedMetal", countDivisor: 2 },
      },
      executors: [
        {
          trigger: "onPeriodicPulse",
          executionStage: "rootSettlement",
          type: "applyBuff",
          buffId: "sturdy",
          count: 1,
          support: "common",
        },
      ],
    },
  ],
});

makeSpell({
  numericId: 890045,
  name: "庚金化煞",
  desc: "太白裂锋录第五层招式。太白星芒尽化为煞，凝金离体而锋芒毕露；此一剑，斩尽世间坚甲。",
  element: "metal",
  tag: "metal",
  iconBasename: "shenyipin-metal-gengjin-huasha",
  source: 190005,
  unlockLayer: 5,
  triggerMode: "active",
  role: "offense",
  spiritPower: { lifecycle: "singleGame", maximum: 1, initial: 1 },
  effectList: [
    {
      id: "syp-890045-e1",
      kind: "eventEffect",
      label:
        "长按释放：消耗 1 点灵力，自身凝金至少 10 层时，清空全部凝金，<battle>对敌方造成自身凝金层数 ×2 的伤害，目标每有 1 层护甲额外造成 10 点伤害，并给予敌方 30 层麻痹</battle>；自身气血在此次战斗中变为上限的一半。",
      active: { cooldownSec: 20 },
      spiritPowerCost: 1,
      activationRequirements: {
        buffStackThresholds: [{ buffId: "condensedMetal", comparator: "atLeast", count: 10 }],
      },
      executors: [
        {
          trigger: "onActiveSpellCast",
          type: "damageHealth",
          amount: 0,
          targetActor: "enemy",
          support: "battleOnly",
          amountExpression: {
            constant: 0,
            rounding: "floor",
            terms: [{ source: "buffStacks", buffId: "condensedMetal", targetActor: "self", multiplier: 2 }],
          },
        },
        {
          trigger: "onActiveSpellCast",
          type: "damageHealth",
          amount: 0,
          targetActor: "enemy",
          support: "battleOnly",
          amountPerTargetBuffStack: { buffId: "armor", valuePerStack: 10 },
        },
        {
          trigger: "onActiveSpellCast",
          type: "buffGain",
          buffId: "paralysis",
          amount: 30,
          targetActor: "enemy",
          support: "battleOnly",
        },
        {
          trigger: "onActiveSpellCast",
          type: "healthFormChange",
          operation: "consumeHealth",
          amount: 0,
          amountCurrentRatio: 0.5,
          support: "battleOnly",
        },
        {
          trigger: "onActiveSpellCast",
          type: "removeBuffStacks",
          targetActor: "self",
          buffId: "condensedMetal",
          amount: 18000,
          support: "common",
        },
      ],
    },
  ],
});

console.log("done");
