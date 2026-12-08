// EVERY RETAIL LETTER IN FIVE YEARS OF ORDINARY PLAY: buy what lists with shops, keep the
// tenants, sign what comes. What each letter shows against the market, by year,
// against what the street posts.  CITY_SEEDS=1 SEEDS=0,1,2 MONTHS=60 [TRACE=1] node tools/retail-letters.mjs
import * as E from "../test/.engine.mjs";
import { loadCity } from "../test/city.mjs";

const MONTHS = +(process.env.MONTHS ?? 48);
const SEEDS = (process.env.SEEDS ?? "0,1").split(",").map(Number);
const out = [], street = [], trace = {};
for (const seedIx of SEEDS) {
  const { parcels, bbls, adjacency, seed } = loadCity(seedIx, E.normalizeParcels);
  let g = E.newGame(seed, parcels);
  g = E.firstListings(g, parcels, bbls);
  g.cash = 5e8;
  for (const l of [...g.listings]) {
    const r = E.resolveRec(parcels, g, l.bbl);
    if (!r || !E.leasableUses(r).includes("retail")) continue;
    const b = E.buyListing(g, parcels, l.bbl, "cash", 1);
    if (!b.err) g = b.s;
    if (Object.keys(g.holdings).length >= 14) break;
  }
  const seen = new Set();
  for (let m = 0; m < MONTHS; m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 5e8 };
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    for (const l of g.lois ?? []) {
      if (l.use !== "retail" || seen.has(l.id)) continue;
      seen.add(l.id);
      const h = g.holdings[l.bbl], rec = E.resolveRec(parcels, g, l.bbl);
      if (!h || !rec) continue;
      const ne = E.netEffectivePsf(l, l.rentPsf, l.tiPsf, l.freeM, l.bumpPct ?? 0);
      const uiMkt = E.managedRentPsfYr(rec, g.econ, h, "retail");
      const useMkt = E.useRentPsfYr(rec, g.econ, h.condition, "retail", h.condIdx);
      const face = E.currentAskPsfYr(rec, g.econ, h, "retail");
      const pkg = E.currentPackage(g.econ, h, "retail");
      const L = h.ask?.retail;
      const prev = l.kind === "renewal" && l.tenantIdx !== undefined ? h.tenants[l.tenantIdx]?.rentPsf : undefined;
      const e = g.econ, A = e.revAnchor, idx = e.effRentIdx?.retail ?? e.rentIdx?.retail;
      const r0 = A?.eff?.retail ?? A?.rent?.retail, b = e.firmBooks?.[l.sector];
      const prod = b ? b.sales / Math.max(1e-6, b.emp) : 1, p0 = A?.prod?.[l.sector] ?? prod;
      const cap = r0 && idx ? r0 * ((e.cpi ?? 1) / A.cpi) * (prod / p0) / idx : NaN;
      out.push({ cap, postRel: face * (1 - pkg) / useMkt, mostRel: (l.resNE ?? NaN) / useMkt, seedIx, m: g.month, kind: l.kind, cls: rec.class, uses: E.leasableUses(rec).join("+"), sf: l.sf, term: l.termM,
        face: l.rentPsf, ti: l.tiPsf, free: l.freeM, ne, uiMkt, useMkt, postFace: face, pkg, Lt: L?.t, La: L?.a, Lc: L?.c, resNE: l.resNE, prev,
        vs: ne / uiMkt - 1 });
    }
    if (g.month % 12 === 0) {
      const vac = [], all = [];
      for (const [bbl, roll] of Object.entries(g.econ.streetRolls ?? {})) {
        const L = roll.ask?.retail; if (!L || !(L.a > 0)) continue;
        const rec = E.resolveRec(parcels, g, bbl); if (!rec) continue;
        const mk = E.useRentPsfYr(rec, g.econ, "standard", "retail", undefined);
        if (!(mk > 0)) continue;
        const r = L.a * (1 - L.c) / mk;
        all.push(r); if (roll.vac?.retail !== undefined) vac.push(r);
      }
      const md = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : NaN; };
      street.push({ seedIx, y: g.month / 12, all: md(all), vac: md(vac), nv: vac.length, vacRate: g.econ.cityVac?.retail });
    }
    for (const bbl of Object.keys(g.holdings)) {
      const h = g.holdings[bbl], L = h.ask?.retail; if (!L) continue;
      const rec = E.resolveRec(parcels, g, bbl);
      const mk = E.useRentPsfYr(rec, g.econ, h.condition, "retail", h.condIdx);
      (trace[`${seedIx}:${bbl}`] ??= []).push(`m${g.month} a ${L.a.toFixed(2)} c ${(L.c * 100).toFixed(0)}% t ${L.t.toFixed(1)} rel ${(L.a * (1 - L.c) / mk).toFixed(2)} dark ${h.askVac?.retail !== undefined ? g.month - h.askVac.retail : "-"} vac ${Math.round(E.useVacantSf(rec, h, "retail", g.month))}/${Math.round(E.useRentableSf ? E.useRentableSf(rec, "retail") : 0)} lois ${(g.lois ?? []).filter((l) => l.bbl === bbl && l.use === "retail").length}`);
    }
    // sign what comes, as a player would
    for (let k = 0; k < 30 && (g.lois ?? []).length; k++) {
      const l = g.lois[0];
      const r = E.respondLOI(g, parcels, l.id, "accept");
      if (!r || !r.s || r.err) { const d = E.respondLOI(g, parcels, l.id, "decline"); if (d?.s && !d.err) g = d.s; else break; } else g = r.s;
    }
  }
  process.stderr.write(`seed ${seedIx}: ${Object.keys(g.holdings).length} held\n`);
}
const q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };
for (const kind of ["new", "renewal", "expansion"]) for (const mixed of [false, true]) {
  const rows = out.filter((r) => r.kind === kind && (r.uses !== "retail") === mixed);
  if (!rows.length) continue;
  const vs = rows.map((r) => r.vs);
  console.log(`${kind.padEnd(9)} ${mixed ? "mixed-use" : "shop-only"}  n=${String(rows.length).padStart(4)}  vs-market p10/p50/p90 ${(q(vs, .1) * 100).toFixed(0)}% / ${(q(vs, .5) * 100).toFixed(0)}% / ${(q(vs, .9) * 100).toFixed(0)}%   share under -25%: ${Math.round(100 * vs.filter((v) => v < -0.25).length / vs.length)}%`);
}
for (let y = 0; y < Math.ceil(MONTHS / 12); y++) {
  const rows = out.filter((r) => r.m > y * 12 && r.m <= (y + 1) * 12);
  if (!rows.length) continue;
  const med = (k) => q(rows.map((r) => r[k]).filter(Number.isFinite), .5);
  console.log(`year ${y + 1}: n=${rows.length} · letter vs UI market ${(med("vs") * 100).toFixed(0)}% · shop's post (eff) / market ${med("postRel").toFixed(2)} · tenant's most / market ${med("mostRel").toFixed(2)} · retail rent capacity ${med("cap").toFixed(2)}`);
}
for (const y of [1, 2, 3, 4, 5]) {
  const r = street.filter((x) => x.y === y); if (!r.length) continue;
  const avg = (k) => r.reduce((a, x) => a + x[k], 0) / r.length;
  console.log(`street year ${y}: every shop book's posted effective / market ${avg("all").toFixed(2)} · on books with space to let ${avg("vac").toFixed(2)} (n ${Math.round(avg("nv"))}) · town retail vacancy ${(avg("vacRate") * 100).toFixed(1)}%`);
}
{
  let worst = null, wv = 9;
  for (const [k, rows] of Object.entries(trace)) { const r = rows[Math.min(rows.length - 1, 59)]; const v = +r.split(" rel ")[1].split(" ")[0]; if (v < wv) { wv = v; worst = k; } }
  if (worst && process.env.TRACE) { console.log("trace " + worst); for (const r of trace[worst]) console.log("  " + r); }
}
console.log("\nworst 12:");
for (const r of [...out].sort((a, b) => a.vs - b.vs).slice(0, 12))
  console.log(`  s${r.seedIx} m${r.m} ${r.kind} ${r.cls}(${r.uses}) ${r.sf}sf ${r.term}m · face $${r.face.toFixed(2)} ti $${r.ti} free ${r.free}m · NE $${r.ne.toFixed(2)} vs UI mkt $${r.uiMkt.toFixed(2)} (${(r.vs * 100).toFixed(0)}%) · use mkt $${r.useMkt.toFixed(2)} · post $${r.postFace.toFixed(2)} pkg ${(r.pkg * 100).toFixed(0)}% · L.t ${r.Lt?.toFixed?.(1)} · prev $${r.prev?.toFixed?.(2) ?? "-"}`);
