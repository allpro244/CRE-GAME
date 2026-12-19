// Build once, then isolate each campaign in its own process. Failure histories go
// to stderr, successful summary lines to stdout, with the seed on every record.
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { typedDir } from "./rs-engine.mjs";

const engine = typedDir();
const script = fileURLToPath(new URL("./career-stress.mjs", import.meta.url));
const campaigns = [
  ...[22, 4242, 12007].map(seed => [seed, 180]),
  ...[11, 33, 77, 101, 201, 305, 401, 501, 601, 701, 801, 901].map(seed => [seed, 48]),
  ...Array.from({ length: 85 }, (_, i) => [2001+i, 24]),
];
const queue = campaigns.slice(0, Number(process.env.CAREERS ?? campaigns.length));
const jobs = Number(process.env.JOBS ?? Math.min(3, availableParallelism()));
if (!queue.length || !Number.isSafeInteger(jobs) || jobs < 1) throw Error("Choose positive CAREERS and JOBS");
let passed = 0, failed = 0;
async function worker() {
  while (queue.length) {
    const [seed, months] = queue.shift();
    const env = { ...process.env, RS_TYPED: engine, SEED: String(seed), BW_SEED: String(seed), HZ: process.env.HZ ?? String(months) };
    const ok = await new Promise((resolve, reject) => {
      const proc = spawn(process.execPath, [script], { env, stdio: ["ignore", "pipe", "pipe"] });
      let output = "", error = "";
      proc.stdout.setEncoding("utf8").on("data", chunk => { output += chunk; });
      proc.stderr.setEncoding("utf8").on("data", chunk => { error += chunk; });
      proc.on("error", reject);
      proc.on("close", code => {
        const line = output.trim().split("\n").at(-1);
        if (code === 0 && line.startsWith('{"seed":')) {
          console.log(line);
          resolve(true);
        } else {
          console.error("Failed seed", seed, "months", env.HZ, output, error);
          resolve(false);
        }
      });
    });
    if (ok) passed++; else failed++;
  }
}
await Promise.all(Array.from({ length: Math.min(queue.length, jobs) }, worker));
console.error("Campaigns passed", passed, "failed", failed);
if (failed) process.exitCode = 1;
