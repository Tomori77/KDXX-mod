# 05 · Buff 联动与模式限制

## 1. 官方 buff 速查（常用）

| ID | 名称 | 极性 | 简要机制 |
|---|---|---|---|
| `dew` | 露水 | beneficial | 水木资源层；可被消耗/转化 |
| `heat` | 炎热 | beneficial | 火资源层 |
| `condensedMetal` | 凝金 | beneficial | 每层计时消耗时获得 1 层护甲 |
| `regeneration` | 再生 | beneficial | 每 10 秒按当前层数回血，随后消耗 1/10（向上取整） |
| `heavy` | 蓄势 | beneficial | 土属性层数；可被消耗 |
| `armor` | 护甲 | beneficial | 抵消等量气血伤害 |
| `sturdy` | 坚硬 | beneficial | 按层数降低受到的伤害，生效后 −1 层 |
| `dodge` | 闪避 | beneficial | 50% 规避伤害，生效后 −1 层 |
| `burning` | 灼烧 | detrimental | 每秒按层数造成伤害，随后消耗 1/10 |
| `poison` | 中毒 | detrimental | 每 5 秒按层数造成伤害，随后消耗 1/10 |
| `cold` | 寒冷 | dual | 与炎热 1:1 抵消，每 5 层抵消 1 层灼烧 |
| `frost` | 冰霜 | detrimental | 每秒减速随机道具，随后 −1 层 |
| `antiHeal` | 禁疗 | detrimental | 每层抵消 1 点气血恢复 |
| `paralysis` | 麻痹 | detrimental | 每层计时 15 秒；消耗时随机冻结 1 件道具 |

> 完整列表与机制见项目文档 `docs/口袋修仙全Buff一览.md`。引用跨 Mod buff 必须加命名空间。

## 2. 自定义 buff（buffs@2）

包结构：

```text
<mod-id>/
├─ manifest.json        # domains.buffs = { "schemaVersion": 2, "path": "buffs" }
└─ buffs/
   ├─ hunyuan.json
   └─ ...
```

定义字段（全部必填）：

```json
{
  "id": "com.example.myitems:hunyuan",
  "label": "混元",
  "description": "五行余韵凝聚而成。",
  "polarity": "beneficial",
  "consumeOn": "time",
  "defaultDurationMs": 8000,
  "maxStacks": 10000,
  "defaultStackCap": 20,
  "color": "#facc15",
  "effectList": []
}
```

规则：

- buff `id` 命名空间 = `manifest.id`；`id` 全局唯一。
- `maxStacks` ≤ 10000，`defaultStackCap` ≤ `maxStacks`。
- `effectList` 必填；最多 16 个根、同根最多 8 个执行器。
- `polarity`：`beneficial` / `detrimental` / `dual`。
- `consumeOn`：`time` / `manual` / 其它官方枚举（不消失用 `manual` + 长 `defaultDurationMs`）。
- 颜色 `#RRGGBB`。

## 3. buff 宿主能力限制（重要）

实测/项目结论：buff 的 `effectList` 宿主只接受很有限的能力（官方行为白名单）：

- 可用的执行器族：`battleDamageHealth`（形式受限）、`modifyPlayerPrimaryStat`、`applyBuff`、`consumeBuffStacks`、`itemRuntimeStatus`、带 `durationSec` 的 `increaseSingleGamePrimaryStatMax` 等（以当前验证器为准）。
- **拒绝**：`passive` 根、`modifiers` 字段、`incomingHealthDamageReductionByBuff`、`shield` / `temporaryBuffHealthShield` / `incomingHealthDamagePrimaryStatShield` 等护盾/减伤类（报 `BUFFS_INVALID_DEFINITION 根效果必须符合正式 ItemEffect 契约`）。
- 事件监听写在 buff 本体里实测不触发（混元 `onBuffGain`、轮印 `onIncomingHealthDamage` 均无效）；监听应写在道具/功法层，由道具侧监听 buff 事件。
- 因此：
  - “每层减伤”只能用 `onIncomingHealthDamage` + `modifyPlayerPrimaryStat` 回血近似（受伤后补偿，挡不住致死伤害、受禁疗影响）。
  - “每层抵挡一次伤害”可用：`onIncomingHealthDamage` 全额回复 `eventAmount` + `consumeBuffStacks` 消耗 1 层（仍受致死后回、禁疗限制）。
  - 真正的伤害前拦截/护盾只在道具侧被动可行（非 buff 通用）。

## 4. 施加 / 消耗 / 转化

### 施加（道具侧）

- 主动招式加 buff：`buffGain`（`targetActor self/enemy`）。
- 事件/周期里加 buff：`applyBuff`（`count` 默认 1；`countPerEventBuffStack` 按事件层数折算）。

### 消耗

```json
{
  "trigger": "onActiveSpellCast",
  "type": "consumeBuffStacks",
  "sourceBuffId": "dew",
  "requiredStacks": 3,
  "maxStacks": 3,
  "support": "common"
}
```

- 独立执行器必须写 `support`。
- 清空 buff 用 `removeBuffStacks`（`amount:18000`），不要用 `consumeBuffStacks` 模拟全清。
- 消耗敌方层数用 `consumeTargetActor:"enemy"`。

### 按层转化

```json
{
  "trigger": "onPeriodicPulse",
  "type": "consumeBuffStacks",
  "sourceBuffId": "cold",
  "selfBuffGainPerStack": {
    "buffId": "heat",
    "countPerStack": 1,
    "scaling": "fixed",
    "applyConversionMultiplier": true
  },
  "support": "common"
}
```

- `selfBuffGainPerStack`：每消耗 1 层源 buff，给自己加 `countPerStack` 层目标 buff。
- `requireFullBuffAmount`、`consumeAll`、`consumeRatio` 等字段按官方样例使用；常见全清用 `consumeRatio:1`。

## 5. 跨 Mod 依赖

- 前置包放 buff 定义，主包 `dependencies` 声明范围：

```json
"dependencies": {
  "com.tomori77.shenyipin.core": ">=1.0.0 <2.0.0"
}
```

- 前置缺失/禁用会阻止主包加载。
- 主包所有引用写 `com.tomori77.shenyipin.core:<buff>`。
- 拆包/合包会改变 buff ID 命名空间与存档身份：`contentRevision` 要递增，旧档需实测。

## 6. 域（support）与模式

| support | 生效范围 |
|---|---|
| `common` | 战斗 + 修炼 + 炼器 |
| `battleOnly` | 仅战斗 |
| `cultivationOnly` | 仅修炼 |

- 省略 `support` 时按执行器默认（如 `gainCultivation` 偏修炼、`damageHealth` 偏战斗）。
- 主动招式里：消耗/自身项 `common`，对敌项 `battleOnly`。
- 对敌伤害与减益只在战斗生效；修炼域没有敌方目标。
- 模式的隐藏限制（实测坑）：主动根内自伤不结算、`onIncomingHealthDamage` 自身伤害会打敌方、`amountPerTargetBuffStack` 仅周期/主动可用——详见 `05-经验与限制/02-已证伪写法与引擎限制.md`。
