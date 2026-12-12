// IS "MARKET RENT" RIGHT? (owner, 2026-12-12: "so many people weigh on the
// market rent number ... if you sign higher than market rents and the average
// cap rate is 7%, you should still be able to get to a similar cap rate.")
//
// Read-only. At each sample month, for every commercial building on the street
// (econ.streetRolls: firms' and private owners'):
//   1. each lease signed in the last 12 months, its face rent over the model's
//      market face rent for that building and use (value.ts useRentPsfYr x
//      faceGrossUp, the number the appraisal, the buyers' reversion and the
//      lender all read), and its effective rent (face less the free months
//      over the term) over the model's effective rent;
//   2. the building's signing premium (rent-weighted over its recent leases),
//      kept per building so its persistence can be read across samples;
//   3. for firm buildings with recent leases: in-place NOI on the roll
//      (inPlace with the owner's disclosure), the book (conveyedValue), the
//      class cap at its grade (capRateFor), and the street's top bid if it
//      were listed today at the book (bidRound on a cloned state carrying the
//      listing and its roll); implied caps NOI/book and NOI/bid, binned by
//      the building's premium.
// If the model rent were the market, premiums would centre on 1, not persist,
// and the implied cap would not depend on the premium.
//
//   SEED=4242 AT=36,60,120 BIDS=60 node tools/playtest/market-rent-check.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(process.env.ENGINE ?? join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 4242), AT = (process.env.AT ?? "36,60,120").split(",").map(Number);
const BIDS = Number(process.env.BIDS ?? 60);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const q = (a, p) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? +s[Math.floor(p * (s.length - 1))].toFixed(3) : null; };
const mean = (a) => { const s = a.filter(Number.isFinite); return s.length ? +(s.reduce((x, y) => x + y, 0) / s.length).toFixed(3) : null; };
const COMM = new Set(["office", "retail", "industrial"]);
const last = Math.max(...AT);
const premByM = {};   // m -> bbl -> premium
for (let m = 1; m <= last; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  if (!AT.includes(m)) continue;
  const firmOf = new Map();
  for (const r of g.rivals ?? []) if (r.failedM === undefined) for (const b of r.bbls ?? []) firmOf.set(b, r);
  const face = {}, eff = {}, prem = {};
  const sample = [];
  for (const [b, roll] of Object.entries(g.econ.streetRolls ?? {})) {
    const rec = E.resolveRec(parcels, g, b);
    if (!rec || !(rec.bldgArea > 0) || rec.class === "land") continue;
    const r = firmOf.get(b);
    const grade = r ? E.assetGrade(r, rec) : E.initialCondition(rec);
    const ci = r ? E.deedCondIdx(g, r, rec) : undefined;
    let w = 0, wr = 0;
    for (const t of roll.t ?? []) {
      if (!(t.startM >= g.month - 12) || !(t.sf > 0) || !(t.rentPsf > 0)) continue;
      const u = t.use ?? rec.class;
      if (!COMM.has(u)) continue;
      const mEff = E.useRentPsfYr(rec, g.econ, grade, u, ci);
      const mFace = mEff * E.faceGrossUp(g.econ, u);
      if (!(mFace > 0)) continue;
      const termM = Math.max(1, t.endM - t.startM);
      const freeM = Math.max(0, (t.freeUntilM ?? t.startM) - t.startM);
      const tEff = t.rentPsf * (1 - Math.min(termM, freeM) / termM);
      (face[u] ??= []).push(t.rentPsf / mFace);
      (eff[u] ??= []).push(tEff / mEff);
      w += t.rentPsf * t.sf; wr += t.rentPsf * t.sf * (t.rentPsf / mFace);
    }
    if (w > 0) {
      prem[b] = wr / w;
      if (r) sample.push({ b, rec, r, grade, ci, p: wr / w });
    }
  }
  premByM[m] = prem;
  // 3. what the buildings with recent leases are worth to the book and to buyers
  const bins = { "<0.95": [], "0.95-1.05": [], "1.05-1.15": [], ">1.15": [] };
  const binOf = (p) => (p < 0.95 ? "<0.95" : p < 1.05 ? "0.95-1.05" : p < 1.15 ? "1.05-1.15" : ">1.15");
  // spread the bid sample over the premium range: sort by premium, take every k-th
  sample.sort((a, b) => a.p - b.p);
  const step = Math.max(1, Math.floor(sample.length / BIDS));
  const s2 = structuredClone(g);
  for (let i = 0; i < sample.length; i += step) {
    const { b, rec, r, grade, ci, p } = sample[i];
    const d = E.ownerDisclosure(g, rec, b, grade, ci);
    if (!d) continue;
    const book = E.conveyedValue(g, rec, b, false, grade);
    const noi = E.inPlace(rec, g, b, book, d).noi;
    const cap = E.capRateFor(rec, g.econ, grade, ci) / 100;
    let bid = NaN, walk = NaN;
    const li = { bbl: b, ask: Math.round(book), reserve: Math.round(book * 0.8), listedM: s2.month, expiresM: s2.month + 8, sellerId: r.id, roll: d.roll, occ: d.occ, cond: d.cond, condIdx: d.condIdx, resRentPsf: d.resRentPsf };
    s2.listings = [...(s2.listings ?? []), li];
    try {
      const out = E.bidRound(s2, parcels, rec, { bbl: b, ask: li.ask, cond: grade, condIdx: ci, tape: true });
      bid = Math.max(0, ...out.bids.map((x) => x.bid ?? 0));
      walk = Math.max(0, ...out.bids.map((x) => x.max ?? 0));   // the keenest buyer's walk-away
    } catch { /* a bid round that cannot run on this deed: no bid */ }
    s2.listings = s2.listings.filter((x) => x !== li);
    // PAIRED (PAIRED=1): the same building, the same month, with every
    // building's own-lease read set aside (subjectRent.ts): the walk-away and
    // the book the model's market rent alone would give
    let walk0 = NaN, book0 = NaN;
    if (process.env.PAIRED && g.econ.subjRent) {
      const s3 = { ...s2, econ: { ...s2.econ, subjRent: undefined } };
      const g0 = { ...g, econ: { ...g.econ, subjRent: undefined } };
      book0 = E.conveyedValue(g0, rec, b, false, grade);
      s3.listings = [...(s3.listings ?? []), li];
      try {
        const out0 = E.bidRound(s3, parcels, rec, { bbl: b, ask: li.ask, cond: grade, condIdx: ci, tape: true });
        walk0 = Math.max(0, ...out0.bids.map((x) => x.max ?? 0));
      } catch { /* none */ }
    }
    if (!(noi > 0) || !(book > 0)) continue;
    bins[binOf(p)].push({ p, capClass: cap, capBook: noi / book, capBid: bid > 0 ? noi / bid : NaN, bidBook: bid > 0 ? bid / book : NaN, capWalk: walk > 0 ? noi / walk : NaN, walkBook: walk > 0 ? walk / book : NaN, walkVs0: walk > 0 && walk0 > 0 ? walk / walk0 : NaN, bookVs0: book0 > 0 ? book / book0 : NaN });
  }
  const out = { seed: SEED, m, leases: {}, buildings: {}, value: {} };
  for (const u of Object.keys(face)) out.leases[u] = { n: face[u].length, face: { p10: q(face[u], 0.1), med: q(face[u], 0.5), p90: q(face[u], 0.9), mean: mean(face[u]) }, eff: { med: q(eff[u], 0.5), mean: mean(eff[u]) } };
  const ps = Object.values(prem);
  out.buildings = { n: ps.length, p10: q(ps, 0.1), med: q(ps, 0.5), p90: q(ps, 0.9), over115: +(ps.filter((x) => x > 1.15).length / Math.max(1, ps.length)).toFixed(3) };
  for (const [k, xs] of Object.entries(bins)) out.value[k] = { n: xs.length, capClass: q(xs.map((x) => x.capClass), 0.5), capBook: q(xs.map((x) => x.capBook), 0.5), capBid: q(xs.map((x) => x.capBid), 0.5), bidBook: q(xs.map((x) => x.bidBook), 0.5), capWalk: q(xs.map((x) => x.capWalk), 0.5), walkBook: q(xs.map((x) => x.walkBook), 0.5), walkVs0: q(xs.map((x) => x.walkVs0), 0.5), bookVs0: q(xs.map((x) => x.bookVs0), 0.5) };
  console.log(JSON.stringify(out));
}
// persistence: the same building's premium at two samples
const ms = Object.keys(premByM).map(Number).sort((a, b) => a - b);
for (let i = 0; i + 1 < ms.length; i++) {
  const a = premByM[ms[i]], b = premByM[ms[i + 1]];
  const xs = [], ys = [];
  for (const k of Object.keys(a)) if (b[k] !== undefined) { xs.push(Math.log(a[k])); ys.push(Math.log(b[k])); }
  const mx = xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length), my = ys.reduce((s, y) => s + y, 0) / Math.max(1, ys.length);
  let sxy = 0, sxx = 0, syy = 0;
  for (let j = 0; j < xs.length; j++) { sxy += (xs[j] - mx) * (ys[j] - my); sxx += (xs[j] - mx) ** 2; syy += (ys[j] - my) ** 2; }
  console.log(JSON.stringify({ seed: SEED, persistence: `${ms[i]}->${ms[i + 1]}`, n: xs.length, corr: xs.length > 2 ? +(sxy / Math.sqrt(sxx * syy)).toFixed(3) : null }));
}
