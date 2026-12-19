# Botler 中文使用指南

**桌面版 0.1.0** · [项目首页](README.md) · [飞书个人账号](docs/guide/zh/Botler-飞书个人账号.md) · [飞书权限清单](docs/guide/zh/Botler-飞书权限清单.md) · [版本说明](apps/desktop/release-notes/0.1.0.json)

周五要给客户演示，机械组还没确认支架尺寸，群里又接着聊了几十条。打开 Botler，你可以先回顾昨天的讨论，再把「等机械组确认尺寸」记进今日简报。等到需要你拍板或跟进时，再展开这项工作。

![首次启动时的今日简报](docs/guide/images/botler/empty.png)

## 第一次使用

1. 打开「今日简报」，点「体验示例」熟悉建议排期、冲突和待确认事项。示例与真实工作分开保存。
2. 切回个人工作区，点「新建委托」。写清这件事要交付什么、何时要、还在等谁。没有接入模型时可以手动登记。
3. 打开「设置 → 模型与密钥」选择模型。处理真实资料前，先核对模型服务商、工作文件夹和允许的操作。
4. 按需连接飞书。只想看本人的日程，可以先完成个人授权。希望机器人在群内回应，还需要完成群对应。

## 在飞书里做什么

| 场景 | 操作 | 可见范围与确认 |
| --- | --- | --- |
| 查看自己的日程 | 在「飞书 → 日程」切换日期，查看本人主日历 | 使用本人授权，按上海时间显示 |
| 约一次会议 | 填写主题、起止时间和参会人，按需勾选视频会议或选择会议室 | 先核对冲突，再确认创建。邀请与会议室回执需要单独核对 |
| 私下查看群消息 | 在「群聊与私信 → 我的群」选群、选日期，按需加载更多 | 只查本人可见的内容，筛选只覆盖已加载的消息 |
| 给群或个人发消息 | 选择群，或从群成员中选择一个人进入私信 | 发送前检查抬头、收件人和完整正文。回执不明时先到飞书核实 |
| 在群内总结讨论 | 从飞书的 @ 列表选中 Botler，写下具体问题 | 使用机器人身份。相关文字会交给所选模型，回复对群成员可见 |

### 绑定应用机器人

1. 在[飞书开发者后台](https://open.feishu.cn/app)启用应用机器人，按[权限清单](docs/guide/zh/Botler-飞书权限清单.md)选择需要的权限，订阅接收消息事件并发布。加入外部群时还要开启外部群共享。
2. 在「设置 → 设备与通讯 → 通讯软件」连接飞书。用自己的账号私聊机器人，在电脑上核对配对码。可在「我的飞书称呼」填写名字并保存。
3. 将机器人添加到目标群，在群里首次 @ 它。到电脑的「IM 群对应」核对群标识，选择 Botler，将状态设为「已启用」并保存。默认只有主账号能指挥。
4. 要以本人身份读日历或发私信，在「飞书 → 授权管理」分别授权。浏览器登录的身份要与已配对的账号一致。

### 回顾 Botler 入群前的记录

找到飞书显示的入群时间。在「IM 群对应 → 设置」填入上海时间，格式为 `YYYY-MM-DD HH:mm`，点「验证并保存」。这一步只显示入群那一分钟之前的可读文字条数及起止时间，不向群里发消息，也不调用模型。

确定适合在群内讨论后，可以这样问。

- @Botler 你能看到入群前的聊天记录吗？
- @Botler 总结昨天群里的发言，分开列出已定事项和待确认问题。
- @Botler 总结你入群前的聊天记录，只列出有明确日期的决定。

每次最多查 6 页，每页 50 条，从新到旧筛选，最多取 100 条用户文字，合计最多 16,000 字符。图片和附件不在此次文字回溯范围内。查到一部分记录不代表全群历史都可读。建议按日期缩小查询范围。

## 常见问题

| 现象 | 优先检查 |
| --- | --- |
| 升级后显示已保存的连接暂不可用 | macOS 上到「设置 → 通用」点「恢复连接」。系统确认后若仍未恢复，完全退出再重开 |
| 群里只提示确认或没有回复 | 核对电脑是否唤醒、飞书是否已连接、目标群是否已启用、发言人是否有指挥权，以及是否从群内 @ 列表选中了机器人 |
| 本人能看，机器人验证为 0 条 | 分别核对应用身份的群消息读取权限、群历史可见设置、填写的入群时间和消息类型 |
| 群内能回复，个人日程仍打不开 | 到「授权管理」核对本人日历权限，检查是否误选同手机号码下的另一个组织身份 |

## 从源码运行

仓库提供源码。本版已在 Apple Silicon Mac 上验证本机构建和启动。需要 Git、Node.js 26.11.1 和 pnpm 12.14.0。

```sh
git clone https://github.com/founderlin/Botler.git
cd Botler
git switch --detach v0.1.0
pnpm install --frozen-lockfile
pnpm dev
```

只看最新开发进度时，可直接使用 `main` 分支。正式版和开发版分别使用本机的 `Botler` 与 `Botler Dev` 数据目录。可用 `PIBOT_DATA_DIR` 指定独立测试目录。

| 命令 | 用途 |
| --- | --- |
| `pnpm build` | 构建桌面端 |
| `pnpm exec vitest run packages/channels/test/ packages/botler/test/ --maxWorkers=1` | 使用本地测试数据检查通讯与工作台 |
| `pnpm verify` | 合并前运行完整验证 |
| `PIBOT_SIGN_IDENTITY=adhoc pnpm package:mac:arm64 --dir` | 在 Apple Silicon Mac 上制作本机试用包 |

## 数据与权限

工作记录保存在本机。选择云模型、发起联网任务或使用飞书时，对应内容会按功能发送到相关服务。不要把令牌、应用密钥或聊天原文提交到仓库。详见[对外连接说明](docs/privacy/zh/outbound-connections.md)。

[飞书 MCP 权限映射](docs/guide/zh/Botler-feishu/mcp-permissions.json)用于后续开发和校验。当前桌面功能直接调用飞书接口。MCP 工具仍需单独实现、授权和验收。

## 仓库结构

| 路径 | 内容 |
|---|---|
| `apps/desktop` | Electron 应用（主进程、界面、打包） |
| `apps/mobile` | Android App（React Native + Expo） |
| `apps/relay` | 手机和执行端连接用的中继（Cloudflare Worker） |
| `apps/runner`、`apps/cli` | 无界面执行端和命令行入口 |
| `apps/plugins` | 内置插件（MCP 和 / 或技能） |
| `packages/teams/builtin` | 随应用打包、离线可用的角色和群；完整角色库在 [pibot-roles](https://github.com/pibotspace/pibot-roles) |
| `packages/*` | 大脑和各项能力，分五层，见 [AGENTS.md](AGENTS.md) |
| `docs/guide`、`docs/privacy` | 使用指南和对外连接说明 |
| `tests`、`tools` | 端到端验收、假模型和开发工具 |

agent 内核是 [pi](https://github.com/earendil-works/pi)，作为锁定版本的 npm 依赖，只在 `packages/agent`
里使用。大脑不依赖 Electron，同一份代码也能无界面运行。


## 许可

[Apache License 2.0](LICENSE)。署名见 [NOTICE](NOTICE) 和 [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES)。
