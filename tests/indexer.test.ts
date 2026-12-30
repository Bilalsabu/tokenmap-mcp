import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getGitContext } from "../src/git.js";
import { CodebaseIndexer } from "../src/indexer.js";

const tempDirs: string[] = [];

function createFixtureRepo(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "tokenmap-idx-"));
  tempDirs.push(dir);
  mkdirSync(path.join(dir, "src"), { recursive: true });

  writeFileSync(
    path.join(dir, "src", "math.ts"),
    `export function addNumbers(a: number, b: number): number {
  return a + b;
}

export function multiplyNumbers(a: number, b: number): number {
  return a * b;
}
`,
  );

  writeFileSync(
    path.join(dir, "src", "app.ts"),
    `import { addNumbers } from "./math.js";

export class CalculatorApp {
  compute(x: number, y: number): number {
    return addNumbers(x, y);
  }
}
`,
  );

  // Denied secret file must never be indexed
  writeFileSync(path.join(dir, ".env"), "SECRET_KEY=supersecret\n");
  // Binary file must be skipped
  writeFileSync(path.join(dir, "blob.dat"), Buffer.from([0, 1, 2, 0, 3]));

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("CodebaseIndexer integration", () => {
  it("indexes incrementally, skips denied/binary files, and prunes deletions", () => {
    const dir = createFixtureRepo();
    const indexer = new CodebaseIndexer(dir, { dbPath: ":memory:" });
    try {
      const first = indexer.index();
      expect(first.totalFiles).toBe(2);
      expect(first.indexedFiles).toBe(2);
      expect(first.totalSymbols).toBeGreaterThanOrEqual(3);
      expect(first.totalImports).toBe(1);
      expect(first.skippedFiles).toBeGreaterThanOrEqual(2);

      // Warm run should not re-index unchanged files
      const second = indexer.index();
      expect(second.indexedFiles).toBe(0);
      expect(second.removedFiles).toBe(0);

      // Modify one file -> only 1 updated
      writeFileSync(
        path.join(dir, "src", "math.ts"),
        `export function addNumbers(a: number, b: number): number {
  return a + b + 0;
}
export function subtractNumbers(a: number, b: number): number {
  return a - b;
}
`,
      );
      const third = indexer.index();
      expect(third.indexedFiles).toBe(1);
      expect(indexer.searchSymbols("subtractNumbers")).toHaveLength(1);

      // Delete file -> pruned
      unlinkSync(path.join(dir, "src", "app.ts"));
      const fourth = indexer.index();
      expect(fourth.removedFiles).toBe(1);
      expect(fourth.totalFiles).toBe(1);
    } finally {
      indexer.close();
    }
  });

  it("retrieves ranked context, outlines, and architecture Mermaid maps", () => {
    const dir = createFixtureRepo();
    const indexer = new CodebaseIndexer(dir, { dbPath: ":memory:" });
    try {
      indexer.index();

      const symbols = indexer.searchSymbols("CalculatorApp", {
        kind: "class",
      });
      expect(symbols).toHaveLength(1);
      expect(symbols[0]?.path).toBe("src/app.ts");

      const bundle = indexer.retrieveContext("addNumbers compute", {
        budgetTokens: 500,
      });
      expect(bundle.snippets.length).toBeGreaterThan(0);
      expect(bundle.usedTokens).toBeLessThanOrEqual(500);
      expect(bundle.estimatedFullRepoTokens).toBeGreaterThan(0);

      const outline = indexer.getFileOutline("src/math.ts");
      expect(outline).not.toBeNull();
      expect(outline?.importers).toEqual(["src/app.ts"]);
      expect(indexer.getFileOutline("src/missing.ts")).toBeNull();

      const arch = indexer.getArchitectureSummary();
      expect(arch.totalFiles).toBe(2);
      expect(arch.mermaid).toContain("flowchart LR");
      expect(arch.hubs[0]?.path).toBe("src/math.ts");
      expect(arch.hubs[0]?.importedBy).toBe(1);

      const git = getGitContext(dir);
      expect(git.isGitRepo).toBe(false);
    } finally {
      indexer.close();
    }
  });
});
