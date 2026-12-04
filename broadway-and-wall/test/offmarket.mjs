// FIRMS RING OWNERS WHO HAVE NOT LISTED — and the owner answers them the way
// it answers the player.
//   pnpm engine && node test/offmarket.mjs
import { assertFreshBundle } from "./fresh.mjs";
if (!process.env.ENGINE) assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(process.env.ENGINE ? join(HERE, "..", process.env.ENGINE) : join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};

const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

// The owner's answer (step 5 PR12a): the player's rule. No coin: a holder on
// the register with a floor always answers; only a lender's deed or a deed
// with no floor says nothing. Its number is its floor times the caller's own
// holdout, and its ask, when it names one, is over that number.
{
  const g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
  const built = bbls.map((b) => E.resolveRec(parcels, g, b))
    .filter((r) => r && r.class !== "land" && r.bldgArea > 0 && !E.ownerOf(g, r.bbl) && E.holderOf(g, parcels, r.bbl));
  const firm = (g.rivals ?? []).find((r) => r.failedM === undefined);
  let noFloor = 0, lenders = 0, refusedWithFloor = 0, quoted = 0, n = 0, offBase = 0, askUnder = 0, floored = 0;
  for (let i = 0; i < Math.min(300, built.length); i++) {
    const rec = built[i];
    const held = E.holderOf(g, parcels, rec.bbl);
    // the base is the holder's own floor, on the paper that goes out with the call
    const own = g.approaches[rec.bbl];
    if (!own) g.approaches[rec.bbl] = E.stampApproach(g, rec, { q: g.month, refused: false });
    const hv = E.holderView(g, rec, rec.bbl);
    const hf = hv && held.kind !== "lender" ? E.holderFloor(g, parcels, held, rec, rec.bbl, hv.view, hv.value) : null;
    if (!own) delete g.approaches[rec.bbl];
    const a = E.ownerAnswersCall(g, parcels, adjacency, rec, held, firm, "calls");
    n++;
    if (a.refused) { noFloor++; if (held.kind === "lender") lenders++; else if (hf) refusedWithFloor++; continue; }
    if (a.quotes) quoted++;
    if (a.ask !== undefined && !(a.ask >= a.reserve)) askUnder++;
    if (hf) {
      floored++;
      const p = E.assemblagePressure(g, adjacency, rec.bbl, firm);
      const want = Math.round(hf.F * (1 + 0.22 * p + 0.55 * p ** 3) / 1000) * 1000;
      if (Math.abs(a.reserve - want) > 1000) offBase++;
    }
  }
  ok("no holder with a floor refuses a firm's call; only lenders and floorless deeds say nothing", refusedWithFloor === 0, `${noFloor} no-floor (${lenders} lenders) of ${n}; ${refusedWithFloor} with a floor`);
  ok("some owners name a number, some say make me an offer", quoted > 0 && quoted < n - noFloor, `${quoted} of ${n - noFloor}`);
  ok("an owner's ask is never under its own number", askUnder === 0, `${askUnder}`);
  ok("the owner's number is its floor times the caller's own holdout", offBase === 0 && floored > 0, `${offBase} of ${floored} off`);
}

// What a firm will pay: nothing for a class its style does not buy.
{
  const g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
  // On the style table a merchant buys dirt only. A firm with a trait sheet
  // reads its classes off the sheet instead (COMPETITORS_PLAN.md §2), and a
  // merchant-profile sheet may rate offices well — so the style rule is read
  // on a firm without one.
  const m0 = (g.rivals ?? []).find((r) => r.style === "merchant");
  const merchant = m0 ? { ...m0, sheet: undefined, rules: undefined, quirks: undefined } : { id: "x", style: "merchant", cash: 1e7, bbls: [], debt: 0 };
  const shop = bbls.map((b) => E.resolveRec(parcels, g, b)).find((r) => r && r.class === "office" && r.bldgArea > 0);
  ok("a merchant builder pays nothing for a standing office", E.firmMaxPrice(g, merchant, shop) === 0);
  const core = (g.rivals ?? []).find((r) => r.style === "core" || r.style === "reit");
  if (core && shop) ok("a core/REIT firm puts a number on one", E.firmMaxPrice(g, core, shop) > 0);
}

// Twenty years, no player: firms buy off-market from private holders.
{
  let g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
  const firmBuysOff = new Set();
  let firmBuys = 0;
  const seen = new Set();
  for (let m = 0; m < 240; m++) {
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
