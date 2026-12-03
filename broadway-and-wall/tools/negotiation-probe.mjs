// HOW TODAY'S NEGOTIATION ANSWERS (COMPETITORS_STEP5_NEGOTIATION.md §8.1,
// step 5 PR0). Read only: no engine change, and every reading is taken on a
// clone of the month's state, so nothing it does reaches the next month.
//
// For each town (CITIES game seeds x SIZES sizes, the settings of
// tools/buyer-personalities.mjs) it runs MONTHS months and reports:
//   1. SELLER      the player selling to firms. Every sampled building's room
//                  (bidRound, raw, at its appraisal: the BUYERS_HANDOFF table's
//                  rooms), then the real counterBid at +1/+3/+5/+10/+20% over
//                  the top bid and over any bid: accept / "final" / walk.
//                  Also the quiet listing's single offer (quietOffer's price
//                  on the same room) through the real counterSale.
//   2. BUYER       the player buying on listings, through the real talks path
//                  (acquire.ts negotiate, its reservationOf): an offer at
//                  -1/-3/-5/-10/-20% of the ask, its first answer, then a
//                  buyer who meets the seller halfway each round and takes a
//                  final: how it ends, after how many offers, at what price.
//   3. THRESHOLDS  each room's acceptance threshold (seller side: the bidder's
//                  limit over its bid; buyer side: the seller's reservation
//                  over its ask) as a CDF, the accept share each level of 1
//                  and 2 predicts from it, and the mass points: two or more
//                  rooms whose ratio is equal to 4 significant figures while
//                  their inputs differ, named by the rule that set them.
//   4. LISTINGS    live listings each month by reason, seller and reserve
//                  source: a stamped li.reserve, or listingReserve's
//                  0.92 x ask fallback (0.88 x ask for a lender's sale).
//
//   pnpm engine && node tools/negotiation-probe.mjs
//   CITIES=1 SIZES=town,city,metro MONTHS=24 N=80 BUY_N=12 SEED=7919 (defaults)
//   CITIES=3 is BUYERS_HANDOFF.md's step-0 setting (about three times as long)
//   MD=path.md writes the report; OUT=path.json the raw rows
//   ENGINE=path/to/test/.engine.mjs measures another build (its own test/city.mjs makes the towns)
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENGINE = process.env.ENGINE ? resolve(process.env.ENGINE) : join(ROOT, "test", ".engine.mjs");
if (!process.env.ENGINE) (await import(join(ROOT, "test", "fresh.mjs"))).assertFreshBundle();
const E = await import(ENGINE);
const CITY = existsSync(join(dirname(ENGINE), "city.mjs")) ? join(dirname(ENGINE), "city.mjs") : join(ROOT, "test", "city.mjs");
const { loadCity } = await import(CITY);
const MONTHS = Number(process.env.MONTHS ?? 24), N = Number(process.env.N ?? 80);
const CITIES = Number(process.env.CITIES ?? 1), SEED = Number(process.env.SEED ?? 7919);
const BUY_N = Number(process.env.BUY_N ?? 12);
const SIZES = (process.env.SIZES ?? "town,city,metro").split(",");
const UPS = [0.01, 0.03, 0.05, 0.10, 0.20];      // the player's counter over a bid (BUYERS_HANDOFF.md)
const DOWNS = [0.01, 0.03, 0.05, 0.10, 0.20];    // the player's offer under an ask
const BUILT = ["office", "retail", "multifamily", "industrial"];
// a lone bidder shades by SHADE = sqrt(3) x VALUATION_SD (propmarket.ts shadedBid / loneBid): its walk-away over its bid
const LONE = E.shadedBid ? (1 / E.shadedBid(1, 1)).toFixed(3) : "?";

const q = (a, p) => { const b = [...a].filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.floor(p * (b.length - 1))] : NaN; };
const pct = (x, d = 0) => Number.isFinite(x) ? (x * 100).toFixed(d) + "%" : "—";
const inc = (o, k, v = 1) => { o[k] = (o[k] ?? 0) + v; };
const isLot = (rec) => !rec || rec.class === "land" || !(rec.bldgArea > 0);

// One answer table: level -> { answer: count }.
const tally = () => ({});
const note = (T, level, ans) => { inc((T[level] ??= {}), ans); };

const ALL = {
  towns: [],
  seller: { top: tally(), any: tally(), topList: tally(), anyList: tally(), quiet: tally(), agree: 0, n: 0 },
  sellerThr: { top: [], any: [], quiet: [] },
  buyer: { first: {}, pred: {}, chain: {}, agree: 0, n: 0 },
  buyerThr: [],
  listings: { months: {}, snap: {} },
};

for (const size of SIZES) for (let ci = 0; ci < CITIES; ci++) {
  process.env.BW_SIZE = size;
  const c = loadCity(ci, E.normalizeParcels);
  const P = c.parcels;
  const t0 = Date.now();
  let g = E.firstListings(E.newGame(SEED + ci, P), P, c.bbls);
  const partyOf = (s, li) => {
    if (li.receiverFor || li.reason === "receiver") return "receiver";
    if (li.sellerId || E.ownerOf(s, li.bbl)) return "firm";
    if (li.loanBasis) return "lender";
    const h = E.holderOf(s, P, li.bbl);
    return h ? `holder (${h.kind})` : "no named seller";
  };
  const lenderSale = (li) => !!li.distress && (li.reason === "receiver" || !!li.receiverFor || !!li.loanBasis);
  const reserveSource = (li) => li.reserve !== undefined ? (li.reserve === 0 ? "stamped 0 (takes any bid)" : "stamped")
    : lenderSale(li) ? "0.88 x ask (lender)" : "0.92 x ask";
  const tallyListings = (s, into) => {
    for (const li of s.listings) {
      const key = `${li.reason ?? "(none)"}${isLot(E.resolveRec(P, s, li.bbl)) ? " · lot" : ""}${li.distress ? " · distress" : ""}`;
      const row = (into[key] ??= { n: 0, src: {}, party: {} });
      row.n++;
      inc(row.src, reserveSource(li));
      inc(row.party, partyOf(s, li).replace(/ \(.*\)/, ""));
    }
  };
  // ------------------------------------------------- 4. listings, every month
  for (let m = 0; m < MONTHS; m++) {
    g = E.advanceQuarter(g, P, c.bbls, c.adjacency);
    tallyListings(g, ALL.listings.months);
  }
  tallyListings(g, ALL.listings.snap);
  const town = { size, city: ci, month: g.month, listings: g.listings.length, runSecs: (Date.now() - t0) / 1000 };
  ALL.towns.push(town);
  console.error(`${size} #${ci}: month ${g.month}, ${g.listings.length} listings (${town.runSecs.toFixed(0)}s)`);

  // ------------------------------------------------------------ 1. seller
  // The same buildings tools/buyer-personalities.mjs sampled: up to N/4 each
  // of let, half-empty, empty and worn, spread over the classes, offered at
  // their appraisal to a raw round.
  const t1 = Date.now();
  const gs = structuredClone(g);
  const recs = c.bbls.map((b) => E.resolveRec(P, gs, b)).filter(Boolean);
  const views = [];
  for (const rec of recs) {
    if (rec.class === "land" || !(rec.bldgArea > 20000) || gs.holdings[rec.bbl]) continue;
    const ask = E.marketAppraisal(gs, rec, rec.bbl, undefined, P);
    const v = E.dealView(gs, rec, rec.bbl, ask);
    if (!v) continue;
    const occ = v.stabPre > 0 ? v.noiPre / v.stabPre : 1;
    const kind = v.cond === "worn" || v.cond === "obsolete" ? "worn" : occ >= 0.9 ? "let" : occ >= 0.4 ? "half-empty" : "empty";
    views.push({ rec, ask, kind });
  }
  const pick = [];
  for (const kind of ["let", "half-empty", "empty", "worn"]) {
    const xs = views.filter((x) => x.kind === kind);
    const byCls = BUILT.map((k) => xs.filter((x) => x.rec.class === k));
    for (let i = 0; pick.filter((x) => x.kind === kind).length < N / 4 && i < 50; i++) for (const ys of byCls) if (ys[i]) pick.push(ys[i]);
  }
  town.rooms = 0;
  for (const d of pick) {
    const rd = E.bidRound(gs, P, d.rec, { bbl: d.rec.bbl, ask: d.ask, raw: true });
    if (!rd.bids.length) continue;
    town.rooms++;
    const bbl = d.rec.bbl;
    // the bid list as a sale holds it (actions.ts roomForYourSale): its walk-away is max(bid, walkOf)
    const asSale = (bd) => ({ name: bd.r.name, firmId: bd.r.id, price: bd.bid, credibility: 0.5, max: Math.max(bd.bid, E.walkOf(bd)) });
    const bids = rd.bids.map(asSale);
    // the list the player is shown: firms that could close at their bid, the best six
    const shown = rd.bids.filter((bd) => E.rivalCanClose(gs, P, bd.r, d.rec, bd.bid)).slice(0, 6).map(asSale);
    // the real counterBid, on a state that holds only this sale (it reads nothing else)
    const answer = (list, i, up) => {
      const px = Math.round(list[i].price * (1 + up));
      const slim = { month: gs.month, news: [], holdings: { [bbl]: { bbl, sale: { ask: d.ask, bids: list.map((b) => ({ ...b })) } } } };
      const r = E.counterBid(slim, P, bbl, i, px);
      const me = r.s.holdings[bbl].sale.bids.find((b) => b.firmId === list[i].firmId && b.name === list[i].name);
      return r.err ? "error" : me.dropped ? "walk" : me.price === px ? "accept" : "final";
    };
    bids.forEach((b, i) => {
      const lim = b.max;
      // where the bid sits: the lowest bidder in a room keeps the first-price
      // shade on the whole room (propmarket.ts shadedBid, SHADE / n), which
      // bidRound's re-shade by position never lowers
      const src = lim === b.price ? "bid = its walk-away" : bids.length === 1 ? `lone bid (1 / (1 - SHADE) = ${LONE})` : i === 0 ? "top bid" : i === bids.length - 1 ? "lowest bid (SHADE / n on the whole room)" : "middle bid";
      ALL.sellerThr.any.push({ ratio: lim / b.price, inputs: `${b.price}|${lim}`, src });
      if (i === 0) ALL.sellerThr.top.push({ ratio: lim / b.price, inputs: `${b.price}|${lim}`, src });
      for (const up of UPS) {
        const a = answer(bids, i, up);
        // BUYERS_HANDOFF's own reading of the rule, unrounded, as a check on the call
        const px = b.price * (1 + up);
        const rule = px <= lim ? "accept" : px <= lim * 1.05 ? "final" : "walk";
        ALL.seller.n++;
        if (rule === a) ALL.seller.agree++;
        note(ALL.seller.any, up, a);
        if (i === 0) note(ALL.seller.top, up, a);
      }
    });
    shown.forEach((b, i) => { for (const up of UPS) { const a = answer(shown, i, up); note(ALL.seller.anyList, up, a); if (i === 0) note(ALL.seller.topList, up, a); } });
    // THE QUIET LISTING'S ONE OFFER (actions.ts quietOffer): the top bid under
    // the ask, else the ask lifted to the cover; its walk-away is the top
    // bidder's. Answered by the real counterSale.
    if (shown.length) {
      const top = shown[0], cover = shown.find((b) => b !== top && b.firmId !== top.firmId);
      const price = Math.round((top.price < d.ask ? top.price : Math.min(top.price, Math.max(d.ask, cover?.price ?? 0))) / 1000) * 1000;
      const walk = top.max;
      ALL.sellerThr.quiet.push({ ratio: Math.max(price, walk) / price, inputs: `${price}|${walk}`, src: walk <= price ? "offer = its walk-away" : "room over the offer" });
      for (const up of UPS) {
        const px = Math.round(price * (1 + up));
        const slim = { month: gs.month, news: [], holdings: { [bbl]: { bbl, sale: { ask: d.ask, offer: { price, max: walk, expiresM: gs.month + 2, from: top.name, firmId: top.firmId } } } } };
        const r = E.counterSale(slim, P, bbl, px);
        const o = r.s.holdings[bbl]?.sale?.offer;
        note(ALL.seller.quiet, up, r.err ? "error" : !o ? "walk" : o.price === px ? "accept" : "final");
      }
    }
  }
  town.sellerSecs = (Date.now() - t1) / 1000;

  // ------------------------------------------------------------ 2/3. buyer
  // A fresh player with money enough for any deposit (strikeDeal's only
  // test), on a clone of the month: every listing's threshold, then the real
  // negotiate on BUY_N named-holder listings and BUY_N / 2 others.
  const t2 = Date.now();
  const gb = structuredClone(g);
  gb.cash = 1e12;
  const rows = [];
  for (const li of gb.listings) {
    const rec = E.resolveRec(P, gb, li.bbl);
    if (!rec) continue;
    // acquire.ts reservationOf, from its own parts: the seller's floor
    // (listingReserve), lifted to the best bid a firm would make this month
    // plus $1K, then the player's own record (none here)
    const top = !isLot(rec) ? E.bidRound(gb, P, rec, li).bids[0]?.bid ?? 0
      : !li.halfBuilt ? E.landBidRound(gb, P, rec, li).bids[0]?.bid ?? 0 : 0;
    const floor = E.listingReserve(li);
    const soured = gb.approaches[li.bbl]?.soured ?? 0;
    const reservation = Math.round(Math.max(floor, top + 1000) * E.repFloorMult(gb) + li.ask * soured);
    const seller = E.sellerOf(gb, P, li.bbl);
    const ls = !!li.distress && (seller.kind === "lender" || lenderSale(li));
    // ...and the insult line under which it ends the talks (negotiate's insultAt)
    const share = E.insultShareOfAsk(!!li.distress, ls), resShare = ls ? 0.82 : li.distress ? 0.84 : 0.80;
    const insultAt = Math.min(li.ask * E.NEVER_INSULTING_SHARE, Math.max(li.ask * share, reservation * resShare));
    const walkSrc = insultAt === li.ask * E.NEVER_INSULTING_SHARE ? `never-insulting cap ${E.NEVER_INSULTING_SHARE} x ask`
      : insultAt === li.ask * share ? `${share} x ask` : `${resShare} x reservation (${top + 1000 > floor ? "best bid" : reserveSource(li)})`;
    const party = partyOf(gb, li);
    const src = top + 1000 > floor ? "best bid + $1K (outside option)"
      : li.reserve !== undefined && li.reserve === li.ask ? "stamped, equal to the ask" : reserveSource(li);
    rows.push({ li, rec, party, kind: seller.kind, reservation, insultAt, ask: li.ask, src, lot: isLot(rec) });
    ALL.buyerThr.push({ ratio: reservation / li.ask, walk: insultAt / li.ask, walkSrc, inputs: `${li.ask}|${reservation}`, src, party: party.replace(/ \(.*\)/, ""), lot: isLot(rec) });
  }
  // which rows get the real talks: holders first, spread over the tape
  const spread = (xs, k) => xs.length <= k ? xs : Array.from({ length: k }, (_, i) => xs[Math.floor(i * xs.length / k)]);
  const holders = rows.filter((r) => r.party.startsWith("holder"));
  const others = rows.filter((r) => !r.party.startsWith("holder"));
  const talked = [...spread(holders, BUY_N), ...spread(others, Math.ceil(BUY_N / 2))];
  for (const r of talked) {
    const grp = r.party.startsWith("holder") ? "holder" : "other";
    for (const down of DOWNS) {
      // a buyer who opens at the level, meets the seller halfway each round,
      // and takes a final when one is named
      let s = gb, my = Math.round(r.ask * (1 - down)), offers = 0, end = null, price = 0, first = null;
      while (!end && offers < 10) {
        const res = E.negotiate(s, P, r.li.bbl, my);
        offers++;
        const t = res.s.talks?.[r.li.bbl];
        const ans = res.err ? "error" : t?.agreed ? "accept" : !t ? "walk" : t.final ? "final" : "counter";
        if (offers === 1) {
          first = ans;
          // the threshold's own prediction of the first answer
          const want = my >= r.reservation ? "accept" : my < r.insultAt && my < r.ask ? "walk" : my / r.reservation < 0.80 && my < r.ask ? "final" : "counter";
          ALL.buyer.n++;
          note((ALL.buyer.pred[grp] ??= tally()), down, want);
          if (want === ans) ALL.buyer.agree++;
          else console.error(`  buyer: ${r.li.bbl} at -${down * 100}%: threshold says ${want}, negotiate says ${ans} (${res.err ?? res.msg})`);
        }
        if (ans === "error") end = `error: ${res.err}`;
        else if (ans === "accept") { end = "deal at your offer"; price = t.agreedPrice; }
        else if (ans === "walk") end = /never moved/.test(res.msg ?? "") ? "walk: stall coin" : /too low/.test(res.msg ?? "") ? "walk: insult line" : `walk: ${res.msg}`;
        else if (ans === "final") {
          const a = E.acceptCounter(res.s, P, r.li.bbl);
          end = a.err ? `error: ${a.err}` : "took their final";
          price = a.err ? 0 : t.theirPrice;
        } else { my = Math.round((my + t.theirPrice) / 2); s = res.s; }
      }
      note((ALL.buyer.first[grp] ??= tally()), down, first);
      ((ALL.buyer.chain[grp] ??= {})[down] ??= []).push({ end: end ?? "no end in 10 offers", offers, price: price / r.ask, overRes: price / r.reservation });
    }
  }
  town.buyerRows = rows.length; town.talked = talked.length; town.buyerSecs = (Date.now() - t2) / 1000;
  console.error(`  seller ${town.rooms} rooms (${town.sellerSecs.toFixed(0)}s) · buyer ${rows.length} listings, ${talked.length} talked (${town.buyerSecs.toFixed(0)}s)`);
}

// ===================================================================== report
const out = [];
const say = (s = "") => { out.push(s); console.log(s); };
const cell = (C = {}) => { const t = Object.values(C).reduce((a, b) => a + b, 0) || 1; return `${pct((C.accept ?? 0) / t)} / ${pct((C.final ?? 0) / t)} / ${pct((C.walk ?? 0) / t)}${C.error ? ` (err ${C.error})` : ""}`; };
const nOf = (T) => Object.values(T[UPS[0]] ?? {}).reduce((a, b) => a + b, 0);
const cdfLine = (xs) => [0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95].map((p) => `p${p * 100} ${q(xs, p).toFixed(4)}`).join(" · ");
// MASS POINTS: two or more rooms on one ratio (4 significant figures) whose
// inputs differ. With hundreds of rooms some 4-figure bins fill by chance, so
// each one is set against chance: the rooms in the 10 bins either side give
// the local rate (plus one, Laplace), and a point stands out when a Poisson
// count at that rate reaches it less than once across all the bins of the
// range. [D: Poisson tail, Bonferroni over the range's bins] A point that
// stands out is a constant (named in its source) or a narrow peak of one
// formula (a bid's position in its room).
const poissonTail = (n, lam) => { let p = Math.exp(-lam), c = p; for (let k = 1; k < n; k++) { p *= lam / k; c += p; } return Math.max(0, 1 - c); };
const massPoints = (rows, key = "ratio") => {
  const by = new Map();
  for (const r of rows) { const k = r[key].toPrecision(4); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  const xs0 = rows.map((r) => r[key]);
  const lo = Math.min(...xs0), hi = Math.max(...xs0);
  const pts = [];
  for (const [k, xs] of by) {
    if (xs.length < 2 || new Set(xs.map((x) => x.inputs)).size < 2) continue;
    const src = {};
    for (const x of xs) inc(src, x.src);
    const v = Number(k), w = Math.pow(10, Math.floor(Math.log10(v)) - 3);
    const near = xs0.filter((x) => Math.abs(x - v) <= 10.5 * w && x.toPrecision(4) !== k).length;
    const lam = (near + 1) / 20, bins = Math.max(1, (hi - lo) / w);
    pts.push({ ratio: k, n: xs.length, src, lam, rule: poissonTail(xs.length, lam) * bins < 1 });
  }
  return pts.sort((a, b) => b.n - a.n);
};
const massReport = (rows, key = "ratio", show = 8) => {
  const pts = massPoints(rows, key);
  const rule = pts.filter((p) => p.rule), chance = pts.filter((p) => !p.rule);
  const inRule = rule.reduce((a, p) => a + p.n, 0);
  say(`mass points standing out from chance (more rooms on one 4-figure ratio than chance puts on any bin of the range): ${rule.length}, holding ${inRule} of ${rows.length} rooms (${pct(inRule / Math.max(1, rows.length))}); smaller shared ratios that chance explains: ${chance.length}`);
  for (const p of rule.slice(0, show)) say(`  - ${p.ratio}: ${p.n} rooms (${pct(p.n / rows.length)}; chance ${p.lam.toFixed(1)}) · ${Object.entries(p.src).map(([k, v]) => `${k} ${v}`).join(", ")}`);
};

say(`# Negotiation probe — ${new Date().toISOString().slice(0, 10)}`);
say(`towns: ${ALL.towns.map((t) => `${t.size}#${t.city} (month ${t.month}, ${t.listings} listings, ${t.rooms} rooms)`).join(" · ")}`);
say(`settings: CITIES=${CITIES} SIZES=${SIZES.join(",")} MONTHS=${MONTHS} N=${N} BUY_N=${BUY_N} SEED=${SEED}`);

say(`\n## 1. The player selling: today's counterBid`);
say(`Rooms: every sampled building's raw round at its appraisal (as BUYERS_HANDOFF.md's table). Each answer is the real counterBid's. Share of answers, accept / "final" / walk.`);
say(`| counter over the bid | top bid (${nOf(ALL.seller.top)} rooms) | any bid (${nOf(ALL.seller.any)} bids) | top of the list shown (${nOf(ALL.seller.topList)}) | any bid on the list shown (${nOf(ALL.seller.anyList)}) |`);
say(`|---|---|---|---|---|`);
for (const up of UPS) say(`| +${up * 100}% | ${cell(ALL.seller.top[up])} | ${cell(ALL.seller.any[up])} | ${cell(ALL.seller.topList[up])} | ${cell(ALL.seller.anyList[up])} |`);
say(`"the list shown" is the bid list a sale holds (actions.ts roomForYourSale): firms that could close at their bid (rivalCanClose), the best six.`);
say(`counterBid against BUYERS_HANDOFF's reading of the rule (accept to the walk-away, "final" to 5% over it, walk past that): ${ALL.seller.agree} of ${ALL.seller.n} answers agree.`);
say(`\nThe quiet listing's single offer (counterSale, a 6% band), ${nOf(ALL.seller.quiet)} offers. Counter over the offer: accept / "final" / walk.`);
say(`| counter over the offer | answer |`);
say(`|---|---|`);
for (const up of UPS) say(`| +${up * 100}% | ${cell(ALL.seller.quiet[up])} |`);

say(`\n## 2. The player buying: today's negotiate`);
for (const grp of ["holder", "other"]) {
  const F = ALL.buyer.first[grp];
  if (!F) continue;
  const n = Object.values(F[DOWNS[0]] ?? {}).reduce((a, b) => a + b, 0);
  say(`\n${grp === "holder" ? "Named holders' listings" : "Other listings (firms, receivers, lenders, no named seller)"}: ${n} listings. First answer, accept / counter / "final" / walk; then a buyer who meets the seller halfway each round and takes a final.`);
  say(`| offer under the ask | first answer: accept / counter / final / walk | the threshold predicts | how the talks end | offers made (median, max) | price over the ask (median) |`);
  say(`|---|---|---|---|---|---|`);
  const four = (C) => { const t = Object.values(C).reduce((a, b) => a + b, 0) || 1; return `${pct((C.accept ?? 0) / t)} / ${pct((C.counter ?? 0) / t)} / ${pct((C.final ?? 0) / t)} / ${pct((C.walk ?? 0) / t)}${C.error ? ` (err ${C.error})` : ""}`; };
  for (const down of DOWNS) {
    const ch = ALL.buyer.chain[grp][down] ?? [];
    const ends = {};
    for (const x of ch) inc(ends, x.end);
    const deals = ch.filter((x) => x.price > 0);
    say(`| -${down * 100}% | ${four(F[down] ?? {})} | ${four(ALL.buyer.pred[grp][down] ?? {})} | ${Object.entries(ends).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pct(v / ch.length)}`).join(" · ")} | ${q(ch.map((x) => x.offers), 0.5)}, ${Math.max(0, ...ch.map((x) => x.offers))} | ${deals.length ? pct(q(deals.map((x) => x.price), 0.5), 1) : "—"} |`);
  }
}
say(`\nnegotiate's first answer against the threshold below (accept at or over the reservation; walk under the insult line; "final" under 80% of the reservation; else a counter): ${ALL.buyer.agree} of ${ALL.buyer.n} agree.`);

say(`\n## 3. Acceptance thresholds, room by room`);
const thrBlock = (lab, rows, levels, sign) => {
  say(`\n**${lab}** (${rows.length} rooms): ${cdfLine(rows.map((r) => r.ratio))}`);
  say(`accept share each level predicts (${sign > 0 ? "share with limit/bid at or over 1 + level" : "share with reservation/ask at or under 1 - level"}): ${levels.map((x) => `${sign > 0 ? "+" : "-"}${x * 100}% ${pct(rows.filter((r) => (sign > 0 ? r.ratio >= 1 + x : r.ratio <= 1 - x)).length / Math.max(1, rows.length))}`).join(" · ")}`);
  massReport(rows);
};
thrBlock("Seller side, top bid: the bidder's walk-away over its bid (counterBid accepts up to it, says \"final\" to 1.05x it)", ALL.sellerThr.top, UPS, 1);
thrBlock("Seller side, any bid", ALL.sellerThr.any, UPS, 1);
thrBlock("Quiet offer: the walk-away over the offer (counterSale accepts up to it, \"final\" to 1.06x it)", ALL.sellerThr.quiet, UPS, 1);
say(`In every seller-side room the walk line sits at exactly 1.05x the accept line (1.06x on a quiet offer): the 5% (6%) band is itself one mass point.`);
const hb = ALL.buyerThr.filter((r) => r.party === "holder"), ob = ALL.buyerThr.filter((r) => r.party !== "holder");
thrBlock("Buyer side, named holders: the seller's reservation over its ask (negotiate accepts at or over it)", hb, DOWNS, -1);
thrBlock("Buyer side, every other listing", ob, DOWNS, -1);
say(`\nWhat sets each buyer-side threshold (the larger of the seller's floor and the best firm bid + $1K):`);
const bySrc = {};
for (const r of ALL.buyerThr) (bySrc[`${r.party} · ${r.src}`] ??= []).push(r.ratio);
say(`| seller · what set it | rooms | reservation/ask median (p10-p90) |`);
say(`|---|---|---|`);
for (const [k, xs] of Object.entries(bySrc).sort((a, b) => b[1].length - a[1].length)) say(`| ${k} | ${xs.length} | ${q(xs, 0.5).toFixed(4)} (${q(xs, 0.1).toFixed(4)}-${q(xs, 0.9).toFixed(4)}) |`);
say(`\nThe insult line (negotiate ends the talks under it), over the ask, all listings: ${cdfLine(ALL.buyerThr.map((r) => r.walk))}`);
massReport(ALL.buyerThr.map((r) => ({ ...r, ratio: r.walk, src: r.walkSrc })));
say(`A credible "best and final" is taken at 0.965x the reservation in every room (acquire.ts negotiate): one more mass point, by construction.`);

say(`\n## 4. Live listings: why they are for sale, and what prices the seller's floor`);
for (const [lab, T] of [["listing-months (every month of every run)", ALL.listings.months], ["at the reading month", ALL.listings.snap]]) {
  const tot = Object.values(T).reduce((a, r) => a + r.n, 0) || 1;
  const srcs = ["stamped", "stamped 0 (takes any bid)", "0.92 x ask", "0.88 x ask (lender)"];
  say(`\n**${lab}**: ${tot}`);
  say(`| reason | listings | share | ${srcs.join(" | ")} | sellers |`);
  say(`|---|---|---|${srcs.map(() => "---").join("|")}|---|`);
  const sum = {};
  for (const [k, r] of Object.entries(T).sort((a, b) => b[1].n - a[1].n)) {
    for (const s of srcs) inc(sum, s, r.src[s] ?? 0);
    say(`| ${k} | ${r.n} | ${pct(r.n / tot)} | ${srcs.map((s) => r.src[s] ? pct(r.src[s] / r.n) : "").join(" | ")} | ${Object.entries(r.party).sort((a, b) => b[1] - a[1]).map(([p, v]) => `${p} ${v}`).join(", ")} |`);
  }
  say(`| all | ${tot} | 100% | ${srcs.map((s) => pct((sum[s] ?? 0) / tot)).join(" | ")} | |`);
  say(`priced by listingReserve's fallback (no stamped reserve): ${pct(((sum["0.92 x ask"] ?? 0) + (sum["0.88 x ask (lender)"] ?? 0)) / tot, 1)}`);
}
say(`\nThe holder floor F (COMPETITORS_STEP5_NEGOTIATION.md §3.1) does not exist yet; PR2 adds F/(0.92 x ask) by holder kind and reason beside this table.`);
const cpu = process.cpuUsage();
say(`\nrun time: ${ALL.towns.map((t) => `${t.size}#${t.city} ${(t.runSecs + t.sellerSecs + t.buyerSecs).toFixed(0)}s`).join(" · ")} (wall); ${((cpu.user + cpu.system) / 1e6).toFixed(0)}s of CPU in all`);

if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ towns: ALL.towns, seller: ALL.seller, sellerThr: ALL.sellerThr, buyer: ALL.buyer, buyerThr: ALL.buyerThr, listings: ALL.listings }, null, 1));
if (process.env.MD) writeFileSync(process.env.MD, out.join("\n") + "\n");
