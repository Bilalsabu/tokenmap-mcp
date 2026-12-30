import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { TokenMapConfig } from "./types.js";

export const DEFAULT_IGNORE_PATTERNS = [
  ".git",
  ".git/**",
  "node_modules",
  "node_modules/**",
  "dist",
  "dist/**",
  "build",
  "build/**",
  "coverage",
  "coverage/**",
  ".tokenmap",
  ".tokenmap/**",
  ".next",
  ".next/**",
  "__pycache__",
  "__pycache__/**",
  ".venv",
  ".venv/**",
  "target",
  "target/**",
  "*.lock",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "*.min.js",
  "*.min.css",
  "*.map",
  "*.sqlite",
  "*.sqlite-shm",
  "*.sqlite-wal",
  "*.png",
  "*.jpg",
  "*.jpeg",
  "*.gif",
  "*.webp",
  "*.ico",
  "*.svg",
  "*.pdf",
  "*.zip",
  "*.tar",
  "*.gz",
  "*.woff",
  "*.woff2",
  "*.ttf",
  "*.eot",
  "*.mp3",
  "*.mp4",
  "*.wasm",
];

export const DEFAULT_DENY_PATTERNS = [
  ".env",
  ".env.*",
  "*.pem",
  "*.key",
  "*.p12",
  "*.pfx",
  "id_rsa",
  "id_ed25519",
];

export const ConfigSchema = z.object({
  ignore: z.array(z.string().min(1)).default(DEFAULT_IGNORE_PATTERNS),
  allow: z.array(z.string().min(1)).default([]),
  deny: z.array(z.string().min(1)).default(DEFAULT_DENY_PATTERNS),
  maxFileSizeBytes: z
    .number()
    .int()
    .positive()
    .max(10 * 1024 * 1024)
    .default(512 * 1024),
  defaultTokenBudget: z.number().int().min(200).max(200_000).default(4000),
  dbPath: z.string().min(1).default(".tokenmap/index.sqlite"),
});

export const DEFAULT_CONFIG: TokenMapConfig = ConfigSchema.parse({});

export const CONFIG_FILENAMES = [".tokenmaprc.json", "tokenmap.config.json"];

/**
 * Loads and validates configuration from `<rootDir>/.tokenmaprc.json`
 * (or `tokenmap.config.json`) merged with safe defaults.
 */
export function loadConfig(
  rootDir: string,
  overrides: Partial<TokenMapConfig> = {},
): TokenMapConfig {
  let fileConfig: Record<string, unknown> = {};

  for (const filename of CONFIG_FILENAMES) {
    const candidate = path.join(rootDir, filename);
    if (existsSync(candidate)) {
      const raw = readFileSync(candidate, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        fileConfig = parsed as Record<string, unknown>;
      } else {
        throw new Error(`Invalid config object in ${filename}`);
      }
      break;
    }
  }

  const merged = {
    ...fileConfig,
    ...Object.fromEntries(
      Object.entries(overrides).filter(([, value]) => value !== undefined),
    ),
  };

  return ConfigSchema.parse(merged);
}

/**
 * Resolves a relative or absolute path and guarantees it stays inside `rootDir`.
 */
export function resolveSafePath(rootDir: string, targetPath: string): string {
  const normalizedRoot = path.resolve(rootDir);
  const resolved = path.resolve(normalizedRoot, targetPath);
  const relative = path.relative(normalizedRoot, resolved);

  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Path escapes repository root: ${targetPath}`);
  }

  return resolved;
}

/**
 * Converts a simple glob pattern (`*`, `**`, `?`) into a RegExp.
 */
export function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, "/").replace(/^\.\//, "");
  let regex = "^";

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!;
    if (ch === "*") {
      if (normalized[i + 1] === "*") {
        if (normalized[i + 2] === "/") {
          regex += "(?:.*/)?";
          i += 2;
        } else {
          regex += ".*";
          i += 1;
        }
      } else {
        regex += "[^/]*";
      }
    } else if (ch === "?") {
      regex += "[^/]";
    } else if (".+^${}()|[]\\".includes(ch)) {
      regex += "\\" + ch;
    } else {
      regex += ch;
    }
  }

  regex += "$";
  return new RegExp(regex, "i");
}

/**
 * Tests whether a POSIX relative path matches any pattern in the list.
 * Patterns without slashes match either the full path or the basename.
 */
export function matchesAnyPattern(
  relativePath: string,
  patterns: string[],
): boolean {
  const posixPath = relativePath.replace(/\\/g, "/");
  const basename = path.posix.basename(posixPath);

  return patterns.some((pattern) => {
    const regex = globToRegExp(pattern);
    if (pattern.includes("/")) {
      return regex.test(posixPath);
    }
    return regex.test(basename) || regex.test(posixPath);
  });
}

/**
 * Returns whether a path is permitted by ignore/deny/allow rules.
 */
export function isPathAllowed(
  relativePath: string,
  config: TokenMapConfig,
): boolean {
  const posixPath = relativePath.replace(/\\/g, "/");

  if (matchesAnyPattern(posixPath, config.deny)) {
    return false;
  }

  if (matchesAnyPattern(posixPath, config.ignore)) {
    return false;
  }

  if (config.allow.length > 0 && !matchesAnyPattern(posixPath, config.allow)) {
    return false;
  }

  return true;
}
