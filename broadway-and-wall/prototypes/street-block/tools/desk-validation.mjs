// Run from broadway-and-wall with node prototypes/street-block/tools/desk-validation.mjs
// Bundle the same TS modules as the release without starting the simulation.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../../src/", import.meta.url));
const result = await build({
  entryPoints: [fileURLToPath(new URL("./design-cases.ts", import.meta.url))],
  bundle: true, write: false, platform: "node", format: "esm", alias: { "@": root },
});
await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64"));
