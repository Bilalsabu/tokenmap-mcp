import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { isPathAllowed, matchesAnyPattern } from "./config.js";
import type { ScannedFile, TokenMapConfig } from "./types.js";

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".py": "python",
  ".java": "java",
  ".go": "go",
  ".rs": "rust",
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".hpp": "cpp",
  ".cs": "csharp",
  ".rb": "ruby",
  ".php": "php",
  ".kt": "kotlin",
  ".swift": "swift",
  ".sql": "sql",
  ".json": "json",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".toml": "toml",
  ".md": "markdown",
  ".mdx": "markdown",
  ".html": "html",
  ".css": "css",
  ".scss": "css",
  ".sh": "shell",
  ".ps1": "powershell",
};

export function detectLanguage(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext && EXTENSION_LANGUAGE_MAP[ext]) {
    return EXTENSION_LANGUAGE_MAP[ext]!;
  }
  const base = path.basename(filePath).toLowerCase();
  if (base === "dockerfile") return "docker";
  if (base === "makefile") return "makefile";
  return "text";
}

export function hashContent(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function isLikelyBinary(buffer: Buffer): boolean {
  const sampleSize = Math.min(buffer.length, 4096);
  for (let i = 0; i < sampleSize; i++) {
    if (buffer[i] === 0) {
      return true;
    }
  }
  return false;
}

export interface ScanResult {
  files: ScannedFile[];
  skippedCount: number;
}

/**
 * Recursively scans `rootDir` applying ignore, deny, allow, binary, and size guards.
 */
export function scanRepository(
  rootDir: string,
  config: TokenMapConfig,
): ScanResult {
  const resolvedRoot = path.resolve(rootDir);
  const files: ScannedFile[] = [];
  let skippedCount = 0;

  function walk(currentDir: string): void {
    const entries = readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relativePath = path
        .relative(resolvedRoot, fullPath)
        .replace(/\\/g, "/");

      if (entry.isSymbolicLink()) {
        skippedCount++;
        continue;
      }

      if (entry.isDirectory()) {
        if (
          matchesAnyPattern(relativePath, config.ignore) ||
          matchesAnyPattern(`${relativePath}/`, config.ignore)
        ) {
          continue;
        }
        walk(fullPath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      if (!isPathAllowed(relativePath, config)) {
        skippedCount++;
        continue;
      }

      const stat = statSync(fullPath);
      if (stat.size > config.maxFileSizeBytes) {
        skippedCount++;
        continue;
      }

      const buffer = readFileSync(fullPath);
      if (isLikelyBinary(buffer)) {
        skippedCount++;
        continue;
      }

      const content = buffer.toString("utf8");
      const lineCount = content.length === 0 ? 0 : content.split("\n").length;

      files.push({
        relativePath,
        absolutePath: fullPath,
        language: detectLanguage(relativePath),
        sizeBytes: stat.size,
        lineCount,
        hash: hashContent(content),
        content,
      });
    }
  }

  walk(resolvedRoot);
  return { files, skippedCount };
}
