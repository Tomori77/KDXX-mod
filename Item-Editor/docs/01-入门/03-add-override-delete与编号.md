# 03 · add / override / delete 与编号

## 1. 三种 mode

| mode | 外层结构 | 作用 |
|---|---|---|
| `add` | `{ "mode": "add", "item": { ... } }` | 新增完整道具 |
| `override` | `{ "mode": "override", "numericId": 100001, "patch": { ... } }` | 覆写官方道具 |
| `delete` | `{ "mode": "delete", "numericId": 890009 }` | 删除本包新增的社区道具 |

> 没有 `mode: "patch"`；`patch` 是 `override` 里的字段对象名字。

## 2. add

- `item` 必须满足 add 必填字段（见 `02-最小道具示例与字段.md`）。
- `numericId` 包内唯一，且落在对应 `category` 的社区号段。
- 已删除编号不可再分配给新道具。
- `add` 同级可带 `packageScope`（模板/投放范围限定），一般不用。

## 3. override

```json
{
  "mode": "override",
  "numericId": 100001,
  "patch": {
    "description": "新的道具描述",
    "effectList": [ /* 必须提交完整 effectList */ ]
  }
}
```

规则：

- `patch` 至少 1 个字段；**数组与对象字段整字段替换**，不做深度合并。
- 改一条效果也要提交完整 `effectList`；不能只写一个执行器或一项数组。
- 禁止修改 `numericId`、`category`、`shape`（这三个字段不在允许覆写列表里）。
- 不能覆写另一个 Mod 新增的道具；两个 Mod 覆写同一官方 ID 会冲突。
- `onboardingProtected` 的官方道具任何字段都不能覆写。
- 覆写图标必须同时提供 runtime + release 两套。
- 不能用 `null` 删除字段；没有按 `id`/下标打补丁的语法。

## 4. delete

- 仅允许删除**本包新增**的社区功法/招式；官方道具不能物理删除。
- 一般只需 `{ "mode": "delete", "numericId": 890009 }`。
- 删除声明会影响存档指纹（`progressionHash` 等），发布后需真实旧档实测。
- 删除后的编号不得复用。

## 5. 身份与迁移

- 道具身份 = `manifest.id + numericId`；文件名不是身份，建议用 `numericId.json`。
- 已发布编号、`manifest.id`、效果根 `id` 都不要改。
- 编号必须重命名时使用 `migrations/items/*.json` 声明式重命名：

```json
{
  "schemaVersion": 2,
  "sourceContentHash": "<旧包验证报告里的 64 位 contentHash>",
  "fromVersion": "1.4.0",
  "toVersion": "1.5.0",
  "renames": [
    { "fromNumericId": 190001, "toNumericId": 190001 }
  ]
}
```

- `sourceContentHash` 必须是已发布旧包报告里的 64 位小写 `contentHash`，不是文件夹/压缩包哈希。
- 保持编号不变也要写同号映射；列出该旧包全部新增道具。
- 迁移只做编号重命名，不要写脚本做结构迁移。

## 6. 包级字段（与 add/override 同级）

- `packageScope`：`"global"` 或 `{ "by": "map" | "target", "packages": ["self", "official", "<modId>"] }`，限定模板覆写/新增道具投放范围。
- 其它顶层字段会按未知字段拒绝；只写 `mode` + `item` / `numericId` + `patch` / `numericId`。
