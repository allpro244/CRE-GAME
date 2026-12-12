// PLAYTEST 3 PHASE 2 (ui-revamp/PLAYTEST_UI_FIX_PLAN.md 2.2 and 2.3): two
// measurements, before anything about either is changed.
//
// 2.2 — THE SIZE OF AN APPRAISAL'S SWING. Each January every holding is
//   struck (value.ts annualAppraisals: yrApprV). How far does the strike move
//   a building from last January's, and how often by 30% or more on a building
//   whose occupancy barely moved (a "stable" one, |d occupancy| < 5 points)?
//   Also: the district vacancy each strike reads can jump month to month, so
//   the probe records the largest one-month move in the town's availability
//   per use (econ.history[].avail), the input an appraiser would smooth.
//
// 2.3 — THE PLAYER'S ASK BOOK AGAINST MARKET. The posted ask (h.ask[use].a,
//   currentAskPsfYr) against the market on the same basis: face ask over face
//   market (marketRentFor "face"), and the ask net of its package over the
//   effective market (askNetFor / "effective"). How often, in building-months
//   with space on offer, does it sit more than 40% from market, and does it
//   rest against a bound (fake number five: a rail)?
//
// Usage: node tools/appraisal-ask-probe.mjs [seed] [months]   (one seed a process)
//   default 240 months. Prints one JSON line.
import { pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const T = join(HERE, "..", "test");
const { assertFreshBundle } = await import(pathToFileURL(join(T, "fresh.mjs")).href);
assertFreshBundle();
const E = await import(pathToFileURL(join(T, ".engine.mjs")).href);
const { loadCity } = await import(pathToFileURL(join(T, "city.mjs")).href);
const { makeConserveBot } = await import(pathToFileURL(join(T, "conserve-bot.mjs")).href);

const seed = Number(process.argv[2] ?? 550991);
const HZ = Number(process.argv[3] ?? 240);
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const parcels = JSON.parse(JSON.stringify(P0));
let g = E.firstListings(E.newGame(seed, parcels, undefined, undefined), parcels, bbls);
const bot = makeConserveBot(E, { seed, START: g.cash });

const strikes = [];          // { m, bbl, prev, now, dOcc }
const lastStrike = {};       // bbl -> { v, occ, y }
const askSeen = { n: 0, faceOver40: 0, faceUnder40: 0, netOver40: 0, netUnder40: 0, ratios: [] };
const availJump = {};        // use -> max |month-on-month move|, points
const occOf = (h, rec) => { try { return E.physicalOcc(rec, h); } catch { return null; } };

for (let m = 0; m < HZ; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  g = bot.step(g, parcels, m);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  // 2.2: the January strike, against last January's
  for (const h of Object.values(g.holdings)) {
    const rec = E.resolveRec(parcels, g, h.bbl);
    if (!rec || h.yrApprY === undefined || h.yrApprV === undefined) continue;
    const last = lastStrike[h.bbl];
    const occ = occOf(h, rec);
    if (!last || last.y !== h.yrApprY) {
      if (last && last.v > 0) strikes.push({ m: g.month, bbl: h.bbl, prev: last.v, now: h.yrApprV, dOcc: occ !== null && last.occ !== null ? occ - last.occ : null,
        cls: rec.class, yGap: h.yrApprY - last.y, boughtM: h.boughtM, occ: occ === null ? null : +occ.toFixed(2), bldgSf: rec.bldgArea });
      lastStrike[h.bbl] = { v: h.yrApprV, occ, y: h.yrApprY };
    }
  }
  // 2.2: the town's availability, month on month
  const hist = g.econ.history ?? [];
  if (hist.length >= 2) {
    const a = hist[hist.length - 1].avail ?? {}, b = hist[hist.length - 2].avail ?? {};
    for (const u of Object.keys(a)) {
      const d = Math.abs((a[u] ?? 0) - (b[u] ?? 0)) * 100;
      availJump[u] = Math.max(availJump[u] ?? 0, d);
    }
  }
  // 2.3: the ask against market, building-months with space on offer
  for (const h of Object.values(g.holdings)) {
    const rec = E.resolveRec(parcels, g, h.bbl);
    if (!rec || rec.class === "land") continue;
    for (const [use, L] of Object.entries(h.ask ?? {})) {
      if (!L || !(L.a > 0) || use === "multifamily") continue;
      if (E.useVacantSf(rec, h, use, g.month) <= 0) continue;
      const face = E.marketRentFor(g.econ, rec, h, use, "face");
      const eff = E.marketRentFor(g.econ, rec, h, use, "effective");
      if (!(face > 0) || !(eff > 0)) continue;
      const rF = E.currentAskPsfYr(rec, g.econ, h, use) / face;
      const rN = E.askNetFor(g.econ, rec, h, use) / eff;
      askSeen.n++;
      if (rF > 1.4) askSeen.faceOver40++;
      if (rF < 0.6) askSeen.faceUnder40++;
      if (rN > 1.4) askSeen.netOver40++;
      if (rN < 0.6) askSeen.netUnder40++;
      askSeen.ratios.push(+rN.toFixed(3));
    }
  }
}

const moves = strikes.map((x) => x.now / x.prev - 1);
// stable: occupancy within 5 points of last January's, and let at all (an empty
// building's first strike as a finished building, a delivery, is not a swing)
const stable = strikes.filter((x) => x.dOcc !== null && Math.abs(x.dOcc) < 0.05 && (x.occ ?? 0) > 0);
const big = (xs) => xs.filter((x) => Math.abs(x.now / x.prev - 1) >= 0.3).length;
const q = (xs, f) => { const s = [...xs].sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(3) : null; };
const r = askSeen.ratios;
// a rail shows as a pile-up at one value: the share of ratios within 0.5% of the most common one
const mode = (() => { const c = new Map(); for (const x of r) { const k = Math.round(x * 200) / 200; c.set(k, (c.get(k) ?? 0) + 1); } let best = [0, 0]; for (const [k, n] of c) if (n > best[1]) best = [k, n]; return { at: best[0], share: r.length ? +(best[1] / r.length).toFixed(3) : 0 }; })();
console.log(JSON.stringify({
  seed, months: HZ,
  appraisal: {
    strikes: strikes.length, p05: q(moves, 0.05), p50: q(moves, 0.5), p95: q(moves, 0.95),
    over30: big(strikes), stable: stable.length, stableOver30: big(stable),
    // each 30%+ move on a stable building, for whoever reads the JSON next
    stableBig: stable.filter((x) => Math.abs(x.now / x.prev - 1) >= 0.3)
      .map((x) => ({ ...x, move: +(x.now / x.prev - 1).toFixed(3), prev: Math.round(x.prev), now: Math.round(x.now) })),
  },
  availJumpPts: Object.fromEntries(Object.entries(availJump).map(([k, v]) => [k, +v.toFixed(1)])),
  ask: {
    buildingMonths: askSeen.n,
    faceOver40: askSeen.faceOver40, faceUnder40: askSeen.faceUnder40,
    netOver40: askSeen.netOver40, netUnder40: askSeen.netUnder40,
    netRatio: { p05: q(r, 0.05), p50: q(r, 0.5), p95: q(r, 0.95) }, mode,
  },
}));
