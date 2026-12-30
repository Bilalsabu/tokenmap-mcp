# tokenmap-mcp

Local-first MCP server and CLI for incremental codebase indexing, symbol search, architecture mapping, and token-budgeted context retrieval.

## Problem

AI coding assistants frequently waste context tokens by reading entire files or repeatedly grepping large repositories to locate relevant symbols and module boundaries. Many existing code-indexing MCP servers require native C++ builds (`better-sqlite3`), external vector databases, or cloud API keys.

`tokenmap-mcp` solves this with a single lightweight TypeScript package built on Node.js's built-in `node:sqlite`. It indexes source code locally into SQLite, tracks file changes via SHA-256 content hashes, and returns ranked, token-budgeted snippets with zero external network calls.

## Key Features

- **Zero native compilation** — powered by built-in `node:sqlite` (`DatabaseSync`, Node.js `>= 22.5.0`).
- **Incremental indexing** — hashes files with SHA-256, re-parses only modified files, and prunes deleted files automatically.
- **Multi-language symbol & import extraction** — supports TypeScript, JavaScript, Python, Go, Rust, and Java.
- **Token-budgeted retrieval** — ranks matching files and symbols, trims snippets on line boundaries, and reports estimated tokens saved.
- **Architecture mapping** — computes language breakdowns, module hubs (in-degree / out-degree), and Mermaid dependency graphs.
- **Git context integration** — exposes branch, uncommitted changes, recent commits, and high-churn files using safe `execFileSync` calls.
- **Security by default** — blocks `.env*`, private keys, SSH keys, binary files, symlinks, and path traversal attempts.
- **Dual interface** — runs as an MCP stdio server (`tokenmap serve`) or standalone CLI (`tokenmap index|search|context|map|git|stats|bench`).

## Verified Benchmark

Measured locally on Windows with Node.js `v24.16.0` indexing `tokenmap-mcp` itself (`node dist/cli.js bench`):

| Operation | Measured Result |
| --- | --- |
| Cold full index | `90 ms` (37 files, 74 symbols) |
| Warm incremental sync | `18.85 ms` (0 files updated) |
| Token-budgeted context query | `4.47 ms` (1,987 tokens returned, `93%` estimated savings) |
| Package tarball size | `34.3 kB` compressed (`153.8 kB` unpacked) |
| Test coverage (`vitest` v8) | `88.53%` lines/statements, `94.54%` functions, `84.18%` branches (20 tests passing) |

## Installation

### Requirements

- Node.js `>= 22.5.0` (Node.js `24` recommended)

### From source

```bash
git clone https://github.com/Bilalsabu/tokenmap-mcp.git
cd tokenmap-mcp
npm install
npm run build
```

### Global / npx (once published to npm)

```bash
npm install -g tokenmap-mcp
# or
npx tokenmap-mcp serve --root .
```

## Quick Start

```bash
# Build the local index
node dist/cli.js index --root .

# Search symbols by name or kind
node dist/cli.js search CodebaseIndexer --kind class

# Retrieve context within a strict token budget
node dist/cli.js context "incremental indexing" --budget 1500

# Inspect architecture and export a Mermaid dependency graph
node dist/cli.js map --mermaid

# Check git history and churn hotspots
node dist/cli.js git --limit 5

# Run local benchmark
node dist/cli.js bench
```

## MCP Client Configuration

Example configuration for Claude Code, OpenAI Codex, Antigravity, or Cursor (see [examples/mcp-config.json](examples/mcp-config.json)):

```json
{
  "mcpServers": {
    "tokenmap": {
      "command": "node",
      "args": [
        "/absolute/path/to/tokenmap-mcp/dist/cli.js",
        "serve",
        "--root",
        "/absolute/path/to/your/repo"
      ]
    }
  }
}
```

### Exposed MCP Tools

| Tool | Description |
| --- | --- |
| `index_repository` | Incrementally index or force-rebuild the local SQLite database. |
| `search_symbols` | Find functions, classes, interfaces, types, methods, enums, structs, and constants. |
| `retrieve_context` | Return ranked code snippets fitted inside a token budget with savings metrics. |
| `get_architecture_map` | Return language stats, directory breakdown, hub modules, and Mermaid diagram. |
| `get_file_outline` | Return a file's symbols, imports, and reverse importers without full file reads. |
| `get_git_context` | Return branch, uncommitted files, recent commits, and high-churn files. |

## Architecture

```mermaid
flowchart LR
  Client["MCP Client / CLI"] --> Indexer["CodebaseIndexer (src/indexer.ts)"]
  Indexer --> Config["Config & Guards (src/config.ts)"]
  Indexer --> Scanner["Scanner (src/scanner.ts)"]
  Scanner --> Parser["Multi-Lang Parser (src/parser.ts)"]
  Parser --> Store["SQLite Store (src/store.ts)"]
  Indexer --> Tokens["Token Budgeter (src/tokens.ts)"]
  Client --> Git["Git Context (src/git.ts)"]
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for module responsibilities and security boundaries.

## Configuration (`.tokenmaprc.json`)

Place an optional `.tokenmaprc.json` in your repository root:

```json
{
  "ignore": ["node_modules/**", "dist/**", "coverage/**"],
  "allow": [],
  "deny": [".env", ".env.*", "*.pem", "*.key"],
  "maxFileSizeBytes": 524288,
  "defaultTokenBudget": 4000,
  "dbPath": ".tokenmap/index.sqlite"
}
```

`deny` rules always take precedence over `allow` and `ignore`.

## CLI Reference

```text
tokenmap serve   [--root <dir>] [--db <path>]
tokenmap index   [--root <dir>] [--db <path>] [--force] [--json]
tokenmap search  <query> [--root <dir>] [--kind <kind>] [--limit <n>] [--json]
tokenmap context <query> [--root <dir>] [--budget <tokens>] [--json]
tokenmap map     [--root <dir>] [--mermaid] [--json]
tokenmap git     [--root <dir>] [--limit <n>] [--json]
tokenmap stats   [--root <dir>] [--json]
tokenmap bench   [--root <dir>]
```

## Comparison with Alternatives

| Approach | Native Build Needed | Cloud API Key | Token Budgeting | Languages |
| --- | --- | --- | --- | --- |
| `tokenmap-mcp` | **No** (`node:sqlite`) | **No** | Built-in + savings report | TS/JS, Python, Go, Rust, Java |
| Vector embedding servers | Often (ONNX / native DB) | Optional | Usually top-K chunks | Varies |
| LSP-based servers | Language server binaries | No | Symbol lookup | Language-dependent |

## Roadmap

See [ROADMAP.md](ROADMAP.md) for planned features (`tree-sitter` optional parser, `tsconfig` path aliases, FTS5 BM25 ranking, watch mode).

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Troubleshooting

- **`node:sqlite` not found:** Upgrade to Node.js `>= 22.5.0` (Node.js 24 LTS recommended).
- **PowerShell `npm.ps1` execution policy error on Windows:** Use `npm.cmd` instead of `npm`.
- **Stale results after external file changes:** Run `tokenmap index` (or invoke `index_repository`).

## License

[MIT](LICENSE) — Copyright (c) 2026 Bilal Sabu.

## Acknowledgements

Built with [`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk) and [`zod`](https://github.com/colinhacks/zod).
