// DOES SIGNED RENT MOVE VALUE? Static probe (owner, 2026-12-12: "this is
// critical to adding value"). Play the holdL_any bot for YEARS, then on that
// one state scale every signed lease's rent on the player's buildings by each
// factor in BUMPS — as if those leases had been signed that much higher — and
// read, with no month advanced:
//   the year's held appraisal (ownedHoldingValue: what net worth and the refi
//   desk read), the live value (liveHoldingValue: what next January strikes),
//   the acquisition appraiser (marketAppraisal), the refi desks' best proceeds,
//   and the street's own bids if the building were listed today (bidRound at
//   the live value: the top bid and the top walk-away, each firm on its own
//   read of the roll).
//
//   SEED_LIST=11,22 YEARS=3 node tools/playtest/lease-mark-probe.mjs
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const S = await import("./strategies.mjs");
const E = await import(join(ROOT, "test", ".engine.mjs"));
const SEEDS = process.env.SEED_LIST ? process.env.SEED_LIST.split(",").map(Number) : [11, 22];
const YEARS = Number(process.env.YEARS ?? 3);
const BUMPS = (process.env.BUMPS ?? "-20,0,10,20,40").split(",").map(Number);
const rows = [];
for (const ms of SEEDS) {
  const { g, P } = S.playState("holdL_any", ms, YEARS * 12);
  const deeds = Object.values(g.holdings).filter((h) => { const r = E.resolveRec(P, g, h.bbl); return r && r.class !== "land" && r.bldgArea > 0 && (h.tenants ?? []).length; });
  const out = { ms };
  for (const pct of BUMPS) {
    const s = structuredClone(g);
    let held = 0, live = 0, appr = 0, refi = 0, bid = 0, walk = 0, rent = 0;
    for (const h0 of deeds) {
      const h = s.holdings[h0.bbl];
      for (const t of h.tenants ?? []) if (t.rentPsf > 0) t.rentPsf *= 1 + pct / 100;
      const rec = E.resolveRec(P, s, h.bbl);
      rent += (h.tenants ?? []).reduce((a, t) => a + (t.rentPsf ?? 0) * (t.sf ?? 0), 0);
      held += E.ownedHoldingValue(s, P, h);
      const lv = E.liveHoldingValue(s, rec, h, P);
      live += lv;
      appr += E.marketAppraisal(s, rec, h.bbl, h.condition, P);
      refi += Math.max(0, ...((E.refiQuotes(s, P, h.bbl).quotes ?? []).map((x) => x.maxProceeds)));
      const r = E.bidRound(s, P, rec, { bbl: h.bbl, ask: Math.round(lv), cond: h.condition, condIdx: h.condIdx, tape: true });
      bid += Math.max(0, ...r.bids.map((b) => b.bid));
      walk += Math.max(0, ...r.bids.map((b) => b.max ?? 0));
    }
    out[pct] = { rent, held, live, appr, refi, bid, walk };
  }
  rows.push(out);
  const b = out[0];
  console.log(`seed ${ms} · ${deeds.length} let buildings · contract rent $${(b.rent / 1e6).toFixed(2)}M/yr · held $${(b.held / 1e6).toFixed(1)}M live $${(b.live / 1e6).toFixed(1)}M`);
  console.log("   rent     held   live   appraiser  refi   top bid  top walk");
  for (const p of BUMPS) { const r = out[p]; const f = (k) => (r[k] / Math.max(1, b[k])).toFixed(3); console.log(`   ${String(p).padStart(4)}%   ${f("held")}  ${f("live")}  ${f("appr")}      ${f("refi")}  ${f("bid")}   ${f("walk")}`); }
}
