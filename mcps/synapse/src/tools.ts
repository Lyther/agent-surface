// synapse — transport-agnostic tool set: JSON-Schema specs (for tools/list) + a
// validated dispatcher (for tools/call). Results are JSON-in-text (data, not
// instructions). Lock denials carry in-band hints.
import { z } from "zod";
import {
  LIMITS, SynapseInputError, SynapsePayloadError,
} from "./constants.js";
import {
  TOOLS, TOOL_DESCRIPTIONS,
  type IStore,
  type LockAcquireArgs, type LockListArgs, type LockReleaseArgs,
  type MemoryForgetArgs, type MemoryGetArgs, type MemoryRecallArgs, type MemoryRememberArgs,
} from "./contract.js";

/** `agentId` is memory provenance; `lockOwner` (default: agentId) holds leases, one per server process. */
export interface SessionCtx { agentId: string; projectDbPath: string; lockOwner?: string }
export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean };
}
export type ToolResult = {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

const ok = (data: Record<string, unknown>): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data) }],
  structuredContent: data,
});
const fail = (code: string, message: string): ToolResult => ({ content: [{ type: "text", text: JSON.stringify({ code, message }) }], isError: true });

export function toolSpecs(): ToolSpec[] {
  return (Object.keys(TOOLS) as (keyof typeof TOOLS)[]).map((name) => {
    const meta = TOOLS[name];
    return {
      name,
      description: TOOL_DESCRIPTIONS[name]!,
      inputSchema: z.toJSONSchema(meta.input, { target: "draft-7", io: "input" }) as Record<string, unknown>,
      annotations: {
        readOnlyHint: !meta.mutating,
        destructiveHint: "destructive" in meta && Boolean(meta.destructive),
      },
    };
  });
}

export function buildToolSet(store: IStore, ctx: SessionCtx): { specs: ToolSpec[]; call: (name: string, rawArgs: unknown) => ToolResult } {
  const lockOwner = ctx.lockOwner ?? ctx.agentId;
  const handlers: Record<string, (a: unknown) => ToolResult> = {
    memory_remember: (raw) => {
      const a = raw as MemoryRememberArgs;
      const r = store.remember({ projectDbPath: ctx.projectDbPath, agentId: ctx.agentId, content: a.content, tags: a.tags, global: a.global, supersedes: a.supersedes });
      return ok({ id: r.id, ts: r.ts, agentId: ctx.agentId });
    },
    memory_recall: (raw) => {
      const a = raw as MemoryRecallArgs;
      const r = store.recall({
        projectDbPath: ctx.projectDbPath, agentId: ctx.agentId,
        query: a.query, since: a.since, tags: a.tags, project: a.project,
        limit: a.limit ?? LIMITS.PAGE_LIMIT_DEFAULT, maxBytes: a.maxBytes ?? LIMITS.MAXBYTES_DEFAULT, mode: a.mode ?? "compact",
      });
      return ok({ results: r.results, truncated: r.truncated, cursor: r.cursor });
    },
    memory_get: (raw) => ok({ records: store.get({ projectDbPath: ctx.projectDbPath, agentId: ctx.agentId, ids: (raw as MemoryGetArgs).ids }) }),
    memory_forget: (raw) => {
      const a = raw as MemoryForgetArgs;
      const r = store.forget({ projectDbPath: ctx.projectDbPath, agentId: ctx.agentId, id: a.id, reason: a.reason });
      return r ? ok({ id: r.id, ts: r.ts, status: "redacted" }) : fail("NOT_FOUND", `no live memory with id ${a.id}`);
    },
    lock_acquire: (raw) => {
      const a = raw as LockAcquireArgs;
      const r = store.acquire({ projectDbPath: ctx.projectDbPath, agentId: lockOwner, glob: a.glob, ttlMs: a.ttlMs ?? LIMITS.RESERVE_TTL_MS_DEFAULT });
      return r.ok
        ? ok({ ok: true, glob: r.lock.glob, agentId: r.lock.agentId, expiresAt: r.lock.expiresAt })
        : ok({ ok: false, heldBy: r.heldBy, expiresAt: r.expiresAt, suggestion: `Held by ${r.heldBy} until ${new Date(r.expiresAt).toISOString()}. Pick other work or retry after it expires.` });
    },
    lock_release: (raw) => ok({ ok: true, released: store.release({ projectDbPath: ctx.projectDbPath, agentId: lockOwner, glob: (raw as LockReleaseArgs).glob }).released }),
    lock_list: (raw) => ok({ locks: store.listLocks({ projectDbPath: ctx.projectDbPath, globFilter: (raw as LockListArgs).globFilter }) }),
  };

  return {
    specs: toolSpecs(),
    call(name, rawArgs) {
      const tool = (TOOLS as Record<string, { input: { safeParse: (v: unknown) => { success: boolean; data?: unknown; error?: { issues: { message: string }[] } } } }>)[name];
      const handler = handlers[name];
      if (!tool || !handler) return fail("INVALID_INPUT", `unknown tool: ${name}`);
      const parsed = tool.input.safeParse(rawArgs ?? {});
      if (!parsed.success) return fail("INVALID_INPUT", (parsed.error?.issues ?? []).map((i) => i.message).join("; ") || "invalid arguments");
      try {
        return handler(parsed.data);
      } catch (error) {
        if (error instanceof SynapseInputError) return fail("INVALID_INPUT", error.message);
        if (error instanceof SynapsePayloadError) return fail("PAYLOAD_TOO_LARGE", error.message);
        // A store failure, such as a write that waited out busy_timeout behind other sessions, is this
        // call's result: the model sees it and can retry, where a protocol error may never reach it.
        return fail("INTERNAL", error instanceof Error ? error.message : String(error));
      }
    },
  };
}
