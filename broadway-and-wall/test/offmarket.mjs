// FIRMS RING OWNERS WHO HAVE NOT LISTED — and the owner answers them the way
// it answers the player.
//   pnpm engine && node test/offmarket.mjs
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

const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

// The owner's answer (step 5 PR12a): the player's rule. No coin: a holder on
// the register with a floor always answers; only a lender's deed or a deed
// with no floor says nothing. Its ask, when it names one, is over the least it
// takes. (That least is its own position since the owners' reasons, month/stance.rs,
// no longer its bare floor; test/approach-floor.mjs holds it to the one you meet.)
{
  const g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
  const built = E.reading(g, () => bbls.map((b) => E.resolveRec(parcels, g, b))
    .filter((r) => r && r.class !== "land" && r.bldgArea > 0 && !E.ownerOf(g, r.bbl) && E.holderOf(g, parcels, r.bbl)));
  const firm = (g.rivals ?? []).find((r) => r.failedM === undefined);
  let noFloor = 0, lenders = 0, refusedWithFloor = 0, quoted = 0, n = 0, askUnder = 0;
  for (let i = 0; i < Math.min(300, built.length); i++) {
    const rec = built[i];
    const held = E.holderOf(g, parcels, rec.bbl);
    const own = g.approaches[rec.bbl];
    if (!own) g.approaches[rec.bbl] = E.stampApproach(g, rec, { q: g.month, refused: false });
    const hf = E.reading(g, () => {
      const hv = E.holderView(g, rec, rec.bbl, held?.id);
      return hv && held.kind !== "lender" ? E.holderFloor(g, parcels, held, rec, rec.bbl, hv.view, hv.value) : null;
    });
    if (!own) delete g.approaches[rec.bbl];
    const a = E.ownerAnswersCall(g, parcels, adjacency, rec, held, firm, "calls");
    n++;
    if (a.refused) { noFloor++; if (held.kind === "lender") lenders++; else if (hf) refusedWithFloor++; continue; }
    if (a.quotes) quoted++;
    if (a.ask !== undefined && !(a.ask >= a.reserve)) askUnder++;
  }
  ok("no holder with a floor refuses a firm's call; only lenders and floorless deeds say nothing", refusedWithFloor === 0, `${noFloor} no-floor (${lenders} lenders) of ${n}; ${refusedWithFloor} with a floor`);
  ok("some owners name a number, some say make me an offer", quoted > 0 && quoted < n - noFloor, `${quoted} of ${n - noFloor}`);
  ok("an owner's ask is never under its own number", askUnder === 0, `${askUnder}`);
}

// What a firm will pay: nothing for a class its style does not buy.
{
  const g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
  // A merchant builder's mandate buys dirt to build on (firmMind CAPITAL
  // merchant_builder: plans redevelop and assemble), not a let office.
  const m0 = (g.rivals ?? []).find((r) => r.capital === "merchant_builder");
  const merchant = m0 ?? { id: "x", name: "X", capital: "merchant_builder", cash: 1e7, bbls: [], debt: 0, targetLtv: 0.6, bornM: 0 };
  const offices = E.reading(g, () => bbls.map((b) => E.resolveRec(parcels, g, b))).filter((r) => r && r.class === "office" && r.bldgArea > 0);
  const shop = offices[0];
  ok("a merchant builder pays nothing for a standing office", E.firmMaxPrice(g, merchant, shop) === 0);
  const core = (g.rivals ?? []).filter((r) => ["core_open_end", "pension_sma", "reit_listed", "reit_nontraded"].includes(r.capital));
  // (not on every one: a building worth less to it than its bar gets no number)
  ok("core and REIT firms on the street, and offices to ask them about", core.length >= 2 && offices.length >= 5);
  const some = E.reading(g, () => core.map((c) => offices.slice(0, 40).filter((r) => E.firmMaxPrice(g, c, r) > 0).length));
  ok("core and REIT firms put a number on standing offices", some.filter((n) => n > 0).length >= core.length / 2, `${some.join(", ")} of the first ${Math.min(40, offices.length)}`);
}

// The desks' month (step 6.14): leads, knocks on "reach", screen, napkin, calls.
{
  let g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
  for (let m = 0; m < 3; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  // a listing that ran out unsold is a public lead, first heard where firms are present
  const lot = E.reading(g, () => bbls.find((b) => { const r = E.resolveRec(parcels, g, b); return r && r.class !== "land" && r.bldgArea > 0 && !E.ownerOf(g, b) && !g.listings.some((l) => l.bbl === b); }));
  g.withdrawn = { ...(g.withdrawn ?? {}), [lot]: { m: g.month, ask: 1 } };
  const leads = E.publicLeads(g);
  ok("a withdrawn listing is a lead, stamped this month", leads.get(lot)?.kind === "withdrawn" && leads.get(lot).since === g.month);
  g.withdrawn[lot].m = g.month - E.WITHDRAWN_LEAD_M - 1;
  ok("and stops being one after WITHDRAWN_LEAD_M", !E.publicLeads(g).has(lot) && !g.leadSeen[lot]);
  // a shut door is not rung
  let s = structuredClone(g), calls = E.deskCalls(s, parcels, adjacency);
  for (let m = 0; m < 12 && !calls.length; m++) {
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    s = structuredClone(g); calls = E.deskCalls(s, parcels, adjacency);
  }
  ok("the desks ring someone", calls.length > 0, `${calls.length} calls`);
  const listed = new Set(s.listings.map((l) => l.bbl));
  ok("every call is a privately held deed off the tape", E.reading(s, () => calls.every((c) => !E.ownerOf(s, c.rec.bbl) && !listed.has(c.rec.bbl))));
  ok("every call has headroom over its napkin price", calls.every((c) => c.max > 0));
  const perFirm = new Map();
  for (const c of calls) perFirm.set(c.r.id, (perFirm.get(c.r.id) ?? 0) + 1);
  ok("no firm rings more owners than its team has room for", E.reading(g, () => [...perFirm].every(([id, n]) => n <= E.dealRoom(g, g.rivals.find((r) => r.id === id)))));
  if (calls.length) {
    const c = calls[0];
    const s2 = structuredClone(g);
    const r2 = s2.rivals.find((r) => r.id === c.r.id);
    r2.doors = { ...(r2.doors ?? {}), [c.rec.bbl]: s2.month + 6 };
    ok("a door it left stays shut", !E.deskCalls(s2, parcels, adjacency).some((x) => x.r.id === r2.id && x.rec.bbl === c.rec.bbl));
  }
}

// Twenty years, no player (MONTHS to shorten): firms buy off-market from private holders.
{
  let g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
  const firmBuysOff = new Set();
  let firmBuys = 0;
  const seen = new Set();
  for (let m = 0; m < Number(process.env.MONTHS ?? 240); m++) {
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    const names = new Set((g.rivals ?? []).map((r) => r.name));
    for (const c of g.comps ?? []) {
      const k = `${c.bbl}@${c.m}@${c.price}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (!names.has(c.buyer)) continue;
      firmBuys++;
      if (c.offMarket && !names.has(c.seller)) firmBuysOff.add(k);
    }
  }
  const share = firmBuysOff.size / Math.max(1, firmBuys);
  ok("firms close off-market deals with private holders", firmBuysOff.size > 0, `${firmBuysOff.size} of ${firmBuys} firm buys`);
  ok("off-market is a share of firm buying, not all of it", share < 0.8, `${(share * 100).toFixed(0)}%`);
}

console.log(fails ? `\n${fails} failed` : "\nall good");
process.exit(fails ? 1 : 0);
