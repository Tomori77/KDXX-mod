# KDXX Mod

《口袋修仙》（Pocket Cultivation）《神一品》Mod 及其配套工具、公共文档的仓库。

## 目录规则

- **Mod 专属内容放 `Shen-Yi-Pin/`**：成品包、图标母图、工程与验证/发布脚本、Mod 专属文档、测试与交付物都在这一个目录里。
- **公共内容放根目录**：跨 Mod 共用或与具体 Mod 无关的文档放 `docs/`，公共工具放 `tools/`。
- 本机相关配置（如 `mod-project.local.json`、SDK 路径）与 `docs/` 文档默认**本地维护、不入库**。

## 目录说明

| 目录 | 内容 |
|---|---|
| [`Shen-Yi-Pin/`](./Shen-Yi-Pin) | 神一品 Mod 开发工程：`package/com.tomori77.shenyipin/`（成品包）、`assets/icons/`（图标母图）、`tools/`（验证/发布/功法创建器/设计展示）、`docs/`（Mod 文档）、`Two_test/`（测试与交付物）。详见其 `README.md`。 |
| [`Item-Editor/`](./Item-Editor) | 道具编辑器 Web 版：按词条拼装创建新道具并导出/写入 Mod，启动方式见 `启动.bat` 与 `docs/README.md`。 |
| [`Mod-Editor/`](./Mod-Editor) | Mod 编辑台 Web 版：面向 Mod 作者，打开现有 Mod 包修改道具、功法层数与招式效果/数值、坊市货签；首次打开自动备份到同级 `Mod-Editor-备份/`，之后每次进入提醒。详见其 `README.md`。 |
| `docs/` | 公共文档：口袋修仙 Mod 制作总结、招式效果速查、确认可行路径参考、全 Buff 一览、存档影响、战斗机制总结，以及 `Reference/`（SDK 快照）、`归档/`、`其它/`、`图片/`、`游戏原图/`。 |
| `tools/` | 公共工具：`Upload/`（SteamCMD 工坊上传环境）、`BiRefNet_HR-matting/`（图标抠图）。 |

## 工作方式

- 单一仓库、单一分支 `main`。
- 提交时把改动限定在对应目录内：Mod 专属改动放 `Shen-Yi-Pin/`，公共改动放 `docs/` 或 `tools/`。
- `Shen-Yi-Pin/` 内保留其自身的 `README.md`、`AGENTS.md` 与 `.gitignore`；开发、验证、发布流程按该目录文档操作。
- 不提交本机路径配置、`docs/` 本地文档、Steam 工坊上传缓存与大体积模型/虚拟环境。
