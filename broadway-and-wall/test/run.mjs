// The selected suite loads its Rust engine. Never construct a JS engine.
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {dirname,join} from "node:path";
const HERE=dirname(fileURLToPath(import.meta.url));
const which = process.argv.includes("--balance") ? "audit.mjs"
  : process.argv.includes("--econ") ? "econ.mjs"
  : process.argv.includes("--stats") ? "stats.mjs"
  : process.argv.includes("--play") ? "play50.mjs"
  : process.argv.includes("--playdev") ? "playdev.mjs"
  : process.argv.includes("--devyield") ? "devyield.mjs"
  : process.argv.includes("--leaseup") ? "leaseup.mjs"
  : process.argv.includes("--banks") ? "banks.mjs"
  : "invariants.mjs";
const run = spawnSync(process.execPath, [join(HERE, which)], { stdio: "inherit", env: process.env });
process.exit(run.status ?? 1);
