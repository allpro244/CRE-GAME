// A TOUR CARRIES WHY THE FIRM CAME: the letter opens at the street's deal.
//
//   pnpm engine && node test/tour-bargain.mjs
//
// A firm tours the player's suite because its broker ranked it first
// (streetRolls.ts toPlayer). The tour now carries that option and the
// runner-up, and the letter opens where the street would have signed the same
// firm (tenantMarket.ts dealEff: the bargain between the two, never under the
// landlord's reservation nor over the firm's most), holding the most it pays
// here (firmWalkAway) as its reservation. It used to re-shop the street with a
// fresh taste for the suite (offerForPlayer): one average draw against the
// street's best of SHORTLIST, so five letters in twelve opened at 0.45-0.53
// of the post behind a 0.4 floor (seed 12007, a half-emptied roll).
// Asserts:
//   (i)   the letter's offer is the street's deal for the same option pair
//         (== bargain wherever the bargain is inside [res, post + joint])
//   (ii)  it never opens under the landlord's reservation nor over the post
//   (iii) the firm's reservation is the walk-away (runner-up at its
//         reservation, or no space at all), and resNE carries it
//   (iv)  a post that moved since the tour moves the terms, not the firm's
//         worth: the walk-away holds, the offer is the street's deal at the
//         moved post, and a firm worse off there at the book's reservation walks
//   (v)   the desk and the street run on these rules, in a played town: a toured
//         letter is tourOpen's, a renewal letter the street's renewal deal, a
//         street tour carries its option, and no floor holds an offer up
import { fixtureEngine } from "./fixture-engine.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
process.env.BW_SIZE ??= "hamlet";   // the smallest town: the rule is the same in every size
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
const played = (seed) => E.advanceMonth(E.firstListings(E.newGame(seed, parcels, 5e8), parcels, bbls), parcels, bbls, adjacency);
const town = played(12007);

let bad = 0;
const fail = (msg) => { bad++; console.log(`  FAIL  ${msg}`); };
const ok = (msg) => console.log(`  OK    ${msg}`);
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

console.log("\nTOUR BARGAIN — the letter opens at the street's deal\n");

// the street's own signing rule, verbatim from streetRolls.ts signAt before
// it was factored into dealEff (uncontested suite)
const streetEff = (pick, second) => Math.max(pick.res, Math.min(E.bargain(pick, second), pick.post + pick.joint));

let n = 0, nIn = 0, offDeal = 0, offBargain = 0, under = 0, over = 0, offRes = 0, offStamp = 0;
for (const post of [18, 30, 45]) for (const resS of [0.8, 0.9, 1]) for (const joint of [-3, 0, 1.5, 4, 10]) {
  const opt = { post, res: post * resS, joint, u: 0.37 };
  if (joint + opt.post - opt.res < 0) continue;   // the street's participation test: it would not have toured
  for (const alt of [undefined,
    { post: post * 0.95, res: post * 0.85, joint: joint - 2 },
    { post: post * 1.1, res: post, joint: joint + 1 },
    { post: post * 0.8, res: post * 0.8, joint: joint - 8 }]) {
    if (alt && alt.joint + alt.post - alt.res < 0) continue;
    n++;
    const t = E.tourOpen(opt, alt, opt.post);
    const offer = t.bid * opt.post;
    // (i)
    if (!near(offer, Math.min(opt.post, streetEff(opt, alt)))) offDeal++;
    const b = E.bargain(opt, alt);
    if (b >= opt.res && b <= opt.post + opt.joint) { nIn++; if (!near(offer, b)) offBargain++; }
    // (ii)
    if (offer < opt.res - 1e-9) under++;
    if (offer > opt.post + 1e-9) over++;
    // (iii)
    const walk = alt ? opt.post + (opt.joint - alt.joint) - (alt.post - alt.res) : opt.post + opt.joint;
    if (!near(t.res, walk)) offRes++;
    if (t.tasteU !== opt.u) offRes++;
    // resNE: what the letter opens at, net effective, plus what the firm kept back
    const loi = { id: 1, bbl: "x", name: "Acme", sector: "tech", credit: 1, net: false, expiresM: 3, termM: 60, sf: 5000, kind: "new", use: "office" };
    const lt = E.letterTerms(opt.post / 0.8, offer, 0, 60, "office");
    Object.assign(loi, { rentPsf: lt.rentPsf, tiPsf: lt.tiPsf, freeM: lt.freeM, bumpPct: 0 });
    E.stampReservation(loi, offer, t.res);
    const open = E.netEffectivePsf(loi, loi.rentPsf, loi.tiPsf, loi.freeM, 0);
    if (!near(loi.resNE, +(open + Math.max(0, t.res - offer)).toFixed(4), 1e-6)) offStamp++;
  }
}
if (offDeal) fail(`(i) ${offDeal} of ${n} letters do not open at the street's deal`);
else if (offBargain) fail(`(i) ${offBargain} of ${nIn} letters with the bargain inside its bounds do not open at it`);
else ok(`(i) all ${n} letters open at the street's deal; ${nIn} at the bargain itself`);
if (under || over) fail(`(ii) ${under} under the landlord's reservation, ${over} over the post`);
else ok(`(ii) none under the landlord's reservation, none over the post`);
if (offRes || offStamp) fail(`(iii) reservation off the walk-away on ${offRes}, resNE off on ${offStamp}`);
else ok(`(iii) every firm holds its walk-away as its reservation, and resNE carries it`);

// (iv) the post moved between the tour and the letter. What the suite is
// worth to the firm (post + joint at the tour) is its own; the landlord's
// terms move (its reservation with its post). So the walk-away does not move,
// the offer is the street's deal on the option re-read at today's post, and a
// post moved past what the firm would pay at the book's reservation sends it
// away. (Stale against 2026-11-29 fix3/leasing: this asserted the offer and
// the walk-away both scale with the post, which let a landlord raise the most
// a firm would pay by raising its own post.)
{
  const opt = { post: 30, res: 27, joint: 2.5 }, alt = { post: 28, res: 25, joint: 1 };
  const walk = E.firmWalkAway(opt, alt), worth = opt.post + opt.joint;
  const errs = [];
  let walked = 0, dealt = 0;
  for (const P of [24, 27, 30, 31.5, 33, 36, 40]) {
    const t = E.tourOpen(opt, alt, P);
    if (!near(t.res, walk)) errs.push(`post ${P}: walk-away ${t.res} != ${walk}`);
    const now = { post: P, res: opt.res * P / opt.post, joint: worth - P };
    if (now.joint + now.post - now.res < 0) { walked++; if (t.bid !== 0) errs.push(`post ${P}: a firm worse off at the book's reservation offered ${t.bid}`); continue; }
    dealt++;
    const offer = t.bid * P;
    if (!near(offer, Math.min(P, E.dealEff(now, alt)))) errs.push(`post ${P}: offer ${offer} != the street's deal ${E.dealEff(now, alt)}`);
    if (offer < now.res - 1e-9 || offer > P + 1e-9) errs.push(`post ${P}: offer ${offer} outside [${now.res}, ${P}]`);
  }
  const same = E.tourOpen(opt, alt, 30);
  if (!near(same.bid * 30, E.dealEff(opt, alt))) errs.push("an unmoved post does not open at the tour's own deal");
  if (!walked || !dealt) errs.push(`the cases do not cover both outcomes (walked ${walked}, dealt ${dealt})`);
  if (errs.length) fail(`(iv) ${errs.join("; ")}`);
  else ok(`(iv) a moved post moves the terms, not the firm's worth: walk-away ${walk.toFixed(2)} at every post, ${dealt} posts at the street's deal, ${walked} past the firm's worth walk`);
}

// the case that started it: the firm the old re-shop sent in at half the post.
// Its broker ranked this suite first; the runner-up was a little worse.
{
  const opt = { post: 27.88, res: 25.1, joint: 1.2 }, alt = { post: 27, res: 24, joint: 0.4 };
  const t = E.tourOpen(opt, alt, opt.post);
  if (!(t.bid >= opt.res / opt.post)) fail(`a firm that chose the suite opened at ${t.bid.toFixed(2)} of the post, under the landlord's reservation`);
  else ok(`a firm that chose the suite opens at ${t.bid.toFixed(3)} of the post (reservation ${(opt.res / opt.post).toFixed(3)}; the old re-shop wrote 0.45-0.53)`);
}

// (v) the code paths, on an office building bought and emptied in a played town
const use = "office";
const emptied = (town) => {
  const lot = bbls.find((b) => {
    const r = E.resolveRec(parcels, town, b);
    return r?.class === use && !E.isCivicLand(town, b) && !town.holdings[b] && E.useRentableSf(r, use) > 15_000;
  });
  const asBought = E.resolveRec(parcels, town, lot);
  const buy = E.executePurchase(town, parcels, lot, Math.round(E.assetValue(asBought, town.econ, E.initialCondition(asBought))), "cash", false, 1);
  if (buy.err) throw new Error(`could not buy ${lot}: ${buy.err}`);
  const g0 = buy.s;
  g0.holdings[lot].tenants = [];
  g0.lois = [];
  // the street's office firms that the building could house
  const firms = Object.values(g0.econ.streetRolls).flatMap((r) => r.t)
    .filter((t) => t.use === use && t.fid && !t.defaulted && t.sf < E.useRentableSf(asBought, use));
  return { lot, g0, firms };
};
{
  const errs = [], here = emptied(town), { lot, g0 } = here;
  const sameTerms = (l, lt) => l.rentPsf === lt.rentPsf && l.freeM === lt.freeM && l.tiPsf === lt.tiPsf;

  // a toured letter is tourOpen's deal on the option the tour carries, at the
  // post it finds, and it holds the firm's walk-away
  let toured = 0;
  const looking = g0.econ.seekers.filter((k) => k.use === use && k.from !== lot).slice(0, 4);
  const cases = [
    { move: 1, alt: { joint: 1, res: 0.88, post: 0.95 } },
    { move: 1, alt: null },
    { move: 0.97, alt: { joint: 1.5, res: 0.9, post: 1 } },
    { move: 1.03, alt: { joint: 0.5, res: 0.9, post: 1 } },
  ];
  for (const k of looking) for (const { move, alt } of cases) {
    const g = structuredClone(g0);
    const was = E.letterPost(g, E.resolveRec(parcels, g, lot), g.holdings[lot], use), post = was.face * (1 - was.pkg) * move;
    const opt = { joint: 3, post, res: post * 0.9, u: 0.37 };
    const second = alt ? { joint: alt.joint, post: post * alt.post, res: post * alt.res } : undefined;
    g.econ.playerTours = [{ fid: k.fid, bbl: lot, use, want: k.want, m: g.month, opt, ...(second ? { alt: second } : {}) }];
    const hold = E.holdBack(g, k.fid, use);
    E.tickLeasing(g, parcels);
    const l = g.lois.find((x) => x.fid === k.fid);
    if (!l) continue;
    toured++;
    const { face, pkg } = E.letterPost(g, E.resolveRec(parcels, g, lot), g.holdings[lot], use), postEff = face * (1 - pkg);
    const t = E.tourOpen(opt, second, postEff, hold.share), offer = postEff * t.bid;
    const want = { ...l };
    E.stampReservation(want, offer, t.res);
    if (!sameTerms(l, E.letterTerms(face, offer, l.tiPsf, l.termM, use)) || l.resNE !== want.resNE || l.tasteU !== t.tasteU)
      errs.push(`a toured letter ($${l.rentPsf}, ${l.freeM} free, holds ${l.resNE}) is not tourOpen's deal ($${offer.toFixed(2)} effective, holds ${want.resNE})`);
  }
  if (!toured) errs.push("no toured letter was written");

  // a sitting tenant's renewal letter opens at the street's renewal deal
  // (the bargain of its answer, `bid`), not a split of the post and its most
  let renewals = 0;
  for (const f of here.firms.slice(0, 12)) {
    const g = structuredClone(g0);
    g.holdings[lot].tenants = [{ ...f, startM: g.month - 54, endM: g.month + 6, freeUntilM: undefined, tasteU: f.tasteU ?? 0.4 }];
    const asked = structuredClone(g);
    E.tickLeasing(g, parcels);
    const l = g.lois.find((x) => x.kind === "renewal"), h = g.holdings[lot], t = asked.holdings[lot].tenants[0];
    if (!l) continue;
    renewals++;
    // the building as the desk read it that month: worn by the month, the tenant still to be asked, on its own books of the
    // month (they are closed before it is: tick_tenant_fin, leasingmonth.rs, since #1914)
    asked.holdings[lot] = { ...h, tenants: [{ ...h.tenants[0], tasteU: t.tasteU }] };
    const rec = E.resolveRec(parcels, g, lot), { face, pkg } = E.letterPost(g, rec, h, use), postEff = face * (1 - pkg);
    const stay = E.renewal(asked, rec, asked.holdings[lot], 0);
    const share = E.renewalRefreshShare((g.month - (t.fitM ?? t.startM)) / 12);
    if (!sameTerms(l, E.letterTerms(face, postEff * stay.bid, E.renewalFit(g, rec, h, use, l.termM, share), l.termM, use, share)))
      errs.push(`${f.name}'s renewal letter ($${l.rentPsf}, ${l.freeM} free) does not open at the street's renewal deal ($${(postEff * stay.bid).toFixed(2)} effective)`);
  }
  if (!renewals) errs.push("no renewal letter was written");

  // no floor under an offer: a firm with somewhere else to go offers under 0.4 of a post ten times the street's
  // (in a town with hardly a suite open few firms have anywhere else, and one without names no number: look over the towns)
  const bids = [], offers = () => bids.filter((b) => b > 0).length;
  for (const seed of [12007, 777, 31337, 550991, 7919]) {
    if (offers() >= 5) break;
    const t = seed === 12007 ? here : emptied(played(seed));
    const rec = E.resolveRec(parcels, t.g0, t.lot), tenfold = E.letterPost(t.g0, rec, t.g0.holdings[t.lot], use).face * 10;
    E.reading(t.g0, () => { for (const f of t.firms) { const o = E.offerForPlayer(t.g0, rec, f, use, tenfold, 60); if (o.res !== null) bids.push(o.bid); } });
  }
  if (offers() < 5) errs.push(`only ${offers()} firms in five towns made an offer at ten times the post`);
  if (bids.some((b) => b >= 0.4)) errs.push(`an offer is floored at ${Math.max(...bids).toFixed(2)} of a post ten times the street's`);

  // the street's own tours reach the desk with the option they were ranked on
  let live = structuredClone(g0), came = 0, bare = 0;
  for (let m = 0; m < 12 && !came; m++) {
    const seen = new Set(live.lois.map((l) => l.id));
    live = E.advanceMonth(live, parcels, bbls, adjacency);
    for (const l of live.lois) if (l.kind === "new" && !seen.has(l.id)) {
      came++;
      if (!Number.isFinite(l.tourRead?.post) || !Number.isFinite(l.tourRead?.joint)) bare++;
    }
  }
  if (!came) errs.push("no firm toured the building in a year");
  if (bare) errs.push(`${bare} of ${came} tours reached the desk without their option`);

  // the street's own signing keeps no trace of its two options: read that
  // streetmonth.rs sign_at settles an uncontested suite at deal_eff, against the second place the firm was shown (the one
  // it leaves weighed on the feet it goes to: #2173)
  const st = readFileSync(join(HERE, "..", "engine-rs", "src", "month", "streetmonth.rs"), "utf8");
  const from = st.indexOf("\nfn sign_at("), signAt = st.slice(from, st.indexOf("\n}\n", from));
  if (from < 0 || !/let other = second\.map\(/.test(signAt) || !/deal_eff\(&pick\.side\(\), other\.as_ref\(\)\)/.test(signAt)) errs.push("the street's signing (streetmonth.rs sign_at) does not settle at deal_eff");

  if (errs.length) fail(`(v) ${errs.slice(0, 6).join("; ")}`);
  else ok(`(v) ${toured} toured letters open with tourOpen and ${renewals} renewals at the street's renewal deal, ${came} street tours carry the option, no floor under ${offers()} offers, the street signs with dealEff`);
}

console.log(bad ? `\n${bad} FAILED\n` : "\nall passed\n");
process.exit(bad ? 1 : 0);
