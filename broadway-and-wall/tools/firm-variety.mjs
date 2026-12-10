// HOW DIFFERENT ARE THE FIRMS? THE SAME BUILDING IN FRONT OF EVERY ONE
// (COMPETITOR_AUDIT.md Q3; the yardstick for the plan that makes firms of one
// kind of money differ by what they know, own and are good at).
//
// At fixed months of an unplayed town, every living firm whose mandate admits
// a building (plans.ts boxAdmits) is asked its own number for it (firmLimit),
// at the building's appraisal, for the same sample of the town's buildings.
// It asks every firm, not the room a broker calls (propmarket.ts bidRound):
// that measures who hears of a deal, not how the firms value it. Firms in
// arrears are skipped. Read only: the asks run on the month's state and the
// run advances from a state nothing read.
//
// Reported per sample and pooled:
//   share of the spread (around each building's mean of ln(number / appraisal))
//     that the kind of money explains — 1.0 means firms of one kind are one firm
//   same-kind firm pairs over 8+ common buildings: correlation of their numbers
//     across buildings, sd of ln(A/B) (0 = one is the other times a constant),
//     and the share of buildings both price on the same plan
//   the same for pairs of different kinds, for contrast
//
//   pnpm engine && node tools/firm-variety.mjs        4 seeds x months 36,120,240 x 120 buildings (~6 min on 4 cores)
//   SEEDS=12007,4242 AT=36,120 N=80 node tools/firm-variety.mjs
//   JSON=path  writes the pooled numbers
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SELF = fileURLToPath(import.meta.url);

if (process.env.WORKER) {
  process.env.BW_SIZE ??= "town";
  const { assertFreshBundle } = await import(join(ROOT, "test", "fresh.mjs"));
  assertFreshBundle();
  const E = await import(join(ROOT, "test", ".engine.mjs"));
  const { loadCity, appWhere } = await import(join(ROOT, "test", "city.mjs"));
  const seed = Number(process.env.WORKER);
  const AT = (process.env.AT ?? "36,120,240").split(",").map(Number);
  const N = Number(process.env.N ?? 120);
  const c = loadCity(0, E.normalizeParcels);
  const P = c.parcels;
  let g = E.firstListings(E.newGame(seed, P, undefined, undefined, appWhere(c)), P, c.bbls);
  const samples = [];
  let m = 0;
  for (const at of AT) {
    // a probe past year ~30 revives a game that ended (CLAUDE.md "the frozen world")
    while (m < at) { g = E.advanceQuarter(g, P, c.bbls, c.adjacency); if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 }; m++; }
    const recs = c.bbls.map((b) => E.resolveRec(P, g, b)).filter((r) => r && r.class !== "land" && r.bldgArea > 0);
    const pick = recs.filter((_, i) => i % Math.max(1, Math.floor(recs.length / N)) === 0).slice(0, N);
    const rows = [];
    for (const rec of pick) {
      let ask = 0;
      try { ask = E.marketAppraisal(g, rec, rec.bbl, undefined, P); } catch { continue; }
      if (!(ask > 0)) continue;
      const view = E.dealView(g, rec, rec.bbl, ask);
      if (!view) continue;
      const lims = [];
      for (const r of E.livingRivals(g)) {
        if (r.stressMs || r.bbls.includes(rec.bbl)) continue;
        let ok = false; try { ok = E.boxAdmits(g, P, r, rec, view); } catch { ok = false; }
        if (!ok) continue;
        let lim = null; try { lim = E.firmLimit(g, P, r, rec, view); } catch { lim = null; }
        if (lim && lim.max > 0) lims.push({ id: r.id, kind: E.mindOf(g, r).capital, y: Math.log(lim.max / ask), plan: lim.plan?.plan ?? null });
      }
      rows.push({ bbl: rec.bbl, lims });
    }
    samples.push({ seed, m: g.month, phase: g.econ.phase, living: E.livingRivals(g).length, rows });
    console.error(`seed ${seed} month ${g.month}: ${rows.length} buildings`);
  }
  process.stdout.write(JSON.stringify(samples), () => process.exit(0));
  await new Promise(() => {});
}

const SEEDS = (process.env.SEEDS ?? "12007,4242,73303,550991").split(",");
const JOBS = Number(process.env.JOBS ?? 4);
const run = (seed) => new Promise((res, rej) => {
  const p = spawn(process.execPath, [SELF], { env: { ...process.env, WORKER: seed }, stdio: ["ignore", "pipe", "inherit"] });
  const out = [];
  p.stdout.on("data", (b) => out.push(b));
  p.on("exit", (code) => (code === 0 ? res(JSON.parse(Buffer.concat(out).toString())) : rej(new Error(`seed ${seed} exited ${code}`))));
});
const all = [];
{
  const q = [...SEEDS];
  await Promise.all(Array.from({ length: Math.min(JOBS, q.length) }, async () => { while (q.length) all.push(...(await run(q.shift()))); }));
}
all.sort((a, b) => a.seed - b.seed || a.m - b.m);

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
const med = (a) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.floor((b.length - 1) / 2)] : NaN; };
const corr = (x, y) => { const mx = mean(x), my = mean(y); let a = 0, b = 0, c = 0; for (let i = 0; i < x.length; i++) { a += (x[i] - mx) * (y[i] - my); b += (x[i] - mx) ** 2; c += (y[i] - my) ** 2; } return b > 0 && c > 0 ? a / Math.sqrt(b * c) : NaN; };
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : "–"), f3 = (x) => (Number.isFinite(x) ? x.toFixed(3) : "–");
const pc = (x) => (Number.isFinite(x) ? `${(100 * x).toFixed(0)}%` : "–");

function measure(samples) {
  let tot = 0, kindSS = 0;
  const pairs = new Map();
  for (const S of samples) for (const r of S.rows) {
    if (r.lims.length < 2) continue;
    const mb = mean(r.lims.map((x) => x.y));
    const byK = new Map();
    for (const x of r.lims) byK.set(x.kind, [...(byK.get(x.kind) ?? []), x.y]);
    for (const x of r.lims) { tot += (x.y - mb) ** 2; kindSS += (mean(byK.get(x.kind)) - mb) ** 2; }
    for (let i = 0; i < r.lims.length; i++) for (let j = i + 1; j < r.lims.length; j++) {
      const [a, b] = [r.lims[i], r.lims[j]].sort((u, v) => (u.id < v.id ? -1 : 1));
      const k = `${S.seed}|${S.m}|${a.id}|${b.id}`;
      const p = pairs.get(k) ?? { same: a.kind === b.kind, ya: [], yb: [], plan: 0 };
      p.ya.push(a.y); p.yb.push(b.y); if (a.plan === b.plan) p.plan++;
      pairs.set(k, p);
    }
  }
  const P = [...pairs.values()].filter((p) => p.ya.length >= 8);
  const side = (a) => ({ n: a.length, corr: med(a.map((p) => corr(p.ya, p.yb))), sdRatio: med(a.map((p) => sd(p.ya.map((y, i) => y - p.yb[i])))), samePlan: med(a.map((p) => p.plan / p.ya.length)) });
  return { kindShare: tot > 0 ? kindSS / tot : NaN, same: side(P.filter((p) => p.same)), diff: side(P.filter((p) => !p.same)) };
}

const L = [];
L.push(`# Firm variety: the same building in front of every firm`, ``);
L.push(`Seeds ${SEEDS.join(", ")}; months ${(process.env.AT ?? "36,120,240")}; up to ${process.env.N ?? 120} buildings a sample, each firm's own number (firmLimit) at the appraisal.`, ``);
L.push(`| seed | month | phase | firms | kind share of spread | same-kind pairs | corr | sd ln(A/B) | same plan | other pairs | corr | same plan |`);
L.push(`|---|---|---|---|---|---|---|---|---|---|---|---|`);
for (const S of all) {
  const x = measure([S]);
  L.push(`| ${S.seed} | ${S.m} | ${S.phase} | ${S.living} | ${pc(x.kindShare)} | ${x.same.n} | ${f2(x.same.corr)} | ${f3(x.same.sdRatio)} | ${pc(x.same.samePlan)} | ${x.diff.n} | ${f2(x.diff.corr)} | ${pc(x.diff.samePlan)} |`);
}
const pooled = measure(all);
L.push(``, `**Pooled:** kind of money explains ${pc(pooled.kindShare)} of the spread; same-kind pairs (n ${pooled.same.n}) correlate ${f2(pooled.same.corr)}, sd ln(A/B) ${f3(pooled.same.sdRatio)}, same plan ${pc(pooled.same.samePlan)}; different-kind pairs (n ${pooled.diff.n}) correlate ${f2(pooled.diff.corr)}, same plan ${pc(pooled.diff.samePlan)}.`);
console.log(L.join("\n"));
if (process.env.JSON) writeFileSync(process.env.JSON, JSON.stringify(pooled, null, 1));
