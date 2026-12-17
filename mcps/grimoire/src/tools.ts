// grimoire — the 2 read-only tool definitions: their strict input schemas (zod, for the host
// schema + validation) and the dispatch to the store. server.ts wires these onto an
// McpServer. Results are the typed status DTOs from store; the server renders them as
// structuredContent + a pure JSON text mirror.
import {
  GetInput, SearchInput, TOOL_DESCRIPTIONS,
  type GetArgs, type SearchArgs,
} from "./contract.js";
import type { Store } from "./store.js";

export type GrimoireInputSchema = typeof SearchInput | typeof GetInput;

export interface GrimoireTool {
  name: string;
  description: string;
  inputSchema: GrimoireInputSchema;
  run(store: Store, args: unknown): unknown;
}

export function grimoireTools(): GrimoireTool[] {
  return [
    {
      name: "grimoire_search",
      description: TOOL_DESCRIPTIONS["grimoire_search"]!,
      inputSchema: SearchInput,
      run: (s, a) => s.search((a ?? {}) as SearchArgs),
    },
    {
      name: "grimoire_get",
      description: TOOL_DESCRIPTIONS["grimoire_get"]!,
      inputSchema: GetInput,
      run: (s, a) => s.get(a as GetArgs),
    },
  ];
}
