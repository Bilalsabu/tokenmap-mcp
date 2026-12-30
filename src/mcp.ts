import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { getGitContext } from "./git.js";
import { CodebaseIndexer } from "./indexer.js";
import type { SymbolKind } from "./types.js";

const SYMBOL_KINDS: [SymbolKind, ...SymbolKind[]] = [
  "function",
  "class",
  "interface",
  "type",
  "method",
  "enum",
  "struct",
  "const",
];

function jsonResult(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

/**
 * Creates a configured TokenMap MCP server instance bound to `indexer`.
 */
export function createTokenMapServer(indexer: CodebaseIndexer): McpServer {
  const server = new McpServer({
    name: "tokenmap-mcp",
    version: "0.1.0",
  });

  server.tool(
    "index_repository",
    "Incrementally index or rebuild the local SQLite codebase index.",
    {
      force: z
        .boolean()
        .optional()
        .describe("Set true to wipe and rebuild the index from scratch."),
    },
    async ({ force }) => {
      const summary = indexer.index({ force });
      return jsonResult(summary);
    },
  );

  server.tool(
    "search_symbols",
    "Search indexed functions, classes, interfaces, types, methods, enums, structs, and exported constants.",
    {
      query: z.string().describe("Symbol name or signature substring."),
      kind: z.enum(SYMBOL_KINDS).optional().describe("Filter by symbol kind."),
      language: z.string().optional().describe("Filter by language name."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe("Maximum results (default 25)."),
    },
    async ({ query, kind, language, limit }) => {
      const results = indexer.searchSymbols(query, { kind, language, limit });
      return jsonResult({ count: results.length, results });
    },
  );

  server.tool(
    "retrieve_context",
    "Retrieve ranked, token-budgeted code snippets relevant to a query, reporting estimated token savings.",
    {
      query: z.string().min(1).describe("Task description or keywords."),
      budgetTokens: z
        .number()
        .int()
        .min(200)
        .max(100_000)
        .optional()
        .describe("Maximum tokens to return."),
      maxSnippets: z
        .number()
        .int()
        .min(1)
        .max(30)
        .optional()
        .describe("Maximum number of file snippets."),
    },
    async ({ query, budgetTokens, maxSnippets }) => {
      const bundle = indexer.retrieveContext(query, {
        budgetTokens,
        maxSnippets,
      });
      return jsonResult(bundle);
    },
  );

  server.tool(
    "get_architecture_map",
    "Return language breakdown, directory stats, top module hubs, and a Mermaid dependency diagram.",
    {},
    async () => {
      const summary = indexer.getArchitectureSummary();
      return jsonResult(summary);
    },
  );

  server.tool(
    "get_file_outline",
    "Return symbols, imports, and reverse importers for a file without reading the full file body.",
    {
      path: z.string().min(1).describe("Repository-relative file path."),
    },
    async ({ path }) => {
      try {
        const outline = indexer.getFileOutline(path);
        if (!outline) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: `File not found in index: ${path}. Run index_repository if it was added recently.`,
              },
            ],
          };
        }
        return jsonResult(outline);
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: error instanceof Error ? error.message : String(error),
            },
          ],
        };
      }
    },
  );

  server.tool(
    "get_git_context",
    "Return git branch, uncommitted changes, recent commits, and high-churn files.",
    {
      limitCommits: z
        .number()
        .int()
        .min(1)
        .max(50)
        .optional()
        .describe("Maximum recent commits to return."),
      filePath: z
        .string()
        .optional()
        .describe("Optional repo-relative path to scope commit history."),
    },
    async ({ limitCommits, filePath }) => {
      const context = getGitContext(indexer.rootDir, {
        limitCommits,
        filePath,
      });
      return jsonResult(context);
    },
  );

  return server;
}

export async function startStdioServer(
  rootDir: string,
  dbPath?: string,
): Promise<void> {
  const indexer = new CodebaseIndexer(rootDir, {
    dbPath: dbPath ?? process.env.TOKENMAP_DB_PATH,
  });
  indexer.index();

  const server = createTokenMapServer(indexer);
  const transport = new StdioServerTransport();

  const shutdown = () => {
    indexer.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await server.connect(transport);
}
