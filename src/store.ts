import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  ExtractedImport,
  ExtractedSymbol,
  IndexedFileRecord,
  LanguageStat,
  ModuleHub,
  SymbolKind,
  SymbolSearchResult,
} from "./types.js";

const SCHEMA_VERSION = "1";

export class TokenMapStore {
  public readonly dbPath: string;
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ":memory:") {
      mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        path TEXT NOT NULL UNIQUE,
        language TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        line_count INTEGER NOT NULL,
        token_estimate INTEGER NOT NULL,
        hash TEXT NOT NULL,
        content TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS symbols (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        file_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        line INTEGER NOT NULL,
        end_line INTEGER NOT NULL,
        signature TEXT NOT NULL,
        exported INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS imports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        file_id INTEGER NOT NULL,
        specifier TEXT NOT NULL,
        line INTEGER NOT NULL,
        is_relative INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_files_path ON files(path);
      CREATE INDEX IF NOT EXISTS idx_files_lang ON files(language);
      CREATE INDEX IF NOT EXISTS idx_symbols_name ON symbols(name);
      CREATE INDEX IF NOT EXISTS idx_symbols_kind ON symbols(kind);
      CREATE INDEX IF NOT EXISTS idx_symbols_file ON symbols(file_id);
      CREATE INDEX IF NOT EXISTS idx_imports_file ON imports(file_id);
      CREATE INDEX IF NOT EXISTS idx_imports_spec ON imports(specifier);
    `);

    this.db
      .prepare(
        "INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)",
      )
      .run(SCHEMA_VERSION);
  }

  close(): void {
    this.db.close();
  }

  getFileHashes(): Map<string, string> {
    const rows = this.db
      .prepare("SELECT path, hash FROM files")
      .all() as Array<{ path: string; hash: string }>;
    const map = new Map<string, string>();
    for (const row of rows) {
      map.set(row.path, row.hash);
    }
    return map;
  }

  upsertFile(params: {
    path: string;
    language: string;
    sizeBytes: number;
    lineCount: number;
    tokenEstimate: number;
    hash: string;
    content: string;
    symbols: ExtractedSymbol[];
    imports: ExtractedImport[];
  }): void {
    const now = Date.now();
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `INSERT INTO files (path, language, size_bytes, line_count, token_estimate, hash, content, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(path) DO UPDATE SET
             language = excluded.language,
             size_bytes = excluded.size_bytes,
             line_count = excluded.line_count,
             token_estimate = excluded.token_estimate,
             hash = excluded.hash,
             content = excluded.content,
             updated_at = excluded.updated_at`,
        )
        .run(
          params.path,
          params.language,
          params.sizeBytes,
          params.lineCount,
          params.tokenEstimate,
          params.hash,
          params.content,
          now,
        );

      const fileRow = this.db
        .prepare("SELECT id FROM files WHERE path = ?")
        .get(params.path) as { id: number };

      this.db.prepare("DELETE FROM symbols WHERE file_id = ?").run(fileRow.id);
      this.db.prepare("DELETE FROM imports WHERE file_id = ?").run(fileRow.id);

      const insertSymbol = this.db.prepare(
        `INSERT INTO symbols (file_id, name, kind, line, end_line, signature, exported)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const sym of params.symbols) {
        insertSymbol.run(
          fileRow.id,
          sym.name,
          sym.kind,
          sym.line,
          sym.endLine,
          sym.signature,
          sym.exported ? 1 : 0,
        );
      }

      const insertImport = this.db.prepare(
        `INSERT INTO imports (file_id, specifier, line, is_relative)
         VALUES (?, ?, ?, ?)`,
      );
      for (const imp of params.imports) {
        insertImport.run(
          fileRow.id,
          imp.specifier,
          imp.line,
          imp.isRelative ? 1 : 0,
        );
      }

      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  deleteFiles(paths: string[]): number {
    if (paths.length === 0) return 0;
    const stmt = this.db.prepare("DELETE FROM files WHERE path = ?");
    let removed = 0;
    this.db.exec("BEGIN");
    try {
      for (const p of paths) {
        const result = stmt.run(p);
        removed += Number(result.changes);
      }
      this.db.exec("COMMIT");
      return removed;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  clearAll(): void {
    this.db.exec("DELETE FROM symbols; DELETE FROM imports; DELETE FROM files;");
  }

  getTotals(): {
    totalFiles: number;
    totalLines: number;
    totalTokenEstimate: number;
    totalSymbols: number;
    totalImports: number;
  } {
    const fileTotals = this.db
      .prepare(
        `SELECT
           COUNT(*) as totalFiles,
           COALESCE(SUM(line_count), 0) as totalLines,
           COALESCE(SUM(token_estimate), 0) as totalTokenEstimate
         FROM files`,
      )
      .get() as {
      totalFiles: number;
      totalLines: number;
      totalTokenEstimate: number;
    };

    const symRow = this.db
      .prepare("SELECT COUNT(*) as c FROM symbols")
      .get() as { c: number };
    const impRow = this.db
      .prepare("SELECT COUNT(*) as c FROM imports")
      .get() as { c: number };

    return {
      totalFiles: Number(fileTotals.totalFiles),
      totalLines: Number(fileTotals.totalLines),
      totalTokenEstimate: Number(fileTotals.totalTokenEstimate),
      totalSymbols: Number(symRow.c),
      totalImports: Number(impRow.c),
    };
  }

  getLanguageStats(): LanguageStat[] {
    const rows = this.db
      .prepare(
        `SELECT
           language,
           COUNT(*) as files,
           COALESCE(SUM(line_count), 0) as lines,
           COALESCE(SUM(token_estimate), 0) as tokens
         FROM files
         GROUP BY language
         ORDER BY lines DESC, files DESC`,
      )
      .all() as Array<{
      language: string;
      files: number;
      lines: number;
      tokens: number;
    }>;

    return rows.map((r) => ({
      language: r.language,
      files: Number(r.files),
      lines: Number(r.lines),
      tokens: Number(r.tokens),
    }));
  }

  getAllFilesMeta(): IndexedFileRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, path, language, size_bytes, line_count, token_estimate, hash, updated_at
         FROM files
         ORDER BY path ASC`,
      )
      .all() as Array<{
      id: number;
      path: string;
      language: string;
      size_bytes: number;
      line_count: number;
      token_estimate: number;
      hash: string;
      updated_at: number;
    }>;

    return rows.map((r) => ({
      id: Number(r.id),
      path: r.path,
      language: r.language,
      sizeBytes: Number(r.size_bytes),
      lineCount: Number(r.line_count),
      tokenEstimate: Number(r.token_estimate),
      hash: r.hash,
      updatedAt: Number(r.updated_at),
    }));
  }

  getFileWithContent(filePath: string): {
    record: IndexedFileRecord;
    content: string;
  } | null {
    const row = this.db
      .prepare(
        `SELECT id, path, language, size_bytes, line_count, token_estimate, hash, updated_at, content
         FROM files WHERE path = ?`,
      )
      .get(filePath.replace(/\\/g, "/")) as
      | {
          id: number;
          path: string;
          language: string;
          size_bytes: number;
          line_count: number;
          token_estimate: number;
          hash: string;
          updated_at: number;
          content: string;
        }
      | undefined;

    if (!row) return null;

    return {
      record: {
        id: Number(row.id),
        path: row.path,
        language: row.language,
        sizeBytes: Number(row.size_bytes),
        lineCount: Number(row.line_count),
        tokenEstimate: Number(row.token_estimate),
        hash: row.hash,
        updatedAt: Number(row.updated_at),
      },
      content: row.content,
    };
  }

  getFileSymbols(fileId: number): ExtractedSymbol[] {
    const rows = this.db
      .prepare(
        `SELECT name, kind, line, end_line, signature, exported
         FROM symbols WHERE file_id = ? ORDER BY line ASC`,
      )
      .all(fileId) as Array<{
      name: string;
      kind: SymbolKind;
      line: number;
      end_line: number;
      signature: string;
      exported: number;
    }>;

    return rows.map((r) => ({
      name: r.name,
      kind: r.kind,
      line: Number(r.line),
      endLine: Number(r.end_line),
      signature: r.signature,
      exported: r.exported === 1,
    }));
  }

  getFileImports(fileId: number): ExtractedImport[] {
    const rows = this.db
      .prepare(
        `SELECT specifier, line, is_relative
         FROM imports WHERE file_id = ? ORDER BY line ASC`,
      )
      .all(fileId) as Array<{
      specifier: string;
      line: number;
      is_relative: number;
    }>;

    return rows.map((r) => ({
      specifier: r.specifier,
      line: Number(r.line),
      isRelative: r.is_relative === 1,
    }));
  }

  getAllRelativeEdges(): Array<{ source: string; specifier: string }> {
    return this.db
      .prepare(
        `SELECT f.path as source, i.specifier as specifier
         FROM imports i
         JOIN files f ON f.id = i.file_id
         WHERE i.is_relative = 1`,
      )
      .all() as Array<{ source: string; specifier: string }>;
  }

  searchSymbols(
    query: string,
    options: { kind?: SymbolKind; language?: string; limit?: number } = {},
  ): SymbolSearchResult[] {
    const normalized = query.trim().toLowerCase();
    const limit = options.limit ?? 25;
    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (normalized) {
      conditions.push("(LOWER(s.name) LIKE ? OR LOWER(s.signature) LIKE ?)");
      params.push(`%${normalized}%`, `%${normalized}%`);
    }
    if (options.kind) {
      conditions.push("s.kind = ?");
      params.push(options.kind);
    }
    if (options.language) {
      conditions.push("f.language = ?");
      params.push(options.language);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const rows = this.db
      .prepare(
        `SELECT s.name, s.kind, f.path, f.language, s.line, s.end_line, s.signature, s.exported
         FROM symbols s
         JOIN files f ON f.id = s.file_id
         ${whereClause}
         LIMIT 500`,
      )
      .all(...params) as Array<{
      name: string;
      kind: SymbolKind;
      path: string;
      language: string;
      line: number;
      end_line: number;
      signature: string;
      exported: number;
    }>;

    const scored = rows.map((row) => {
      const lowerName = row.name.toLowerCase();
      let score = 1;
      if (normalized) {
        if (lowerName === normalized) score = 100;
        else if (lowerName.startsWith(normalized)) score = 70;
        else if (lowerName.includes(normalized)) score = 45;
        else score = 15;
      }
      if (row.exported === 1) score += 8;
      return {
        name: row.name,
        kind: row.kind,
        path: row.path,
        language: row.language,
        line: Number(row.line),
        endLine: Number(row.end_line),
        signature: row.signature,
        exported: row.exported === 1,
        score,
      };
    });

    scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
    return scored.slice(0, limit);
  }

  getAllSearchableFiles(): Array<{
    id: number;
    path: string;
    language: string;
    lineCount: number;
    tokenEstimate: number;
    content: string;
    symbols: ExtractedSymbol[];
  }> {
    const fileRows = this.db
      .prepare(
        "SELECT id, path, language, line_count, token_estimate, content FROM files ORDER BY path ASC",
      )
      .all() as Array<{
      id: number;
      path: string;
      language: string;
      line_count: number;
      token_estimate: number;
      content: string;
    }>;

    return fileRows.map((row) => ({
      id: Number(row.id),
      path: row.path,
      language: row.language,
      lineCount: Number(row.line_count),
      tokenEstimate: Number(row.token_estimate),
      content: row.content,
      symbols: this.getFileSymbols(Number(row.id)),
    }));
  }

  getModuleHubs(
    resolvedEdges: Array<{ source: string; target: string }>,
    limit = 10,
  ): ModuleHub[] {
    const importedByCount = new Map<string, number>();
    const importsCount = new Map<string, number>();

    for (const edge of resolvedEdges) {
      importsCount.set(edge.source, (importsCount.get(edge.source) ?? 0) + 1);
      importedByCount.set(
        edge.target,
        (importedByCount.get(edge.target) ?? 0) + 1,
      );
    }

    const symbolCounts = this.db
      .prepare(
        `SELECT f.path, COUNT(s.id) as cnt
         FROM files f
         LEFT JOIN symbols s ON s.file_id = f.id
         GROUP BY f.id`,
      )
      .all() as Array<{ path: string; cnt: number }>;

    const hubs: ModuleHub[] = symbolCounts.map((row) => ({
      path: row.path,
      importedBy: importedByCount.get(row.path) ?? 0,
      imports: importsCount.get(row.path) ?? 0,
      symbols: Number(row.cnt),
    }));

    hubs.sort(
      (a, b) =>
        b.importedBy - a.importedBy ||
        b.imports - a.imports ||
        b.symbols - a.symbols,
    );

    return hubs.slice(0, limit);
  }
}
