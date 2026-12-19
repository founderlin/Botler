# Botler 办公聊天 MCP 接入

用户在桌面问「今天下午有哪些会」，Codex 请求查询日历。Botler 先核对当前会话、模型、账号和日历授权，再给出审批卡。本人批准后，查询结果才进入对话。直接在飞书工作台查看时无需模型。

## 接入分工

| 位置 | 职责 |
| --- | --- |
| [messaging-mcp](src/index.ts) | 统一的 `MessagingModule` 和 `MessagingTool` 接口，处理 MCP 工具发现、调用、超时、取消、输入输出校验和错误脱敏 |
| [feishu-mcp](../feishu-mcp/src/index.ts) | 对接飞书 OpenAPI，管理个人 OAuth、群消息、联系人、日历、会议室和妙记。按已核验的身份构造工具集 |
| [channels](../channels/src/brain/adapters/feishu.ts) | 持有机器人长连接，处理入站事件、配对、群对应和回复。群历史查询绑定当前群和时间窗 |
| [botler](../botler/src/feishu-tools.ts) | 把可交给 Codex 的查询接入策略、审批和审计。工作台通过原有 RPC 访问同一模块 |
| [brain-app](../brain-app/src/index.ts) | 组装产品启用的通讯适配器，当前只启用飞书 |

每个请求通过 SDK 的 `InMemoryTransport` 连接独立的 MCP 客户端和服务端，结束时关闭两端。没有外部监听端口。应用密钥和用户令牌留在宿主中。认证、断开、最终确认和排期器的私人工作块预留由宿主控制。

[权限表](../../docs/guide/zh/Botler-feishu/mcp-permissions.json)列出 13 项操作。个人身份有 8 项查询和 4 项写入预览。机器人身份有 1 项当前群历史查询，仅由已验证的群消息入口或入群时间核验调用。个人令牌不能用于群内自动回复。Codex 仅可在本机本人主对话提出个人查询，每次重新审批。妙记还要绑定具体来源。

## 添加下一个平台

1. 新建独立平台包，依赖本包和共享契约。把平台字段、OAuth、分页、错误映射和 API 请求放在平台包内。需要收消息时，另实现 `ChannelAdapter` 并在产品组装处注册。
2. 按已验证身份构造 `MessagingModule`。每个工具声明带平台前缀的唯一名称、说明、操作类型、严格的 Zod 参数和结果，以及接收取消信号的处理函数。账号、凭据和已验证群由宿主注入。不同身份分别构造模块。
3. 桌面使用 `callMessagingTool`。对模型开放的操作还要在契约中声明工具，在产品目录注册，并通过 `provideToolPolicyFor`、审批卡和 `ctx.tools.executor` 绑定本次范围和授权版本。缺授权、撤权或切换身份时拒绝，不切换身份重试。
4. 写入操作只返回待核对的预览。飞书的确认票据绑定账号、原草稿与授权，限两分钟内使用一次。确认由桌面 RPC 消费，回执不明时先核对平台状态。
5. 用本地假数据验证工具发现、越权输入、取消、撤权、分页和重复确认。可运行 `pnpm exec vitest run packages/messaging-mcp/test packages/feishu-mcp/test packages/botler/test packages/channels/test --maxWorkers=1`。
