// OpenCode 2 server plugin. Keep the cursor and record formatting in Synapse's native hook.
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export default {
  id: "agent-surface-synapse",
  async setup(ctx) {
    const launcher = join(homedir(), ".local", "bin", "synapse-hook");
    const writes = new Map();
    const check = async (sessionID, hook_event_name) => {
      const responses = writes.get(sessionID);
      writes.delete(sessionID);
      try {
        const request = run(launcher, { timeout: 3000 });
        request.child.stdin.end(JSON.stringify({
          session_id: `opencode:${sessionID}`, cwd: ctx.location.directory, hook_event_name,
          ...(responses && { tool_name: "synapse_memory_remember", tool_response: responses }),
        }));
        const { stdout } = await request;
        return stdout ? JSON.parse(stdout) : null;
      } catch (error) {
        console.warn("[synapse-hook]", error.message);
        return null;
      }
    };

    await ctx.tool.hook("execute.after", async (event) => {
      if (event.status !== "completed") return;
      // Code Mode drops the inner call's content. Collect our write receipts there and
      // deliver peers' updates once, on the outer execute result the model actually sees.
      if (event.tool === "synapse_memory_remember") {
        const responses = writes.get(event.sessionID) ?? [];
        responses.push(JSON.stringify(event.result.output));
        writes.set(event.sessionID, responses);
      }
      if (event.codemode) return;
      const update = await check(event.sessionID, "PostToolUse");
      const text = update?.hookSpecificOutput?.additionalContext;
      if (!text) return;
      const { content } = event.result;
      event.result = {
        ...event.result,
        content: typeof content === "string" ? `${content}\n\n${text}` : [...(content ?? []), { type: "text", text }],
      };
    });

    // Resume at most once per turn. Only Synapse's count and recall instructions enter the inbox.
    const continued = new Set();
    await ctx.session.hook("experimental.idle", async ({ sessionID, background }) => {
      if (background.some((job) => job.sessionID === sessionID)) return;
      if (continued.delete(sessionID)) return;
      const update = await check(sessionID, "Stop");
      if (!update?.reason) return;
      continued.add(sessionID);
      await ctx.session.synthetic({ sessionID, text: update.reason, resume: true });
    });
  },
};
