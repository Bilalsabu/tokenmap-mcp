# Changelog

All notable changes to this project will be documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-30

### Added
- Local-first SQLite codebase index using Node.js built-in `node:sqlite` (zero native compilation).
- Incremental SHA-256 content-hash indexing with automatic pruning of deleted files.
- Multi-language symbol and import parser (TypeScript, JavaScript, Python, Go, Rust, Java).
- Token estimator and line-boundary budget truncation (`src/tokens.ts`).
- Configurable `.tokenmaprc.json` with Zod validation, allow/deny/ignore globs, and secret file protection.
- Safe `git` CLI context helper (`src/git.ts`) for branch, status, recent commits, and hot files.
- MCP server over stdio exposing 6 tools: `index_repository`, `search_symbols`, `retrieve_context`, `get_architecture_map`, `get_file_outline`, and `get_git_context`.
- CLI (`tokenmap`) with `serve`, `index`, `search`, `context`, `map`, `git`, `stats`, and `bench`.
- Architecture summary with module hubs and Mermaid dependency diagram export.
- Unit and integration test suite with Vitest and coverage thresholds.
- GitHub Actions CI, Dependabot, Dockerfile, and community templates.
