# Orrery

Self-hosted orchestrator for AI coding agents: a Fastify server, a React UI and SQLite, run as one Docker container. See README.md for features and architecture.

## Commands
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run format:check`: run all four before opening a PR. `.github/workflows/ci.yml` lists the same steps.
- `npm run format` fixes formatting. `npm run build` builds server and UI.
- `npm run dev`: server with reload, UI with hot reload on :5173.
- One test file: `npx vitest run test/<name>.test.ts`.

## Layout
- `server/`: `engine/` (ACP agents, OpenAI-compatible engine, failover), `trackers/` (one adapter per provider, registered in `trackers/index.ts`), `mcp/` (gateway, read-only policy, OAuth), and one folder per feature (`runs`, `flows`, `monitoring`, `deploy`, `compare`, `e2e`).
- `web/src/`: the React UI. `web/src/components/ui` is generated and not linted.
- `test/`: Vitest suites. `assets/`: bundled agent and skill files.

## Rules
- Every MCP call goes through the gateway; keep its read-only and approval checks intact.
- Secrets are encrypted at rest and never sent to the UI.
- No real company, customer or personal data in tests or demo data. Use Contoso, Northwind, Acme.
- One change per PR, with tests.
- After adding a dependency on Windows, check `git diff package-lock.json`: npm strips the `libc` fields, so restore them.
- On Windows, about 11 tests in `test/compare-git.test.ts` fail for reasons unrelated to your change.
