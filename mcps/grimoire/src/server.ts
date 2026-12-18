// grimoire — stdio MCP server. Read-only: opens the self-contained index via Store and
// serves the 2 tools (grimoire_search, grimoire_get). Every result is structuredContent
// (the typed status DTO) plus a pure JSON text mirror.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CONTRACT_VERSION, SEARCH_GET_HINT, buildServerInstructions } from "./contract.js";
import { Store } from "./store.js";
import { grimoireTools } from "./tools.js";

function hasSearchHits(result: unknown): boolean {
  if (typeof result !== "object" || result === null) return false;
  if (!("status" in result) || result.status !== "ok") return false;
  return "hits" in result && Array.isArray(result.hits) && result.hits.length > 0;
}

export function createServer(store: Store): McpServer {
  const packs = store.indexedPacks();
  store.close();
  const server = new McpServer(
    { name: "grimoire", version: CONTRACT_VERSION },
    { capabilities: { tools: {} }, instructions: buildServerInstructions(packs) },
  );
  for (const tool of grimoireTools()) {
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: tool.inputSchema, annotations: { readOnlyHint: true } },
      (args: unknown) => {
        const result = tool.run(store, args);
        const content: { type: "text"; text: string }[] = [{ type: "text", text: JSON.stringify(result) }];
        if (tool.name === "grimoire_search" && hasSearchHits(result)) {
          content.push({ type: "text", text: SEARCH_GET_HINT });
        }
        return { structuredContent: result as Record<string, unknown>, content };
      },
    );
  }
  return server;
}

async function main(): Promise<void> {
  const store = new Store();
  const server = createServer(store);
  let closed = false;
  const shutdown = (): void => {
    if (closed) return;
    closed = true;
    store.close();
    process.exit(0);
  };
  process.stdin.once("end", shutdown);
  process.stdin.once("close", shutdown);
  await server.connect(new StdioServerTransport());
  process.stderr.write("[grimoire-server] stdio MCP ready\n");
}

if (process.argv[1] && process.argv[1].endsWith("server.js")) {
  main().catch((e) => {
    process.stderr.write(`[grimoire-server] fatal: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(1);
  });
}
