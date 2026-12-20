# Bolter v0.2.0

**English** · [简体中文](README.zh-CN.md) · [Setup and commands](docs/guide.en.md) · [Changelog](CHANGELOG.md)

Bolter is a desktop assistant for Feishu project groups. Find the video someone shared last week, check why the team changed a decision, or turn a discussion into tasks that teammates can claim in chat.

One person runs the app on a Mac and pairs a Feishu bot. Everyone else works in Feishu. Each linked group has its own tasks, decisions and saved files.

![Bolter’s local demo showing three tasks with their status, assignee and due date](docs/tasks.en.png)

## Try it locally

Use Node.js 26.11.1 and pnpm 12.14.0 in the repository root. The desktop build has been tested on Apple silicon.

```sh
git clone https://github.com/founderlin/Botler.git
cd Botler
pnpm install --frozen-lockfile
pnpm dev
```

On first launch, enter `Review the sample photos`, choose **Chen** and click **Preview → Simulate sending**. Open the task and select **Claim → Start → Submit → Approve**. Switch to **All** to see the completed task. This exercise works without a Feishu app or a ChatGPT account.

## Use it in Feishu

1. In **Connections → Feishu**, follow the [setup guide](docs/guide.en.md#connect-feishu) to enable message events and card callbacks for an internal Feishu app.
2. Send the pairing command privately to the bot, click **验证卡片**, then mention the bot in a group with `设为项目群`. Wait for confirmation in that group.
3. For summaries and draft extraction, the paired owner signs in under **Settings → Model & usage** and selects a Codex model.

The desktop supports English and Chinese. Feishu commands and card labels use Chinese. In a group, select the bot from Feishu’s @ menu before sending a command.

| Send in Feishu | What happens |
| --- | --- |
| `最近的视频在哪儿？` | Find the latest visible video. Open the original message, forward it to your DM or save it to **Files**. |
| `总结昨天群里的讨论` | Get a summary with the time range and the number of messages used. |
| `整理最近2小时` | Review suggested tasks and decisions privately. Edit, discard or confirm each one. |
| `派给 陈屿 复核样片` | Preview an assignment. Replace 陈屿 with a group member. Sending a mention requires confirmation. |
| `待接手` · `逾期` · `决定` · `历史` | Look up shared tasks and decisions for this group. |

Group questions get group replies. DMs stay private by default. Only the paired owner can request AI, search chat history for files or approve a notification. Assignees can claim tasks, report blockers and submit work for review.

## Data and model access

- Keep the Mac awake and Bolter running. Closing the window leaves the bot online. Quitting the app stops it.
- Bolter stores project records in local SQLite. File search and participant counts use Feishu data without sending it to the model.
- AI requests use the owner’s ChatGPT subscription. Discussion questions include up to 40 visible text messages, with an 8,000-character budget shared with the question. The model has no local tools. Bolter never falls back to a paid API key.

## Check and package

Run `pnpm verify` to check the lockfile, run TypeScript, lint and tests, and build and test the desktop in both languages.

```sh
pnpm verify
pnpm package:mac
```

On Apple silicon the local development build is `release/mac-arm64/Bolter.app`. See the [operator guide](docs/guide.en.md) for permissions, signing, storage and troubleshooting.

## Project

[Desktop](apps/desktop/) · [Feishu integration](packages/feishu/) · [Project records](packages/core/) · [Codex integration](packages/agent/) · [Contributing](CONTRIBUTING.md)

The GitHub repository is named Botler. The app is named **Bolter**. This repository retains the history and attribution of [Pi Bot](https://github.com/pibotspace/PiBot).

[Apache License 2.0](LICENSE) · [Attribution](NOTICE) · [Third-party notices](THIRD_PARTY_NOTICES)
