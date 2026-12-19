# Bolter v0.2.0

一个项目群，两页。负责人在飞书接手和回执，项目负责人在桌面查看任务、确认决定。旧版 Botler 继续独立运行，两个项目不共用数据库。

## 第一次体验

1. 打开应用程序里的 `Bolter.app`。在本机示例里填入「周五前复核样片」，选陈屿，点纸飞机预览，选「模拟通知」。
2. 点开新任务，依次点「接手」「开始处理」「反馈阻碍」，填入「少一张夜景」，再点「开始处理」「提交验收」「验收通过」。切到「全部」能看到已完成的记录。
3. 到「决定」保存「首批样机先做现场试用」并填原因。点开后更新一次，再点「版本记录」查看上一版。
4. 用 ⌘Q 退出后重新打开，确认示例任务和决定仍在。关闭窗口会让 macOS 版留在后台，点 Dock 图标即可重新打开。
5. 在「设置」选择「使用本机 ChatGPT 登录」或单独登录 ChatGPT。若已显示脱敏账号可直接继续。输入「陈屿周五前复核样片。决定先现场试用，原因是需要测试夜间光线。预算待定。」点「整理」。这一步才发起真实推理。检查每条草稿，再分别保存或忽略。确认订阅用量时以自己的 [ChatGPT 用量记录](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan)为准。

## 连接真实飞书

- 准备企业自建应用，启用机器人、长连接，订阅消息事件 `im.message.receive_v1` 和卡片回调 `card.action.trigger`。发布后把机器人加入一个项目群。避免旧版与本版同时消费同一个应用的长连接事件。
- 应用身份需开通 `im:message.p2p_msg:readonly`、`im:message.group_at_msg:readonly`、`im:message:send_as_bot`、`im:chat:read`、`im:chat.members:read`。读取可见群历史还需要 `im:message:readonly`、`im:message.group_msg`。权限不足可在私聊直接粘贴文本。参见[飞书历史消息接口](https://open.feishu.cn/document/server-docs/im-v1/message/list)。
- 在「设置」填 App ID，复制 App Secret 后点「粘贴密钥并连接」。密钥由本机读取并通过系统安全存储加密，请勿发到聊天或粘到应用 ID 输入框。复制其他内容覆盖剪贴板。密钥无法读取或失效时不会保存新配置。
- 私聊机器人发送界面显示的「绑定 8 位数字」，十分钟内有效。本人在目标群 @ 机器人发送「设为项目群」。此时会进入真实项目，不导入示例数据。断开后保留旧项目在本机的记录，重新连接会建立新的独立项目。
- 本人私聊「派给 陈屿 周五前复核样片」或在群里 @ 机器人发「整理最近2小时」。草稿只发到本人私聊，30 分钟内可改、忽略或保存。只有「保存并 @」或另行确认通知、提醒才会 @ 负责人。成员可在群里 @ 机器人查询「任务」「待接手」「逾期」「决定」「原因 关键词」「历史」。私聊决定仅本人可查。
- 本人可发「决定 结论｜原因」「替代 记录ID 新结论｜原因」「失效 记录ID」「提醒 任务ID」。提醒需二次确认，同一任务 24 小时内至多发一次。送达状态不明时请到群里核对，程序不会自动补发。
- 私聊发送飞书妙记链接时只尝试应用有权访问的文字记录。涉及 `minutes:minutes.transcript:export` 的[妙记接口](https://open.feishu.cn/document/minutes-v1/minute-transcript/get)若要求个人用户授权，本预览需直接粘贴转写文字。

## 数据和权限

- macOS 数据位于应用支持目录下的 `Bolter 2/bolter.sqlite`。本机示例与真实项目用独立项目标识隔离。登录和飞书密钥仅由本机主进程处理。使用本机登录只读取当前有效的 ChatGPT OAuth，不修改 Codex 凭据。账户变更或失效后需重新授权。
- 只有本人能发起整理。推理使用固定的 Codex 订阅端点，界面选择模型，默认每天最多 10 次，按北京时间计算，失败请求计入本地尝试次数。最多读取一次返回结果中的 40 条可见文字，每条最多 500 字符，总计 8,000 字符。无工具调用，无 API key 回退。模型只能提出草稿。
- 真实项目的卡片操作会验证用户、群、消息和版本。SQLite 记录发送前状态、回执、事件去重及有限审计信息。退出应用会停止机器人。

## 开发与复验

项目独立使用 Node 26.11.1、pnpm 12.14.0。命令均在本目录执行。

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm dev
```

`pnpm check` 运行严格类型检查、Biome、Vitest、构建和 Electron 界面测试。界面测试使用临时数据目录，禁止访问外部网络。

在 Apple Silicon Mac 上执行 `pnpm package:mac`，生成 `release/mac-arm64/Bolter.app`。运行 `release/mac-arm64/Bolter.app/Contents/MacOS/Bolter --smoke` 验证成品。只使用本机临时签名，未做 Apple 公证。应用通过 Electron 打包，运行无需另装 Node.js 或 pnpm。
