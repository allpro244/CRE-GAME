// cycleDev must not pin on hard rails — spring-loaded drift stays inside [-1,1].
//   pnpm engine && pnpm cycle-dev
//
// Read off the centuries the other long checks play (qa/null-town.mjs). It played four of its own, an hour more a night.
import { nullTown } from "./qa/null-town.mjs";

const SEEDS = (process.env.SEEDS ?? "550991,12007,73303,11,22,7").split(",").map(Number);
const MONTHS = Number(process.env.HZ ?? 1200);
if (![...SEEDS, MONTHS].every((x) => Number.isSafeInteger(x) && x > 0)) throw Error("invalid test sample");

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};

const pinned = { hi: 0, lo: 0, out: 0, n: 0 };
for (const seed of SEEDS) {
  const { rows } = await nullTown(seed, MONTHS);
  for (const { cycleDev: c } of rows.slice(0, MONTHS)) {
    pinned.n++;
    if (c >= 0.9999) pinned.hi++;
    if (c <= -0.9999) pinned.lo++;
    if (!(Math.abs(c) <= 1)) pinned.out++;
  }
}

const hiPct = (100 * pinned.hi) / pinned.n;
const loPct = (100 * pinned.lo) / pinned.n;
ok("cycleDev not pinned high >5%", hiPct <= 5, `${hiPct.toFixed(1)}% at +1`);
ok("cycleDev not pinned low >5%", loPct <= 5, `${loPct.toFixed(1)}% at -1`);
ok("cycleDev stays in [-1,1]", pinned.out === 0 && pinned.n === SEEDS.length * MONTHS, `${pinned.out} outside in ${pinned.n} months`);

console.log(`\n${fails === 0 ? "cycle-dev pass" : `${fails} cycle-dev failure(s)`}`);
process.exit(fails === 0 ? 0 : 1);
