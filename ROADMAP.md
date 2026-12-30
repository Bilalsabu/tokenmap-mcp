# Roadmap

## v0.1.0 (Current)
- [x] Core SQLite indexer using built-in `node:sqlite`
- [x] Incremental hashing and deletion pruning
- [x] Parsers for TS/JS, Python, Go, Rust, Java
- [x] Token-budgeted context retrieval
- [x] 6-tool MCP stdio server & CLI
- [x] Architecture summary & Mermaid export

## v0.2.0
- [ ] Optional `tree-sitter` parser plugin for exact AST spans
- [ ] `tsconfig.json` path alias resolution in import graph
- [ ] C#, Ruby, Kotlin, and PHP symbol extractors
- [ ] Git-diff fast-path incremental indexing for huge monorepos

## v0.3.0
- [ ] Optional local SQLite FTS5 BM25 ranking
- [ ] Watch mode (`tokenmap watch`) for live IDE indexing
- [ ] Pre-built Docker image published to GHCR
- [ ] Benchmarks against real 10k-file open-source repositories
