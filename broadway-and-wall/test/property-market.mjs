// THE PROPERTY MARKET (ONE_ECONOMY_PLAN.md step 7; engine/propmarket.ts).
//
//   1. cap rates open where the street's bidders say, not at a formula;
//   2. a crunch lowers what a bidder pays BECAUSE its loan shrinks and costs
//      more — the same building, the same firm, only the desks moved;
//   3. a seller's floor is its own situation: a forced seller clears its loan,
//      a firm in arrears takes any bid, a voluntary one wants its value in use;
//   4. in play, every class's cap is the median of its own prints (an
//      identity against the tape), trades close between named firms, and the
//      read and the trades are on the cause ledger in plain words.
//
//   pnpm engine && node test/property-market.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};
const K = ["office", "retail", "multifamily", "industrial"];
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEED = 4242;

// ---- 1. the opening
let g = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
{
  const caps = K.map((k) => g.econ.capRate[k]);
  ok("every class opens on a finite cap inside the record (2-20%)", caps.every((c) => Number.isFinite(c) && c > 2 && c < 20), caps.map((c) => c.toFixed(2)).join(" "));
  ok("the opening is a survey, not a print: no evidence yet", K.every((k) => g.econ.capRead?.[k]?.n === 0));
  ok("no class opens at the provisional table (CAP_BASE)", K.every((k) => Math.abs(g.econ.capRate[k] - E.marketTables().CAP_BASE[k]) > 1e-6));
}

// ---- 2. a crunch, through the bidders' loans — run after five years of play
// (below), once every desk has books of its own to price off (lenders.ts)
function crunch() {
  const [rec, firm] = E.reading(g, () => [
    bbls.map((b) => E.resolveRec(parcels, g, b))
      .filter((r) => r && r.class === "office" && r.bldgArea > 0 && !E.ownerOf(g, r.bbl))
      .sort((a, b) => b.bldgArea - a.bldgArea)[5],
    (g.rivals ?? []).find((r) => !r.stressMs && (!E.mindOf(g, r).box.classes || E.mindOf(g, r).box.classes.includes("office")) && r.targetLtv > 0.5),
  ]);
  // A CRUNCH IS THE BANKS' OWN BOOKS (since step 5 a desk prices off its own
  // costs, pricing.ts): the window shuts, the street's appetite falls, and
  // each desk pays up for its money, books losses on its income loans and
  // rations — the shape of 2008-09, a point of funding and half a point of
  // loss. The buyers only read the quote.
  const at = (ci) => {
    const shut = ci < 1;
    const deskPx = Object.fromEntries(Object.entries(g.econ.deskPx ?? {}).map(([k, px]) => [k, shut
      ? { ...px, fund: px.fund + 1.0, dFund: px.dFund + 1.0, el: { ...px.el, income: (px.el.income ?? 0) + 0.5 }, dEl: { ...px.dEl, income: (px.dEl.income ?? 0) + 0.5 } }
      : px]));
    const s = { ...g, bankApp: shut ? 0.65 : g.bankApp, econ: { ...g.econ, creditIdx: ci, deskPx } };
    return E.bidderPays(s, firm, rec, E.assetValue(rec, s.econ, E.initialCondition(rec)));
  };
  const open = at(1.1), shut = at(0.45);
  ok("a shut window writes a smaller advance", shut.advance < open.advance, `${open.advance.toFixed(2)} -> ${shut.advance.toFixed(2)}`);
  ok("...at a wider rate", shut.ratePct > open.ratePct, `${open.ratePct.toFixed(2)}% -> ${shut.ratePct.toFixed(2)}%`);
  ok("so the same firm pays less for the same building", shut.max < open.max * 0.97, `${(shut.max / open.max * 100).toFixed(1)}% of the open-window number`);
  ok("...and takes a lower bid to a room (firmplans.rs firm_limit)", shut.limit < open.limit, `$${Math.round(open.limit)} -> $${Math.round(shut.limit)}`);
  // (what the firm's money asks before it borrows; on top of it comes a premium for what it borrows, which is its own choice of
  // the cheapest mix at the loan it is offered, dealview.rs cheapest_mix)
  ok("and nothing else moved: the equity target is the same", Math.abs(shut.rE0 - open.rE0) < 1e-12, `${(100 * open.rE0).toFixed(2)}% -> ${(100 * shut.rE0).toFixed(2)}%`);
}

// ---- 3. sellers
{
  const r = E.reading(g, () => (g.rivals ?? []).find((x) => x.bbls.some((b) => E.resolveRec(parcels, g, b)?.class === "office")));
  const bbl = r.bbls.find((b) => E.resolveRec(parcels, g, b)?.class === "office");
  const rec = E.resolveRec(parcels, g, bbl);
  const mark = E.assetValue(rec, g.econ, E.initialCondition(rec));
  const owed = E.firmLoan(g, r, bbl)?.balance ?? 0;
  const forced = E.saleTerms(g, r, rec, mark, "forced");
  const duress = E.saleTerms(g, r, rec, mark, "duress");
  const vol = E.saleTerms(g, r, rec, mark, "voluntary");
  ok("a forced seller will not sell under the loan it must clear", forced.reserve >= owed - 1000, `reserve ${Math.round(forced.reserve)} vs loan ${Math.round(owed)}`);
  ok("a firm in arrears takes the best bid in the room", duress.reserve === 0);
  ok("a voluntary seller wants at least its value in use", vol.reserve >= vol.inUse - 1000 && vol.ask >= vol.reserve);
}

// ---- 4. in play
{
  const named = new Set((g.rivals ?? []).map((r) => r.name));
  let closedRounds = 0, namedBuyers = 0, trades = 0;
  // the tape as the last month's read saw it: the read is taken at the top of
  // the month (tickEcon), and the month's later prints trim the oldest ones
  // once the tape is full (propmarket.ts pushPrint, TAPE_MAX) — so the tape at
  // the end of the month no longer holds every print the read weighed
  let readTape = [];
  for (let m = 0; m < 60; m++) {
    readTape = [...(g.capTape ?? [])];
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    for (const r of g.rivals ?? []) named.add(r.name);
    for (const p of g.capTape ?? []) if (p.m === g.month && p.kind === "t") { trades++; if (p.nb !== undefined) closedRounds++; }
  }
  for (const c of g.comps ?? []) if (c.sf > 0 && named.has(c.buyer)) namedBuyers++;
  ok("buildings trade, and the tape's trades went through bid rounds", trades > 10 && closedRounds > 5, `${trades} trades, ${closedRounds} from rounds`);
  ok("buyers on the comps sheet are named firms", namedBuyers > 0);
  // THE IDENTITIES: each class's raw read IS the weighted median of its own
  // window restated through the grid it published (recomputed here from the
  // tape alone), the grid's first three columns are econ.capFit, and the
  // published cap is the appraisers' index — inside the range of the
  // evidence, never a number from nowhere.
  let checked = 0, off = 0, outside = 0;
  const misses = [];
  for (const k of K) {
    const rd = g.econ.capRead?.[k];
    if (!rd?.win || rd.raw === undefined) continue;
    const b = rd.adj;
    if (b.slice(0, 3).some((v, i) => v !== g.econ.capFit[k][i])) off++;
    // read at the top of the month (tickEcon), before this month's deals printed
    const z = (p) => [p.x[0] - 0.5, p.x[1] - 0.6, p.x[2] - 0.5, p.kind === "b" ? 1 : 0, p.kind === "t" && p.w >= 1 ? 1 : 0, p.kind === "t" && p.w < 1 ? 1 : 0, p.f ? 1 : 0];   // propmarket.ts zCap: the survey is the reference
    const pts = readTape.filter((p) => p.k === k && p.m > g.month - rd.win && p.m < g.month)
      // each print net of the location risk premium it carried (value.ts locRiskPremium; propmarket.ts netCap)
      .map((p) => ({ v: (p.c - (p.lp ?? 0) > 0.5 ? p.c - (p.lp ?? 0) : NaN) * Math.exp(-z(p).reduce((a, v, i) => a + v * b[i], 0)), w: p.w }))
      .filter((p) => Number.isFinite(p.v))
      .sort((x, y) => x.v - y.v);
    const tot = pts.reduce((a, p) => a + p.w, 0);
    let acc = 0, med = NaN;
    for (const p of pts) { acc += p.w; if (acc >= tot / 2) { med = p.v; break; } }
    checked++;
    if (Math.abs(med - rd.raw) > 0.01) { off++; misses.push(`${k} ${med.toFixed(3)} vs ${rd.raw}`); }
    if (!(g.econ.capRate[k] >= pts[0].v - 0.01 && g.econ.capRate[k] <= pts[pts.length - 1].v + 0.01)) outside++;
    const p0 = g.capTape.find((p) => p.k === k);
    if (Math.abs(E.capPrintAtRef(g, p0) - (p0.c - (p0.lp ?? 0)) * Math.exp(-z(p0).reduce((a, v, i) => a + v * b[i], 0))) > 1e-9) { off++; misses.push(`${k} restated print`); }
  }
  ok("every class's deals-alone read is exactly the median of its prints, restated through its published grid", checked > 0 && off === 0, `${checked} classes checked${misses.length ? "; off: " + misses.join(", ") : ""}`);
  ok("and the appraisers' read sits inside the range of that evidence", checked > 0 && outside === 0, `${outside} outside`);
  const ev = (g.why?.ev ?? []).filter((e) => e.k === "market.cap");
  ok("the read is on the cause ledger, numbers first", ev.length > 0 && /cap \d+\.\d+%: /.test(ev[ev.length - 1].t), ev[ev.length - 1]?.t);
  const tr = (g.why?.ev ?? []).filter((e) => e.k === "market.trade");
  ok("and so is every trade", tr.length > 0 && / paid \$/.test(tr[tr.length - 1].t), tr[tr.length - 1]?.t);
  const lines = K.map((k) => E.capReadLine(g.econ, k)).filter(Boolean);
  ok("the screens get one plain line per class", lines.length === 4, lines[0]);
}

crunch();

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
