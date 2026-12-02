// A LEASE'S SHAPE: free rent up to a ceiling a lease year, the rest off the face.
//
//   pnpm engine && node test/lease-shape.mjs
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
//         are one rule: same inputs, same face and free months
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
// the rule without the ceiling: the free months that net eff with the whole term paid after them
const oldFree = (face, eff, termM) => (!(face > 0) || eff >= face) ? 0 : Math.max(0, Math.round(termM * (face / eff - 1)));

console.log("\nLEASE SHAPE — free rent ceiling, face cut past it\n");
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
  // ...and the street's two signings call that rule, not a formula of their own
  const src = readFileSync(join(HERE, "..", "src", "engine", "streetRolls.ts"), "utf8");
  const calls = (src.match(/\bleaseShape\(/g) ?? []).length;
  const own = /freeMonthsFor\(|Math\.round\(termM \* \(1 - /.test(src);
  if (diff) fail(`(iv) street and letter shapes differ on ${diff} of ${n} deals`);
  else if (calls < 2 || own) fail(`(iv) streetRolls.ts should shape both signings with leaseShape (calls ${calls}, own formula ${own})`);
  else ok(`(iv) street and letter desk agree on all ${n} deals; streetRolls signs and renews through leaseShape`);
}

console.log(bad ? `\n${bad} FAILED\n` : "\nall passed\n");
process.exit(bad ? 1 : 0);
