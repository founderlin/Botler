# Bolter v0.2.0 guide

**English** · [简体中文](guide.zh-CN.md) · [Overview](../README.md) · [Changelog](../CHANGELOG.md)

Keep Bolter running on one Mac. The person who pairs their Feishu account is the **owner**. Other members use task cards and look up shared records in their own group. The desktop supports English and Chinese. The examples below use the Chinese commands and button labels that the Feishu bot accepts.

## Try a local project

Start with [the source build](#build-and-test) or open `Bolter.app`. On a new installation, **Local demo** opens with sample data.

1. Enter a deliverable, choose **Chen**, then choose **Preview → Simulate sending**. No Feishu message goes out.
2. Open the task. Use **Claim → Start → Report blocker**, describe the missing information, then **Start → Submit → Approve**. Select **All** to see the completed task.
3. Under **Decisions**, record an agreement and a reason. Revise it and check **Version history**. Quit with ⌘Q and reopen Bolter to verify that your changes persist.
4. To try real extraction, open **Settings → Model & usage** and select **Use local ChatGPT login** or **Sign in with ChatGPT**. Choose a model. Under **Tasks → Extract drafts**, paste sample notes and click **Generate drafts**. Even in the demo, this step sends text to ChatGPT. Review each proposal before saving.

Use ⌘N to focus the input, ⌘F to search and ⌘, to open settings. Pasting multiple lines opens the draft editor. Click **Generate drafts** or use ⌘Enter to submit the text. Switching projects clears the draft editor.

## Connect Feishu

### Configure the app

Create an internal app in the [Feishu developer console](https://open.feishu.cn/app) and enable its bot. Open **Connections → Feishu → Feishu permissions and events** in Bolter. Copy the basic permissions or choose **Copy with history**. Import them as **app permissions**. User permissions alone cannot authorize the bot.

| Purpose | App scopes |
| --- | --- |
| Receive DMs and mentions, reply as the bot | `im:message.p2p_msg:readonly`, `im:message.group_at_msg:readonly`, `im:message:send_as_bot` |
| Verify group identity and membership | `im:chat:read`, `im:chat.members:read` |
| Show a temporary typing reaction | `im:message.reactions:write_only`. Replies still work without it. |
| Read [visible history](https://open.feishu.cn/document/server-docs/im-v1/message/list) for summaries, participant counts and file search | `im:message:readonly`, `im:message.group_msg` |

1. Enter the App ID in Bolter. Copy the App Secret from Feishu, click **Paste secret & connect**, then replace the clipboard contents. The desktop main process reads and encrypts the secret. Never send it in chat.
2. Keep Bolter connected. In Feishu, configure a long connection for the message event `im.message.receive_v1` and the card callback `card.action.trigger`. Publish the settings and invite the bot into a test group. Avoid running multiple listeners for the same Feishu app.
3. DM the exact `绑定` command and eight-digit code displayed in Bolter within ten minutes. Click **验证卡片** in the DM to test the callback. Send `检查连接` privately for another card.
4. In the group, choose the bot from the @ menu and send `设为项目群`. Look for **本群已设为项目群** in that group. Mention the bot with `任务` to check the connection without creating a task.

### Choose a project and audience

Repeat step 4 for each additional group. The owner can also click **设为项目群** on the welcome card within ten minutes of the first mention. Bolter waits for confirmation before using that group’s history.

- Use the project menu in the desktop sidebar to change the desktop view.
- DM `项目群` to list groups, then `切换项目群 2` to select a group by number. The DM and desktop selections are independent. Existing cards still refer to their original project.
- Group questions are answered in the same group. DMs stay private unless the owner explicitly requests a group answer, for example `在「样机项目」回答：任务`. An ambiguous destination produces a private prompt. A public answer only includes that group's shared records.

## Review discussions and track work

| Owner request | Result |
| --- | --- |
| `总结昨天群里的讨论` | A summary of visible text with the time range and message count. The default window is 72 hours. |
| `过去3天有哪些人参与了讨论？` | A list of participants, including people who sent images. This uses sender IDs without a model request. |
| `整理最近2小时` | Private drafts of tasks and decisions. Open questions may appear in the originating chat. |
| `派给 陈屿 复核样片` | A task preview. Replace 陈屿 with a member's name. Append `截止 YYYY-MM-DD` to set a due date. |
| `决定 先试用｜验证夜间效果` | A decision draft with its rationale. Decisions created privately stay private. |
| `替代 ID 新结论｜原因` or `失效 ID` | A proposed revision or expiry. Replace ID with the record ID. The earlier version stays in history. |
| `提醒 ID` | Review a reminder for a previously sent task. Sending requires confirmation. Each task allows one successful reminder per 24 hours. |

**Review before sending.** Draft cards expire after 30 minutes. Check the project, assignee, deliverable, due date and visibility. Choose a member again if a name is ambiguous or missing. **仅保存** saves without notifying anyone. Shared records still appear in group queries. **保存并 @** posts a task card and mentions the assignee.

**Complete a task.** The assignee clicks **接手** to claim it, **开始处理** to start, **反馈阻碍** to report a blocker or **提交验收** to submit. The owner clicks **验收通过** to mark it complete. Members may query `任务`, `待接手`, `逾期`, `决定`, `原因 关键词` and `历史` for their group.

For [Feishu Minutes](https://open.feishu.cn/document/minutes-v1/minute-transcript/get), send a meeting link privately. If the app cannot export the transcript or Feishu requires a user grant, paste the transcript into the draft editor.

## Find a file or original message

The owner can ask in the group or by DM. Use `「样机项目」找视频` to search one named group without changing the DM selection. Try `找上个月的图片` for last month’s images, `找文件 验收` for files matching 验收, `找11月3日的云文档` for documents shared on November 3, `找链接 example.org` for a URL or `找消息 报价` for a message.

- Search matches visible names, filenames, captions, text, document titles and URLs. It flags matches from the same sender’s adjacent messages within 90 seconds. It does not run OCR, inspect video frames, read document bodies, crawl links or send files to a model.
- Search starts with the newest visible messages. A request scans up to 40 pages of 50 messages, including accessible threads, with a time budget of about 20 seconds. Narrow the dates when results are partial. Dates use Beijing time. A “latest” request returns one result, otherwise up to three.
- If a shared Feishu document has no label, Bolter can request its title using [Drive metadata](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/reference/drive-v1/meta/batch_query) (`drive:drive.metadata:readonly`) or [Wiki node information](https://open.feishu.cn/document/ukTMukTMukTM/uUDN04SN0QjL1QDN/wiki-v2/space/get_node) (`wiki:node:read`). The app also needs access to the resource. Search by date or type if a title is unavailable.

The group receives the time, sender and a jump to the original when available. The owner receives details privately. **查看原消息** opens the original message. **打开文档** opens a Feishu document. Within 30 minutes, choose **转到私聊** to [forward the original](https://open.feishu.cn/document/server-docs/im-v1/message/forward) or **存到 Bolter** to save a supported [attachment](https://open.feishu.cn/document/server-docs/im-v1/message/get-2) up to 100 MB or a document link.

Bolter checks the source and membership again before forwarding or saving. Open **Files** for the matching project to reveal a local file in Finder. Revoking the original message does not remove a copy already saved on your Mac.

## Data and model access

- On macOS the app stores project records in `~/Library/Application Support/Bolter 2/bolter.sqlite` and downloads in the adjacent `Files` directory. Development and packaged builds share this directory. The earlier Botler database is separate.
- To restore an existing connection after a signing change, open **Settings → General → Keychain access**. After a refusal, access can be requested again from Settings. Closing the window keeps Bolter running. Quitting stops the bot.
- The local login option reads a valid ChatGPT OAuth session without changing Codex credentials. Sign in again if the session expires or the account changes. Bolter uses the selected subscription model and has no API key fallback. **Calls today** counts attempts, including failures, in Beijing time. See your [ChatGPT plan](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan) for actual usage limits.
- The model receives the current question or the notes submitted for extraction. Discussion questions may include up to 40 visible messages, each limited to 500 characters, with a combined budget of 8,000 characters including the question. Excerpts may include timestamps and display names. The model cannot call local tools or send messages.
- SQLite stores project records, delivery state, event deduplication and audit entries. Answer receipts can include model names and token counts. The audit log omits question and answer bodies and credentials.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| The bot is in the group but silent | Keep the Mac awake. Check the desktop connection, owner pairing, actual @ mention and group confirmation. |
| Chat works but buttons do nothing | Publish the long-connection card callback. DM `检查连接` and click the new card. |
| The bot cannot see messages you can read | Check app-level history permissions and group visibility. Try a narrower time range. |
| A notification has an uncertain receipt | Check the original group before taking action. Bolter avoids replaying an uncertain send. |
| The App Secret changed | Use **Manage connection → Paste new secret & reconnect**. Disconnecting unlinks all groups and leaves old records on the Mac. A fresh connection starts a separate project. |

## Build and test

Use Node.js 26.11.1 and pnpm 12.14.0 from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm dev
```

Skip the last command for an isolated check. `pnpm verify` covers installation, type checking, linting, Vitest, the build and Chinese and English Electron smoke tests. The smoke tests use temporary storage with external network requests blocked. A normal launch can restore real connections.

On Apple silicon, run `pnpm package:mac` and then `release/mac-arm64/Bolter.app/Contents/MacOS/Bolter --smoke`. The package uses an available Apple Development identity or an ad hoc signature. Rebuilding with an ad hoc signature can prompt for Keychain access again. This local build is not notarized.
