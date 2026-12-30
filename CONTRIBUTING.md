# Contributing to `tokenmap-mcp`

Thank you for considering contributing to `tokenmap-mcp`.

## Development Setup

Requirements:
- Node.js `>= 22.5.0` (uses built-in `node:sqlite`, no native C++ build tools required)
- npm `>= 10`

```bash
git clone https://github.com/Bilalsabu/tokenmap-mcp.git
cd tokenmap-mcp
npm install
npm run typecheck
npm run lint
npm run build
npm test
```

## Making Changes

1. Check existing issues or open a new issue describing the change before writing large PRs.
2. Create a feature branch (`feat/...`, `fix/...`, `docs/...`, `test/...`).
3. Follow Conventional Commits (`feat: add C# symbol parser`, `fix: handle windows paths`).
4. Add focused unit or integration tests for new behavior.
5. Verify `npm run typecheck`, `npm run lint`, `npm run build`, and `npm run test:coverage` pass locally.

## Good Areas to Contribute

- Additional language parsers in `src/parser.ts` (C#, Ruby, PHP, Kotlin, Swift)
- Improved import resolution for monorepos and path aliases (`tsconfig.json`)
- CLI output formatting and benchmarks
- Documentation and client setup guides (Codex, Claude Code, Antigravity, Cursor)

## Code Review Standards

- Keep changes minimal and focused on one issue per pull request.
- Disclose significant AI assistance transparently in the PR description if applicable.
- Never commit secrets, `.env` files, or generated SQLite indexes.
