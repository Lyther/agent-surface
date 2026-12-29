// Invoked by the disposable test registry under the suite's isolated HOME.
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeShims } from "../../src/compiler/mcp-shims.mjs";

writeShims({
  binDir: join(homedir(), ".local", "bin"),
  nodeBin: process.execPath,
  entries: { "surface-demo": fileURLToPath(new URL("../../mcps/grimoire/dist/src/server.js", import.meta.url)) },
  override: "DEMO_NODE",
});
