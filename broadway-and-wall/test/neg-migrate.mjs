// TALKS SAVED BEFORE THE PROTOCOL (step 5 PR5; acquire.ts ensureNegs, design
// §2). A save from before PR5 holds its talks as Talks alone. Each kind loads
// and resumes on the protocol: an open talk keeps the counter the seller
// gave (nothing it said is withdrawn), a final can still be taken, a contract
// under way is left to its own clock, and an off-market deal is not a listing
// talk. Running the migration twice changes nothing. Nothing is drawn.
//
//   pnpm engine && node test/neg-migrate.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

process.env.BW_SIZE = "town";
const c = loadCity(0, E.normalizeParcels);
const P = c.parcels;
let g = E.firstListings(E.newGame(7919, P), P, c.bbls);
g = { ...g, cash: 1e9 };
// owners list when their own read says sell (step 8, holders decide), so the
// opening tape can be thin: run the town until three listings are live
const live = () => g.listings.filter((l) => !l.halfBuilt && l.expiresM - 1 > g.month + 1);
for (let m = 0; m < 12 && live().length < 3; m++) {
  g = E.advanceMonth(g, P, c.bbls, {});
  g = { ...g, gameOver: null, cash: 1e9 };
}
const lis = live().slice(0, 3);
check(lis.length === 3, `three listings to talk on (${lis.length})`);
const [a, b, d] = lis;
// a counter the seller could have given: never under its own floor
const said = (li) => Math.max(E.tickUp(E.listingReserve(li)), Math.round(li.ask * 0.97 / 1000) * 1000);
const mk = (li, over) => ({
  bbl: li.bbl, sellerKind: "partnership", sellerName: "a local partnership",
  yourPrice: Math.round(li.ask * 0.85), theirPrice: said(li),
  round: 2, maxRounds: 4, openedM: g.month, note: "", ...over,
});
// an old save: talks only, one of each kind
const old = structuredClone(g);
old.talks = {
  [a.bbl]: mk(a, {}),
  [b.bbl]: mk(b, { final: true }),
  [d.bbl]: mk(d, { agreed: true, agreedPrice: d.ask, closeByM: g.month + 3, deposit: Math.round(d.ask * E.DEPOSIT_PCT) }),
  "offmkt": { bbl: "offmkt", sellerKind: "local", sellerName: "an owner", yourPrice: 1, theirPrice: 1, round: 1, maxRounds: 1, openedM: g.month, note: "", agreed: true, agreedPrice: 1, offMarket: true, closeByM: g.month + 3 },
};
delete old.negs;
const s1 = structuredClone(old);
E.ensureNegs(s1, P);
const ids = Object.keys(s1.negs ?? {});
const id = (li) => E.negId(li.bbl, { k: "player" });
check(ids.length === 2 && !!s1.negs[id(a)] && !!s1.negs[id(b)], `an open talk and a final become negotiations; a contract and an off-market deal do not (${ids.length})`);
check(s1.negs[id(a)].A0 >= Math.max(a.ask, old.talks[a.bbl].theirPrice) && s1.negs[id(a)].state === "open", "the line starts no lower than the ask and the counter the seller gave");
check(E.standing(s1.negs[id(a)], "seller").price === old.talks[a.bbl].theirPrice && E.standing(s1.negs[id(a)], "buyer").price === old.talks[a.bbl].yourPrice,
  "the offers on record stand: yours and theirs");
check(E.standing(s1.negs[id(b)], "seller").final === true, "a final stays final");
const s2 = structuredClone(s1);
E.ensureNegs(s2, P);
check(JSON.stringify(s2) === JSON.stringify(s1), "running the migration twice changes nothing");
check(s1.rng === old.rng, "nothing drawn");

// resume: an offer recorded this month is this month's (one a month); next
// month the talk takes one, and the seller never asks more than it said
const same = E.negotiate(old, P, a.bbl, Math.round(a.ask * 0.9));
check(!!same.err && /next month/.test(same.err), "an offer on record this month is this month's offer");
const r = E.negotiate({ ...old, month: old.month + 1 }, P, a.bbl, Math.round(a.ask * 0.9));
check(!r.err && (r.s.talks[a.bbl].agreed || r.s.talks[a.bbl].theirPrice <= old.talks[a.bbl].theirPrice),
  `an open talk resumes: ${r.err ?? r.msg}; the seller's number does not rise (${r.s.talks?.[a.bbl]?.theirPrice} ≤ ${old.talks[a.bbl].theirPrice})`);
// the final can be taken at its number
const f = E.acceptCounter(old, P, b.bbl);
check(!f.err && f.s.talks[b.bbl].agreed && f.s.talks[b.bbl].agreedPrice === old.talks[b.bbl].theirPrice && f.s.negs[id(b)].state === "psa",
  `the final is taken at its number (${f.err ?? f.msg})`);
// the contract runs on its own clock: the month passes it by
const t = structuredClone(old);
E.tickTalks(t, P);
check(t.talks[d.bbl]?.agreed === true && t.talks.offmkt?.agreed === true, "a contract and an off-market deal are left to their own clocks");
check(t.negs?.[id(a)]?.state === "open" && t.talks[a.bbl].maxRounds === t.talks[a.bbl].round + Math.max(0, t.negs[id(a)].T - t.month),
  "the month's tick keeps the talk open and writes the months the seller has left");
// and a save made after PR5 round-trips its negotiations
const back = E.migrateSaveState ? E.migrateSaveState(structuredClone(s1)) : structuredClone(s1);
check(JSON.stringify((back.s ?? back).negs) === JSON.stringify(s1.negs), "a saved negotiation loads as it was saved");

// a firm's talk with an owner who was approached has no deadline (T =
// Infinity, step 5 PR12a), which an exported save (JSON) writes as null; and
// the firms' cold-holder memory is gone with the insult it remembered
{
  const j = structuredClone(g);
  const firm = j.rivals[0];
  const nid = E.negId(a.bbl, { k: "firm", id: firm.id });
  const T = JSON.parse(JSON.stringify({ T: Infinity })).T;
  j.negs = { [nid]: { id: nid, bbl: a.bbl, via: "approach", buyer: { k: "firm", id: firm.id }, seller: { k: "holder", id: "h" },
    openedM: j.month, t0: j.month, T, clock: "owner", A0: 0, offers: [{ m: j.month, by: "buyer", price: 1000 }], state: "open" } };
  firm.coldHolders = { h: j.month + 30 };
  check(T === null, "JSON writes an open-ended clock as null");
  const m1 = E.migrateSaveState(j);
  const s2 = m1.s ?? m1;
  check(E.openEnded(s2, nid), "a firm's approach comes back with no deadline, not expired at its first month");
  check(!("coldHolders" in s2.rivals[0]), "a firm's cold-holder memory is stripped on load");
  const once = JSON.stringify(s2.negs);
  const m2 = E.migrateSaveState(s2);
  check(JSON.stringify((m2.s ?? m2).negs) === once, "migrating twice changes nothing");
}

if (bad) { console.log(`\nneg-migrate: ${bad} FAILED`); process.exit(1); }
console.log("\nneg-migrate: all clear");
