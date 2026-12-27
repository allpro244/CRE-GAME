// WHAT MOVED, WHEN, AND WHETHER IT CAME BACK: every shock over many towns, read off runs tools/shocks.mjs saved.
//
//   node tools/shocks.mjs --size town --seeds 1,2,3,4,5,6,7,8,9,10 --out <dir> --quiet
//   node tools/shock-paths.mjs <dir> [<dir> ...]                  every event, year by year
//   node tools/shock-paths.mjs <dir> --only demand-recession --by-seed vac.office,sales
//
// Each figure is the shocked town less the same town left alone, averaged over the towns: a share of the untouched town's
// level (%), points (pp), or a count (n). Beside it, how many towns went that way. A figure is starred when the split is
// one that chance gives under 1 time in 20 (a sign test) and it is larger than the same average over the placebos, which
// are shocks of nothing and show how far two copies of a town drift apart by luck.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : undefined; };
const dirs = argv.filter((a, i) => !a.startsWith("--") && !(i && ["--only", "--by-seed"].includes(argv[i - 1])));
const K = ["office", "retail", "industrial", "multifamily"];
/** years after the shock, first and last month of each window */
export const WINDOWS = { "yr 1": [1, 12], "yr 2": [13, 24], "yr 3": [25, 36], "yr 4-5": [37, 60], "yr 6-7": [61, 84], "yr 8-10": [85, 120] };

const at = (r, p) => p.split(".").reduce((o, k) => o?.[k], r);
const share = (a, b) => (r) => (b(r) > 0 ? a(r) / b(r) : NaN);
const sum = (o) => K.reduce((a, k) => a + (o?.[k] ?? 0), 0);
/** name: [how it is read off a month, unit]. `flow` figures are summed over the window, `pp` and `%` averaged. */
export const METRICS = {
  policy: [(r) => r.policy / 100, "pp"], tenY: [(r) => r.tenY / 100, "pp"], cpi: [(r) => r.cpi, "%"], costIdx: [(r) => r.costIdx, "%"],
  natU: [(r) => r.natU, "pp"], u: [(r) => r.u, "pp"], jobs: [(r) => r.jobs, "%"], pop: [(r) => r.pop, "%"],
  ...Object.fromEntries(K.map((k) => [`vac.${k}`, [(r) => r.vac[k], "pp"]])),
  ...Object.fromEntries(K.map((k) => [`rent.${k}`, [(r) => r.rent[k], "%"]])),
  ...Object.fromEntries(K.map((k) => [`eff.${k}`, [(r) => r.eff[k], "%"]])),
  ...Object.fromEntries(K.map((k) => [`cap.${k}`, [(r) => r.cap[k] / 100, "pp"]])),
  ...Object.fromEntries(K.map((k) => [`val.${k}`, [(r) => r.val[k], "%"]])),
  lots: [(r) => r.lots, "%"],
  sales: [(r) => r.sales, "flow"], volume: [(r) => r.volume, "flow"], forced: [(r) => r.forced, "n"], listings: [(r) => r.listings, "%"], distress: [(r) => r.distress, "%"],
  lent: [(r) => r.lent, "flow"], book: [(r) => r.book, "%"], late: [share((r) => r.late, (r) => r.book), "pp"], chargeOffs: [(r) => r.chargeOffs / 1e6, "end"],
  broke: [(r) => r.broke, "end"], buildersBroke: [(r) => r.buildersBroke, "end"], firms: [(r) => r.firms, "%"], bankFailed: [(r) => r.bankFailed, "pp"],
  starts: [(r) => sum(r.starts), "flow"], ...Object.fromEntries(K.map((k) => [`starts.${k}`, [(r) => r.starts[k], "flow"]])),
  building: [(r) => sum(r.building), "flow"], ...Object.fromEntries(K.map((k) => [`stock.${k}`, [(r) => r.stock[k], "%"]])),
  // the player's own buildings, where the runs were made with --player
  ...Object.fromEntries(K.flatMap((k) => [["val", "%"], ["noi", "%"], ["tax", "%"], ["occ", "pp"], ["lend", "pp"], ["rate", "n1"]].map(([f, u]) => [`you.${f}.${k}`, [(r) => (u === "n1" ? r.you?.[k]?.rate / 100 : r.you?.[k]?.[f]), u === "n1" ? "pp" : u]]))),
};

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
/** One town's twin difference over a window. */
export function diff(c, t, name, [a, b]) {
  const [f, unit] = METRICS[name], x = [], y = [];
  for (let i = a; i <= Math.min(b, c.length - 1, t.length - 1); i++) { const p = f(c[i]), q = f(t[i]); if (Number.isFinite(p) && Number.isFinite(q)) { x.push(p); y.push(q); } }
  if (!x.length) return NaN;
  if (unit === "end") return y.at(-1) - x.at(-1);
  if (unit === "n") return (y.reduce((p, q) => p + q, 0) - x.reduce((p, q) => p + q, 0)) * 12 / x.length;
  if (unit === "pp") return 100 * (mean(y) - mean(x));
  return mean(x) > 0 ? 100 * (mean(y) / mean(x) - 1) : NaN;
}
/** A flow over many towns: all their shocked months over all their untouched ones, since one quiet town's ratio says nothing. */
function pooled(pairs, name, [a, b]) {
  const f = METRICS[name][0];
  // each town weighs the same: its flow over its own ten years untouched
  let x = 0, y = 0;
  for (const { c, t } of pairs) {
    const base = mean(c.slice(1).map(f)) || 1;
    for (let i = a; i <= Math.min(b, c.length - 1); i++) { x += f(c[i]) / base; y += f(t[i]) / base; }
  }
  return x > 0 ? 100 * (y / x - 1) : NaN;
}
const choose = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; };
/** The chance of a split this lopsided from fair coins. */
export const signP = (up, down) => { const n = up + down; if (!n) return 1; let p = 0; for (let i = Math.max(up, down); i <= n; i++) p += choose(n, i); return Math.min(1, 2 * p / 2 ** n); };

export function load(dir) {
  const runs = {};
  for (const f of readdirSync(dir).filter((x) => /^run-.*\.json$/.test(x))) { const r = JSON.parse(readFileSync(join(dir, f), "utf8")); (runs[r.id] ??= {})[r.seed] = r; }
  const pairs = {};
  for (const id in runs) if (id !== "control") pairs[id] = Object.keys(runs[id]).filter((s) => runs.control?.[s]).map((s) => ({ seed: s, c: runs.control[s].rows, t: runs[id][s].rows, same: runs.control[s].h0 === runs[id][s].h0, notes: runs[id][s].notes }));
  return pairs;
}
export function read(pairs, name, win) {
  const flow = METRICS[name][1] === "flow", ds = pairs.map(({ c, t }) => diff(c, t, name, win)).filter(Number.isFinite);
  const up = ds.filter((d) => d > 1e-9).length, down = ds.filter((d) => d < -1e-9).length;
  return { v: flow ? pooled(pairs, name, win) : ds.length ? mean(ds) : NaN, up, down, n: ds.length, ds };
}

function main() {
  const out = {};
  for (const dir of dirs) {
    const all = load(dir), only = flag("only")?.split(",");
    const placebo = Object.keys(all).filter((id) => id.startsWith("placebo")).map((id) => all[id]);
    console.log(`\n# ${dir}: ${Object.values(all)[0]?.length ?? 0} towns`);
    for (const [id, pairs] of Object.entries(all)) {
      if (only && !only.includes(id)) continue;
      if (!pairs.every((p) => p.same)) console.log(`!! ${id}: twins differ before the shock`);
      console.log(`\n## ${id} (${pairs.length})`);
      if (flag("by-seed")) {
        for (const name of flag("by-seed").split(",")) for (const p of pairs) console.log(`${name.padEnd(18)} seed ${p.seed}: ` + Object.values(WINDOWS).map((w) => diff(p.c, p.t, name, w).toFixed(1).padStart(9)).join(""));
        continue;
      }
      console.log("".padEnd(20) + Object.keys(WINDOWS).map((w) => w.padStart(16)).join(""));
      for (const name of Object.keys(METRICS)) {
        if (name.startsWith("you.") && !pairs.some(({ c }) => c[3].you)) continue;
        const cells = Object.entries(WINDOWS).map(([w, win]) => {
          const x = read(pairs, name, win), noise = Math.max(0, ...placebo.map((p) => Math.abs(read(p, name, win).v)).filter(Number.isFinite));
          // three towns can't pass a sign test: there a star asks that all agree and the figure is over twice the placebos'
          const sure = x.n >= 6 ? signP(x.up, x.down) < 0.05 && Math.abs(x.v) > noise : (x.up === x.n || x.down === x.n) && Math.abs(x.v) > 2 * noise;
          ((out[dir] ??= {})[id] ??= {})[`${name}|${w}`] = { v: x.v, up: x.up, down: x.down, n: x.n, noise, sure };
          return `${Number.isFinite(x.v) ? (x.v >= 0 ? "+" : "") + x.v.toFixed(Math.abs(x.v) < 10 ? 1 : 0) : "-"}${sure ? "*" : " "} ${x.v >= 0 ? x.up : x.down}/${x.n}`.padStart(16);
        });
        console.log(`${name.padEnd(17)}${METRICS[name][1].replace("flow", "%").replace("end", "n").padEnd(3)}` + cells.join(""));
      }
    }
  }
}
if (process.argv[1]?.endsWith("shock-paths.mjs")) main();
