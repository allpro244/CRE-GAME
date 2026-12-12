// HOW MUCH OF A LEASE'S PREMIUM OVER THE MODEL'S MARKET RENT IS THE BUILDING'S
// AND HOW MUCH IS THE DEAL'S? (market-rent check, 2026-12-12). Read-only.
// Every new commercial lease signed on the street (econ.streetRolls; renewals
// set aside: a tenant seen in the building before) is recorded the month it is first seen, as log(effective rent /
// the model's effective market rent for that building, use and condition
// that month). Then, per class: the within-building variance of those logs
// (the deal's own noise, R), the between-building variance of the building
// means less R/n (the building's own, P), and the correlation of a building's
// mean premium in one 3-year window with the next (how long the building's
// part lasts). These are the inputs a credibility read needs: K = P/(P+R/n).
//   SEED=4242 TO=180 node tools/playtest/rent-components.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(process.env.ENGINE ?? join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 4242), TO = Number(process.env.TO ?? 180), WIN = Number(process.env.WIN ?? 36);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const COMM = new Set(["office", "retail", "industrial"]);
const seen = new Set();
const obs = [];   // {k, b, m, y}
for (let m = 1; m <= TO; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  const firmOf = new Map();
  for (const r of g.rivals ?? []) if (r.failedM === undefined) for (const b of r.bbls ?? []) firmOf.set(b, r);
  for (const [b, roll] of Object.entries(g.econ.streetRolls ?? {})) {
    for (const t of roll.t ?? []) {
      // a tenant already seen in this building is renewing: set aside
      const who = `${b}|${t.fid ?? t.name}`;
      const fresh = !seen.has(who);
      seen.add(who);
      if (!fresh || !(t.startM >= g.month - 1) || !(t.sf > 0) || !(t.rentPsf > 0)) continue;
      const rec = E.resolveRec(parcels, g, b);
      if (!rec || !(rec.bldgArea > 0)) continue;
      const u = t.use ?? rec.class;
      if (!COMM.has(u)) continue;
      const r = firmOf.get(b);
      const grade = r ? E.assetGrade(r, rec) : E.initialCondition(rec);
      const ci = r ? E.deedCondIdx(g, r, rec) : undefined;
      const mEff = E.useRentPsfYr(rec, g.econ, grade, u, ci);
      const termM = Math.max(1, t.endM - t.startM);
      const freeM = Math.max(0, (t.freeUntilM ?? t.startM) - t.startM);
      const eff = t.rentPsf * termM / (termM + freeM);
      if (mEff > 0 && eff > 0) obs.push({ k: u, b, m: g.month, y: Math.log(eff / mEff) });
    }
  }
}
const vr = (a) => { const n = a.length, mu = a.reduce((x, y) => x + y, 0) / n; return n > 1 ? a.reduce((x, y) => x + (y - mu) ** 2, 0) / (n - 1) : NaN; };
const corr = (xs, ys) => { const n = xs.length; if (n < 3) return null; const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; } return +(sxy / Math.sqrt(sxx * syy)).toFixed(3); };
for (const k of COMM) {
  const o = obs.filter((x) => x.k === k);
  const by = new Map();
  for (const x of o) { if (!by.has(x.b)) by.set(x.b, []); by.get(x.b).push(x.y); }
  // within: pooled variance of each building's leases about its own mean
  let ss = 0, df = 0;
  for (const ys of by.values()) if (ys.length > 1) { const mu = ys.reduce((a, b) => a + b, 0) / ys.length; ss += ys.reduce((a, y) => a + (y - mu) ** 2, 0); df += ys.length - 1; }
  const R = df > 0 ? ss / df : NaN;
  // between: variance of building means, less the mean R/n
  const means = [...by.values()].map((ys) => ys.reduce((a, b) => a + b, 0) / ys.length);
  const invN = [...by.values()].reduce((a, ys) => a + 1 / ys.length, 0) / by.size;
  const P = vr(means) - R * invN;
  // persistence: a building's mean in one window against the next, by lag
  const pers = {};
  for (const lag of [1, 2, 3]) {
    const xs = [], ys = [];
    for (let w0 = 12; w0 + (lag + 1) * WIN <= TO + 1; w0 += WIN) {
      const w1 = w0 + lag * WIN;
      for (const [b] of by) {
        const a = o.filter((x) => x.b === b && x.m >= w0 && x.m < w0 + WIN), c = o.filter((x) => x.b === b && x.m >= w1 && x.m < w1 + WIN);
        if (!a.length || !c.length) continue;
        xs.push(a.reduce((s, x) => s + x.y, 0) / a.length); ys.push(c.reduce((s, x) => s + x.y, 0) / c.length);
      }
    }
    pers[`lag${lag * WIN}m`] = { n: xs.length, corr: corr(xs, ys) };
  }
  console.log(JSON.stringify({ seed: SEED, k, leases: o.length, buildings: by.size, meanLog: +(o.reduce((a, x) => a + x.y, 0) / Math.max(1, o.length)).toFixed(3), sdWithin: +Math.sqrt(R).toFixed(3), sdBetween: +Math.sqrt(Math.max(0, P)).toFixed(3), credibilityN: +(R / Math.max(1e-9, P)).toFixed(2), pers }));
}
