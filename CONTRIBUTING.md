# Contributing to Bolter

Thank you for helping. Issues and pull requests are welcome.

## Before you start

- Read [AGENTS.md](AGENTS.md) for the TypeScript, Electron, testing and security requirements.
- Report bugs with the version, platform, steps to reproduce and expected result.
  Reproduce with sample data before including any screenshots.
- For a new feature, dependency or protocol change, open an issue to discuss the approach.
- Report security issues privately as described in [SECURITY.md](SECURITY.md).

## Development

Run the checks from the repository root.

```sh
nvm use
pnpm install --frozen-lockfile
pnpm verify
```

`pnpm dev` launches Bolter with the current user's real data. Use `pnpm smoke` for an isolated
desktop run. Tests never use the real network, real keys or your real user directory. New UI text goes
through `packages/i18n` in Chinese and English in the same change. Use colours from the
`packages/ui` theme tokens.

## Pull requests

- Keep a pull request to one topic. Describe the change and its motivation. Include a reproduction
  and the cause for bug fixes.
- Write the subject in English using `type(scope): subject`, then explain the change (for
  example `fix(chat): forwarding many messages no longer fails on attachments`). A new
  third-party dependency is justified in the commit message.
- CI must pass. A maintainer reviews every change before it is merged.
- Never commit secrets, `.env` files or local paths.

## Developer Certificate of Origin

Sign off each commit under the [Developer Certificate of Origin 1.1](https://developercertificate.org/).
This certifies that you wrote the change or have the right to submit it under the project’s
Apache-2.0 license. Use `git commit -s` to add the sign-off line.

```
Signed-off-by: Your Name <you@example.com>
```

Use your real name or an established identity, and an email you can be reached at. Pull requests
with commits that are not signed off cannot be merged.

## Code of conduct

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
