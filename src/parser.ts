import type { ExtractedImport, ExtractedSymbol, SymbolKind } from "./types.js";

export interface ParseOutput {
  symbols: ExtractedSymbol[];
  imports: ExtractedImport[];
}

function estimateBlockEnd(
  lines: string[],
  startIndex: number,
  language: string,
): number {
  const maxScan = Math.min(lines.length, startIndex + 250);

  if (language === "python") {
    const startLine = lines[startIndex] ?? "";
    const baseIndent = startLine.length - startLine.trimStart().length;
    let end = startIndex + 1;

    for (let i = startIndex + 1; i < maxScan; i++) {
      const line = lines[i] ?? "";
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) {
        continue;
      }
      const indent = line.length - line.trimStart().length;
      if (indent <= baseIndent) {
        break;
      }
      end = i + 1;
    }
    return end;
  }

  let depth = 0;
  let sawBrace = false;

  for (let i = startIndex; i < maxScan; i++) {
    const line = lines[i] ?? "";
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (ch === "{") {
        depth++;
        sawBrace = true;
      } else if (ch === "}") {
        depth--;
        if (sawBrace && depth <= 0) {
          return i + 1;
        }
      }
    }
    if (!sawBrace && line.trimEnd().endsWith(";")) {
      return i + 1;
    }
  }

  return Math.min(lines.length, startIndex + 1);
}

function makeSymbol(
  lines: string[],
  lineIndex: number,
  language: string,
  name: string,
  kind: SymbolKind,
  exported: boolean,
): ExtractedSymbol {
  const signature = (lines[lineIndex] ?? "").trim().slice(0, 140);
  return {
    name,
    kind,
    line: lineIndex + 1,
    endLine: estimateBlockEnd(lines, lineIndex, language),
    signature,
    exported,
  };
}

function parseTsJs(lines: string[], language: string): ParseOutput {
  const symbols: ExtractedSymbol[] = [];
  const imports: ExtractedImport[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*")) {
      continue;
    }

    // Imports
    const importMatch =
      trimmed.match(/from\s+["']([^"']+)["']/) ??
      trimmed.match(/^import\s+["']([^"']+)["']/) ??
      trimmed.match(/require\(\s*["']([^"']+)["']\s*\)/);
    if (
      importMatch?.[1] &&
      (trimmed.startsWith("import ") ||
        trimmed.startsWith("export ") ||
        trimmed.includes("require("))
    ) {
      const specifier = importMatch[1];
      imports.push({
        specifier,
        line: i + 1,
        isRelative: specifier.startsWith(".") || specifier.startsWith("/"),
      });
    }

    const exported = /^export\s+/.test(trimmed);

    const fnMatch = trimmed.match(
      /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s+([A-Za-z_$][\w$]*)\s*[<(]/,
    );
    if (fnMatch?.[1]) {
      symbols.push(
        makeSymbol(lines, i, language, fnMatch[1], "function", exported),
      );
      continue;
    }

    const classMatch = trimmed.match(
      /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/,
    );
    if (classMatch?.[1]) {
      symbols.push(
        makeSymbol(lines, i, language, classMatch[1], "class", exported),
      );
      continue;
    }

    const ifaceMatch = trimmed.match(
      /^(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/,
    );
    if (ifaceMatch?.[1]) {
      symbols.push(
        makeSymbol(lines, i, language, ifaceMatch[1], "interface", exported),
      );
      continue;
    }

    const typeMatch = trimmed.match(
      /^(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]+>)?\s*=/,
    );
    if (typeMatch?.[1]) {
      symbols.push(
        makeSymbol(lines, i, language, typeMatch[1], "type", exported),
      );
      continue;
    }

    const enumMatch = trimmed.match(
      /^(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/,
    );
    if (enumMatch?.[1]) {
      symbols.push(
        makeSymbol(lines, i, language, enumMatch[1], "enum", exported),
      );
      continue;
    }

    const arrowMatch = trimmed.match(
      /^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?\([^)]*\)\s*(?::[^=]+)?=>/,
    );
    if (arrowMatch?.[1]) {
      symbols.push(
        makeSymbol(lines, i, language, arrowMatch[1], "function", exported),
      );
      continue;
    }

    if (exported) {
      const constMatch = trimmed.match(/^export\s+const\s+([A-Za-z_$][\w$]*)/);
      if (constMatch?.[1]) {
        symbols.push(
          makeSymbol(lines, i, language, constMatch[1], "const", true),
        );
      }
    }
  }

  return { symbols, imports };
}

function parsePython(lines: string[]): ParseOutput {
  const symbols: ExtractedSymbol[] = [];
  const imports: ExtractedImport[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const fromImport = trimmed.match(/^from\s+(\.*[\w.]*)\s+import\s+/);
    if (fromImport?.[1]) {
      const specifier = fromImport[1];
      imports.push({
        specifier,
        line: i + 1,
        isRelative: specifier.startsWith("."),
      });
      continue;
    }

    const plainImport = trimmed.match(/^import\s+([\w.]+)/);
    if (plainImport?.[1]) {
      imports.push({
        specifier: plainImport[1],
        line: i + 1,
        isRelative: false,
      });
      continue;
    }

    const classMatch = trimmed.match(/^class\s+([A-Za-z_]\w*)/);
    if (classMatch?.[1]) {
      symbols.push(
        makeSymbol(
          lines,
          i,
          "python",
          classMatch[1],
          "class",
          !classMatch[1].startsWith("_"),
        ),
      );
      continue;
    }

    const fnMatch = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
    if (fnMatch?.[1]) {
      const indent = line.length - line.trimStart().length;
      const kind: SymbolKind = indent > 0 ? "method" : "function";
      symbols.push(
        makeSymbol(
          lines,
          i,
          "python",
          fnMatch[1],
          kind,
          !fnMatch[1].startsWith("_"),
        ),
      );
    }
  }

  return { symbols, imports };
}

function parseGo(lines: string[]): ParseOutput {
  const symbols: ExtractedSymbol[] = [];
  const imports: ExtractedImport[] = [];
  let inImportBlock = false;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? "").trim();
    if (!trimmed || trimmed.startsWith("//")) {
      continue;
    }

    if (trimmed === "import (") {
      inImportBlock = true;
      continue;
    }
    if (inImportBlock) {
      if (trimmed === ")") {
        inImportBlock = false;
        continue;
      }
      const match = trimmed.match(/"([^"]+)"/);
      if (match?.[1]) {
        imports.push({
          specifier: match[1],
          line: i + 1,
          isRelative: false,
        });
      }
      continue;
    }

    const singleImport = trimmed.match(/^import\s+(?:\w+\s+)?"([^"]+)"/);
    if (singleImport?.[1]) {
      imports.push({
        specifier: singleImport[1],
        line: i + 1,
        isRelative: false,
      });
      continue;
    }

    const fnMatch = trimmed.match(/^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/);
    if (fnMatch?.[1]) {
      const isExported = /^[A-Z]/.test(fnMatch[1]);
      const isMethod = trimmed.startsWith("func (");
      symbols.push(
        makeSymbol(
          lines,
          i,
          "go",
          fnMatch[1],
          isMethod ? "method" : "function",
          isExported,
        ),
      );
      continue;
    }

    const typeMatch = trimmed.match(/^type\s+([A-Za-z_]\w*)\s+(struct|interface)/);
    if (typeMatch?.[1] && typeMatch[2]) {
      const kind: SymbolKind =
        typeMatch[2] === "struct" ? "struct" : "interface";
      symbols.push(
        makeSymbol(
          lines,
          i,
          "go",
          typeMatch[1],
          kind,
          /^[A-Z]/.test(typeMatch[1]),
        ),
      );
    }
  }

  return { symbols, imports };
}

function parseRust(lines: string[]): ParseOutput {
  const symbols: ExtractedSymbol[] = [];
  const imports: ExtractedImport[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? "").trim();
    if (!trimmed || trimmed.startsWith("//")) {
      continue;
    }

    const useMatch = trimmed.match(/^(?:pub\s+)?use\s+([^;]+);/);
    if (useMatch?.[1]) {
      imports.push({
        specifier: useMatch[1].trim(),
        line: i + 1,
        isRelative:
          useMatch[1].startsWith("self::") || useMatch[1].startsWith("super::"),
      });
      continue;
    }

    const exported = /^pub\b/.test(trimmed);
    const fnMatch = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/);
    if (fnMatch?.[1]) {
      symbols.push(makeSymbol(lines, i, "rust", fnMatch[1], "function", exported));
      continue;
    }

    const structMatch = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_]\w*)/);
    if (structMatch?.[1]) {
      symbols.push(makeSymbol(lines, i, "rust", structMatch[1], "struct", exported));
      continue;
    }

    const enumMatch = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_]\w*)/);
    if (enumMatch?.[1]) {
      symbols.push(makeSymbol(lines, i, "rust", enumMatch[1], "enum", exported));
      continue;
    }

    const traitMatch = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_]\w*)/);
    if (traitMatch?.[1]) {
      symbols.push(makeSymbol(lines, i, "rust", traitMatch[1], "interface", exported));
    }
  }

  return { symbols, imports };
}

function parseJava(lines: string[]): ParseOutput {
  const symbols: ExtractedSymbol[] = [];
  const imports: ExtractedImport[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? "").trim();
    if (!trimmed || trimmed.startsWith("//")) {
      continue;
    }

    const importMatch = trimmed.match(/^import\s+(?:static\s+)?([\w.*]+);/);
    if (importMatch?.[1]) {
      imports.push({
        specifier: importMatch[1],
        line: i + 1,
        isRelative: false,
      });
      continue;
    }

    const exported = /^public\b/.test(trimmed);
    const typeMatch = trimmed.match(
      /^(?:public|protected|private)?\s*(?:abstract|final|static)?\s*(class|interface|enum)\s+([A-Za-z_]\w*)/,
    );
    if (typeMatch?.[1] && typeMatch[2]) {
      symbols.push(
        makeSymbol(
          lines,
          i,
          "java",
          typeMatch[2],
          typeMatch[1] as SymbolKind,
          exported,
        ),
      );
      continue;
    }

    const methodMatch = trimmed.match(
      /^(?:public|protected|private)\s+(?:static\s+|final\s+|synchronized\s+)*(?:[\w<>[\],]+\s+)+([A-Za-z_]\w*)\s*\(/,
    );
    if (methodMatch?.[1] && !["if", "for", "while", "switch"].includes(methodMatch[1])) {
      symbols.push(
        makeSymbol(lines, i, "java", methodMatch[1], "method", exported),
      );
    }
  }

  return { symbols, imports };
}

/**
 * Extracts structural symbols and imports for supported programming languages.
 */
export function parseSource(content: string, language: string): ParseOutput {
  const lines = content.split("\n");

  switch (language) {
    case "typescript":
    case "javascript":
      return parseTsJs(lines, language);
    case "python":
      return parsePython(lines);
    case "go":
      return parseGo(lines);
    case "rust":
      return parseRust(lines);
    case "java":
      return parseJava(lines);
    default:
      return { symbols: [], imports: [] };
  }
}
