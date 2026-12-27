// Prints the yearly rows of tools/late/rich.mjs as tables, one line per five years.  node tools/late/table.mjs /tmp/late
import { readFileSync, readdirSync } from "node:fs";
const dir = process.argv[2] ?? "/tmp/late", step = Number(process.argv[3] ?? 5), m = (v, d = 1) => (v / 1e6).toFixed(d);
const pc = (a, b, d = 0) => (100 * a / b).toFixed(d) + "%";
for (const f of readdirSync(dir).filter((x) => x.endsWith(".jsonl")).sort()) {
  const R = readFileSync(`${dir}/${f}`, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); if (!R.length) continue;
  console.log(`\n== ${f}`);
  console.log("year | nw $M | cash | debt | rank | owned | jobs | my sf | top firm sf | top5 sf | leader $M | firms | town Msf | tallest | listings | worth 1%+ | biggest ask $M | +lev | noi/yr | dev | goals left");
  for (const r of R) if (r.y % step === 0 || r === R.at(-1)) { const t = [...r.top].sort((a, b) => b.sf - a.sf)[0];
    console.log([r.y.toFixed(0), m(r.nw), m(r.cash), m(r.debt), `${r.rank}/${r.of}`, r.n, r.jobs, pc(r.mine, r.tot, 1), pc(t?.sf ?? 0, r.tot, 1), pc(r.top5sf, r.tot), m(r.top[0]?.eq ?? 0, 0), r.firms, m(r.tot, 2), r.hi, r.lists, r.listWorth, m(r.listMax), `${r.pos}/${r.posOf}`, m(r.books?.noi ?? 0, 2), r.delivered, r.goals.length].join(" | ")); }
  console.log("year | rents off/ret/flat/shed | caps | vacancy | cost idx | price level | cpi | rate | pop k | jobs k | wage | land | unemp");
  for (const r of R) if (r.y % step === 0 || r === R.at(-1)) { const j = (o, d = 1, k = 1) => ["office", "retail", "multifamily", "industrial"].map((u) => (o[u] * k).toFixed(d)).join("/");
    console.log([r.y.toFixed(0), j(r.rent), j(r.cap), j(r.vac, 0, 100), r.cost.toFixed(2), r.price?.toFixed(2), r.cpi?.toFixed(2), r.rate.toFixed(1), (r.pop / 1e3).toFixed(0), (r.jobsN / 1e3).toFixed(0), r.wage?.toFixed(2), r.land.toFixed(2), (100 * r.un).toFixed(0)].join(" | ")); }
  const dn = R.slice(1).filter((r, i) => r.nw < R[i].nw * 0.95).map((r) => { const p = R[R.indexOf(r) - 1]; return `y${r.y} ${pc(r.nw - p.nw, p.nw)}`; });
  console.log("years net worth fell 5%+:", dn.join(", ") || "none", "| forced sales", R.at(-1).forced);
}
