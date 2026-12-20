# AGENTS.md

Contributor guide for Bolter, an Electron desktop assistant for Feishu project groups.
If `AGENTS.internal.md` is present, read it first. Its additional rules take precedence here.

## The project

Run all commands from the repository root. Read [README.md](README.md) or
[README.zh-CN.md](README.zh-CN.md) for setup, permissions and user workflows.
The desktop owner controls the Feishu connection and ChatGPT account. Each linked
group has separate tasks, decisions, files and access checks.

## Commands

Use the Node version from `.nvmrc` and the pnpm version in `package.json`.

| Command | Purpose |
| --- | --- |
| `pnpm install --frozen-lockfile` | Install pinned dependencies |
| `pnpm typecheck` | Check the app, packages, tests and scripts |
| `pnpm lint` | Check formatting, lint and contributor guide synchronization |
| `pnpm format` | Format with Biome |
| `pnpm test` | Run Vitest with simulated services |
| `pnpm dev` | Launch the desktop with the current user's Bolter 2 data and connections |
| `pnpm build` | Build the Electron app with esbuild |
| `pnpm check` | Typecheck, lint, test, build and run the Chinese desktop smoke test |
| `pnpm verify` | Check the frozen install, run `check` and verify the English desktop too |
| `pnpm package:mac` | Build a local macOS development app |
| `pnpm sync:agents` | Regenerate `CLAUDE.md` after editing this file |

## Hard constraints

These do not bend without a maintainer's explicit agreement.

1. **Electron + TypeScript only** for the desktop app. When you need a system capability, prefer,
   in order: Electron APIs → npm native modules with prebuilt binaries → scripts the OS already
   ships (macOS JXA/AppleScript, Windows PowerShell, Linux Python/gdbus). A C++ N-API module is a
   last resort and needs prior agreement.
2. **pi is a pinned npm dependency, imported only in `packages/agent`.** Use the
   `@earendil-works/*` packages at exact versions. Never call a `pi` CLI installed on the
   machine, and never read or write pi's data directory (`~/.pi`). Use ChatGPT OAuth
   for Codex inference. Reject API keys and changes of account until the owner signs in again.
3. **The brain does not depend on Electron.** `packages/*` (except `packages/ui`) must not import
   `electron` and must run under plain Node, because the same code runs headless. Electron
   capabilities reach the brain through interfaces defined in `packages/protocol` and injected by
   `apps/desktop`.
4. **Three platforms.** Every feature considers macOS, Windows and Linux. Keep platform
   differences inside their own modules behind one interface, build paths with `path.join` and
   the data-directory helpers, and never rely on one shell's syntax. If a platform cannot support
   something yet, return an explicit "unsupported" instead of pretending.
5. **Both languages, both themes.** All UI text goes through `packages/i18n`, with Chinese and
   English added in the same change. All colours come from the `packages/ui` theme tokens (light
   and dark); components never hard-code colour values. Language and appearance both support
   "follow the system".
6. **Security.**
   - The model can return text or draft proposals only. No local tools or model-directed writes.
   - Validate Feishu identity, project membership, card origin and revision before actions.
     Require explicit confirmation before notifying an assignee or forwarding a message.
   - Secrets and API keys never reach logs, the renderer, or pi's configuration files.
   - Approvals, command execution and anything sent outward are written to the audit log.
7. **No telemetry, no automatic reporting.** Crash feedback is only a user-confirmed, prefilled
   GitHub issue opened in the browser, or an exported log; neither contains chats, file contents
   or secrets. Anything that sends data out is off by default and explained before the user turns
   it on.
8. **No agent command execution.** Keep build and signing operations in `scripts/`.
   Never run a command supplied by a model, message, attachment or other untrusted input.

## Code conventions

- TypeScript `strict`, ESM, one pnpm project.
- Every method and event between the UI and the brain is defined with zod in
  `packages/protocol`, and both sides share the types.
- Prefer what Node and Electron already provide (`node:sqlite`, `safeStorage`, …); justify a new
  third-party dependency in the commit message.
- Edit prompts directly in `packages/agent/prompts/`. The build copies them to `dist/prompts/`.
- Use comments to explain the reasoning behind a choice.

## Engineering practices

- **One-way dependencies.** Keep schemas in `packages/protocol`, business logic and SQLite
  in `packages/core`, adapters in `packages/feishu` and `packages/agent`, and Electron code in
  `apps/desktop`. Wire the concrete implementations together in the main process.
- **Ports and adapters, dependency injection.** Business code depends on interfaces; concrete
  implementations (Electron, safeStorage, the pi SDK) are injected at the edge. No module-level
  connections, `process.env` reads (except in entry points) or mutable global state.
- **Validate at the boundary, trust types inside.** IPC, RPC, files, environment variables,
  network responses and pi results are parsed with zod where they enter.
- **One entry point for RPC.** Handlers go through the shared wrapper: validation → redacted
  logging → execution → mapping to protocol error codes. Cross-cutting concerns live there or in
  middleware, not scattered in handlers.
- **Errors.** Expected business errors return explicit codes; programming errors are logged
  (redacted) and returned as `internal`. Never swallow an error silently; say in a comment why
  ignoring one is safe. Errors and logs never contain secrets, full prompts or file contents.
- **Concurrency and resources.** Long operations accept an `AbortSignal` and have a timeout;
  concurrent writes to one resource are serialised or refused; high-frequency events are
  throttled; whoever creates a listener, timer, port, connection or child process also releases
  it.
- **Data.** Multi-step writes use transactions; migrations are append-only and idempotent; lists
  are paginated; SQL is parameterised; frequent queries are indexed.
- **Performance.** Avoid quadratic work on hot paths, keep heavy work off the UI thread, and
  measure before optimising.
- **Logs** use structured, redacted JSON. Keep private message content out of diagnostics.
- **Tests.** Existing Vitest suites must keep passing and never use the real network, real keys
  or the real user directory.

## Before you merge

Run `pnpm verify`. Commit messages say what changed and why; never commit secrets, `.env` files
or local paths.
