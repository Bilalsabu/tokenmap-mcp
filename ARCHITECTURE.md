# Architecture

`tokenmap-mcp` is designed around a small, dependency-light pipeline that runs locally with no external services or native C++ build steps.

## Data Flow

```mermaid
flowchart LR
  CLI["CLI / MCP Client"] --> IDX["CodebaseIndexer (src/indexer.ts)"]
  IDX --> CFG["Config & Guards (src/config.ts)"]
  IDX --> SCN["Scanner (src/scanner.ts)"]
  SCN --> PAR["Language Parser (src/parser.ts)"]
  PAR --> STR["SQLite Store (src/store.ts)"]
  IDX --> TOK["Token Budgeter (src/tokens.ts)"]
  CLI --> GIT["Git Wrapper (src/git.ts)"]
```

## Module Responsibilities

| Module | Responsibility |
| --- | --- |
| `src/config.ts` | Loads `.tokenmaprc.json`, validates with Zod, enforces deny/ignore/allow globs and root path containment. |
| `src/scanner.ts` | Walks repository safely, skips symlinks/binaries/oversized files, detects language, computes SHA-256 hash. |
| `src/parser.ts` | Lightweight structural parser extracting symbols and imports for TS/JS, Python, Go, Rust, and Java. |
| `src/store.ts` | Persists files, symbols, and imports in SQLite (`node:sqlite`, WAL mode, foreign keys, indexed queries). |
| `src/tokens.ts` | Deterministic punctuation-aware token estimator and line-boundary budget truncation. |
| `src/git.ts` | Safe `execFileSync` wrapper returning branch, uncommitted changes, commit log, and churn hotspots. |
| `src/indexer.ts` | Coordinates incremental sync, symbol search, outline lookup, Mermaid architecture maps, and ranked context packing. |
| `src/mcp.ts` | Exposes 6 MCP tools over stdio transport for Codex, Claude Code, Antigravity, and Cursor. |
| `src/cli.ts` | User-facing CLI supporting `serve`, `index`, `search`, `context`, `map`, `git`, `stats`, and `bench`. |

## Security Boundaries

1. **No network egress** — all indexing and retrieval stays on disk.
2. **Default secret deny list** — `.env*`, private keys, and SSH keys are blocked even if allowlisted.
3. **Path containment** — `resolveSafePath` prevents `../` escapes in `get_file_outline`.
4. **No shell interpolation** — git calls pass argument arrays directly to `execFileSync`.
