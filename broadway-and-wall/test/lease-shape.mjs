// A LEASE'S SHAPE: free rent up to a ceiling a lease year, the rest off the face.
//
//   node test/lease-shape.mjs
//
// tenantMarket.ts leaseShape splits a deal's package between free months and
// face. It used to be all free months (freeMonthsFor), bounded only by the
// term: a 45-month office letter at half the post carried 29 months free
// (seed 12007, 1 Concord Ave), and street office leases a median 3.0 months a
// year. Asserts:
//   (i)   the shape keeps the deal's effective rent: face x term/(term+free)
//         - TI a year == eff, to within one month's rounding of free rent
//         (free rent runs on top of the term, PR #902: tenantMarket.ts paidShare)
//   (ii)  a package inside the ceiling is bit-identical to the uncapped rule
//   (iii) a deep deal gets the ceiling's free months and a face under the post
//   (iv)  the street (signAt, renewInPlace) and the letter desk (letterTerms)
//         are one rule: same inputs, same face and free months, and every lease
//         the street signs or renews in a played town is a shape of that rule
import { fixtureEngine } from "./fixture-engine.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
process.env.BW_SIZE ??= "hamlet";   // the smallest town: the rule is the same in every size
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
let town = E.firstListings(E.newGame(12007, parcels), parcels, bbls);

let bad = 0;
const fail = (msg) => { bad++; console.log(`  FAIL  ${msg}`); };
const ok = (msg) => console.log(`  OK    ${msg}`);
// the rule without the ceiling: the free months that net eff with the whole term paid after them
const oldFree = (face, eff, termM) => (!(face > 0) || eff >= face) ? 0 : Math.max(0, Math.round(termM * (face / eff - 1)));

console.log("\nLEASE SHAPE: free rent ceiling, face cut past it\n");
const K = ["office", "retail", "industrial"];
for (const k of K) if (!(E.FREE_MAX_YR[k] > 0)) fail(`FREE_MAX_YR.${k} missing`);

// (i) + (ii) + (iii) over a grid of deals
{
  let n = 0, nIn = 0, nCut = 0, worstEff = 0, worstOld = 0, overCeil = 0, faceUp = 0;
  for (const k of K) for (const termM of [24, 36, 44, 45, 60, 61, 84, 120, 180]) for (const share of [0, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 0.45, 0.55, 0.7]) for (const tiYr of [0, 3, 10]) {
    const face0 = 40, need = face0 * (1 - share), eff = Math.max(0.5, need - tiYr);
    const { face, freeM } = E.leaseShape(face0, eff, tiYr, termM, k);
    n++;
    const ceil = termM / 12 * E.FREE_MAX_YR[k];
    if (freeM > ceil + 1e-9) overCeil++;
    if (face > face0 + 1e-9) faceUp++;
    // (i): the effective rent the lease nets, against the deal's. Inside the
    // ceiling the old rounding of a month stands; past it the face is solved
    // exactly.
    const nets = face * E.paidShare(termM, freeM) - tiYr;
    const tol = face0 / termM / 2 + 1e-9;
    worstEff = Math.max(worstEff, Math.abs(nets - eff) / tol);
    const old = oldFree(face0, eff + tiYr, termM);
    if (old <= Math.floor(ceil + 1e-9)) {
      nIn++;
      if (freeM !== old || face !== face0) worstOld++;
    } else {
      nCut++;
      if (!(face < face0) || freeM !== Math.floor(ceil + 1e-9) || Math.abs(nets - eff) > 1e-9) fail(`${k} term ${termM} share ${share} ti ${tiYr}: past the ceiling got face ${face.toFixed(3)} free ${freeM} (nets ${nets.toFixed(4)} vs ${eff.toFixed(4)})`);
    }
  }
  if (worstEff > 1) fail(`effective rent drifts more than a month's rounding (worst ${worstEff.toFixed(2)} of the tolerance)`);
  else ok(`(i) every shape nets the deal's effective rent (worst ${(worstEff * 100).toFixed(0)}% of half a month's rent)`);
  if (worstOld) fail(`(ii) ${worstOld} of ${nIn} in-ceiling packages differ from the uncapped rule`);
  else ok(`(ii) ${nIn} packages inside the ceiling are bit-identical to the uncapped rule`);
  if (overCeil) fail(`(iii) ${overCeil} shapes carry more free rent than the ceiling`);
  else if (faceUp) fail(`(iii) ${faceUp} shapes raised the face over the post`);
  else ok(`(iii) ${nCut} deep packages take the ceiling's free months and the rest off the face`);
  console.log(`        (${n} deals: ${nIn} inside the ceiling, ${nCut} past it)`);
}

// the case that started it: 1 Concord Ave, seed 12007 (term 45, face 37.72,
// TI $10, net effective 13.41) — it carried 29 months free
{
  const termM = 45, face0 = 37.72, ti = 10, ne = 13.41;
  const t = E.letterTerms(face0, ne, ti, termM, "office");
  const ceil = termM / 12 * E.FREE_MAX_YR.office;
  const nets = t.rentPsf * E.paidShare(termM, t.freeM) - ti / (termM / 12);
  if (t.freeM > ceil || !(t.rentPsf < face0) || Math.abs(nets - ne) > 0.02) fail(`1 Concord Ave letter: free ${t.freeM} (ceiling ${ceil.toFixed(1)}), face ${t.rentPsf} (post ${face0}), nets ${nets.toFixed(2)} vs ${ne}`);
  else ok(`1 Concord Ave letter: ${t.freeM} months free on ${termM} (was 29), face $${t.rentPsf} under the $${face0} post, nets $${nets.toFixed(2)} (deal $${ne})`);
}

// (iv) one rule for the street and the letters: signAt writes
// leaseShape(max(ask, eff), eff, 0, term, k); renewInPlace leaseShape(face, eff, 0, term, k);
// letterTerms(post, eff, 0, term, k) must give the same lease
{
  let diff = 0, n = 0;
  for (const k of K) for (const termM of [36, 45, 60, 120]) for (const r of [1.1, 1, 0.9, 0.75, 0.6, 0.45]) {
    const post = 30, eff = post * r;
    const st = E.leaseShape(Math.max(post, eff), eff, 0, termM, k);
    const lt = E.letterTerms(post, eff, 0, termM, k);
    n++;
    if (lt.freeM !== st.freeM || lt.rentPsf !== +st.face.toFixed(2)) { diff++; if (diff < 4) console.log(`        ${k} ${termM} ${r}: street ${st.face.toFixed(2)}/${st.freeM} letter ${lt.rentPsf}/${lt.freeM}`); }
  }
  // ...and so are the leases a played street signs and renews: each is the lease the rule writes for its own
  // face, effective rent and term, inside the ceiling (a renewal's free rent is the refresh's share of it)
  let signed = 0, renewed = 0, atCeil = 0, off = 0;
  for (let m = 0; m < 12; m++) {
    const was = new Map();
    for (const [b, roll] of Object.entries(town.econ.streetRolls)) for (const t of roll.t) was.set(`${b}|${t.fid}|${t.startM}`, t.endM);
    town = E.advanceMonth(town, parcels, bbls, adjacency);
    for (const [b, roll] of Object.entries(town.econ.streetRolls)) for (const t of roll.t) {
      if (!K.includes(t.use) || t.defaulted) continue;
      const old = was.get(`${b}|${t.fid}|${t.startM}`), fresh = t.startM === town.month;
      if (!fresh && (old === undefined || old === t.endM)) continue;
      const free = Math.max(0, (t.freeUntilM ?? town.month) - town.month), termM = t.endM - town.month - free;
      const share = fresh ? 1 : E.renewalRefreshShare((town.month - (t.fitM ?? t.startM)) / 12);
      const s = E.leaseShape(t.rentPsf, t.rentPsf * E.paidShare(termM, free), 0, termM, t.use, share);
      if (fresh) signed++; else renewed++;
      if (free > 0 && free === Math.floor(Math.floor(termM / 12 * E.FREE_MAX_YR[t.use] + 1e-9) * share + 1e-9)) atCeil++;
      if (s.freeM !== free || Math.abs(s.face - t.rentPsf) > 1e-6) { off++; if (off < 4) console.log(`        ${b} ${t.name} ${t.use} ${fresh ? "signed" : "renewed"}: $${t.rentPsf} with ${free} free on ${termM}; the rule writes $${s.face.toFixed(2)} with ${s.freeM}`); }
    }
  }
  // (and both are written by the rule itself: no formula of their own)
  const street = readFileSync(join(HERE, "../engine-rs/src/month/streetmonth.rs"), "utf8").match(/tm::lease_shape\(/g) ?? [];
  if (street.length < 2) fail(`(iv) the street's signing and its renewal both call lease_shape (${street.length} calls)`);
  if (diff) fail(`(iv) street and letter shapes differ on ${diff} of ${n} deals`);
  else if (off) fail(`(iv) ${off} of the street's ${signed} new leases and ${renewed} renewals are not a shape of the rule`);
  else if (!signed || !renewed || !atCeil) fail(`(iv) the played year does not cover the rule (${signed} signed, ${renewed} renewed, ${atCeil} at the ceiling)`);
  else ok(`(iv) street and letter desk agree on all ${n} deals; ${signed} street leases and ${renewed} renewals are shapes of the rule (${atCeil} at the ceiling)`);
}

console.log(bad ? `\n${bad} FAILED\n` : "\nall passed\n");
process.exit(bad ? 1 : 0);
