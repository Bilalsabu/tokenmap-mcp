#!/usr/bin/env node
import { getGitContext } from "./git.js";
import { CodebaseIndexer } from "./indexer.js";
import { startStdioServer } from "./mcp.js";
import type { SymbolKind } from "./types.js";

interface ParsedArgs {
  command: string;
  positionals: string[];
  flags: Map<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string | boolean>();

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        flags.set(key, next);
        i++;
      } else {
        flags.set(key, true);
      }
    } else {
      positionals.push(token);
    }
  }

  return {
    command: positionals[0] ?? "help",
    positionals: positionals.slice(1),
    flags,
  };
}

function getStringFlag(
  flags: Map<string, string | boolean>,
  key: string,
): string | undefined {
  const value = flags.get(key);
  return typeof value === "string" ? value : undefined;
}

function getNumberFlag(
  flags: Map<string, string | boolean>,
  key: string,
): number | undefined {
  const raw = getStringFlag(flags, key);
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function printHelp(): void {
  console.log(`tokenmap-mcp v0.1.0 — Local-first MCP codebase indexer & CLI

Usage:
  tokenmap serve   [--root <dir>] [--db <path>]
  tokenmap index   [--root <dir>] [--db <path>] [--force] [--json]
  tokenmap search  <query> [--root <dir>] [--kind <kind>] [--limit <n>] [--json]
  tokenmap context <query> [--root <dir>] [--budget <tokens>] [--json]
  tokenmap map     [--root <dir>] [--mermaid] [--json]
  tokenmap git     [--root <dir>] [--limit <n>] [--json]
  tokenmap stats   [--root <dir>] [--json]
  tokenmap bench   [--root <dir>]

Options:
  --root <dir>     Repository root directory (default: cwd)
  --db <path>      Custom SQLite index path
  --json           Emit machine-readable JSON output
  --help           Show this help message`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const rootDir = getStringFlag(args.flags, "root") ?? process.cwd();
  const dbPath = getStringFlag(args.flags, "db");
  const asJson = args.flags.get("json") === true;

  if (args.flags.get("help") === true || args.command === "help") {
    printHelp();
    return;
  }

  if (args.command === "serve") {
    await startStdioServer(rootDir, dbPath);
    return;
  }

  const indexer = new CodebaseIndexer(rootDir, { dbPath });
  try {
    switch (args.command) {
      case "index": {
        const force = args.flags.get("force") === true;
        const summary = indexer.index({ force });
        if (asJson) {
          console.log(JSON.stringify(summary, null, 2));
        } else {
          console.log(`Indexed ${summary.rootDir}`);
          console.log(
            `  Files:   ${summary.totalFiles} total (${summary.indexedFiles} updated, ${summary.removedFiles} removed, ${summary.skippedFiles} skipped)`,
          );
          console.log(
            `  Symbols: ${summary.totalSymbols} | Imports: ${summary.totalImports}`,
          );
          console.log(
            `  Tokens:  ~${summary.totalTokenEstimate.toLocaleString()} | Lines: ${summary.totalLines.toLocaleString()}`,
          );
          console.log(`  Time:    ${summary.durationMs} ms`);
        }
        break;
      }

      case "search": {
        const query = args.positionals.join(" ").trim();
        if (!query) {
          throw new Error("Usage: tokenmap search <query>");
        }
        indexer.index();
        const kind = getStringFlag(args.flags, "kind") as
          | SymbolKind
          | undefined;
        const limit = getNumberFlag(args.flags, "limit") ?? 20;
        const results = indexer.searchSymbols(query, { kind, limit });
        if (asJson) {
          console.log(JSON.stringify(results, null, 2));
        } else if (results.length === 0) {
          console.log(`No symbols matching "${query}".`);
        } else {
          for (const r of results) {
            const exp = r.exported ? "export " : "";
            console.log(
              `${r.path}:${r.line}  [${r.kind}] ${exp}${r.name}  (${r.language})`,
            );
          }
        }
        break;
      }

      case "context": {
        const query = args.positionals.join(" ").trim();
        if (!query) {
          throw new Error("Usage: tokenmap context <query>");
        }
        indexer.index();
        const budgetTokens = getNumberFlag(args.flags, "budget");
        const bundle = indexer.retrieveContext(query, { budgetTokens });
        if (asJson) {
          console.log(JSON.stringify(bundle, null, 2));
        } else {
          console.log(
            `Context for "${bundle.query}" — ${bundle.usedTokens}/${bundle.budgetTokens} tokens (${bundle.savingsPercent}% saved vs ~${bundle.estimatedFullRepoTokens} full repo)`,
          );
          for (const s of bundle.snippets) {
            console.log(
              `\n--- ${s.path}:${s.startLine}-${s.endLine} (${s.tokens} tok | ${s.reason}) ---`,
            );
            console.log(s.content);
          }
        }
        break;
      }

      case "map": {
        indexer.index();
        const summary = indexer.getArchitectureSummary();
        if (asJson) {
          console.log(JSON.stringify(summary, null, 2));
        } else if (args.flags.get("mermaid") === true) {
          console.log(summary.mermaid);
        } else {
          console.log(`Architecture map: ${summary.rootDir}`);
          console.log(
            `  Files: ${summary.totalFiles} | Lines: ${summary.totalLines} | Symbols: ${summary.totalSymbols} | Tokens: ~${summary.totalTokenEstimate}`,
          );
          console.log("\nLanguages:");
          for (const l of summary.languages) {
            console.log(
              `  ${l.language.padEnd(12)} ${String(l.files).padStart(4)} files  ${String(l.lines).padStart(6)} lines`,
            );
          }
          console.log("\nTop module hubs:");
          for (const h of summary.hubs.slice(0, 8)) {
            console.log(
              `  ${h.path.padEnd(36)} in:${h.importedBy} out:${h.imports} syms:${h.symbols}`,
            );
          }
        }
        break;
      }

      case "git": {
        const limitCommits = getNumberFlag(args.flags, "limit") ?? 10;
        const ctx = getGitContext(rootDir, { limitCommits });
        if (asJson) {
          console.log(JSON.stringify(ctx, null, 2));
        } else if (!ctx.isGitRepo) {
          console.log("Not a git repository.");
        } else {
          console.log(`Branch: ${ctx.branch ?? "(detached)"}`);
          console.log(`Uncommitted changes: ${ctx.changedFiles.length}`);
          console.log("\nRecent commits:");
          for (const c of ctx.recentCommits) {
            console.log(`  ${c.hash}  ${c.date}  ${c.author}: ${c.subject}`);
          }
        }
        break;
      }

      case "stats": {
        indexer.index();
        const totals = indexer.store.getTotals();
        if (asJson) {
          console.log(JSON.stringify(totals, null, 2));
        } else {
          console.log(
            `Files: ${totals.totalFiles} | Lines: ${totals.totalLines} | Symbols: ${totals.totalSymbols} | Imports: ${totals.totalImports} | Est. tokens: ${totals.totalTokenEstimate}`,
          );
        }
        break;
      }

      case "bench": {
        const cold = indexer.index({ force: true });
        const warm = indexer.index({ force: false });
        const qStart = performance.now();
        const ctx = indexer.retrieveContext("index search symbol", {
          budgetTokens: 2000,
        });
        const queryMs = Math.round((performance.now() - qStart) * 100) / 100;
        console.log(`Benchmark (${rootDir})`);
        console.log(
          `  Cold full index:      ${cold.durationMs} ms (${cold.totalFiles} files, ${cold.totalSymbols} symbols)`,
        );
        console.log(
          `  Warm incremental run: ${warm.durationMs} ms (${warm.indexedFiles} updated)`,
        );
        console.log(
          `  Context retrieval:    ${queryMs} ms (${ctx.usedTokens} tok returned, ${ctx.savingsPercent}% saved)`,
        );
        break;
      }

      default:
        console.error(`Unknown command: ${args.command}`);
        printHelp();
        process.exitCode = 1;
    }
  } finally {
    indexer.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
