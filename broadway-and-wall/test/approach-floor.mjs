// ONE OWNER, ONE MIND (engine-rs month/stance.rs; OWNER_SALES_FINDINGS.md).
//
// An owner you ring has one position: it is not selling and says why, or it takes no less than some number. Checked on a
// town a few months in, for private owners, for competitors and for vacant lots:
//
//   1. asked twice, it says the same thing word for word: nothing about the answer is drawn;
//   2. a competitor who rings meets the number you do;
//   3. some owners refuse, each with a reason and its own words, and most of the town still deals;
//   4. an owner who names a price opens at or over the least it takes; its words never give that number away;
//   5. a bid a thousand under is not taken and one at it is, from an owner who refused as from one who asked for a bid;
//   6. one who refused reads two bids and no more; one who asked for a bid stops answering after a third low one.
//
//   node test/approach-floor.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
process.env.BW_SIZE ??= "town";   // every call hands the state over: a small town keeps this near a minute
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

let g = E.firstListings(E.newGame(4242, parcels, 60_000_000), parcels, bbls);
for (let m = 0; m < 3; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);

const free = E.reading(g, () => bbls.filter((b) => !g.holdings[b] && !g.listings.some((l) => l.bbl === b) && !g.approaches[b]
  && !E.isCivicLand(g, b)).map((b) => ({ b, rec: E.resolveRec(parcels, g, b), firm: !!E.ownerOf(g, b) })).filter((x) => x.rec?.lotArea > 0));
const land = (x) => x.rec.class === "land" || !(x.rec.bldgArea > 0);
const groups = {
  "private building": free.filter((x) => !x.firm && !land(x)).slice(0, 60),
  "competitor's building": free.filter((x) => x.firm && !land(x)).slice(0, 40),
  "private lot": free.filter((x) => !x.firm && land(x)).slice(0, 40),
};
const caller = g.rivals.find((r) => r.failedM === undefined);
// The month leaves each firm's cash set aside as it stood when that firm last looked (room.rs reserve_of), and an action of
// yours drops it. The owner of a lot asks what the firms could pay, so both callers are answered on the one the player's gets.
delete g.monthReserve; E.touched?.(g);
const rich = (s) => ({ ...s, cash: 1e11 });

for (const [name, lots] of Object.entries(groups)) {
  let n = 0, same = 0, calls = 0, met = 0, no = 0, spoke = 0, quoted = 0, over = 0, told = 0, tried = 0, under = 0, at = 0, two = 0, twoOf = 0, third = 0, thirdOf = 0;
  for (const { b } of lots) {
    const r = E.approachOwner(g, parcels, adjacency, b);
    if (r.err) continue;
    const a = r.s.approaches[b];
    if (a.reserve === undefined) continue;   // a lender, or nobody with a price
    n++;
    const again = E.approachOwner({ ...g, rng: (g.rng ^ 0x5bd1e995) >>> 0 }, parcels, adjacency, b).s.approaches[b];
    if (JSON.stringify(again) === JSON.stringify(a)) same++;
    if (name !== "competitor's building") {
      const held = E.holderOf(g, parcels, b), c = E.ownerAnswersCall(g, parcels, adjacency, E.resolveRec(parcels, g, b), held, caller, "calls");
      // (the block it already holds raises what a firm pays, as it does for you)
      if (!c.refused && !E.assemblagePressure(g, adjacency, b, caller)) { calls++; if (c.reserve === a.reserve) met++; }
    }
    if (a.say?.includes("$")) told++;
    if (a.refused) { no++; if (a.no && a.say) spoke++; }
    if (a.ask !== undefined) { quoted++; if (a.ask >= a.reserve) over++; }
    if (a.ask === undefined && tried < 10) {
      tried++;
      const s = rich(r.s), low = E.submitBlindBid(s, parcels, b, a.reserve - 1000), hit = E.submitBlindBid(s, parcels, b, a.reserve);
      if (!low.err && !low.s.talks?.[b]?.agreed) under++;
      if (!hit.err && hit.s.talks?.[b]?.agreed) at++;
      let t = s, x;
      for (const f of [0.5, 0.52]) { x = E.submitBlindBid(t, parcels, b, Math.round(a.reserve * f)); if (!x.err) t = x.s; }
      const more = E.submitBlindBid(t, parcels, b, a.reserve * 2);
      if (a.refused) { twoOf++; if (more.err) two++; }
      else if (a.holds) { thirdOf++; const y = E.submitBlindBid(t, parcels, b, Math.round(a.reserve * 0.54)); if (y.s?.approaches[b]?.refused) third++; }
    }
  }
  console.log(`\n${name}: ${n} asked, ${no} refused, ${quoted} named a price`);
  check(n >= 15, `enough owners answered (${n})`);
  check(same === n, `asked twice, the same answer (${same}/${n})`);
  if (calls) check(met === calls, `a competitor who rings meets the same number (${met}/${calls})`);
  check(no > 0 && no < 0.75 * n && spoke === no, `some refuse, not most of them, each with its reason (${no}/${n}, ${spoke} said why)`);
  check(over === quoted && told === 0, `a named price is at or over the least it takes (${over}/${quoted}), and no words give a figure away`);
  check(under === tried && at === tried, `a thousand under is not taken (${under}/${tried}) and the number is (${at}/${tried})`);
  check(two === twoOf && third === thirdOf, `it stops answering: after two bids where it refused (${two}/${twoOf}), after three where it asked (${third}/${thirdOf})`);
}

console.log(bad ? `\napproach-floor: ${bad} FAILED` : "\napproach-floor: all clear");
process.exit(bad ? 1 : 0);
