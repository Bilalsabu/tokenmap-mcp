import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  globToRegExp,
  isPathAllowed,
  loadConfig,
  matchesAnyPattern,
  resolveSafePath,
} from "../src/config.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "tokenmap-cfg-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("config", () => {
  it("loads defaults when no config file exists", () => {
    const dir = makeTempDir();
    const cfg = loadConfig(dir);
    expect(cfg.defaultTokenBudget).toBe(4000);
    expect(cfg.deny).toContain(".env");
  });

  it("merges .tokenmaprc.json and CLI overrides", () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, ".tokenmaprc.json"),
      JSON.stringify({
        defaultTokenBudget: 2500,
        allow: ["src/**"],
      }),
    );
    const cfg = loadConfig(dir, { defaultTokenBudget: 1200 });
    expect(cfg.defaultTokenBudget).toBe(1200);
    expect(cfg.allow).toEqual(["src/**"]);
  });

  it("rejects non-object config file", () => {
    const dir = makeTempDir();
    writeFileSync(path.join(dir, ".tokenmaprc.json"), JSON.stringify([1, 2, 3]));
    expect(() => loadConfig(dir)).toThrow(/Invalid config object/);
  });

  it("prevents path traversal outside repository root", () => {
    const dir = makeTempDir();
    expect(resolveSafePath(dir, "src/index.ts")).toBe(
      path.join(dir, "src", "index.ts"),
    );
    expect(() => resolveSafePath(dir, "../secret.txt")).toThrow(
      /escapes repository root/,
    );
  });

  it("matches glob patterns accurately", () => {
    expect(globToRegExp("src/**/*.ts").test("src/a/b/c.ts")).toBe(true);
    expect(globToRegExp("src/*.ts").test("src/a/b.ts")).toBe(false);
    expect(matchesAnyPattern("node_modules/pkg/index.js", DEFAULT_CONFIG.ignore)).toBe(true);
  });

  it("enforces deny over allow and ignore", () => {
    const cfg = { ...DEFAULT_CONFIG, allow: ["**/*"] };
    expect(isPathAllowed(".env", cfg)).toBe(false);
    expect(isPathAllowed("certs/server.pem", cfg)).toBe(false);
    expect(isPathAllowed("src/app.ts", cfg)).toBe(true);
  });
});
