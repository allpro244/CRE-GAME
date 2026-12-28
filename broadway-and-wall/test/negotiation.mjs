// ONE NEGOTIATION RULEBOOK: the protocol's own properties (negotiation.ts;
// the step-5 design, COMPETITORS_STEP5_NEGOTIATION.md §3 and §8.4).
//
// The rules are pure, so these are exact checks on their answers, not samples
// of a game: the seller's asks never rise for a buyer; it accepts at its next
// ask (AC_next) and, in its last month, at its walk-away; only the last offer
// of each side stands (§39); the line starts at the listing, not at the
// buyer; what the other side sees holds no private number, and cannot give
// the walk-away away before the deadline; a firm buying concedes up its own
// line, takes an ask by the surplus rule, and walks only at its horizon; the
// posted-price opening sits on its first-order condition; the tape's pace
// falls back to the town when a class is silent.
//
//   pnpm engine && node test/negotiation.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
process.env.BW_SIZE = "town";
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const TICK = E.PRICE_TICK;
// a town with a listing to talk on, for what a talk leaves in the state
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
let g = { ...E.firstListings(E.newGame(7919, parcels), parcels, bbls), cash: 1e9 };
const onTape = () => g.listings.find((l) => !l.halfBuilt && l.expiresM - 1 > g.month + 1);
for (let m = 0; m < 12 && !onTape(); m++) g = { ...E.advanceMonth(g, parcels, bbls), gameOver: null, cash: 1e9 };

// ------------------------------------------------------------------ the seller's line
{
  const A0 = 10_000_000, G = 9_000_000, t0 = 100, T = 110;
  const line = [];
  for (let t = 98; t <= 113; t++) line.push(E.askAt(A0, G, t0, T, t));
  check(line[0] === A0 && line[2] === A0, "before and at the listing's month the ask is the posted ask");
  check(E.askAt(A0, G, t0, T, T) === G && E.askAt(A0, G, t0, T, T + 3) === G, "at and after the deadline the ask is the target");
  check(line.every((x, i) => i === 0 || x <= line[i - 1]), "the line never rises when the target is under the ask");
  check(line.every((x) => x % TICK === 0), "every ask is on the price tick");
  const mid = E.askAt(A0, G, t0, T, 105);
  check(mid >= 9_500_000 && mid - 9_500_000 < TICK, `halfway is half the way, rounded up to the tick (${mid})`);
  check(E.askAt(A0, G, t0, Infinity, 500) === A0, "an owner with no deadline holds its ask");
}

// ------------------------------------------------------------------ AC_next, counters, the deadline
const book = { A0: 10_000_000, t0: 100, T: 106, F: 8_400_000, rho: 9_000_000 };
{
  const t = 102, next = E.askAt(book.A0, Math.max(book.F, book.rho), book.t0, book.T, t + 1);
  const yes = E.sellerAnswer(book, t, [{ id: "a", price: next }]);
  check(yes.moves.length === 1 && yes.moves[0].kind === "accept" && yes.moves[0].price === next, "an offer at the next ask is accepted (AC_next)");
  const no = E.sellerAnswer(book, t, [{ id: "a", price: next - TICK }]);
  check(no.moves.length === 1 && no.moves[0].kind === "counter" && no.moves[0].price === next && !no.moves[0].final, "a tick under it is countered at the next ask");
  const fin = E.sellerAnswer(book, book.T - 1, [{ id: "a", price: 1 }]);
  check(fin.moves[0]?.kind === "counter" && fin.moves[0].final === true, "the counter for the last month is marked final");
  const low = E.sellerAnswer(book, t, [{ id: "a", price: 1_000 }]);
  check(low.moves[0]?.kind === "counter", "a low offer is countered, never walked away from");
  // the last month: anything at or over the walk-away
  const lastOk = E.sellerAnswer(book, book.T, [{ id: "a", price: book.F }]);
  check(lastOk.moves[0]?.kind === "accept", "in the last month an offer at the floor is accepted, though under the target");
  const lastNo = E.sellerAnswer(book, book.T, [{ id: "a", price: book.F - TICK }]);
  check(lastNo.moves.length === 0 && !lastNo.expired, "in the last month an offer under the floor gets no answer: no counter is left to make");
  check(E.sellerAnswer(book, book.T + 1, [{ id: "a", price: book.A0 }]).expired, "past the deadline the talk has expired");
}

// ------------------------------------------------------------------ competition: L* = max(F, O + δ)
{
  const t = 102;
  const r = E.sellerAnswer(book, t, [{ id: "a", price: 9_600_000 }, { id: "b", price: 9_700_000 }]);
  const ca = r.moves.find((m) => m.id === "a"), cb = r.moves.find((m) => m.id === "b");
  check(ca && cb && ca.kind === "counter" && cb.kind === "counter", "two bids under the line are both countered");
  check(ca.price >= 9_700_000 + TICK, "the trailing buyer is asked to beat the leader by a tick at least");
  const tie = E.sellerAnswer(book, book.T, [{ id: "b", price: 9_000_000 }, { id: "a", price: 9_000_000 }]);
  check(tie.moves.length === 1 && tie.moves[0].kind === "accept" && tie.moves[0].id === "a", "two equal bids at the deadline still sell, to the first by the ranking");
  const lead = E.sellerAnswer(book, book.T, [{ id: "a", price: 8_500_000 }, { id: "b", price: 8_700_000 }]);
  check(lead.moves[0]?.kind === "accept" && lead.moves[0].id === "b" && lead.moves[0].price === 8_700_000, "at the deadline the leader over the floor and the field signs at its own bid");
  // expected value: a sure 9.0M beats a 9.2M that fails half the time with a 1% deposit
  const ev = E.sellerAnswer({ ...book, F: 8_000_000, rho: 8_000_000 }, book.T, [{ id: "risky", price: 9_200_000, pFail: 0.5, deposit: 92_000 }, { id: "sure", price: 9_000_000 }]);
  check(ev.moves[0]?.kind === "accept" && ev.moves[0].id === "sure", "offers are ranked by what they are worth to the seller, failure risk included");
}

// ------------------------------------------------------------------ asks never rise for a buyer
{
  // a rival's standing bid climbs month by month, pulling the seller's walk-away up through its own line
  let counter = null, rose = false, prev = Infinity;
  for (let t = 100; t < 106; t++) {
    const rival = 8_000_000 + (t - 100) * 500_000;
    const r = E.sellerAnswer(book, t, [{ id: "me", price: 7_000_000, counter }, { id: "rival", price: rival }]);
    const mine = r.moves.find((m) => m.id === "me");
    if (!mine || mine.kind !== "counter") continue;
    if (mine.price > prev) rose = true;
    prev = mine.price; counter = mine.price;
  }
  check(!rose, "the seller's counters to one buyer never rise, however the field moves (no reneging)");
}

// ------------------------------------------------------------------ §39: one offer per side per month, the last one stands
{
  const n = { id: "x|player", bbl: "x", via: "listing", buyer: { k: "player" }, seller: { k: "holder", id: "h1" }, openedM: 103, t0: 100, T: 110, clock: "listing", A0: 10_000_000, offers: [], state: "open" };
  const a = E.postStanding(n, { m: 103, by: "seller", price: 10_000_000 });
  const b = a.ok && E.postStanding(a.neg, { m: 103, by: "buyer", price: 8_000_000 });
  const c = b.ok && E.postStanding(b.neg, { m: 103, by: "buyer", price: 8_500_000 });
  check(a.ok && b.ok && c && !c.ok && E.standing(c.neg, "buyer").price === 8_000_000, "a side gets one offer a month");
  const d = b.ok && E.postStanding(b.neg, { m: 104, by: "buyer", price: 8_500_000 });
  check(d && d.ok && E.standing(d.neg, "buyer").price === 8_500_000 && E.standing(d.neg, "seller").price === 10_000_000, "a new month's counter stands and the old one is withdrawn");
  check(!E.postStanding({ ...n, state: "expired" }, { m: 104, by: "buyer", price: 1 }).ok, "nothing is offered on a closed talk");
  // the player's own talk goes by the same rule, and its record keeps every offer
  const li = onTape(), px = Math.round(li.ask * 0.7), up = Math.round(li.ask * 0.72);
  const one = E.negotiate(g, parcels, li.bbl, px);
  const two = E.negotiate(one.s, parcels, li.bbl, up);
  check(!one.err && /next month/.test(two.err ?? "") && two.s === one.s, `you get one offer a month (${one.err ?? two.err})`);
  const next = E.negotiate({ ...one.s, month: one.s.month + 1 }, parcels, li.bbl, up);
  const talk = next.s.negs?.[E.negId(li.bbl, { k: "player" })];
  check(!next.err && talk && E.standing(talk, "buyer").price === up && talk.offers.filter((o) => o.by === "buyer").map((o) => o.price).join() === `${px},${up}`,
    `your new month's offer stands; the record keeps both (${next.err ?? talk?.offers.map((o) => `${o.by} ${o.price}`).join(", ")})`);
}

// ------------------------------------------------------------------ the line starts at the listing
{
  const late = E.sellerAnswer(book, 104, [{ id: "late", price: 1 }]).moves[0];
  const line = E.askAt(book.A0, Math.max(book.F, book.rho), book.t0, book.T, 105);
  check(late.kind === "counter" && late.price === line, "a buyer who arrives late is countered on the listing's line, not a fresh one");
}

// ------------------------------------------------------------------ what the other side sees
{
  const priv = { F: 8_412_345, L: 8_423_456, G: 9_034_567, W: 9_456_789, Tb: 117 };
  const n = {
    id: "x|firm:r1", bbl: "x", via: "listing", buyer: { k: "firm", id: "r1" }, seller: { k: "holder", id: "h1" }, openedM: 103, t0: 100, T: 110, clock: "estate", A0: 10_000_000,
    offers: [{ m: 100, by: "seller", price: 10_000_000 }, { m: 103, by: "buyer", price: 8_000_000 }, { m: 103, by: "seller", price: 9_700_000 }],
    state: "open", priv,
  };
  const v = E.mirrorTalk({ ...g, month: 104 }, n);
  const nums = [];
  const walk = (x) => { if (typeof x === "number") nums.push(x); else if (x && typeof x === "object") for (const k of Object.keys(x)) { if (k === "priv") nums.push(NaN); walk(x[k]); } };
  walk(v);
  const leaks = Object.values(priv).filter((p) => nums.includes(p));
  check(!("priv" in v) && leaks.length === 0, `the view holds no private number (${leaks.length} leaked)`);
  check(v.theirPrice === 9_700_000 && v.yourPrice === 8_000_000 && v.maxRounds - v.round === 6 && !v.final, "the view has the standing ask, the standing bid and the clock");
  // two sellers that differ only in their floor, both under their read of the market, say the same things
  const say = (F) => [100, 101, 102, 103, 104, 105].map((t) => E.sellerAnswer({ ...book, F, rho: 9_000_000 }, t, [{ id: "p", price: 7_000_000 }]).moves.map((m) => `${m.kind}${m.price}`).join()).join("|");
  check(say(8_000_000) === say(8_900_000), "before the deadline a seller's floor under its market read cannot be read from its asks");
  check(say(8_000_000) !== say(9_500_000), "(a floor over the market read moves the asks: that seller's last ask is its floor, and the design accepts it)");
}

// ------------------------------------------------------------------ a firm buying
{
  const bk = { W: 10_000_000, rhoF: 9_600_000, b0: 8_000_000, t0: 100, Tb: 108, h: 0 };
  const path = [];
  for (let t = 98; t <= 110; t++) path.push(E.bidAt(bk, t));
  check(path.every((x, i) => i === 0 || x >= path[i - 1]), "its bids never fall");
  check(path.every((x) => x <= bk.W) && E.bidAt(bk, bk.Tb) === bk.W, "with no final offer named its line tops out at its limit at the horizon (FSJ: to its reservation)");
  const fin = { ...bk, top: 9_300_000 };
  check(E.bidAt(fin, fin.Tb) === 9_300_000 && E.bidAt(fin, 104) < 9_300_000 && E.bidAt(fin, 104) > bk.b0, "with a final offer its line rises to it at the horizon, not to W (2026-12-05)");
  check(E.bidAt({ ...bk, top: 11_000_000 }, bk.Tb) === bk.W, "a final offer is never over W");
  check(E.buyerAnswer(bk, bk.Tb, bk.W).kind === "accept" && E.buyerAnswer(bk, bk.Tb, bk.W + TICK).kind === "walk", "at its horizon it takes anything up to its limit and walks past it");
  const t = 103, next = E.bidAt(bk, t + 1);
  check(E.buyerAnswer(bk, t, next).kind === "accept", "it takes an ask inside its next bid");
  const ask = next + 400_000;
  check(E.buyerAnswer({ ...bk, h: 0 }, t, ask).kind === "counter", "with no risk the deed goes, it counters an ask over its line");
  // κ small: the deed is likely gone next month, so a surplus now beats a bigger one later
  const hot = { ...bk, h: 2 };
  const kappa = E.stillThere(hot.h);
  const ok = bk.W - ask >= kappa * (bk.W - next);
  check(ok && E.buyerAnswer(hot, t, ask).kind === "accept", `in a fast market (κ ${kappa.toFixed(2)}) it takes an ask whose surplus beats the discounted wait`);
  check(E.buyerAnswer(bk, t, ask, true).kind === "walk", "it walks before its horizon only for a named reason (a pursuit that needs the cash)");
}

// ------------------------------------------------------------------ the posted-price opening
{
  const W = 10_000_000, R = 8_000_000, sd = 0.06;
  const b = E.postedOpening(W, R, sd);
  const obj = (x) => (W - x) * E.normCdf((Math.log(x) - Math.log(R)) / sd);
  check(b > 0 && b < W, `the opening is under the limit (${b})`);
  check(obj(b) >= obj(b * 1.01) && obj(b) >= obj(b * 0.99), "it is the maximum of the expected surplus");
  check(E.postedOpening(W * 1.1, R, sd) >= b, "a higher limit never opens lower");
  check(Math.abs(E.normCdf(0) - 0.5) < 1e-7 && Math.abs(E.normCdf(1.96) - 0.975) < 1e-4, "Φ is the normal CDF");
}

// ------------------------------------------------------------------ the tape's pace
{
  const comps = [...Array(24)].map((_, i) => ({ m: 100 - (i % 12), cls: i < 12 ? "office" : "retail" }));
  const h = E.tapeHazard(comps, ["office", "office", "office", "retail"], "office", 100);
  check(Math.abs(h - 12 / 12 / 3) < 1e-12, "a class's pace is its sales a month over its live listings");
  const f = E.tapeHazard(comps, ["office", "retail"], "industrial", 100);
  check(Math.abs(f - 24 / 12 / 2) < 1e-12, "a silent class reads the town's pace");
  check(E.tapeHazard([], [], "office", 100) === 0 && E.stillThere(0) === 1, "a town with no sales reads zero, and the deed is surely still there");
}

// ------------------------------------------------------------------ an approached owner (step 5 PR12a)
{
  const F = 10_000_000, room = 0.1, nameAt = 11_000_000;
  const o = { F, ask: null, nameAt, room };
  const one = (price, extra = {}) => E.ownerAnswer({ ...o, ...extra }, [{ id: "a", price }]);
  check(one(F)[0].kind === "accept", "an owner takes an offer at its floor (the player's rule)");
  check(one(F - TICK)[0].kind === "name" && one(F - TICK)[0].price === nameAt, "just under its floor, an owner taking offers names its number");
  check(one(F / (1 + room) - TICK)[0].kind === "decline", "more than a room under, it says nothing");
  check(one(F - TICK, { ask: 12_000_000 })[0].kind === "hold" && one(F - TICK, { ask: 12_000_000 })[0].price === 12_000_000, "an owner who quoted holds its ask");
  check(one(F, { cover: F + 2 * TICK })[0].kind !== "accept", "a standing offer it holds elsewhere (cover) raises its walk-away");
  check(one(F + 3 * TICK, { cover: F + 2 * TICK })[0].kind === "accept", "...and an offer over the cover clears it");
  const two = E.ownerAnswer(o, [{ id: "a", price: F + TICK }, { id: "b", price: F + 5 * TICK }]);
  check(two.find((m) => m.kind === "accept")?.id === "b" && two.filter((m) => m.kind === "accept").length === 1, "of two offers over its floor it takes the better, and only one");
  const own = E.ownerAnswer(o, [{ id: "a", price: F + TICK, F: F + 2 * TICK }, { id: "b", price: F, F }]);
  check(own.find((m) => m.kind === "accept")?.id !== "a", "a buyer whose own assemblage raised the owner's number is held to it");
  check(!E.ownerAnswer(o, [{ id: "a", price: 1 }]).some((m) => m.kind === "accept" || m.kind === "ends"), "a low offer is never an end: the owner does not walk");
}

// ------------------------------------------------------------------ a firm's move and its settle (step 5 PR12a)
{
  const bk = E.firmBook({ W: 10_000_000, rhoF: 9_000_000, b0: 7_000_000, t0: 0, Tb: 12, T: 3, h: 0 });
  check(bk.Tb === 3, "a firm's horizon is never past the seller's last month (Tb_eff = min(Tb, T))");
  const mv = E.firmMove(bk, 3, 11_000_000, 8_000_000, 3);
  check(mv.kind === "offer" && mv.price === 10_000_000, "past its limit in the seller's last month it stands at its limit (no final offer named), not a walk");
  const re = E.firmMove(E.firmBook({ W: 7_500_000, rhoF: 9_000_000, b0: 7_000_000, t0: 0, Tb: 12, T: 6, h: 0 }), 2, 11_000_000, 8_000_000, 6);
  check(re.kind === "offer" && re.price <= 7_500_000, "honest limits: an offer standing over the firm's number today is re-traded under it (2026-12-05)");
  const w = E.firmMove(E.firmBook({ W: 10_000_000, rhoF: 9_000_000, b0: 7_000_000, t0: 0, Tb: 3, T: Infinity, h: 0 }), 3, 11_000_000, 8_000_000, Infinity);
  check(w.kind === "offer" && w.price === 10_000_000 && !w.accept, "past its limit at its own horizon it stands at its final offer: the seller's line may yet come to it (2026-12-05)");
  // THE ROOM (2026-12-05): with a rival present a firm whose number clears the ask takes it
  const alone = E.buyerAnswer({ W: 10_600_000, rhoF: 10_000_000, b0: 9_000_000, t0: 0, Tb: 12, h: 0.05 }, 1, 10_000_000);
  const crowd = E.buyerAnswer({ W: 10_600_000, rhoF: 10_000_000, b0: 9_000_000, t0: 0, Tb: 12, h: 0.05, rivals: 1 }, 1, 10_000_000);
  check(alone.kind === "counter" && crowd.kind === "accept", `alone it counters under an ask its number covers, with one rival in the room it takes it (${alone.kind}, ${crowd.kind})`);
  check(Math.abs(E.roomStill(10_000_000, 10_000_000, 1) - 0.5) < 1e-6 && Math.abs(E.roomStill(10_000_000, 10_000_000, 2) - 0.25) < 1e-6 && E.roomStill(1, 1, 0) === 1,
    "roomStill: a rival read at the firm's own number takes an ask at that number half the time; none in the room, the deed waits");
  // ITS DEADLINE: a final offer, not its limit
  const dl = E.buyerAnswer({ W: 10_000_000, rhoF: 9_500_000, b0: 8_000_000, t0: 0, Tb: 6, h: 0, top: 9_200_000 }, 6, 9_900_000);
  check(dl.kind === "counter" && dl.price === 9_200_000 && dl.final, "at its horizon it stands at its final offer under an ask inside its limit, marked final");
  const fin = E.buyerAnswer({ W: 10_000_000, rhoF: 9_500_000, b0: 8_000_000, t0: 0, Tb: 6, h: 0, top: 9_200_000, final: true }, 6, 9_900_000);
  check(fin.kind === "accept", "...and takes a seller's final word inside its limit");
  // THE PLACE'S OTHER USE: a stall over its number against a firm with a better pursuit waiting
  const stl = E.buyerAnswer({ W: 10_000_000, rhoF: 9_500_000, b0: 9_000_000, t0: 0, Tb: 12, h: 0, seller: { Rhat: 10_500_000, sigma: 0.03 }, alt: 300_000 }, 2, 10_500_000);
  const st0 = E.buyerAnswer({ W: 10_000_000, rhoF: 9_500_000, b0: 9_000_000, t0: 0, Tb: 12, h: 0, seller: { Rhat: 10_500_000, sigma: 0.03 } }, 2, 10_500_000);
  check(stl.kind === "walk" && stl.why === "pursuit" && st0.kind === "counter", "a seller standing over its number: it walks when its pipeline has a better use for the place, counters when it has none");
  const c = E.firmMove(E.firmBook({ W: 10_000_000, rhoF: 9_000_000, b0: 7_000_000, t0: 0, Tb: 6, T: Infinity, h: 0 }), 1, 11_000_000, 8_500_000, Infinity);
  check(c.kind === "offer" && c.price === 8_500_000 && !c.accept, "a counter never falls under the offer it has standing");
  const acc = [
    { firmId: "f", key: "x", price: 1, surplus: 5, equity: 10 },
    { firmId: "f", key: "y", price: 1, surplus: 9, equity: 10 },
    { firmId: "g", key: "z", price: 1, surplus: 1, equity: 10 },
  ];
  const caps = (id) => (id === "f" ? { k: 1, eq: 100 } : { k: 5, eq: 100 });
  const rerun = (key) => (key === "x" ? { firmId: "g", key: "x", price: 1, surplus: 2, equity: 10 } : null);
  const st = E.settle(acc, caps, rerun);
  check(st.kept.map((a) => `${a.firmId}${a.key}`).join() === "gx,fy,gz" && st.dropped.length === 1 && st.dropped[0].key === "x",
    "a firm with one place keeps its deal with more surplus; the seller of the other answers the next firm");
  const rev = E.settle(acc.slice().reverse(), caps, rerun);
  check(rev.kept.map((a) => `${a.firmId}${a.key}`).join() === st.kept.map((a) => `${a.firmId}${a.key}`).join(), "the settle does not depend on the order of the accepts");
}

// ------------------------------------------------------------------ the player's own best and final (deadlineRound, moved from propmarket.ts finalRound in PR12b)
{
  const X = (id, price, walk, extra = {}) => ({ id, price: price * 1000, walk: walk * 1000, ...extra });   // (in $000)
  const by = (xs) => Object.fromEntries(xs.map((x) => [x.id, x]));
  const lone = E.deadlineRound([X("A", 900, 1000)]);
  check(lone[0].price === 900_000 && !lone[0].dropped, "deadlineRound: a lone bidder has nobody to beat and stands at its bid");
  const two = E.deadlineRound([X("B", 880, 950), X("A", 900, 1000)]);
  check(two[0].id === "A" && two[0].price === 951_000 && two[1].price === 950_000, "deadlineRound: the leader goes one step over the runner-up's walk-away and wins outright");
  const at = by(E.deadlineRound([X("A", 900, 1000), X("B", 880, 880)]));
  check(!at.B.dropped && at.B.price === 880_000 && at.A.price === 900_000, "deadlineRound: a finalist at its walk-away stands");
  const under = by(E.deadlineRound([X("A", 900, 1000), X("B", 880, 870)]));
  check(under.B.dropped && under.A.price === 900_000, "deadlineRound: a finalist with walk < price withdraws");
  const four = by(E.deadlineRound([X("A", 900, 1000), X("B", 890, 940), X("C", 880, 930), X("D", 870, 2000)]));
  check(four.D.price === 870_000 && !four.D.finalist && four.A.price === 941_000, "deadlineRound: a bid outside the top three is cover at its price");
  const tie = E.deadlineRound([X("you", 950, 950, { player: true }), X("A", 900, 950)], 2);
  check(tie[0].id === "A" && tie[1].player, "deadlineRound: at an equal number the firm leads the player");
}

// ------------------------------------------------------------------ a per-bid line (PR12b)
{
  const book = { A0: 10_000_000, t0: 0, T: 10, F: 8_000_000, rho: 9_000_000 };
  const a = E.sellerAnswer(book, 5, [{ id: "early", price: 8_100_000 }, { id: "late", price: 8_100_000, line: { A0: 10_000_000, t0: 5 } }]);
  const ce = a.moves.find((m) => m.id === "early"), cl = a.moves.find((m) => m.id === "late");
  check(ce && cl && cl.price > ce.price, "a buyer that opened later meets the seller's line from its own month (a higher counter)");
  const b = E.sellerAnswer(book, 5, [{ id: "early", price: 8_100_000 }, { id: "late", price: 8_100_000 }]);
  check(b.moves.find((m) => m.id === "late").price === ce.price, "...and without a line it is the book's, as before");
}

// ------------------------------------------------------------------ the firm at the seller's deadline
{
  const bk = E.firmBook({ W: 9_000_000, rhoF: 8_500_000, b0: 7_000_000, t0: 0, Tb: 20, T: 6, h: 0 });
  check(bk.Tb === 6, "firmBook: the firm's horizon is never past the seller's last month (Tb_eff = min(Tb, T))");
  const mv = E.firmMove(bk, 6, 9_500_000, 8_000_000, 6);
  check(mv.kind === "offer" && mv.price === 9_000_000, "firmMove: at the seller's last month over its limit it stands at its limit, it does not walk");
  const fm = E.firmMove(E.firmBook({ W: 9_000_000, rhoF: 8_500_000, b0: 7_000_000, t0: 0, Tb: 20, T: 6, h: 0, top: 8_200_000 }), 6, 9_500_000, 8_000_000, 6);
  check(fm.kind === "offer" && fm.price === 8_200_000, "firmMove: ...or at its final offer when it names one");
  // honest limits for the seller: a standing counter under its floor is withdrawn
  const lo = E.sellerAnswer({ A0: 10_000_000, t0: 0, T: 10, F: 9_000_000, rho: 9_500_000 }, 3, [{ id: "a", price: 8_800_000, counter: 8_700_000 }]);
  check(lo.moves[0]?.kind === "counter" && lo.moves[0].price >= 9_000_000, "sellerAnswer: a stale counter under the seller's floor is withdrawn, never signed (2026-12-05)");
  const dl = E.sellerAnswer({ A0: 10_000_000, t0: 0, T: 10, F: 9_000_000, rho: 9_500_000 }, 10, [{ id: "a", price: 8_990_000, pFail: 0.01, deposit: 5_000_000 }]);
  check(!dl.moves.some((m) => m.kind === "accept"), "sellerAnswer: a buyer's record ranks offers, it never takes the seller under its floor");
}

// ------------------------------------------------------------------ the buyer reads the seller's line (2026-12-05)
{
  // a seller on a line from 10.0M at month 0 to 9.0M at month 10: its counter in month 3 is the line at 4
  const A0 = 10_000_000, G = 9_000_000, T = 10;
  const c = E.askAt(A0, G, 0, T, 4);
  const l = E.readLine(A0, 0, T, c, 3, 9_900_000);
  check(Math.abs(l.G - G) <= 2 * TICK, `readLine: one word of the seller's fixes its target (read ${l.G}, line ${G})`);
  check(E.readLine(A0, 0, T, A0, 3, 9_000_000).G === A0, "readLine: a seller that has not moved reads as at its target");
  check(E.readLine(A0, 0, T, null, 0, 9_400_000).G === 9_400_000, "readLine: with no word yet, the street's record of the seller (the prior)");
  check(E.lineAt(l, c, T) <= c && Math.abs(E.lineAt(l, c, T) - G) <= 2 * TICK, "lineAt: the projected ask reaches the target at the deadline, never over the word");
  // a covered ask on a line that is not falling: waiting is worth less than taking now
  const flat = { W: 10_500_000, rhoF: 10_000_000, b0: 9_000_000, t0: 0, Tb: 12, h: 0.05, line: E.readLine(A0, 0, T, A0, 3, A0) };
  check(E.buyerAnswer(flat, 3, A0).kind === "accept", "buyerAnswer: an ask inside its number on a seller line that is not falling is taken now (the old p = 1 waited for its own next bid)");
  check(E.buyerAnswer({ ...flat, line: undefined }, 3, A0).kind === "counter", "...where without the line read it countered on its own line");
  // a steep line and a slow market: waiting is worth it
  const steep = { W: 10_500_000, rhoF: 10_000_000, b0: 7_000_000, t0: 0, Tb: 12, h: 0.01, line: { A0, t0: 0, T, G: 8_000_000 } };
  check(E.buyerAnswer(steep, 3, 9_400_000).kind === "counter", "buyerAnswer: a line falling fast in a quiet market is worth waiting on");
  check(E.waitOnLine(steep, 3, 9_400_000) > 10_500_000 - 9_400_000, "waitOnLine: ...its best point ahead beats the surplus now");
  // rivals in the room make the wait worth little
  check(E.buyerAnswer({ ...steep, rivals: 3 }, 3, 9_400_000).kind === "accept", "buyerAnswer: with rivals whose numbers reach the falling ask, it takes the ask now");
}

console.log(bad ? `\nnegotiation: ${bad} FAIL` : "\nnegotiation: all clear");
process.exit(bad ? 1 : 0);
