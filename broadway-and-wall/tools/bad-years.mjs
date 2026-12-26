// WHAT A BAD YEAR DOES TO TENANTS AND OWNERS, over many towns (test/bad-years.rs plays them and says what is read).
//   node tools/bad-years.mjs build <bin>                      the recorder, on the engine as it stands
//   node tools/bad-years.mjs towns <dir> <month-bench> [--towns 20] [--giants 6]     deal the towns, once
//   node tools/bad-years.mjs play <bin> <towns dir> <out dir> [--runs 3] [--events recession,rates,crunch,employer] [--kind t|g] [--before 120] [--after 60]
//   node tools/bad-years.mjs read <out dir> [<other out dir>] [--kind t]             by event and year; with two, both builds
// `read` puts each hit town beside the same town left alone, a year at a time, averaged over its runs and then the towns. "noise" is
// how far two runs of the same untouched town, $1,000 apart, stand from each other in that year, averaged the same way.
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const APP = join(dirname(fileURLToPath(import.meta.url)), ".."), CRATE = join(APP, "engine-rs");
const argv = process.argv.slice(2), [what, ...rest] = argv;
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };

async function build(bin) {
  const { prepareQA } = await import("./qa-observer.mjs");
  const target = join(CRATE, "target", "bad-years"), root = join(target, "source");
  mkdirSync(root, { recursive: true });
  const cwd = prepareQA(APP, root);
  copyFileSync(join(APP, "test", "bad-years.rs"), join(cwd, "src", "bin", "bad-years.rs"));
  const toml = join(cwd, "Cargo.toml"), add = `\n[[bin]]\nname = "bad-years"\npath = "src/bin/bad-years.rs"\nrequired-features = ["typed-state"]\n`;
  const text = readFileSync(toml, "utf8");
  if (!text.includes('name = "bad-years"')) writeFileSync(toml, text + add);
  execFileSync("cargo", ["build", "--profile", "typed", "--locked", "--features", "typed-state", "--bin", "bad-years", "--target-dir", target], { cwd, stdio: "inherit" });
  copyFileSync(join(target, "typed", "bad-years"), bin);
  execFileSync("chmod", ["+x", bin]);
}
const pool = async (jobs, n) => { const q = [...jobs]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await q.shift()(); })); };
const run = (cmd, args) => new Promise((ok, no) => spawn(cmd, args, { stdio: ["ignore", "ignore", "inherit"] }).on("exit", (c) => (c ? no(new Error(`${cmd} ${args.join(" ")}: ${c}`)) : ok())));
async function towns(dir, bench) {
  const jobs = [];
  for (const [kind, n, size, dev] of [["t", Number(opt("towns", 20)), "town", "village"], ["g", Number(opt("giants", 6)), "giant", "metropolis"]])
    for (let i = 1; i <= n; i++) jobs.push(async () => {
      const d = join(dir, `${kind}${i}`);
      if (existsSync(join(d, "m000.json"))) return;
      await run(process.execPath, [join(APP, "tools", "month-bench.mjs"), d, "--size", size, "--dev", dev, "--seed", String(i), "--run", String(1000 + i)]);
      await run(bench, ["new", d]);
    });
  await pool(jobs, cpus().length);
}
async function play(bin, from, out) {
  mkdirSync(out, { recursive: true });
  const kind = opt("kind", "t"), names = readdirSync(from).filter((d) => d.startsWith(kind)).sort((a, b) => a.slice(1) - b.slice(1));
  const jobs = [];
  for (let r = 0; r < Number(opt("runs", 3)); r++) for (const t of names) {
    const file = join(out, `${t}-${r}.jsonl`);
    if (!existsSync(file)) jobs.push(() => run(bin, [join(from, t), opt("before", "120"), opt("after", "60"), String(1000 * r), file, opt("events", "recession,rates,crunch,employer")]));
  }
  const t0 = Date.now(); let done = 0;
  await pool(jobs.map((j) => async () => { await j(); console.log(`${++done}/${jobs.length} · ${Math.round((Date.now() - t0) / 1000)} s`); }), Number(opt("jobs", cpus().length)));
}

// ---------------------------------------------------------------- reading
const U3 = ["office", "retail", "industrial"], U4 = [...U3, "multifamily"], sum = (R, k) => R.reduce((a, r) => a + (r[k] ?? 0), 0), avg = (R, k) => sum(R, k) / R.length;
const chain = (R, k) => R.reduce((a, r) => a * (r[`${k}0`] > 0 ? r[`${k}1`] / r[`${k}0`] : 1), 1);
/** name: [how it is read off a run's months from the event to the end of the year in question, "%" against the town left alone | "pp" the difference] ; `Y` that year alone, `A` all since the event */
const M = {};
for (const k of U3) {
  Object.assign(M, {
    [`sales, all firms · ${k}`]: [(Y) => avg(Y, `sales.${k}`), "%"], [`staff, all firms · ${k}`]: [(Y) => avg(Y, `heads.${k}`), "%"],
    [`firms · ${k}`]: [(Y) => avg(Y, `firms.${k}`), "%"], [`feet let · ${k}`]: [(Y) => avg(Y, `sf.${k}`), "%"],
    [`staff, same firms since · ${k}`]: [(Y, A) => { let x = 1; for (const r of A) x *= r[`sameHeads0.${k}`] > 0 ? r[`sameHeads1.${k}`] / r[`sameHeads0.${k}`] : 1; return x; }, "%"],
    [`sales, same firms since · ${k}`]: [(Y, A) => { let x = 1; for (const r of A) x *= r[`sameSales0.${k}`] > 0 ? r[`sameSales1.${k}`] / r[`sameSales0.${k}`] : 1; return x; }, "%"],
    [`jobs cut in a year by firms that stay, % · ${k}`]: [(Y) => 100 * sum(Y, `jobCut.${k}`) / sum(Y, `jobBase.${k}`), "pp"], [`jobs added in a year by firms that stay, % · ${k}`]: [(Y) => 100 * sum(Y, `jobAdd.${k}`) / sum(Y, `jobBase.${k}`), "pp"],
    [`jobs cut in a year, firms of 20 to 99, % · ${k}`]: [(Y) => 100 * sum(Y, `jobCut20.${k}`) / sum(Y, `jobBase20.${k}`), "pp"], [`jobs added in a year, firms of 20 to 99, % · ${k}`]: [(Y) => 100 * sum(Y, `jobAdd20.${k}`) / sum(Y, `jobBase20.${k}`), "pp"],
    [`firms failed a year, % · ${k}`]: [(Y) => 100 * sum(Y, `failN.${k}`) / avg(Y, `firms.${k}`), "pp"],
    [`feet failed a year, % · ${k}`]: [(Y) => 100 * sum(Y, `fail.${k}`) / avg(Y, `sf.${k}`), "pp"],
    [`feet left town or closed, % · ${k}`]: [(Y) => 100 * (sum(Y, `left.${k}`) + sum(Y, `closed.${k}`)) / avg(Y, `sf.${k}`), "pp"],
    [`feet given back by those that stay, % · ${k}`]: [(Y) => 100 * sum(Y, `shrunk.${k}`) / avg(Y, `sf.${k}`), "pp"],
    [`feet added by those that stay, % · ${k}`]: [(Y) => 100 * sum(Y, `grown.${k}`) / avg(Y, `sf.${k}`), "pp"],
    [`firms under a month of cash, % · ${k}`]: [(Y) => avg(Y, `short.${k}`), "pp"], [`firms not covering interest, % · ${k}`]: [(Y) => avg(Y, `uncovered.${k}`), "pp"],
    [`feet let anew, % · ${k}`]: [(Y) => 100 * sum(Y, `newSf.${k}`) / avg(Y, `sf.${k}`), "pp"],
    [`feet tenants are letting on, % · ${k}`]: [(Y) => 100 * avg(Y, `offer.${k}`) / avg(Y, `sf.${k}`), "pp"], [`feet counted as sublet, % · ${k}`]: [(Y) => 100 * avg(Y, `sublet.${k}`) / avg(Y, `sf.${k}`), "pp"],
    [`feet looking, % · ${k}`]: [(Y) => 100 * avg(Y, `seek.${k}`) / avg(Y, `sf.${k}`), "pp"],
    [`free months, new · ${k}`]: [(Y) => sum(Y, `newFree.${k}`) / sum(Y, `newN.${k}`), "n"], [`free months, renewed · ${k}`]: [(Y) => sum(Y, `renewFree.${k}`) / sum(Y, `renewN.${k}`), "n"],
    [`stay at lease end, % · ${k}`]: [(Y) => 100 * sum(Y, `staySf.${k}`) / sum(Y, `upSf.${k}`), "pp"],
    [`new leases' rent · ${k}`]: [(Y) => sum(Y, `newRent.${k}`) / sum(Y, `newSf.${k}`), "%"],
    [`renewals over new leases, % · ${k}`]: [(Y) => 100 * ((sum(Y, `renewEff.${k}`) / sum(Y, `renewEffSf.${k}`)) / (sum(Y, `newEff.${k}`) / sum(Y, `newEffSf.${k}`)) - 1), "pp"],
    [`rent collected · ${k}`]: [(Y) => avg(Y, `collected.${k}`), "%"],
  });
}
for (const k of U4) Object.assign(M, { [`empty, % · ${k}`]: [(Y) => avg(Y, `vac.${k}`), "pp"], [`asking rent · ${k}`]: [(Y) => avg(Y, `ask.${k}`), "%"], [`rent after free months · ${k}`]: [(Y) => avg(Y, `eff.${k}`), "%"] });
Object.assign(M, {
  "nation's unemployment, %": [(Y) => avg(Y, "natU"), "pp"], "town's unemployment, %": [(Y) => avg(Y, "u"), "pp"], jobs: [(Y) => avg(Y, "jobs"), "%"], people: [(Y) => avg(Y, "people"), "%"], "policy rate, %": [(Y) => avg(Y, "policy"), "pp"],
  "private owners: income": [(Y) => avg(Y, "privNoi"), "%"], "private owners: payments due": [(Y) => avg(Y, "privDue"), "%"], "private owners: income over payments": [(Y) => sum(Y, "privNoi") / sum(Y, "privDue"), "n"],
  "private loans on buildings that do not cover them, %": [(Y) => 100 * sum(Y, "privUnder") / sum(Y, "privDebt"), "pp"], "private loans late, %": [(Y) => 100 * sum(Y, "privLate") / sum(Y, "privDebt"), "pp"],
  "firms: income": [(Y) => avg(Y, "firmNoi"), "%"], "firms' loans late, %": [(Y) => 100 * sum(Y, "firmLate") / sum(Y, "firmDebt"), "pp"], "firms' loans in default, %": [(Y) => 100 * sum(Y, "firmBad") / sum(Y, "firmDebt"), "pp"], "firms' loans swept, %": [(Y) => 100 * sum(Y, "firmSwept") / sum(Y, "firmDebt"), "pp"],
  "all loans late, %": [(Y) => 100 * (sum(Y, "privLate") + sum(Y, "firmLate")) / (sum(Y, "privDebt") + sum(Y, "firmDebt")), "pp"],
  "all loans 90 days late, %": [(Y) => 100 * (sum(Y, "privLate90") + sum(Y, "firmBad")) / (sum(Y, "privDebt") + sum(Y, "firmDebt")), "pp"],
  "property firms failed a year": [(Y) => sum(Y, "broke"), "n"], "buildings sold a year": [(Y) => sum(Y, "sold"), "n"], "forced sales a year": [(Y) => sum(Y, "forced"), "n"], "buildings started a year": [(Y) => sum(Y, "starts"), "n"],
});
function load(dir, kind) {
  const towns = {};
  for (const f of readdirSync(dir).filter((f) => f.startsWith(kind) && f.endsWith(".jsonl"))) {
    const [t, r] = f.slice(0, -6).split("-"), runs = {};
    for (const l of readFileSync(join(dir, f), "utf8").trim().split("\n")) { const x = JSON.parse(l); (runs[x.run] ??= []).push(x); }
    (towns[t] ??= {})[r] = runs;
  }
  return towns;
}
const val = (R, name, y) => M[name][0](R.slice(12 * (y - 1), 12 * y), R.slice(0, 12 * y));
const mean = (a) => { const b = a.filter(Number.isFinite); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : NaN; };
let seed = 7; const coin = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16) & 1;
const luck = (d) => { const all = Math.abs(d.reduce((x, y) => x + y, 0)), n = d.length, full = n <= 14, N = full ? 2 ** n : 20000; let hit = 0; for (let i = 0; i < N; i++) { let t = 0; for (let j = 0; j < n; j++) t += (full ? (i >> j) & 1 : coin()) ? d[j] : -d[j]; if (Math.abs(t) >= all - 1e-9) hit++; } return 100 * hit / N; };
const show = (x, u) => (!Number.isFinite(x) ? "?" : `${x >= 0 ? "+" : ""}${x.toFixed(Math.abs(x) >= 10 ? 0 : u === "%" ? 1 : 2)}`);
const lvl = (x) => (!Number.isFinite(x) ? "?" : Math.abs(x) >= 1000 ? Math.round(x).toLocaleString("en-US") : x.toFixed(Math.abs(x) >= 100 ? 0 : 2));
/** a town's effect in a year: its runs' mean, hit against alone */
const gap = (x, y, u) => (u === "%" ? 100 * (y / x - 1) : y - x);
function effect(town, ev, name, y) { const u = M[name][1], R = Object.values(town); const a = mean(R.map((r) => val(r.alone, name, y))), b = mean(R.map((r) => val(r[ev], name, y))); return gap(a, b, u); }
function read(dirs) {
  const kind = opt("kind", "t"), years = (opt("years", "1,2,3,4,5")).split(",").map(Number), only = opt("only"), names = Object.keys(M).filter((n) => !only || n.includes(only));
  const sets = dirs.map((d) => load(d, kind)), of = (S) => Object.keys(Object.values(Object.values(S)[0])[0]), events = of(sets[0]).filter((e) => e !== "before" && e !== "alone" && sets.every((S) => of(S).includes(e)));
  // the calm town, over every month nobody touched it
  console.log(`\n## Left alone, ${Object.keys(sets[0]).length} towns, 15 years\n\n| | ${dirs.length > 1 ? "Before | After | Up | Luck, % | Before against itself" : "Level | Against itself"} |\n|---|${dirs.length > 1 ? "---|---|---|---|---" : "---|---"}|`);
  const calm = (r, name) => { const A = [...r.before, ...r.alone]; return M[name][0](A.length ? A : [], A); };
  const perYr = (name) => /^jobs (cut|added)/.test(name) ? 1 : /a year|left town|given back|added by|let anew/.test(name) ? 15 : 1;
  for (const name of names) {
    if (/since/.test(name)) continue;
    const L = sets.map((S) => Object.fromEntries(Object.entries(S).map(([t, R]) => [t, Object.values(R).map((r) => calm(r, name) / perYr(name))]))), T = Object.keys(L[0]).filter((t) => L.every((l) => l[t]));
    const self = mean(T.map((t) => { const x = L[0][t]; return x.length > 1 ? Math.abs(mean([x[0]]) - mean(x.slice(1))) : NaN; }));
    const a = mean(T.map((t) => mean(L[0][t])));
    if (sets.length < 2) { console.log(`| ${name} | ${lvl(a)} | ${lvl(self)} |`); continue; }
    const d = T.map((t) => mean(L[1][t]) - mean(L[0][t])).filter(Number.isFinite), up = d.filter((x) => x > 0).length;
    console.log(`| ${name} | ${lvl(a)} | ${lvl(mean(T.map((t) => mean(L[1][t]))))} | ${up}/${d.length} | ${luck(d).toFixed(0)} | ${lvl(self)} |`);
  }
  for (const ev of events) {
    console.log(`\n## ${ev}: against the same town left alone, years ${years.join(", ")} (a star: luck under 5%)\n\n| | ${sets.map((_, i) => (dirs.length > 1 ? ["Before", "After"][i] : "Change")).join(" | ")} | Against itself |\n|---|${"---|".repeat(sets.length + 1)}`);
    for (const name of names) {
      const u = M[name][1];
      const cells = sets.map((S) => years.map((y) => { const d = Object.values(S).map((t) => effect(t, ev, name, y)).filter(Number.isFinite); return show(mean(d), u) + (d.length > 3 && luck(d) < 5 ? "*" : ""); }).join(", "));
      const self = mean(Object.values(sets[0]).flatMap((t) => { const R = Object.values(t); return R.length < 2 ? [] : years.map((y) => Math.abs(gap(val(R[0].alone, name, y), mean(R.slice(1).map((r) => val(r.alone, name, y))), u))); }));
      console.log(`| ${name}${u === "%" ? ", % change" : ""} | ${cells.join(" | ")} | ${show(self, u).replace("+", "")} |`);
    }
  }
}
if (what === "build") await build(rest[0]);
else if (what === "towns") await towns(rest[0], rest[1]);
else if (what === "play") await play(rest[0], rest[1], rest[2]);
else if (what === "read") read(rest.filter((a, i) => !a.startsWith("--") && !rest[i - 1]?.startsWith("--")));
else { console.error("node tools/bad-years.mjs build|towns|play|read (its head says how)"); process.exit(2); }
