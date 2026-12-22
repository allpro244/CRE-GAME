// A PRIVATE HOLDER YOU CALL NAMES ITS OWN FLOOR (the competitor rebuild,
// step 5 PR10; holderFloor.ts).
//
// The number in an owner's head on the player's approach was its stale view
// times a drawn markup, a kind premium and a cubed "dream", floored at 0.8 of
// value. For a building held by a holder on the register it is now the floor
// that holder lists at and the tape holds it to: its keep on its own kind of
// money, grossed up for the tax a sale would owe, an exchange, or an estate's
// bill. Checked here on a town:
//
//   1. the stored reserve is the holder's floor to the dollar (no assemblage
//      of yours on these deeds, so nothing on top);
//   2. an owner who quotes opens over it by its room, never under it;
//   3. a blind bid a thousand under the floor is not taken; one at it is;
//   4. a firm on the deed takes every call and names its own floor (step 10
//      10.11b): sellerTerms' reserve, as it lists and answers a firm's call,
//      with no style coin and no style premium; its opinion of value is as
//      old as its own mark (10.11a), so it names a number.
//
// The floor is draw-free (holderFloor.ts is on rng-discipline's RNG_FREE
// list), so (1) is also the proof that no draw decides the number.
//
//   pnpm engine && node test/approach-floor.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
process.env.BW_SIZE = "town";
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

let g = E.firstListings(E.newGame(4242, parcels, 60_000_000), parcels, bbls);
for (let m = 0; m < 3; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
// WHETHER AN OWNER TAKES THE CALL is one draw per state (actions.ts
// approachOwner: every approach below clones the same month, so all of them
// draw the same number against their own refusal odds). A month whose draw
// is low has every holder refusing, which says nothing about the floor: move
// to the first month from the third whose draw lets some holders answer.
// (Step 5 PR11 re-rolled firm-only seeds: month 3's draw on seed 4242 went
// from 0.176 to 0.109, under every holder's odds of refusing.)
for (let tries = 0; tries < 6; tries++) {
  const c = structuredClone(g);
  if (E.rng(c) >= 0.3) break;
  g = E.advanceMonth(g, parcels, bbls, adjacency);
}

const held = E.reading(g, () => bbls.filter((b) => {
  const rec = E.resolveRec(parcels, g, b);
  if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) return false;
  if (E.ownerOf(g, b) || g.holdings[b] || g.listings.some((l) => l.bbl === b)) return false;
  const h = E.holderOf(g, parcels, b);
  return h && h.kind !== "lender";
}));

// Whether an owner names its number is one draw a state too, on "sales": half the holders are rung in this state,
// half in one whose stream stands at a draw that names it.
const naming = structuredClone(g);
for (let tries = 0; tries < 40; tries++) {
  const r = E.approachOwner(naming, parcels, adjacency, held[1]);
  if (!r.err && r.s.approaches[held[1]]?.ask !== undefined) break;
  E.rng(naming, "sales");
}

let n = 0, exact = 0, opened = 0, quoted = 0, blind = 0, underRefused = 0, atTaken = 0, tried = 0;
const worst = [];
for (const [i, bbl] of held.slice(0, 400).entries()) {
  const r = E.approachOwner(i % 2 ? naming : g, parcels, adjacency, bbl);
  if (r.err || r.refused) continue;
  const a = r.s.approaches[bbl];
  if (!a || a.reserve === undefined) continue;
  const f = E.reading(r.s, () => {
    const rec = E.resolveRec(parcels, r.s, bbl);
    const h = E.holderOf(r.s, parcels, bbl);
    const hv = E.holderView(r.s, rec, bbl, h?.id);
    return hv && E.holderFloor(r.s, parcels, h, rec, bbl, hv.view, hv.value);
  });
  if (!f) continue;
  n++;
  const want = Math.round(f.F / 1000) * 1000;
  if (a.reserve === want) exact++; else worst.push(`${bbl} reserve ${a.reserve} floor ${want}`);
  if (a.ask !== undefined) { quoted++; if (a.ask >= a.reserve) opened++; } else blind++;
  // a blind bid: a thousand under the floor, then at it
  if (a.ask === undefined && tried < 12) {
    tried++;
    const under = E.submitBlindBid(r.s, parcels, bbl, a.reserve - 1000);
    if (!under.err && !(under.s.talks?.[bbl]?.agreed) && under.s.approaches[bbl]) underRefused++;
    const at = E.submitBlindBid(r.s, parcels, bbl, a.reserve);
    if (!at.err && !at.s.approaches[bbl]) atTaken++;
  }
}
check(n >= 20, `${n} holders answered the phone with a number in their head`);
check(exact === n, `the reserve is the holder's own floor to the dollar (${exact}/${n})${worst.length ? ": " + worst.slice(0, 3).join("; ") : ""}`);
check(quoted > 0 && opened === quoted, `an owner who quotes opens at or over its floor (${opened}/${quoted}; ${blind} said make me an offer)`);
check(tried > 0 && underRefused === tried, `a blind bid a thousand under the floor is not taken (${underRefused}/${tried})`);
check(tried > 0 && atTaken === tried, `a blind bid at the floor is taken (${atTaken}/${tried})`);

// a firm on the deed answers every call with its own floor (step 10.11b)
{
  const firmDeeds = E.reading(g, () => bbls.filter((b) => E.ownerOf(g, b) && !g.listings.some((l) => l.bbl === b))).slice(0, 40);
  let answered = 0, refused = 0, named = 0, marked = 0, exactF = 0;
  const off = [];
  for (const bbl of firmDeeds) {
    const owner = E.ownerOf(g, bbl);
    // marked at the month's appraisal (appraiseBooks), or bought after it this
    // month, when the price it just paid is its mark until the next tick
    if (owner?.marks?.[bbl] || (g.comps ?? []).some((c) => c.bbl === bbl && c.m === g.month && c.buyer === owner?.name)) marked++;
    const r = E.approachOwner(g, parcels, adjacency, bbl);
    if (r.refused) refused++;
    else if (!r.err && r.s.approaches[bbl]?.reserve !== undefined) {
      answered++;
      const a = r.s.approaches[bbl];
      if (a.ask !== undefined) named++;
      const { t, st, pressure } = E.reading(g, () => {
        const rec = E.resolveRec(parcels, g, bbl);
        const o = E.ownerOf(g, bbl), st = (o.stressMs ?? 0) > 4, gr = E.gradeOf(g, rec);
        return { st, pressure: E.assemblagePressure(g, adjacency, bbl),
          t: E.sellerTerms(g, parcels, o, rec, bbl, Math.max(1, E.assetValue(rec, g.econ, gr)), st ? "duress" : "voluntary", gr) };
      });
      const F = st ? Math.max(t.reserve, Math.min(t.ask, t.inUse)) : t.reserve;
      const want = Math.round(F * (1 + 0.22 * pressure + 0.55 * pressure ** 3) / 1000) * 1000;
      if (a.reserve === want) exactF++; else off.push(`${bbl} ${a.reserve} vs ${want}`);
    }
  }
  check(refused === 0, `no firm tosses a coin over the call (${refused} refused of ${firmDeeds.length})`);
  check(answered === firmDeeds.length, `every firm-held deed answers (${answered}/${firmDeeds.length})`);
  check(exactF === answered, `its number is its own floor (sellerTerms) to the dollar (${exactF}/${answered})${off.length ? ": " + off.slice(0, 3).join("; ") : ""}`);
  check(marked === firmDeeds.length, `every firm-held deed carries the firm's mark (${marked}/${firmDeeds.length})`);
  check(named === answered, `every firm that takes the call names a number off its mark (${named}/${answered})`);
}

console.log(bad ? `\napproach-floor: ${bad} FAILED` : "\napproach-floor: all clear");
process.exit(bad ? 1 : 0);
