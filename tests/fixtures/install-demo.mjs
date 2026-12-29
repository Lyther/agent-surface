// Invoked by the disposable test registry under the suite's isolated HOME. Like npx, the launcher it
// writes finds Node through PATH, twice over, so an install has to start it through the wrapper.
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeShims } from "../../src/compiler/mcp-shims.mjs";

const binDir = join(homedir(), ".local", "bin");
const server = fileURLToPath(new URL("../../mcps/grimoire/dist/src/server.js", import.meta.url));

if (process.platform === "win32") {
  writeShims({ binDir, nodeBin: process.execPath, entries: { "surface-demo": server }, override: "DEMO_NODE" });
} else {
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, "surface-demo"), `#!/usr/bin/env node
const { spawn } = require("node:child_process");
spawn("node", [${JSON.stringify(server)}], { stdio: "inherit" }).on("exit", (code) => process.exit(code ?? 1));
`, { mode: 0o755 });
}
