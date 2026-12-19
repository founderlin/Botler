# Botler 飞书权限清单与 MCP 接入

要回顾机器人入群前的讨论，先确定以谁的身份查哪个群、哪段时间。**两种身份都已具备申请群历史所需的后台权限。** 从桌面版 0.1.0 起，可在已绑定的群内按需查询机器人可见的历史。个人工作台沿用本人授权按天查询。两种身份独立，不能根据一种身份的返回结果推断另一种身份的可见范围。

2026-12-19 在飞书个人版正式应用核对。按「身份 + Scope」计数，**应用身份 5 项已开通，用户身份 13 项已开通，另有 4 项可选权限未开通**。同一 Scope 在两种身份下单独授权。这里记录开发者后台的状态，个人账号是否已同意、令牌是否有效，以 Botler「插件 → 飞书 → 授权管理」为准。

| 文件 | 用途 |
| --- | --- |
| [飞书批量导入 JSON](Botler-feishu/scopes.json) | 仅含核对过的 18 项。可与「权限管理 → 批量处理 → 批量导入/导出权限」的导出结果比对。含敏感权限，在新应用中只选实际需要的项。 |
| [MCP 权限映射](Botler-feishu/mcp-permissions.json) | 13 个进程内 MCP 工具及所需权限组。清单用于校验，实际可用性取决于后台权限和当前授权。 |
| [个人账号使用说明](Botler-飞书个人账号.md) | 本人配对、授权、群对应和日常操作。 |

## 1. 应用身份

飞书用 `tenant_access_token` 识别机器人。群历史需要同时具备下表 `history` 的两项权限。获取机器人收到的私聊和获取本人的私人聊天记录是两种不同能力。

| 权限组 | Scope | 后台状态 | 用途与边界 |
| --- | --- | --- | --- |
| direct | `im:message.p2p_msg:readonly` | 已开通 | 接收发给机器人的私聊，支持本人配对 |
| mentions | `im:message.group_at_msg:readonly` | 已开通 | 接收用户在群中 @ 机器人的消息，已验证 |
| reply | `im:message:send_as_bot` | 已开通 | 机器人回复、发送消息、更新自己发送的卡片，已验证群内回复 |
| history | `im:message:readonly` | 已开通 | 调用历史消息接口的只读基础权限，本次新增 |
| history | `im:message.group_msg` | 已开通 | **敏感权限**，接收机器人所在群的普通用户消息、读取可见群历史，本次新增 |
| senderName | `contact:user.base:readonly` | 未开通 | 按 open_id 查询姓名，另受通讯录数据范围限制。缺失时可以用标识显示 |
| attachments | `im:resource` | 未开通 | 获取或上传图片、文件资源。读取消息中的文字不需要此项 |

**群范围**　授权作用于应用，可能覆盖机器人加入的多个群。现有[消息处理逻辑](../../../packages/channels/src/brain/inbound.ts)不会让普通消息直接触发任务。近期消息可能作为同群同话题的参考上下文，在有指挥权的人发起请求时交给模型。内存窗口最长 2 小时、每个窗口最多 20 条、每条最多 500 个字符。群对应与指挥权单独控制，开通读取权限不会给其他成员指挥权。

## 2. 用户身份

飞书用 `user_access_token` 识别本人。桌面端按 [FeishuScopes](../../../packages/botler-contract/src/feishu.ts) 的权限组合并请求尚未开通的权限，校验登录人与已配对的主账号一致。当前令牌保存在内存中，过期或退出后需重新授权。开通下面的权限不会自动读取消息、发送私信或发出会议邀请。

| 权限组 | Scope | 后台状态 | 用途与边界 |
| --- | --- | --- | --- |
| groups | `im:chat:read` | 已开通 | 列出本人可见的群，获取 chat_id |
| groups | `im:chat.members:read` | 已开通 | 按群列出成员，获取可用的 open_id |
| contacts | `contact:user:search` | 已开通 | 按姓名查人，外部联系人可能搜不到 |
| history | `im:message:readonly` | 已开通 | 本人查询群历史的只读基础权限 |
| history | `im:message.group_msg:get_as_user` | 已开通 | 与上一项一起使用，按所选群和日期获取本人可见的群消息 |
| send | `im:message` | 已开通 | 以本人身份发消息所需的基础权限 |
| send | `im:message.send_as_user` | 已开通 | 与上一项一起使用，向指定群或联系人发消息，每次核对后发送 |
| calendar | `calendar:calendar:read` | 已开通 | 定位本人主日历 |
| calendar | `calendar:calendar.event:read` | 已开通 | 查看日程、检查冲突、核对事件和参与人 |
| calendar | `calendar:calendar.event:create` | 已开通 | 在本人日历创建日程，可附飞书视频会议 |
| calendar | `calendar:calendar.event:update` | 已开通 | 改期、修改标题或添加参与人，邀请结果单独核对 |
| availability | `calendar:calendar.free_busy:read` | 已开通 | 读取指定参会人或会议室的忙闲，失败时不能推断为空闲 |
| minutes | `minutes:minutes.transcript:export` | 已开通 | 经确认导出本人指定且有权访问的妙记转写 |
| rooms | `vc:room:readonly` | 未开通 | 查找实体会议室，与创建线上会议分开 |
| cancel | `calendar:calendar.event:delete` | 未开通 | 取消本人单次日程，当前实现还要用 calendar 组复核原事件 |

当前未申请以本人身份读取他人私聊历史的 `im:message.p2p_msg:get_as_user`。个人账号的群历史读取与私信发送各有独立的授权组，不应互相替代。

## 3. Scope 之外的配置

| 配置 | 核对结果 | 后续操作 |
| --- | --- | --- |
| 机器人能力、应用可用范围 | 已启用，限定本人 | 新环境先完成配对，再核对本人身份 |
| 长连接及 `im.message.receive_v1` | 已验证连接、群 @ 和回复，后台已列出群消息权限 | 涉及外部群时检查可见范围，普通消息投递单独验收 |
| 对外共享 | 外部群已开启，外部单聊须所有者首次审核 | 加入外部群无需同时开放外部单聊 |
| 群对应 | 已核对目标群为已启用，只有已配对的主账号可指挥 | 新群按 chat_id 单独确认，不按同名匹配 |
| `card.action.trigger` | 未订阅 | 需要在飞书点击卡片触发操作时，再配置并验证回调。桌面确认可独立使用 |
| `application.bot.menu_v6` | 未订阅 | 自定义机器人菜单可选，@ 对话不依赖此项 |
| 本人 OAuth | 用户身份各组的实时状态由客户端查询 | 校验授权组、配对身份和失效状态。不得将令牌填入 MCP 配置 |

## 4. MCP 接入与验收

假设你说「总结开发群上周的决策和待办，只给我看」。工具与流程可以各自迭代。

| 层次 | 在这次任务中负责什么 |
| --- | --- |
| [Skill](https://agentskills.io/home) | 定义怎样整理讨论。按主题归并，区分提议与已定事项，提取负责人、期限和依据，缺失标为待确认。结果只给发起人 |
| [MCP](https://modelcontextprotocol.io/docs/learn/architecture) | 约定客户端如何发现工具、获取输入定义和调用工具。工具 `feishu_user_group_history` 接收群标识、日期和分页游标。MCP 也支持资源和提示模板，使用工具无需先安装 Skill |
| Botler | 把「上周」换成上海时区的日期范围，确认群和读取身份，执行权限检查、分页、去重和审计。只有获得允许的内容才交给模型 |
| 飞书 OpenAPI 与授权 | 本人授权通过后调用历史消息接口，飞书按身份与可见范围返回消息。模型和 Skill 都不能扩大可见范围 |

桌面通过进程内 MCP 查询飞书、生成写入预览。本人在桌面主对话批准后，Codex 可读取已授权的飞书内容。群内历史总结由已配对的主账号在当前群发起。桌面验证入口只返回数量和时间范围。上述跨客户端 MCP 流程和自动周报仍处于设计阶段。

用 `identity` 选择 `grants.tenant` 或 `grants.user`，再取 `requires` 列出的所有组，每组中的权限需要同时满足。两个身份都叫 `history`，缺权时应明确报告哪项缺失，禁止换身份重试。飞书后台快照只用于比对，运行时仍要检查授权、目标和调用者。

| 工具 | 实现位置 | 关键检查 |
| --- | --- | --- |
| `feishu_bot_group_history` | [机器人群历史查询](../../../packages/feishu-mcp/src/feishu-history.ts)，经[群消息入口](../../../packages/channels/src/brain/inbound.ts)调用 | 绑定群、主账号和目标 Bot 必须匹配。时间按上海时区计算，分页和字数均设上限，所查文本只作不可信参考 |
| `feishu_user_group_history` | [桌面历史查询](../../../packages/feishu-mcp/src/feishu-read.ts) | 指定群、上海时区日期、每页 50 条，按游标翻页。撤回和非文本消息保留状态 |
| `feishu_groups_list`、`feishu_group_members`、`feishu_contact_search` | 同上，按需查找目标 | 同名时展示标识供选择，不默认选第一项 |
| `feishu_message_send` | [消息预览与确认](../../../packages/feishu-mcp/src/feishu-desk.ts) | 核对本人账号、群或个人、完整正文。回执未知不自动重发 |
| `feishu_agenda`、`feishu_availability`、`feishu_rooms_search` | [本人日程](../../../packages/feishu-mcp/src/feishu-agenda.ts)及忙闲查询 | 查询工具只读。当前 calendar 组合授权包含写权限，MCP 只读版本宜拆出两个只读 Scope |
| `feishu_event_create`、`feishu_event_edit`、`feishu_event_cancel` | 日程预览与确认 | 确认前复查日程和冲突。日程已创建但邀请失败时保留事件 ID，避免重复创建 |
| `feishu_minutes_transcript` | [指定妙记导出](../../../packages/feishu-mcp/src/feishu.ts) | 确认来源和数据去向，未就绪与无权读取分别返回 |

**0.1.0 验收记录**　2026-12-19 在一个已获准并绑定的群里，桌面端用机器人身份读到了入群前的可见文字。重开设置后，入群时间仍然保留。核验未发群消息，未调用模型。这个结果只适用于该群当时的可见范围。

**真实账号验收（待验证）**　在获准的测试群用两种身份分别查询入群前后两个时间段，核对范围、分页状态和错误码。不将原文、个人标识或凭据写进仓库。若一方查不到，先核对群历史设置、查询范围及分页。

**调用边界**　现有 [RPC 入口](../../../packages/botler/src/capability.ts) 限桌面使用。Codex 的查询经过项目的策略、审批和审计流程。读操作限定数据范围，群消息只作参考，不能授权执行。写操作沿用先预览、再由本人确认的流程，确认票据绑定账号和草稿、两分钟内单次有效。模型不能自批。禁止以机器人身份在群里公开本人私有数据。

**维护**　飞书后台有变更时，将导出结果按身份与快照比对，只同步状态为「已开通」的项。同步更新此表、映射和核对日期。运行 `pnpm exec vitest run packages/botler/test/feishu-permissions.test.ts` 检查一致性。测试只读取仓库文件，不连接飞书。

**平台依据**　[历史消息接口](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/reference/im-v1/message/list) · [外部群及外部单聊限制](https://open.feishu.cn/document/develop-robots/add-bot-to-external-group?lang=zh-CN) · [接收消息](https://open.feishu.cn/document/server-docs/im-v1/message/events/receive) · [更新消息卡片](https://open.feishu.cn/document/server-docs/im-v1/message-card/patch) · [接收回调](https://open.feishu.cn/document/event-subscription-guide/callback-subscription/receive-and-handle-callbacks)
