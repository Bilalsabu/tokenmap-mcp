import { execFileSync } from "node:child_process";
import type { GitCommitInfo, GitContextSummary } from "./types.js";

function runGit(rootDir: string, args: string[]): string | null {
  try {
    return execFileSync("git", args, {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
      timeout: 5000,
    }).trimEnd(); // Leading spaces are significant in porcelain status.
  } catch {
    return null;
  }
}

/**
 * Inspects git metadata safely using `execFileSync` (no shell interpolation).
 */
export function getGitContext(
  rootDir: string,
  options: { limitCommits?: number; filePath?: string } = {},
): GitContextSummary {
  const inside = runGit(rootDir, ["rev-parse", "--is-inside-work-tree"]);
  if (inside !== "true") {
    return {
      isGitRepo: false,
      branch: null,
      changedFiles: [],
      recentCommits: [],
      hotFiles: [],
    };
  }

  const branch = runGit(rootDir, ["branch", "--show-current"]) || null;
  const statusRaw = runGit(rootDir, ["status", "--porcelain"]);
  const changedFiles = statusRaw
    ? statusRaw
        .split("\n")
        .map((line) => line.slice(3).trim())
        .filter(Boolean)
    : [];

  const limit = Math.min(Math.max(options.limitCommits ?? 15, 1), 100);
  const logArgs = [
    "log",
    `-${limit}`,
    "--pretty=format:%h%x09%an%x09%cs%x09%s",
  ];
  if (options.filePath) {
    logArgs.push("--", options.filePath);
  }

  const logRaw = runGit(rootDir, logArgs);
  const recentCommits: GitCommitInfo[] = logRaw
    ? logRaw
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [hash = "", author = "", date = "", ...rest] = line.split("\t");
          return {
            hash,
            author,
            date,
            subject: rest.join("\t"),
          };
        })
    : [];

  const churnRaw = runGit(rootDir, [
    "log",
    "-n",
    "100",
    "--name-only",
    "--pretty=format:",
  ]);
  const counts = new Map<string, number>();
  if (churnRaw) {
    for (const line of churnRaw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      counts.set(trimmed, (counts.get(trimmed) ?? 0) + 1);
    }
  }

  const hotFiles = [...counts.entries()]
    .map(([file, commits]) => ({ path: file, commits }))
    .sort((a, b) => b.commits - a.commits || a.path.localeCompare(b.path))
    .slice(0, 10);

  return {
    isGitRepo: true,
    branch,
    changedFiles,
    recentCommits,
    hotFiles,
  };
}
