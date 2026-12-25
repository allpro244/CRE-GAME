// SUPPLY SHOCKS (SHOCK_TESTS_PLAN.md group 1): +50% of a class's stock
// overnight, and -20% of it lost. Entered the way the engine enters a
// building: `s.built[bbl]` on a real lot, and the class's stock moved by its
// rentable feet (dev.ts `deliver` + supply.ts, and the teardown desk's
// demolition). No rent, vacancy or value is written; no RNG is drawn.
const CLASSES = ["office", "retail", "industrial", "multifamily"];
const LABEL = { office: "office", retail: "retail", industrial: "industrial", multifamily: "apartments" };
const START_YEAR = 2000;
const AT = Number(process.env.SETTLE_M ?? 120);   // the snapshot month (shocks.mjs SETTLE_M)

// a stable order that is not the map's: lots by a hash of their bbl, so the
// lost buildings are spread across the town and its vintages
const hashB = (b) => { let h = 2166136261; for (let i = 0; i < b.length; i++) { h ^= b.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** The class's standing rentable feet, read off the buildings (the landing check's own count, not econ.stock). */
const builtSf = (g, E, k) => E.classStock(g)[k].sf;
// the buildings a boom put up, for the count of those still standing: each run is its own process, and its one shock's
let NEW = [];
const near = (g, list) => list.includes(g.month - AT);

/** `up`: the feet added, as a share of the class's stock (50: Houston's offices in the 1980s; 25: a wave like Austin's flats, 2021-24) */
function boom(k, up = 0.5) {
  const id = `supply-${k}-up${Math.round(100 * up)}`;
  return {
    id, group: "supply", until: 1, title: `+${Math.round(100 * up)}% ${LABEL[k]} stock overnight`,
    what: `${Math.round(100 * up)}% more ${LABEL[k]}, finished and empty, on the town's vacant lots (none with a job already on it), best-located lots first, as a boom builds, each at its lot's legal envelope, the last only as tall as the target needs. Unowned, leasing up through the street like any delivery.`,
    sources: "Houston office 1983-87: vacancy to ~30%, effective rents roughly halved, a decade to absorb (Wheaton & Torto); real rent growth ≈ −2 to −3%/yr per point of vacancy over normal (Wheaton-Torto 1988); starts stop until vacancy recovers; values fall more than rents.",
    inject(g, city, i, ctx, E) {
      if (i !== 0) return;
      const target = up * (g.econ.stock?.[k] ?? 0);
      const lots = E.vacantSites(g, k).filter((r) => !r.job && !r.civic && r.gross > 2000).sort((a, b) => b.demand - a.demand);
      const yb = START_YEAR + Math.floor(g.month / 12);
      let added = 0, n = 0;
      NEW = [];
      for (const r of lots) {
        if (added >= target) break;
        // the last one only as tall as the target needs: one big lot would overshoot it by half
        const floors = Math.min(r.floors, Math.max(1, Math.ceil(r.floors * (target - added) / r.sf)));
        const gross = Math.round(r.gross * floors / r.floors), sf = E.shellSf(gross, floors);
        g.built[r.bbl] = { class: k, bldgArea: gross, floors, yearBuilt: yb, cov: r.cov };
        NEW.push({ bbl: r.bbl, yb, sf });
        added += sf; n++;
      }
      E.addStock(g, k, added);
      ctx.notes.push(`${n} buildings, ${(added / 1e6).toFixed(2)}M sf rentable = ${(100 * up * added / Math.max(1, target)).toFixed(0)}% of the stock (target ${Math.round(100 * up)}%)${added < 0.9 * target ? " — the town ran out of buildable lots" : ""}`);
    },
    probes: {
      built: (g, city, E) => (near(g, [0, 1, 60]) ? builtSf(g, E, k) : NaN),
      // the share of the injected buildings' feet still standing as built (same class, same year built)
      newStanding: (g, city, E) => {
        if (!NEW.length || !near(g, [1, 60, 120])) return NaN;
        let on = 0, all = 0;
        for (const x of NEW) {
          const b0 = g.built?.[x.bbl];
          all += x.sf;
          if (b0 && b0.class === k && b0.bldgArea > 0 && b0.yearBuilt === x.yb) on += x.sf;
        }
        return all > 0 ? on / all : NaN;
      },
    },
    land(c, t) {
      const p = `${id}.built`;
      // the feet standing on the lots, added, as a share of the class's stock (buildings of the class
      // alone undercount a class whose stock includes mixed buildings' floors: apartments)
      const add = (t[1].probe[p] - c[1].probe[p]) / c[1].stock[k], s1 = t[1].stock[k] / c[1].stock[k];
      return { ok: add >= 0.9 * up && s1 >= 1 + 0.9 * up, msg: `buildings +${(100 * add).toFixed(0)}% of the stock, econ.stock ×${s1.toFixed(2)} at +1 month` };
    },
    hold(c, t) {
      const p = `${id}.built`;
      const add = (t[60]?.probe[p] - c[60]?.probe[p]) / c[60]?.stock[k];
      // informational: the shock landed at +1; what stands at +5 years is the market's answer (graded below)
      // the new buildings themselves, tracked by lot (audit probe 2026-11-05, seed 11: 0% of 4.43M sf gone in five
      // years, while econ.stock read +28-32% — it carries off-map stock — and old office converted at 5.9% against 1.8%)
      const q = `${id}.newStanding`, s5 = t[60]?.probe[q], s10 = t[120]?.probe[q];
      const pct = (x) => (Number.isFinite(x) ? (100 * x).toFixed(0) + "%" : "—");
      return { ok: true, msg: `buildings +${Number.isFinite(add) ? (100 * add).toFixed(0) : "—"}% of the stock at +5 years; of the new buildings, ${pct(s5)} still standing at +5 years and ${pct(s10)} at +10` };
    },
    expect: [
      { obs: `vac.${k}`, unit: "pp", win: "impact", sign: +1, lo: 20 * up, hi: 70 * up, label: `${LABEL[k]} vacancy`, want: "up by 20-70% of the feet added (day one: about 60-70%)" },
      { obs: `vac.${k}`, unit: "pp", win: "late", sign: +1, lo: 0, hi: 20, label: `${LABEL[k]} vacancy, years 8-15`, want: "smaller than the impact: absorbing (0 to +20pp)" },
      { obs: `eff.${k}`, unit: "rel", win: "impact", sign: -1, lo: -up, hi: -0.16 * up, label: `${LABEL[k]} effective rent`, want: "falls by 0.16-1 times the feet added", trace: "rent rule for the class (streetRolls.ts / tenantMarket.ts)" },
      { obs: `val.${k}`, unit: "rel", win: "impact", sign: -1, lo: -0.6, hi: -0.1, label: `${LABEL[k]} values (existing buildings)`, want: "fall 10-60%, more than rents" },
      { obs: `starts.${k}`, unit: "rel", win: "mid", sign: -1, lo: -1, hi: -0.5, tiny: 0.1, label: `${LABEL[k]} starts, years 3-8`, want: "near zero: −50 to −100%", trace: "builders' pro formas (dev.ts developerLook)" },
      // the same answer on the stock's scale, which reads where the control itself builds next to nothing (tools/shocks.mjs MIN_EVENTS):
      // into a glut, builders add no more a year than they would have without it (a tenth of a point of the stock either way is noise)
      { obs: `startsYr.${k}`, unit: "pp", win: "mid", sign: -1, lo: -100, hi: 0, tiny: 0.1, label: `${LABEL[k]} starts, % of the stock a year, years 3-8`, want: "no more than without the glut (≤ 0pp)", trace: "builders' forward vacancy and pro formas (dev.ts replacementSearch, developerLook; market.ts forwardVacancy)" },
      // (no land row: the boom itself takes the town's vacant lots, so land is moved by the injection, not only by the market)
      ...CLASSES.filter((o) => o !== k).map((o) => ({ obs: `eff.${o}`, unit: "rel", win: "impact", sign: 0, hi: 0.05, label: `${LABEL[o]} rent (should not move)`, want: "within ±5%" })),
    ],
    charts: [
      { title: `${LABEL[k]} vacancy, %`, obs: `vac.${k}`, scale: 100 },
      { title: `${LABEL[k]} effective rent index`, obs: `eff.${k}` },
      { title: `${LABEL[k]} starts, sf a month`, obs: `starts.${k}` },
    ],
  };
}

function loss(k) {
  return {
    id: `supply-${k}-down20`, group: "supply", until: 1, title: `−20% ${LABEL[k]} stock lost`,
    what: `A fifth of the town's ${LABEL[k]} feet gone overnight (a fire, a wipe-out): buildings spread across the town and its vintages by a hash of their deed, not the player's own. Their tenants mid-lease go looking (streetRolls.ts: a firm is not demolished with its building).`,
    sources: "Scarcity raises rents and cuts vacancy; starts answer 1-3 years after the signal (Wheaton 1999), with overshoot; land in the class's districts rises.",
    inject(g, city, i, ctx, E) {
      if (i !== 0) return;
      const target = 0.2 * (g.econ.stock?.[k] ?? 0);
      const bs = Object.keys(city.parcels).filter((b) => !g.holdings?.[b] && !g.developments?.[b]).sort((a, b) => hashB(a) - hashB(b));
      // AN INSURED LOSS, NOT A CONFISCATION (test/qa/shocks.rs casualty): the building comes
      // down and the claim funds its rebuild on the owner's deed, the loan left on it.
      const { n, lost, paid } = E.loseBuildings(g, k, bs, target);
      ctx.notes.push(`${n} buildings, ${(lost / 1e6).toFixed(2)}M sf of ${LABEL[k]} floor lost; insurers fund $${(paid / 1e6).toFixed(1)}M of rebuilding`);
    },
    probes: { built: (g, city, E) => (near(g, [0, 1, 60]) ? builtSf(g, E, k) : NaN) },
    land(c, t) {
      const p = `supply-${k}-down20.built`;
      const cut = (c[1].probe[p] - t[1].probe[p]) / c[1].stock[k], s1 = t[1].stock[k] / c[1].stock[k];
      return { ok: cut >= 0.18 && s1 <= 0.82, msg: `buildings −${(100 * cut).toFixed(0)}% of the stock, econ.stock ×${s1.toFixed(2)} at +1 month` };
    },
    expect: [
      // THE FIRST YEAR, beside years 0-3 (audit 2026-11-05): industrial vacancy fell 5.6→1.7, 9.4→1.9 and
      // 9.3→2.7 at month 1 and a seed rebuilt the lost 194k sf by month 36, so the 0-3 year mean read NO RESPONSE.
      { obs: `vac.${k}`, unit: "pp", win: "year1", sign: -1, lo: -12, hi: -1, label: `${LABEL[k]} vacancy, first year`, want: "falls 1-12pp (the displaced take the empty space)", trace: "do the displaced tenants relocate in town (toSeekers) or vanish?" },
      { obs: `vac.${k}`, unit: "pp", win: "impact", sign: -1, lo: -12, hi: -1, label: `${LABEL[k]} vacancy`, want: "falls 1-12pp (the displaced take the empty space)", trace: "do the displaced tenants relocate in town (toSeekers) or vanish?" },
      { obs: `eff.${k}`, unit: "rel", win: "impact", sign: +1, lo: 0.02, hi: 0.3, label: `${LABEL[k]} effective rent`, want: "rises 2-30%" },
      // THE WINDOW ITS OWN RECORD NAMES (battery triage 2026-11-07): "1-3 years on" is years 0-3, not 3-8; and an insured loss is rebuilt from the start (casualty.ts).
      // STARTS AS A SHARE OF THE STOCK, NOT RELATIVE TO A QUIET CONTROL (2026-11-07): the restoration of
      // a fifth of the stock is about sixteen years of a slow class's ordinary starts in one month, so a
      // relative band said nothing (apartments +837% read WRONG SIZE against an unsourced +500% cap). The
      // record is the rebuild itself: replacement-cost cover pays in full only on rebuilding and most owners
      // rebuild, so at least half the lost fifth starts inside three years (+3pp a year) and at most the
      // whole of it plus an equal market answer (+15pp).
      { obs: `startsYr.${k}`, unit: "pp", win: "impact", sign: +1, lo: 3, hi: 15, tiny: 0.1, label: `${LABEL[k]} starts, % of the stock a year, years 0-3`, want: "the lost fifth rebuilt within 1-3 years, plus the market's answer (Wheaton 1999): +3 to +15 points a year" },
      // (no land row: the loss itself clears lots, so the town's land supply moves with the injection)
    ],
    charts: [
      { title: `${LABEL[k]} vacancy, %`, obs: `vac.${k}`, scale: 100 },
      { title: `${LABEL[k]} effective rent index`, obs: `eff.${k}` },
      { title: `${LABEL[k]} starts, sf a month`, obs: `starts.${k}` },
    ],
  };
}

export const SHOCKS = [...CLASSES.flatMap((k) => [boom(k), loss(k)]), boom("office", 0.25), boom("multifamily", 0.25)];
