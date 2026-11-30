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
//   (v)   the desk and the street call these rules; the 0.4 floor is gone
import { assertFreshBundle } from "./fresh.mjs";
if (!process.env.ENGINE) assertFreshBundle();
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(process.env.ENGINE ? join(HERE, "..", process.env.ENGINE) : join(HERE, ".engine.mjs"));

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
    const loi = { termM: 60, sf: 5000, kind: "new", use: "office" };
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

// (v) the code paths
{
  const lea = readFileSync(join(HERE, "..", "src", "engine", "leasing.ts"), "utf8");
  const st = readFileSync(join(HERE, "..", "src", "engine", "streetRolls.ts"), "utf8");
  const ofp = st.slice(st.indexOf("export function offerForPlayer"), st.indexOf("\n}\n", st.indexOf("export function offerForPlayer")));
  const errs = [];
  if (!/tour\?\.opt\s*\n?\s*\?\s*tourOpen\(/.test(lea)) errs.push("tickLeasing does not open a toured letter with tourOpen");
  if (!/dealEff\(pick, second\)/.test(st)) errs.push("the street's signing does not call dealEff");
  if (/Math\.max\(0\.4/.test(ofp)) errs.push("offerForPlayer still floors the bid at 0.4");
  if (!/opt: \{ joint: o\.joint, post: o\.post, res: o\.res/.test(st)) errs.push("toPlayer does not carry the option");
  // a sitting tenant's renewal letter opens at the street's renewal deal
  // (offerForPlayer's bargain, `bid`), not a split of the post and its most
  if (!/const renewEff = rPostEff \* stay\.bid;/.test(lea)) errs.push("the renewal letter does not open at the street's renewal deal (stay.bid)");
  if (errs.length) fail(`(v) ${errs.join("; ")}`);
  else ok(`(v) the desk opens toured letters with tourOpen and renewals at the street's renewal deal, the street signs with dealEff, toPlayer carries the option, no 0.4 floor`);
}

console.log(bad ? `\n${bad} FAILED\n` : "\nall passed\n");
process.exit(bad ? 1 : 0);
