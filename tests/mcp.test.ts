import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CodebaseIndexer } from "../src/indexer.js";
import { createTokenMapServer } from "../src/mcp.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("createTokenMapServer", () => {
  it("constructs an MCP server with registered tools", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "tokenmap-mcp-"));
    tempDirs.push(dir);
    writeFileSync(path.join(dir, "index.ts"), "export function ping() { return 'pong'; }\n");

    const indexer = new CodebaseIndexer(dir, { dbPath: ":memory:" });
    try {
      indexer.index();
      const server = createTokenMapServer(indexer);
      expect(server).toBeDefined();
    } finally {
      indexer.close();
    }
  });
});
