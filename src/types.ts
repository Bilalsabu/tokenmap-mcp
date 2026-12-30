export type SymbolKind =
  | "function"
  | "class"
  | "interface"
  | "type"
  | "method"
  | "enum"
  | "struct"
  | "const";

export interface TokenMapConfig {
  /** Glob-like patterns to exclude from indexing. */
  ignore: string[];
  /** Optional allowlist patterns. When non-empty, only matching paths are indexed. */
  allow: string[];
  /** Explicit deny patterns (always blocked, even if matched by allowlist). */
  deny: string[];
  /** Maximum file size in bytes to index. */
  maxFileSizeBytes: number;
  /** Default token budget for context retrieval. */
  defaultTokenBudget: number;
  /** Relative or absolute path to SQLite index database. */
  dbPath: string;
}

export interface ScannedFile {
  relativePath: string;
  absolutePath: string;
  language: string;
  sizeBytes: number;
  lineCount: number;
  hash: string;
  content: string;
}

export interface ExtractedSymbol {
  name: string;
  kind: SymbolKind;
  line: number;
  endLine: number;
  signature: string;
  exported: boolean;
}

export interface ExtractedImport {
  specifier: string;
  line: number;
  isRelative: boolean;
}

export interface IndexedFileRecord {
  id: number;
  path: string;
  language: string;
  sizeBytes: number;
  lineCount: number;
  tokenEstimate: number;
  hash: string;
  updatedAt: number;
}

export interface SymbolSearchResult {
  name: string;
  kind: SymbolKind;
  path: string;
  language: string;
  line: number;
  endLine: number;
  signature: string;
  exported: boolean;
  score: number;
}

export interface IndexSummary {
  rootDir: string;
  dbPath: string;
  totalFiles: number;
  indexedFiles: number;
  skippedFiles: number;
  removedFiles: number;
  totalSymbols: number;
  totalImports: number;
  totalLines: number;
  totalTokenEstimate: number;
  durationMs: number;
}

export interface ContextSnippet {
  path: string;
  language: string;
  score: number;
  reason: string;
  startLine: number;
  endLine: number;
  tokens: number;
  symbols: string[];
  content: string;
}

export interface ContextBundle {
  query: string;
  budgetTokens: number;
  usedTokens: number;
  estimatedFullRepoTokens: number;
  estimatedTokensSaved: number;
  savingsPercent: number;
  totalMatches: number;
  truncated: boolean;
  snippets: ContextSnippet[];
}

export interface LanguageStat {
  language: string;
  files: number;
  lines: number;
  tokens: number;
}

export interface ModuleHub {
  path: string;
  importedBy: number;
  imports: number;
  symbols: number;
}

export interface ArchitectureSummary {
  rootDir: string;
  totalFiles: number;
  totalLines: number;
  totalSymbols: number;
  totalImports: number;
  totalTokenEstimate: number;
  languages: LanguageStat[];
  directories: Array<{ directory: string; files: number; lines: number }>;
  hubs: ModuleHub[];
  mermaid: string;
}

export interface FileOutline {
  path: string;
  language: string;
  lineCount: number;
  tokenEstimate: number;
  symbols: ExtractedSymbol[];
  imports: ExtractedImport[];
  importers: string[];
}

export interface GitCommitInfo {
  hash: string;
  author: string;
  date: string;
  subject: string;
}

export interface GitContextSummary {
  isGitRepo: boolean;
  branch: string | null;
  changedFiles: string[];
  recentCommits: GitCommitInfo[];
  hotFiles: Array<{ path: string; commits: number }>;
}
