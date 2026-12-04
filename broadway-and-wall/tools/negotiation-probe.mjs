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
//   4. LISTINGS    live listings each month by reason, seller (a holder by its
//                  kind: an institution's exit is a fund's hold ending, a
//                  partnership's a split) and reserve source: a stamped
//                  li.reserve, or listingReserve's 0.92 x ask fallback (0.88 x
//                  ask for a lender's sale).
//   Then one pass / fail line for each of the design's checks (a) to (d).
//
//   pnpm engine && node tools/negotiation-probe.mjs
//   CITIES=1 SIZES=town,city,metro MONTHS=24 N=80 BUY_N=12 SEED=7919 (defaults)
//   CITIES=3 is BUYERS_HANDOFF.md's step-0 setting (about three times as long)
//   MD=path.md writes the report; OUT=path.json the raw rows and every mass point
//   ENGINE=path/to/test/.engine.mjs measures another build (its own test/city.mjs makes the towns)
//   CHECK=1 exits 1 when a check fails (today (c) and (d) fail by design)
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

// where a bid sits in its room, which sets its walk-away over the bid: the
// lowest bidder keeps the first-price shade on the whole room (propmarket.ts
// shadedBid, SHADE / n), which bidRound's re-shade by position never lowers
const whereBid = (list, i) => list[i].max === list[i].price ? "bid = its walk-away"
  : list.length === 1 ? `lone bid (1 / (1 - SHADE) = ${LONE})`
  : i === 0 ? "top bid" : i === list.length - 1 ? "lowest bid (SHADE / n on the whole room)" : "middle bid";

const ALL = {
  towns: [],
  seller: { top: tally(), any: tally(), topList: tally(), anyList: tally(), quiet: tally(), agree: 0, n: 0, quietAgree: 0, quietN: 0 },
  walks: {},   // every walk the probe saw, by what caused it (check (d))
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
      inc(row.party, partyOf(s, li));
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
      const lim = b.max, src = whereBid(bids, i);
      ALL.sellerThr.any.push({ ratio: lim / b.price, inputs: `${b.price}|${lim}`, src });
      if (i === 0) ALL.sellerThr.top.push({ ratio: lim / b.price, inputs: `${b.price}|${lim}`, src });
      for (const up of UPS) {
        const a = answer(bids, i, up);
        // BUYERS_HANDOFF's own reading of the rule, unrounded, as a check on the call
        const px = b.price * (1 + up);
        const rule = px <= lim ? "accept" : px <= lim * 1.05 ? "final" : "walk";
        ALL.seller.n++;
        if (rule === a) ALL.seller.agree++;
        if (a === "walk") inc(ALL.walks, rule === "walk" ? "counterBid: counter past 1.05 x the walk-away (the 5% band)" : "counterBid: a walk the rule does not explain");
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
      const underBid = top.price >= d.ask && Math.max(d.ask, cover?.price ?? 0) < top.price;
      const price = Math.round((underBid ? Math.max(d.ask, cover?.price ?? 0) : top.price) / 1000) * 1000;
      const walk = top.max, res = Math.max(price, walk);
      // the top bidder's place in the full room sets its walk-away, as above
      const where = whereBid(bids, bids.findIndex((b) => b.firmId === top.firmId && b.name === top.name));
      const src = walk <= price ? "offer = its walk-away" : underBid ? `offer under its bid (the ask or the cover) · ${where}` : where;
      ALL.sellerThr.quiet.push({ ratio: res / price, inputs: `${price}|${walk}`, src });
      for (const up of UPS) {
        const px = Math.round(price * (1 + up));
        const slim = { month: gs.month, news: [], holdings: { [bbl]: { bbl, sale: { ask: d.ask, offer: { price, max: walk, expiresM: gs.month + 2, from: top.name, firmId: top.firmId } } } } };
        const r = E.counterSale(slim, P, bbl, px);
        const o = r.s.holdings[bbl]?.sale?.offer;
        const a = r.err ? "error" : !o ? "walk" : o.price === px ? "accept" : "final";
        // counterSale's own step: accept to the walk-away, "final" to 6% over it
        const rule = px <= res ? "accept" : px <= res * 1.06 ? "final" : "walk";
        ALL.seller.quietN++;
        if (rule === a) ALL.seller.quietAgree++;
        if (a === "walk") inc(ALL.walks, rule === "walk" ? "counterSale: counter past 1.06 x the walk-away (the 6% band)" : "counterSale: a walk the rule does not explain");
        note(ALL.seller.quiet, up, a);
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
    // ...and the old insult line under which it ended the talks (the per-kind
    // share of the ask went in step 10.24b; the protocol has no insult line)
    const share = 0, resShare = ls ? 0.82 : li.distress ? 0.84 : 0.80;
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
        else if (ans === "walk") {
          end = /never moved/.test(res.msg ?? "") ? "walk: stall coin" : /too low/.test(res.msg ?? "") ? "walk: insult line" : `walk: ${res.msg}`;
          inc(ALL.walks, `negotiate: ${end.slice(6)}`);
        }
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
// MASS POINTS, the design's check (c) as written: two or more rooms on one
// ratio (4 significant figures) whose inputs differ. Every such point is
// listed, and the check passes only when there are none.
// A READING AID beside it, not a pass rule: with hundreds of rooms some
// 4-figure bins fill by chance, so each point also gets the count chance
// would put there, and is marked when chance cannot explain it. The local
// rate is read one figure coarser, from the ten 4-figure bins each side
// [D: the 3-figure bin either side], as (rooms + 1) / bins [S: posterior mean
// of a Poisson rate under a flat prior]; a point stands out when its Poisson
// tail, times the bins in the range, is under 5% [S: Fisher's 5% level, with
// Bonferroni's correction over the range's bins]. A point that stands out is
// a constant (named in its source) or a narrow peak of one formula (a bid's
// position in its room).
const ALPHA = 0.05;   // [S: Fisher 1925, the conventional 5% level]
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
    pts.push({ ratio: k, n: xs.length, src, lam, stands: poissonTail(xs.length, lam) * bins < ALPHA });
  }
  return pts.sort((a, b) => b.n - a.n || Number(a.ratio) - Number(b.ratio));
};
const MASS = {};   // every set's mass points, for check (c) and OUT
const massReport = (name, rows, key = "ratio", show = 8) => {
  const pts = massPoints(rows, key);
  MASS[name] = { rooms: rows.length, points: pts };
  const held = pts.reduce((a, p) => a + p.n, 0), stands = pts.filter((p) => p.stands);
  say(`mass points (check (c): two or more rooms on one 4-figure ratio, inputs differ): ${pts.length}, holding ${held} of ${rows.length} rooms (${pct(held / Math.max(1, rows.length))}). Of these, ${stands.length} stand out from chance (family-wise ${ALPHA * 100}%), holding ${stands.reduce((a, p) => a + p.n, 0)} rooms:`);
  // the ones that stand out, then the largest of the rest, then the rest in short
  const listed = [...stands, ...pts.filter((p) => !p.stands).slice(0, Math.max(0, show - stands.length))];
  for (const p of listed) say(`  - ${p.ratio}: ${p.n} rooms (${pct(p.n / rows.length)}; chance ${p.lam.toFixed(1)}${p.stands ? ", stands out" : ""}) · ${Object.entries(p.src).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  const rest = pts.filter((p) => !listed.includes(p));
  if (rest.length) say(`  - the rest (ratio x rooms, all within chance): ${rest.map((p) => `${p.ratio} x${p.n}`).join(", ")}`);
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
say(`counterSale against its own step (accept to the walk-away, "final" to 6% over it, walk past that): ${ALL.seller.quietAgree} of ${ALL.seller.quietN} answers agree.`);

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
const thrBlock = (name, lab, rows, levels, sign) => {
  if (!rows.length) { say(`\n**${lab}**: no rooms in this run.`); return; }
  say(`\n**${lab}** (${rows.length} rooms): ${cdfLine(rows.map((r) => r.ratio))}`);
  say(`accept share each level predicts (${sign > 0 ? "share with limit/bid at or over 1 + level" : "share with reservation/ask at or under 1 - level"}): ${levels.map((x) => `${sign > 0 ? "+" : "-"}${x * 100}% ${pct(rows.filter((r) => (sign > 0 ? r.ratio >= 1 + x : r.ratio <= 1 - x)).length / Math.max(1, rows.length))}`).join(" · ")}`);
  massReport(name, rows);
};
thrBlock("seller, top bid", "Seller side, top bid: the bidder's walk-away over its bid (counterBid accepts up to it, says \"final\" to 1.05x it)", ALL.sellerThr.top, UPS, 1);
thrBlock("seller, any bid", "Seller side, any bid", ALL.sellerThr.any, UPS, 1);
thrBlock("quiet offer", "Quiet offer: the walk-away over the offer (counterSale accepts up to it, \"final\" to 1.06x it)", ALL.sellerThr.quiet, UPS, 1);
say(`In every seller-side room the walk line sits at exactly 1.05x the accept line (1.06x on a quiet offer): the 5% (6%) band is itself one mass point.`);
const hb = ALL.buyerThr.filter((r) => r.party === "holder"), ob = ALL.buyerThr.filter((r) => r.party !== "holder");
thrBlock("buyer, named holders", "Buyer side, named holders: the seller's reservation over its ask (negotiate accepts at or over it)", hb, DOWNS, -1);
thrBlock("buyer, other listings", "Buyer side, every other listing", ob, DOWNS, -1);
say(`\nWhat sets each buyer-side threshold (the larger of the seller's floor and the best firm bid + $1K):`);
const bySrc = {};
for (const r of ALL.buyerThr) (bySrc[`${r.party} · ${r.src}`] ??= []).push(r.ratio);
say(`| seller · what set it | rooms | reservation/ask median (p10-p90) |`);
say(`|---|---|---|`);
for (const [k, xs] of Object.entries(bySrc).sort((a, b) => b[1].length - a[1].length)) say(`| ${k} | ${xs.length} | ${q(xs, 0.5).toFixed(4)} (${q(xs, 0.1).toFixed(4)}-${q(xs, 0.9).toFixed(4)}) |`);
if (ALL.buyerThr.length) {
  say(`\nThe insult line (negotiate ends the talks under it), over the ask, all listings: ${cdfLine(ALL.buyerThr.map((r) => r.walk))}`);
  massReport("buyer, insult line", ALL.buyerThr.map((r) => ({ ...r, ratio: r.walk, src: r.walkSrc })));
}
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
say(`\nA holder is shown by its kind. When it leaves the market (reason estate or voluntary) the kind says why (owners.ts exitStory): an estate is settled, an institution's hold period ends (a fund's end), a partnership splits, a local family gets out, a developer recycles. Reason "(none)" is the owners' annual review, not an exit.`);
say(`The holder floor F (COMPETITORS_STEP5_NEGOTIATION.md §3.1) does not exist yet; PR2 adds F/(0.92 x ask) by holder kind and reason beside this table.`);

// ============================================================ checks (§8.1)
say(`\n## Design checks (COMPETITORS_STEP5_NEGOTIATION.md §8.1)`);
const verdict = {};
const check = (id, ok, text) => { verdict[id] = ok; say(`- (${id}) ${ok ? "PASS" : "FAIL"}: ${text}`); };
// (a) the accept share never rises as the counter rises (selling) or the offer falls (buying)
const acceptAt = (T, x) => { const C = T[x] ?? {}, t = Object.values(C).reduce((a, b) => a + b, 0); return t ? (C.accept ?? 0) / t : 0; };
const tables = [["selling, top bid", ALL.seller.top, UPS, "+"], ["selling, any bid", ALL.seller.any, UPS, "+"], ["quiet offer", ALL.seller.quiet, UPS, "+"],
  ["buying from holders", ALL.buyer.first.holder, DOWNS, "-"], ["buying, other listings", ALL.buyer.first.other, DOWNS, "-"]].filter(([, T]) => T && Object.keys(T).length);
const rises = tables.flatMap(([lab, T, lv, sg]) => lv.slice(1).filter((x, i) => acceptAt(T, x) > acceptAt(T, lv[i])).map((x) => `${lab} at ${sg}${x * 100}%`));
check("a", !rises.length, rises.length ? `the accept share rises: ${rises.join(", ")}` : `the accept share never rises with the level, in all ${tables.length} tables`);
// (b) accept share = 1 - CDF of the thresholds, held answer by answer
const bOk = ALL.seller.agree === ALL.seller.n && ALL.seller.quietAgree === ALL.seller.quietN && ALL.buyer.agree === ALL.buyer.n;
check("b", bOk, `answer by answer, the engine gives what the threshold gives (so the accept share is 1 - CDF at every level): counterBid ${ALL.seller.agree} of ${ALL.seller.n}, counterSale ${ALL.seller.quietAgree} of ${ALL.seller.quietN}, negotiate's first answer ${ALL.buyer.agree} of ${ALL.buyer.n}`);
// (c) no mass point, by the strict rule (every shared ratio, chance or not)
const massed = Object.entries(MASS).filter(([, m]) => m.points.length);
check("c", !massed.length, (massed.length ? `shared threshold ratios with differing inputs: ${massed.map(([k, m]) => `${k} ${m.points.length} (largest ${m.points[0].ratio}, ${m.points[0].n} of ${m.rooms} rooms)`).join("; ")}` : `no two rooms share a threshold ratio unless their inputs are identical`)
  + `. Not measured here, read from the code: the walk line's 5% band (6% on a quiet offer) and the 0.965 credible-final bar`);
// (d) a walk happens only through a named mechanism. Today there is no
// deadline, so every walk is before one.
const NAMED = ["sold elsewhere", "a pursuit needs the cash"];   // the design's named mechanisms
const walks = Object.entries(ALL.walks).sort((a, b) => b[1] - a[1]);
const unnamed = walks.filter(([k]) => !NAMED.some((m) => k.endsWith(m)));
const sum = (ws) => ws.reduce((a, w) => a + w[1], 0);
check("d", !unnamed.length, walks.length ? `${sum(walks)} walks; through a named mechanism (${NAMED.join(", ")}): ${sum(walks) - sum(unnamed)}; through anything else: ${unnamed.map(([k, v]) => `${k} ${v}`).join(", ") || "none"}` : "no walks in this run");
const cpu = process.cpuUsage();
say(`\nrun time: ${ALL.towns.map((t) => `${t.size}#${t.city} ${(t.runSecs + t.sellerSecs + t.buyerSecs).toFixed(0)}s`).join(" · ")} (wall); ${((cpu.user + cpu.system) / 1e6).toFixed(0)}s of CPU in all`);

if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ towns: ALL.towns, seller: ALL.seller, sellerThr: ALL.sellerThr, buyer: ALL.buyer, buyerThr: ALL.buyerThr, listings: ALL.listings, massPoints: MASS, walks: ALL.walks, checks: verdict }, null, 1));
if (process.env.MD) writeFileSync(process.env.MD, out.join("\n") + "\n");
if (process.env.CHECK && Object.values(verdict).includes(false)) process.exitCode = 1;
