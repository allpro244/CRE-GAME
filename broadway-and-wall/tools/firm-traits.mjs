// HOW MUCH FIRMS OF ONE KIND DIFFER: read off the lines engine-rs/src/bin/firm-years.rs writes (<town>.jsonl with its .jobs,
// .sales and .variety).
//   node tools/firm-traits.mjs <dir> [<after dir>] [--towns t]
// Builders by what they started: how much of a firm's work is its main use and its main finish, and how far apart two firms'
// debt is. Owners by what they would pay for the same building and how much of what they own they sell in a year.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2), at = args.indexOf("--towns"), pre = at < 0 ? "" : args[at + 1];
const dirs = args.filter((x, i) => !x.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!dirs.length) { console.error("node tools/firm-traits.mjs <dir> [<after dir>] [--towns t]"); process.exit(2); }
const lines = (f) => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const mean = (v) => v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
const sd = (v) => { const m = mean(v); return v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)) : NaN; };
const by = (v, k) => { const m = new Map(); for (const x of v) { const i = k(x); m.set(i, [...(m.get(i) ?? []), x]); } return m; };
const top = (v) => Math.max(...[...by(v, (x) => x).values()].map((x) => x.length)) / v.length;
const BUILDERS = ["merchant_builder", "developer_owner"];

function read(dir, towns) {
  const firms = [], spread = [], owners = [];
  for (const t of towns) {
    const f = join(dir, t), rows = lines(f).filter((r) => !r.end), kind = new Map(rows.map((r) => [r.id, r.kind]));
    for (const [id, v] of by(lines(`${f}.jobs`), (j) => j.id)) {
      if (v.length < 3) continue;
      firms.push({ id, builder: BUILDERS.includes(v[0].kind), use: top(v.map((j) => j.use)), spec: top(v.map((j) => j.spec)), debt: mean(v.map((j) => j.loan / 1.12 / j.cost)), big: mean(v.map((j) => j.cost)) / 1e6 });
    }
    for (const v of by(lines(`${f}.variety`), (x) => `${x.m} ${x.b} ${x.kind}`).values()) if (v.length > 1) spread.push({ kind: v[0].kind, sd: sd(v.map((x) => x.x)) });
    const sold = by(lines(`${f}.sales`).filter((x) => kind.has(x.from)), (x) => x.from);
    for (const [id, v] of by(rows.filter((r) => r.nb >= 4), (r) => r.id)) if (v.length >= 8) owners.push({ kind: kind.get(id), turn: (sold.get(id)?.length ?? 0) / v.reduce((a, r) => a + r.nb, 0) });
  }
  const b = firms.filter((x) => x.builder), o = firms.filter((x) => !x.builder), out = {};
  for (const [n, v] of [["Builders", b], ["Others who build", o]]) {
    out[`${n}: firms with 3 projects or more`] = v.length;
    out[`${n}: share of a firm's projects in its main use, %`] = 100 * mean(v.map((x) => x.use));
    out[`${n}: share of a firm's projects at its main finish, %`] = 100 * mean(v.map((x) => x.spec));
    out[`${n}: debt on a project, % of cost`] = 100 * mean(v.map((x) => x.debt));
    out[`${n}: how far apart two firms' debt is (SD), points`] = 100 * sd(v.map((x) => x.debt));
  }
  for (const k of ["pension_sma", "core_open_end", "cross_border", "reit_listed", "family_office", "private_operator", "syndicator", "value_add_fund"]) {
    out[`${k}: how far apart two firms' limits for one building are (SD), % of its value`] = 100 * mean(spread.filter((x) => x.kind === k).map((x) => x.sd));
    const v = owners.filter((x) => x.kind === k).map((x) => 100 * x.turn);
    out[`${k}: buildings sold a year, % of those owned`] = mean(v);
    out[`${k}: how far apart two firms are on that (SD)`] = sd(v);
  }
  return out;
}
const towns = readdirSync(dirs[0]).filter((f) => f.startsWith(pre) && f.endsWith(".jsonl") && dirs.every((d) => existsSync(join(d, `${f}.jobs`))));
const got = dirs.map((d) => read(d, towns)), show = (x) => Number.isFinite(x) ? x.toFixed(Math.abs(x) >= 100 ? 0 : 1) : "";
console.log(`${towns.length} towns\n| Measure | ${dirs.length > 1 ? "Before | After" : "Now"} |\n|---|${"---|".repeat(dirs.length)}`);
for (const k of Object.keys(got[0])) console.log(`| ${k} | ${got.map((g) => show(g[k])).join(" | ")} |`);
