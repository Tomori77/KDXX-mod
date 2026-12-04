# AI Mod Starter

这是可以直接交给 Codex 等 AI Agent 的独立 Mod 开发工程。随游戏发布的 ModSDK 保持只读，成品只来自 `package/<mod-id>/`。

## 开始

推荐从游戏目录运行：

```powershell
./ModSDK/bin/new-ai-mod.ps1 `
  -Destination "D:/MyMods/spirit-items" `
  -ModId "com.example.spirit-items" `
  -Name "灵灯小集" `
  -Target playtest
```

也可以手工复制本模板，然后同时修改 `mod-project.json`、package 目录名和 `manifest.json.id`。

## 命令

```powershell
./tools/resolve-sdk.ps1
./tools/prepare-assets.ps1
./tools/validate.ps1
./tools/release.ps1   # 一键发布：验证 + Two_test 镜像 + 本地 CBT 安装
# 投放：正式版仅通过 Steam 工坊订阅
./tools/publish.ps1
```

**投放方式**：本工程只通过 Steam 工坊（appid `4777710`，`publishedfileid 3808300583`）订阅投放，不执行 `tools/deploy.ps1`，以免本地 `mods\com.tomori77.shenyipin` 与工坊内容重复冲突；已有本地目录请先删除。

`resolve-sdk.ps1` 优先使用被 Git 忽略的 `mod-project.local.json.sdkPath`，否则从 Steam 库自动发现与 `target` 匹配的游戏。Demo、Playtest 和正式版均支持同一套声明式 Mod 合同；开发和受控测试可按目标选择对应 SDK。把每个 `iconBasename` 对应的高分辨率 PNG 母图放在 `assets/icons/`；`prepare-assets.ps1` 会按道具 `shape` 生成每格 128px 的 runtime 图，并保留 release 原图。`validate.ps1` 会自动执行此步骤。公共 `mod-project.json` 不包含本机路径，可以安全分享。`publish.ps1` 会先验证，再上传 Steam 工坊。

## 一键发布

`tools\release.ps1` 用一条命令完成常规更新：解析 SDK → 验证成品包（必须 **exit 0 / loaded true / issues 0 / runtimeIssues 0**）→ 写 `mod-validation-report.json` → 镜像到 `Two_test\SYP261201\com.tomori77.shenyipin` → 备份并安装到 `%APPDATA%\Pocket Cultivation CBT\mods\com.tomori77.shenyipin`。**验证失败时中止，且不改任何文件。** 安装前会把旧包备份到仓库根 `备份\com.tomori77.shenyipin.bak-<旧版本>-<时间戳>`（在仓库内、已 gitignore，不在 `mods` 内）。

```powershell
# 先空跑看计划（只验证，不改文件）
pwsh -File .\tools\release.ps1 -DryRun

# 常规发布：验证 + 复制到 Two_test + 安装（安装前自动备份旧包）
pwsh -File .\tools\release.ps1

# 核对版本 / 跳过复制 / 跳过安装
pwsh -File .\tools\release.ps1 -Version 2.2.1
pwsh -File .\tools\release.ps1 -NoCopy
pwsh -File .\tools\release.ps1 -NoInstall
```

脚本从自身位置推导工作区路径（备份目录为仓库根 `备份\`，已 gitignore）；ModSDK 由 `tools\resolve-sdk.ps1` 解析，不写死绝对路径。不会推送远端或上传工坊。上文的 `tools\release.ps1` 本地安装面向 CBT 测试客户端；正式投放仍以 Steam 工坊为准。

让 AI 修改道具前，请让它读取匹配版本 SDK 的 `docs/domains/items/items-authoring-reference.md`。该文档覆盖增删改查、官方效果查询、软屏蔽、投放、图标、多 Mod 冲突和存档边界。

让 AI 制作遭遇前，请让它读取 `docs/domains/encounters/encounters-authoring-reference.md`，并从 `reference/domains/encounters/region-pool-catalog.json` 选择区域。可复制 SDK 的 `templates/encounters/minimal-encounter-mod/` 作为纯遭遇工程起点。

让 AI 制作敌人前，请让它读取 `docs/domains/enemies/enemies-authoring-reference.md`，并从 `reference/domains/enemies/base-enemy-public-catalog.json` 选择继承模板或合法 override 目标。

发布兼容升级前还要读取 `docs/core/compatibility-and-saves.md`。道具编号迁移文件放在 `package/<mod-id>/migrations/items/`；不要编写任何随 Mod 执行的迁移脚本。
