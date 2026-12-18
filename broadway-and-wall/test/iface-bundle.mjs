// THE ENGINE WITH THE INTERFACE SWITCH OVER IT, for the harnesses that call the engine as the screens do
// (test/rs-iface.mjs, test/native-month.mjs --combo): the harness's engine entry (test/.entry.ts, `pnpm engine`)
// with src/iface/gen's wrappers exported over it, one engine instance, and the switch's own calls. Built to
// test/.engine-iface.mjs; the switch reads its mode (BW_IFACE) when the bundle loads.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
export const IFACE_BUNDLE = join(HERE, ".engine-iface.mjs");

/** Write test/.entry-iface.ts and bundle it; false when esbuild failed. */
export function buildIfaceBundle() {
  const GEN = join(APP, "src", "iface", "gen");
  const wrapped = readdirSync(GEN).map((f) => {
    const names = [...readFileSync(join(GEN, f), "utf8").matchAll(/^export const (\w+):/gm)].map((m) => m[1]);
    return `export { ${names.join(", ")} } from "../src/iface/gen/${f.replace(/\.ts$/, "")}";`;
  });
  writeFileSync(join(HERE, ".entry-iface.ts"), [
    `export * from "./.entry";`,
    `import * as RAW from "./.entry";`,
    `export { RAW as __ts };`,
    ...wrapped,
    `export { ifaceMode, ifaceReport, ifaceReset, ifaceBypass, ifaceState, ifaceAdopt, install, shown, via, nativeAnswer, nativeResume, nativeReadsFill, nativeReadsTown, nativeReadsStats, nativeReadsReset, nativeReadsOn, nativeReadsRefused } from "../src/iface/runtime";`,
    "",
  ].join("\n"));
  const WIN = process.platform === "win32";
  const b = spawnSync(join(APP, "node_modules", ".bin", WIN ? "esbuild.cmd" : "esbuild"),
    [join(HERE, ".entry-iface.ts"), "--bundle", "--format=esm", "--platform=node", "--log-level=warning", `--outfile=${IFACE_BUNDLE}`], { stdio: "inherit", shell: WIN });
  return !b.status;
}
