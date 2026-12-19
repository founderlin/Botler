# Botler v0.2.0

飞书 + Codex · 桌面开发版 · [单群团队助理内测](docs/guide/zh/Botler-飞书团队助理.md)

**[中文使用指南](README.zh-CN.md)** · [安装与运行](README.zh-CN.md#从源码运行) · [飞书接入](README.zh-CN.md#在飞书里做什么) · [常见问题](README.zh-CN.md#常见问题)

**Botler 是面向飞书的桌面工作助手。** 在群里 @Botler 回顾讨论，或在电脑上让 Codex 整理已授权的日程、群消息和妙记。确认要跟进的事项后，Botler 在本机记录期限、等待条件和草稿。

Botler 基于上游的 `ab5b2f18`，以独立 macOS 桌面应用运行。安装包内含 Electron、Brain 和模型接入。工作库与账号使用独立的本机目录。今日简报可以直接登记委托，模型授权后可预填，离线时可以手动填写。

![首次启动时的今日简报](docs/guide/images/botler/empty.png)

## 首次连接

打开「设置 → Codex」，通过 ChatGPT 登录，选择模型。打开「插件 → 飞书」，填写自建应用的 App ID 和 App Secret，按提示发布并私聊机器人，在桌面核对配对码。这里可以设置自己的称呼，并核对每个飞书群对应的 Bot。要回顾加入群聊前的讨论，在已启用群的「设置」中填写机器人入群时间，点「验证并保存」。核验只显示可读文字条数和时间范围，不发群消息。

在群内 @Botler 请求总结时，Botler 会按需读取当前群可见的文字，交给 Codex。群成员能看到回复。本人账号的日程、群历史和消息发送可一次授权，发送前需确认。

[飞书个人账号使用说明](docs/guide/zh/Botler-飞书个人账号.md) · [权限清单与 MCP 映射](docs/guide/zh/Botler-飞书权限清单.md) · [版本说明](apps/desktop/release-notes/0.2.0.json)

在输入框点「+」附上文件、图片或会议记录。需要手动登记工作时，打开「待办 → 新建委托」。点「体验示例」可演练 A 样机和二号线 OCR 排期。两组数据分开保存。点左上角的示例标记返回自己的工作。

[飞书 MCP 模块](packages/feishu-mcp/src/index.ts) 通过[通用办公聊天接口](packages/messaging-mcp/README.md)接入 Botler。当前使用进程内 MCP，没有额外的服务地址、密钥配置或安装步骤。

「计划」会根据工作期限、预计用时和可用时段给出建议。在示例中先为 OCR 核稿预留 16:00，再点「模拟临时会议」，检查 17:00 备选。确认之前原预留不动。个人工作默认使用手工模拟，日历和妙记可合并授权。

「例行任务」保留工作台侧栏。可以查看今天的时间轴、运行记录，或暂停和恢复自动跟进。「体验示例」内的试运行只在当前页面模拟。

## 本地开发

使用项目的 Node 26.11.1 和 pnpm 12.14.0。可通过 nvm 或 mise 在项目内切换 Node。

本仓库保留 Pi Bot 的提交历史。原项目的 5 份 GitHub Actions 配置存放在 [上游工作流目录](.github/upstream-workflows/)，当前未启用。在为 Botler 配置独立的签名、发布目标和审核流程前，推送标签只用于标记源码版本。

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm verify
PIBOT_SIGN_IDENTITY=adhoc pnpm package:mac:arm64 --dir
```

正式包默认使用 `~/Library/Application Support/Botler`，开发模式使用 `~/Library/Application Support/Botler Dev`。使用 `PIBOT_DATA_DIR` 可为自动化和试用指定另一个 Botler 测试目录。首次启动直接进入空的今日简报，模型与系统权限可随后配置。

## 使用指南与许可

[中文使用指南](README.zh-CN.md) · [首次使用](docs/guide/zh/01-getting-started.md) · [用户手册](docs/guide/README.md) · [对外连接说明](docs/privacy/zh/outbound-connections.md)

Botler 基于 [Pi Bot](https://github.com/pibotspace/PiBot) 独立开发，采用 [Apache License 2.0](LICENSE)。原项目署名见 [NOTICE](NOTICE)，第三方许可见 [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES)。
