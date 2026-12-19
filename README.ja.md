# Botler 0.1.0

今日のブリーフから、判断が必要な仕事や下書きを確認するデスクトップアプリです。最初は空の作業領域で起動します。

[Botler](README.md) · [中文](docs/guide/zh/01-getting-started.md) · [English](docs/guide/en/01-getting-started.md)

![Botler](docs/guide/images/botler/empty.png)

## できること

- **Bot とロール。** 名前、ロール (開発者、リサーチャー、ライター、翻訳者など)、独自のモデル、スキル、権限、メモリを持つ Bot を作成できます。
- **ダイレクトチャットとグループチャット。** グループにはコーディネーターがいて、計画を立て、メンバーに手順を割り当て、結果を取りまとめます。計画は実行前にあなたが確認します。
- **作業フォルダーと変更。** Bot はあなたが選んだフォルダーの中で作業します。すべての変更が一覧表示されてレビューでき、macOS では自動チェックポイントから復元できます。
- **承認と権限。** すべてのツール呼び出しは 1 つのポリシーエンジンを通ります。コマンドはサンドボックス ([`@anthropic-ai/sandbox-runtime`](https://github.com/anthropics/sandbox-runtime)) で実行され、承認、コマンド、外部に送信されるものはすべて監査ログに記録されます。
- **ルーティンと ToDo。** スケジュール、フォルダー、接続をトリガーとするタスク。
- **接続。** アプリ、MCP サーバー、スキル、ナレッジベース。
- **モデル。** Ollama によるローカルモデル、OpenRouter、ご自身の API キー、対応しているサブスクリプションでのサインイン。
- **その他のデバイス (任意)。** Android アプリ、他のコンピューターやサーバー上のランナー、セルフホストできるリレー、ACP 経由でのエディターからの利用。

Botler は macOS 13 Ventura 以降、Windows 10 / 11、64 ビット Linux で動作します。テレメトリはなく、Botler 自身のサーバーがあなたのチャットやファイルを受け取ることはありません。選択したモデルプロバイダー以外に接続するのは、アップデートの確認、Bot が使用する Web サイトと検索、そしてあなたが有効にした機能 (スマートフォン、ランナー、接続) のみで、それぞれ事前に説明されます。すべての外部への接続については [docs/privacy](docs/privacy/en/outbound-connections.md) を参照してください。


## リポジトリ構成

| パス | 内容 |
|---|---|
| `apps/desktop` | Electron アプリ (メインプロセス、レンダラー、パッケージング) |
| `apps/mobile` | Android アプリ (React Native + Expo) |
| `apps/relay` | スマートフォンとランナーの接続用リレー (Cloudflare Worker) |
| `apps/runner`, `apps/cli` | ヘッドレスランナーとコマンドラインのエントリーポイント |
| `apps/plugins` | 同梱プラグイン (MCP とスキルのいずれかまたは両方) |
| `packages/teams/builtin` | オフラインで使うために同梱されたロールとグループ。完全なロールライブラリは [pibot-roles](https://github.com/pibotspace/pibot-roles) にあります |
| `packages/*` | 頭脳とその機能 (5 つのレイヤー)。[AGENTS.md](AGENTS.md) を参照してください |
| `docs/guide`, `docs/privacy` | ユーザーガイドと外部接続に関する説明 |
| `tests`, `tools` | エンドツーエンドのテストスイート、フェイクモデル、開発ツール |

エージェントカーネルは [pi](https://github.com/earendil-works/pi) で、npm の依存関係としてバージョンを固定し、`packages/agent` でのみ使用しています。頭脳は Electron に依存しないため、同じコードがヘッドレスでも動作します。


## ライセンス

[Apache License 2.0](LICENSE)。帰属表示については [NOTICE](NOTICE) と [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES) を参照してください。
