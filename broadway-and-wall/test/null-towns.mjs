// THE LONG MARKET CHECKS, ON THE SAME CENTURIES. rent-anchor, supply-answers, industrial-exit, late-densify, vac-tape and
// cycle-dev each ask their own question of towns nobody plays in (qa/null-town.mjs keeps a century once it is played). One at a
// time, on a machine of their own, each played the same six centuries again. This plays every century they read once, as
// many at a time as the machine has cores, and then runs the six.
//
//   node test/null-towns.mjs                  JOBS=2 to play fewer at once
import { spawn, spawnSync } from "node:child_process";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { qaDir } from "./qa-engine.mjs";
import { typedDir } from "./rs-engine.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), CHECKS = ["rent-anchor", "supply-answers", "industrial-exit", "late-densify", "vac-tape", "cycle-dev"];
if (process.env.NULL_TOWN) {
  const { nullTown } = await import("./qa/null-town.mjs");
  await nullTown(...JSON.parse(process.env.NULL_TOWN));
  process.exit(0);
}
const env = { ...process.env, RS_TYPED: typedDir(), RS_QA: qaDir() };   // built once, before the children start
for (const k of ["SEEDS", "HZ"]) delete env[k];
// [seed, months, which town]: a check asked for one not played here plays it itself, and says so by its time
const towns = [...[550991, 12007, 73303, 11, 22, 7, 42].map((s) => [s, 1200, 0]), [15838, 360, 1], [7919, 360, 2]];
const failed = [];
await Promise.all(Array.from({ length: Number(process.env.JOBS ?? availableParallelism()) }, async () => {
  while (towns.length) {
    const town = towns.shift(), t0 = performance.now();
    const code = await new Promise((done) => spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...env, NULL_TOWN: JSON.stringify(town) }, stdio: "inherit" })
      .on("error", () => done(1)).on("close", (c, sig) => done(c ?? sig)));
    console.log(`seed ${town[0]}: ${town[1] / 12} years played in ${((performance.now() - t0) / 60000).toFixed(1)} minutes${code ? `, exit ${code}` : ""}`);
    if (code) failed.push(`seed ${town[0]}`);
  }
}));
for (const check of CHECKS) {
  const t0 = performance.now(), { status, signal } = spawnSync(process.execPath, [join(HERE, `${check}.mjs`)], { env, stdio: "inherit" });
  console.log(`${check}: ${status === 0 ? "passed" : `failed (${status ?? signal})`} in ${((performance.now() - t0) / 1000).toFixed(0)}s`);
  if (status !== 0) failed.push(check);
}
if (failed.length) { console.log(`\nFAILED: ${failed.join(", ")}`); process.exit(1); }
