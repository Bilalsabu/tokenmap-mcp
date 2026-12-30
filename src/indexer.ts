import path from "node:path";
import { loadConfig, resolveSafePath } from "./config.js";
import { parseSource } from "./parser.js";
import { scanRepository } from "./scanner.js";
import { TokenMapStore } from "./store.js";
import { estimateTokens, truncateToTokenBudget } from "./tokens.js";
import type {
  ArchitectureSummary,
  ContextBundle,
  ContextSnippet,
  FileOutline,
  IndexSummary,
  SymbolKind,
  SymbolSearchResult,
  TokenMapConfig,
} from "./types.js";

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "how",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "where",
  "with",
]);

function tokenizeQuery(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

function resolveImportTarget(
  sourcePath: string,
  specifier: string,
  knownFiles: Set<string>,
): string | null {
  const sourceDir = path.posix.dirname(sourcePath);
  const rawBase = path.posix.normalize(path.posix.join(sourceDir, specifier));

  const candidates = [
    rawBase,
    rawBase.replace(/\.js$/, ".ts"),
    rawBase.replace(/\.jsx$/, ".tsx"),
    rawBase.replace(/\.mjs$/, ".mts"),
    `${rawBase}.ts`,
    `${rawBase}.tsx`,
    `${rawBase}.js`,
    `${rawBase}.jsx`,
    `${rawBase}.py`,
    `${rawBase}.go`,
    `${rawBase}.rs`,
    `${rawBase}/index.ts`,
    `${rawBase}/index.js`,
  ];

  for (const candidate of candidates) {
    if (knownFiles.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

function sanitizeMermaidId(filePath: string): string {
  return "n_" + filePath.replace(/[^a-zA-Z0-9]/g, "_");
}

function buildMermaidGraph(
  edges: Array<{ source: string; target: string }>,
  limit = 24,
): string {
  const limited = edges.slice(0, limit);
  if (limited.length === 0) {
    return "flowchart LR\n  empty[\"No internal relative imports detected\"]";
  }

  const lines = ["flowchart LR"];
  const declared = new Set<string>();

  for (const edge of limited) {
    for (const nodePath of [edge.source, edge.target]) {
      const id = sanitizeMermaidId(nodePath);
      if (!declared.has(id)) {
        declared.add(id);
        lines.push(`  ${id}["${nodePath}"]`);
      }
    }
    lines.push(
      `  ${sanitizeMermaidId(edge.source)} --> ${sanitizeMermaidId(edge.target)}`,
    );
  }

  return lines.join("\n");
}

export class CodebaseIndexer {
  public readonly rootDir: string;
  public readonly config: TokenMapConfig;
  public readonly store: TokenMapStore;

  constructor(rootDir: string, overrides: Partial<TokenMapConfig> = {}) {
    this.rootDir = path.resolve(rootDir);
    this.config = loadConfig(this.rootDir, overrides);
    const dbPath =
      this.config.dbPath === ":memory:"
        ? ":memory:"
        : path.isAbsolute(this.config.dbPath)
          ? this.config.dbPath
          : path.join(this.rootDir, this.config.dbPath);
    this.store = new TokenMapStore(dbPath);
  }

  close(): void {
    this.store.close();
  }

  index(options: { force?: boolean } = {}): IndexSummary {
    const start = performance.now();

    if (options.force) {
      this.store.clearAll();
    }

    const existingHashes = this.store.getFileHashes();
    const { files, skippedFiles } = (() => {
      const res = scanRepository(this.rootDir, this.config);
      return { files: res.files, skippedFiles: res.skippedCount };
    })();

    const seenPaths = new Set<string>();
    let indexedFiles = 0;

    for (const file of files) {
      seenPaths.add(file.relativePath);
      const previousHash = existingHashes.get(file.relativePath);
      if (!options.force && previousHash === file.hash) {
        continue;
      }

      const { symbols, imports } = parseSource(file.content, file.language);
      this.store.upsertFile({
        path: file.relativePath,
        language: file.language,
        sizeBytes: file.sizeBytes,
        lineCount: file.lineCount,
        tokenEstimate: estimateTokens(file.content),
        hash: file.hash,
        content: file.content,
        symbols,
        imports,
      });
      indexedFiles++;
    }

    const stalePaths: string[] = [];
    for (const existingPath of existingHashes.keys()) {
      if (!seenPaths.has(existingPath)) {
        stalePaths.push(existingPath);
      }
    }
    const removedFiles = this.store.deleteFiles(stalePaths);
    const totals = this.store.getTotals();

    return {
      rootDir: this.rootDir,
      dbPath: this.store.dbPath,
      totalFiles: totals.totalFiles,
      indexedFiles,
      skippedFiles,
      removedFiles,
      totalSymbols: totals.totalSymbols,
      totalImports: totals.totalImports,
      totalLines: totals.totalLines,
      totalTokenEstimate: totals.totalTokenEstimate,
      durationMs: Math.round((performance.now() - start) * 100) / 100,
    };
  }

  searchSymbols(
    query: string,
    options: { kind?: SymbolKind; language?: string; limit?: number } = {},
  ): SymbolSearchResult[] {
    return this.store.searchSymbols(query, options);
  }

  getFileOutline(relativePath: string): FileOutline | null {
    const safeAbs = resolveSafePath(this.rootDir, relativePath);
    const normalized = path
      .relative(this.rootDir, safeAbs)
      .replace(/\\/g, "/");

    const entry = this.store.getFileWithContent(normalized);
    if (!entry) return null;

    const knownFiles = new Set(
      this.store.getAllFilesMeta().map((f) => f.path),
    );
    const importers: string[] = [];
    for (const edge of this.store.getAllRelativeEdges()) {
      const target = resolveImportTarget(
        edge.source,
        edge.specifier,
        knownFiles,
      );
      if (target === normalized && !importers.includes(edge.source)) {
        importers.push(edge.source);
      }
    }

    return {
      path: entry.record.path,
      language: entry.record.language,
      lineCount: entry.record.lineCount,
      tokenEstimate: entry.record.tokenEstimate,
      symbols: this.store.getFileSymbols(entry.record.id),
      imports: this.store.getFileImports(entry.record.id),
      importers: importers.sort(),
    };
  }

  getArchitectureSummary(): ArchitectureSummary {
    const totals = this.store.getTotals();
    const files = this.store.getAllFilesMeta();
    const knownFiles = new Set(files.map((f) => f.path));

    const resolvedEdges: Array<{ source: string; target: string }> = [];
    const seenEdge = new Set<string>();
    for (const edge of this.store.getAllRelativeEdges()) {
      const target = resolveImportTarget(
        edge.source,
        edge.specifier,
        knownFiles,
      );
      if (!target || target === edge.source) continue;
      const key = `${edge.source}->${target}`;
      if (!seenEdge.has(key)) {
        seenEdge.add(key);
        resolvedEdges.push({ source: edge.source, target });
      }
    }

    const dirStats = new Map<string, { files: number; lines: number }>();
    for (const file of files) {
      const parts = file.path.split("/");
      const dir = parts.length > 1 ? parts[0]! : ".";
      const current = dirStats.get(dir) ?? { files: 0, lines: 0 };
      current.files += 1;
      current.lines += file.lineCount;
      dirStats.set(dir, current);
    }

    const directories = [...dirStats.entries()]
      .map(([directory, stats]) => ({ directory, ...stats }))
      .sort((a, b) => b.lines - a.lines || a.directory.localeCompare(b.directory));

    return {
      rootDir: this.rootDir,
      totalFiles: totals.totalFiles,
      totalLines: totals.totalLines,
      totalSymbols: totals.totalSymbols,
      totalImports: totals.totalImports,
      totalTokenEstimate: totals.totalTokenEstimate,
      languages: this.store.getLanguageStats(),
      directories,
      hubs: this.store.getModuleHubs(resolvedEdges, 10),
      mermaid: buildMermaidGraph(resolvedEdges, 24),
    };
  }

  retrieveContext(
    query: string,
    options: { budgetTokens?: number; maxSnippets?: number } = {},
  ): ContextBundle {
    const budgetTokens = options.budgetTokens ?? this.config.defaultTokenBudget;
    const maxSnippets = options.maxSnippets ?? 12;
    const terms = tokenizeQuery(query);
    const totals = this.store.getTotals();
    const files = this.store.getAllSearchableFiles();

    const ranked: Array<{
      score: number;
      reason: string;
      path: string;
      language: string;
      startLine: number;
      endLine: number;
      symbols: string[];
      content: string;
    }> = [];

    for (const file of files) {
      const lowerPath = file.path.toLowerCase();
      const lowerContent = file.content.toLowerCase();
      const lines = file.content.split("\n");

      let score = 0;
      const reasons: string[] = [];
      const matchedSymbols: string[] = [];
      const matchedLineNumbers: number[] = [];

      for (const term of terms) {
        if (lowerPath.includes(term)) {
          score += 18;
          reasons.push(`path:${term}`);
        }

        for (const sym of file.symbols) {
          const symLower = sym.name.toLowerCase();
          if (symLower === term) {
            score += 35;
            matchedSymbols.push(sym.name);
            matchedLineNumbers.push(sym.line);
          } else if (symLower.includes(term)) {
            score += 20;
            matchedSymbols.push(sym.name);
            matchedLineNumbers.push(sym.line);
          }
        }

        let occurrences = 0;
        let idx = lowerContent.indexOf(term);
        while (idx !== -1 && occurrences < 8) {
          occurrences++;
          idx = lowerContent.indexOf(term, idx + term.length);
        }
        if (occurrences > 0) {
          score += occurrences * 3;
          reasons.push(`match:${term}(${occurrences})`);
        }
      }

      if (score <= 0) {
        continue;
      }

      let startLine = 1;
      let endLine = Math.min(lines.length, 45);

      if (matchedLineNumbers.length > 0) {
        const anchor = Math.min(...matchedLineNumbers);
        startLine = Math.max(1, anchor - 5);
        endLine = Math.min(lines.length, startLine + 44);
      } else if (terms.length > 0) {
        const firstHit = lines.findIndex((line) => {
          const lower = line.toLowerCase();
          return terms.some((t) => lower.includes(t));
        });
        if (firstHit >= 0) {
          startLine = Math.max(1, firstHit - 4);
          endLine = Math.min(lines.length, startLine + 44);
        }
      }

      const snippetText = lines.slice(startLine - 1, endLine).join("\n");
      const uniqueSymbols = [...new Set(matchedSymbols)].slice(0, 8);

      ranked.push({
        score,
        reason:
          uniqueSymbols.length > 0
            ? `symbols: ${uniqueSymbols.join(", ")}`
            : reasons.slice(0, 3).join(", "),
        path: file.path,
        language: file.language,
        startLine,
        endLine,
        symbols: uniqueSymbols,
        content: snippetText,
      });
    }

    ranked.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

    const snippets: ContextSnippet[] = [];
    let usedTokens = 0;
    let truncated = false;

    for (const candidate of ranked.slice(0, maxSnippets)) {
      const remaining = budgetTokens - usedTokens;
      if (remaining < 40) {
        truncated = true;
        break;
      }

      const fitted = truncateToTokenBudget(candidate.content, remaining);
      if (!fitted.text) {
        truncated = true;
        break;
      }

      if (fitted.truncated) {
        truncated = true;
      }

      snippets.push({
        path: candidate.path,
        language: candidate.language,
        score: candidate.score,
        reason: candidate.reason,
        startLine: candidate.startLine,
        endLine: candidate.endLine,
        tokens: fitted.tokens,
        symbols: candidate.symbols,
        content: fitted.text,
      });
      usedTokens += fitted.tokens;
    }

    if (ranked.length > maxSnippets) {
      truncated = true;
    }

    const fullTokens = totals.totalTokenEstimate;
    const saved = Math.max(0, fullTokens - usedTokens);
    const savingsPercent =
      fullTokens > 0 ? Math.round((saved / fullTokens) * 1000) / 10 : 0;

    return {
      query,
      budgetTokens,
      usedTokens,
      estimatedFullRepoTokens: fullTokens,
      estimatedTokensSaved: saved,
      savingsPercent,
      totalMatches: ranked.length,
      truncated,
      snippets,
    };
  }
}
