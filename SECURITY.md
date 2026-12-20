# Security policy

## Reporting a vulnerability

Report security concerns privately to the maintainers. Use **Security → Report a vulnerability** on this repository when available. Avoid posting sensitive details in public issues or pull requests.

Include the Bolter version, platform, reproduction steps, expected behavior and observed impact. Use a sample project with invented data. Exclude App Secrets, tokens, pairing codes, private message links, team conversations and database files.

## Areas to check

- Access to a different project, private record or account.
- A forged, stale or repeated event, an unauthorized mention or a duplicate notification.
- A model response, file or message that causes an unconfirmed action.
- Credentials appearing in the renderer, logs or requests to an unintended service.
- A saved attachment escaping its project folder or opening without a user action.

## Version

Use the latest source on the default branch for reproduction. Run `pnpm verify` to exercise the simulated integrations and isolated desktop tests. The development app can reconnect to existing accounts on a normal launch.
