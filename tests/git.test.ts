import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { getGitContext } from "../src/git.js";

it("reports the working tree, recent commits and file churn", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "tokenmap-git-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();

  try {
    // Keep the fixture independent of the developer's repository and Git config.
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("GIT_")) vi.stubEnv(key, undefined);
    }
    vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
    vi.stubEnv("GIT_CONFIG_GLOBAL", os.devNull);
    git("init", "-b", "fixture");
    git("config", "user.name", "Test Author");
    git("config", "user.email", "test@example.com");

    expect(getGitContext(dir)).toMatchObject({
      isGitRepo: true,
      changedFiles: [],
      recentCommits: [],
      hotFiles: [],
    });

    const file = path.join(dir, "app.ts");
    writeFileSync(file, "first\n");
    writeFileSync(path.join(dir, "notes.md"), "notes\n");
    git("add", "app.ts", "notes.md");
    git("commit", "-m", "Initial files");
    const first = git("rev-parse", "--short", "HEAD");

    writeFileSync(file, "second\n");
    git("commit", "-am", "Update app");
    const second = git("rev-parse", "--short", "HEAD");
    writeFileSync(file, "uncommitted\n");

    const context = getGitContext(dir);
    expect(context.isGitRepo).toBe(true);
    expect(context.branch).toBe("fixture");
    expect(context.changedFiles).toEqual(["app.ts"]);
    expect(context.recentCommits).toMatchObject([
      { hash: second, author: "Test Author", subject: "Update app" },
      { hash: first, author: "Test Author", subject: "Initial files" },
    ]);
    expect(context.hotFiles).toEqual([
      { path: "app.ts", commits: 2 },
      { path: "notes.md", commits: 1 },
    ]);

    const notes = getGitContext(dir, { filePath: "notes.md", limitCommits: 1 });
    expect(notes.recentCommits).toEqual([context.recentCommits[1]]);
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});
