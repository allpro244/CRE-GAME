import { checkInvariants } from "./state-checks.mjs";
// THE BOARD DECIDES ON FINDINGS (2026-11-28, playtest wave 2).
//
// The zoning variance verdict was a coin: `rng(s) < odds`, with odds a shape
// (0.30 plus demand, decayed by the ask and by prior grants), drawn on the
// economy's own stream — so a planning hearing moved the macro path, and the
// same application on the same record went either way. A board of standards
// and appeals is quasi-judicial: it grants relief when the findings are made
// (NYC Zoning Resolution §72-21) and denies it otherwise, and every finding is
// something the model already knows. zoning.ts varianceFindings computes them:
// need (the envelope is what holds the site back: varianceUse), character (the
// block already carries the density), not self-created (no relief won here
// and left unbuilt), and minimum relief (what the best scheme builds).
//
// 1. A lot the envelope does not hold back is refused for want of need.
// 2. A lot it does, on a block with nothing near that density, is refused
//    for character; with a denser building on the block it is granted what
//    the best scheme builds, never more than the ask.
// 3. Relief already won and unbuilt: refused.
// 4. The hearing: the same application decided under six different states of
//    the economy's stream gives one verdict; the stream after the month is the
//    same with and without a hearing; an old save's application (odds, no
//    target) is decided without throwing.
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
import { qaEngine } from "./qa-engine.mjs";
const E = await qaEngine();
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const clone = structuredClone;

const parcels = clone(P0);
let g = E.firstListings(E.newGame(12007, parcels, 30_000_000), parcels, bbls);
g = E.advanceMonth(g, parcels, bbls, adjacency);
const env = (b) => { const r = E.resolveRec(parcels, g, b); return Math.max(r.farMaxComm, r.farMaxRes); };

console.log("\nTHE BOARD DECIDES ON FINDINGS — no coin\n");

// ---- 1. need ----------------------------------------------------------------
// Buy the vacant lots on the tape; at their own envelopes the skyline, not the
// zoning, holds them back (playtest F17: 0 of 417 vacant lots gained at month 0).
const lots = [];
for (const li of [...g.listings]) {
  if (lots.length >= 12) break;
  const rec = E.resolveRec(parcels, g, li.bbl);
  if (!rec || rec.class !== "land" || rec.bldgArea > 0 || li.halfBuilt || !(rec.lotArea > 2000)) continue;
  const r = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
  if (r.err || !r.s.holdings[li.bbl]) continue;
  g = r.s;
  lots.push(li.bbl);
}
// The opening tape may list no vacant lot (2026-12-11: none on seed 12007 at
// month 1); then buy them off-market at the land price, as section 2 does.
for (const b of bbls) {
  if (lots.length >= 12) break;
  const rec = E.resolveRec(parcels, g, b);
  if (!rec || rec.class !== "land" || rec.bldgArea > 0 || !(rec.lotArea > 2000) || g.holdings[b] || E.ownerOf(g, b)) continue;
  const r = E.executePurchase(g, parcels, b, Math.round(E.landValue(rec, g.econ)), "cash", true, 1);
  if (r.err || !r.s.holdings[b]) continue;
  g = r.s;
  lots.push(b);
}
check(lots.length >= 3, `bought ${lots.length} vacant lots`);
const noNeed = lots.find((b) => { const u = E.varianceUse(g, parcels, b); return u && !u.adds; });
{
  const f = noNeed && E.varianceFindings(g, parcels, noNeed);
  check(!!f && !f.need && !f.granted && f.why === "need" && f.grant === 0,
    `a lot the envelope does not hold back is refused for want of need (${noNeed ? E.resolveRec(parcels, g, noNeed).address : "none"}: ${f ? E.findingsLine(f) : "no findings"})`);
  const q = noNeed && E.varianceQuote(g, parcels, noNeed);
  check(!!q && q.findings?.why === "need" && q.odds === undefined, "the quote carries counsel's read and no odds");
}

// ---- 2. character and minimum relief ---------------------------------------
// Put a vacant lot's envelope down to 2 FAR (or 1), where the best scheme is
// held back by the zoning (seed 12007 month 1: 1 of 410 vacant lots gains at
// 2 FAR, 5 of the first 300 at 1 — the schemes that pencil are low), buy it,
// and set the block around it.
let site = null;
for (const b of Object.keys(parcels)) {
  const p = parcels[b];
  const r0 = E.resolveRec(parcels, g, b);
  if (!r0 || r0.class !== "land" || r0.bldgArea > 0 || !(r0.lotArea > 2000) || g.holdings[b] || E.ownerOf(g, b)) continue;
  const keep = [p.farMaxComm, p.farMaxRes];
  for (const far of [2, 1]) {
    p.farMaxComm = far; p.farMaxRes = far;
    E.reloadTown(parcels,adjacency);
    if (!E.varianceUse(g, parcels, b, 6)?.adds) continue;
    const r = E.executePurchase(g, parcels, b, Math.round(E.landValue(E.resolveRec(parcels, g, b), g.econ)), "cash", true, 1);
    if (!r.err && r.s.holdings[b]) { g = r.s; site = b; }
    break;
  }
  if (site) break;
  [p.farMaxComm, p.farMaxRes] = keep;
  E.reloadTown(parcels,adjacency);
}
check(!!site, `a lot held back by its envelope, bought off-market (${site ? `${E.resolveRec(parcels, g, site).address} at ${env(site)} FAR` : "none found"})`);
if (site) {
  const rec = E.resolveRec(parcels, g, site);
  const mates = Object.values(parcels).filter((p) => p.block === rec.block && p.bbl !== site);
  // The board reads the area within a few streets (value.ts nearbyLots), built
  // and zoned. Hold every other lot in the city to 2 FAR zoned and 1 built —
  // a low area — and keep what was there to put back.
  const others = Object.values(parcels).filter((p) => p.bbl !== site);
  const saved = others.map((p) => [p, p.bldgArea, p.farMaxComm, p.farMaxRes]);
  for (const p of others) {
    if (p.bldgArea > p.lotArea) p.bldgArea = p.lotArea;
    p.farMaxComm = Math.min(p.farMaxComm, 2); p.farMaxRes = Math.min(p.farMaxRes, 2);
  }
  E.reloadTown(parcels,adjacency);
  const low = E.varianceFindings(g, parcels, site, 6);
  check(!!low && low.need && !low.character && low.why === "neighbourhood" && !low.granted,
    `in a low area it is refused for character (${low ? E.findingsLine(low) : "no findings"})`);
  {
    const a = E.approvalChance(g, parcels, site, 6);
    check(!!a && a.pct === 0, `out of character today, nothing in the market changes that: ${a?.pct}% chance`);
  }
  const tall = mates.find((p) => p.lotArea > 0);
  check(!!tall, "the block has another lot");
  // a lot next door ZONED denser, nothing built on it: the zoning around is the
  // neighbourhood's character too — the case that could never pass when the
  // board read only the block's densest building, which no lot can build over
  // its envelope without a variance (2026-12-11: 0 of 1,473 lots, seed 12007)
  if (tall) {
    const keep = [tall.farMaxComm, tall.farMaxRes];
    tall.farMaxComm = 8; tall.farMaxRes = 8;
    E.reloadTown(parcels,adjacency);
    const zoned = E.varianceFindings(g, parcels, site, 6);
    check(!!zoned && zoned.character && zoned.granted && zoned.areaZonedFar >= zoned.grantTo && zoned.areaBuiltFar < zoned.grantTo,
      `with the lot next door zoned 8 FAR and nothing dense built, it is granted (${zoned ? E.findingsLine(zoned) : "no findings"}; area zoned ${zoned?.areaZonedFar}, built ${zoned?.areaBuiltFar})`);
    // ...but not on the strength of a neighbour's own variance
    [tall.farMaxComm, tall.farMaxRes] = keep;
    E.reloadTown(parcels,adjacency);
    const g2 = clone(g);
    g2.variance = { ...(g2.variance ?? {}), [tall.bbl]: 6 };
    const v2 = E.varianceFindings(g2, parcels, site, 6);
    check(!!v2 && !v2.character && v2.areaZonedFar <= 2 + 1e-9,
      `a neighbour's own variance is not the area's zoning (${v2 ? E.findingsLine(v2) : "no findings"})`);
  }
  // a denser building on the block
  if (tall) {
    tall.bldgArea = Math.round(tall.lotArea * 8);
    E.reloadTown(parcels,adjacency);
    const hi = E.varianceFindings(g, parcels, site, 6);
    check(!!hi && hi.need && hi.character && hi.granted && hi.why === "granted",
      `with an ${(tall.bldgArea / tall.lotArea).toFixed(1)}-FAR building on the block it is granted (${hi ? E.findingsLine(hi) : "no findings"})`);
    {
      // THE CHANCE IS COUNSEL'S UNCERTAINTY ABOUT THE MARKET AT THE HEARING,
      // not a coin: computed twice it is the same, it draws nothing, and a
      // case the board would grant today stands a real chance — less than
      // certain, because need moves with rents over the wait.
      const streamBefore = g.streams.econ;
      const a1 = E.approvalChance(g, parcels, site, 6), a2 = E.approvalChance(g, parcels, site, 6);
      check(!!a1 && a1.pct > 0 && a1.pct <= 100 && a1.pct === a2.pct && g.streams.econ === streamBefore,
        `granted today: ${a1?.pct}% chance at the hearing in ${a1?.months} months (${a1?.use}, sigma ${a1?.sigma}); the same twice, nothing drawn`);
      const s2 = clone(g);
      s2.variance = { ...(s2.variance ?? {}), [site]: 0.2 };
      const ap = E.approvalChance(s2, parcels, site, 6);
      check(!!ap && ap.pct === 0, `relief already won and unbuilt: ${ap?.pct}% chance`);
    }
    if (hi) {
      check(Math.abs(hi.grant - (hi.grantTo - env(site))) < 0.011 && hi.grantTo <= 6 + 1e-9 && hi.grantTo <= hi.areaFar,
        `minimum relief: +${hi.grant} FAR, to the ${hi.grantTo} FAR the best scheme builds — no more than the 6 FAR asked, no denser than the area's ${hi.areaFar}`);
    }
    // ---- 3. relief already won and unbuilt -----------------------------------
    {
      const s2 = clone(g);
      s2.variance = { ...(s2.variance ?? {}), [site]: 0.2 };
      const f = E.varianceFindings(s2, parcels, site, 6);
      check(!!f && f.priorUnused && !f.granted, `relief already won and unbuilt: refused (${f ? E.findingsLine(f) : "no findings"})`);
    }
    // ---- 4. the hearing --------------------------------------------------------
    const filed = E.fileVariance(g, parcels, site, 6);
    check(!filed.err && filed.s.varianceApps?.[site]?.targetFar === 6 && filed.s.varianceApps[site].odds === undefined,
      `filed for 6 FAR, the target on the application, no odds (${filed.err ?? filed.s.news[0].text.slice(0, 140)})`);
    if (!filed.err) {
      const g1 = filed.s;
      g1.varianceApps[site].decideM = g1.month + 1;
      const verdicts = [];
      for (let k = 0; k < 6; k++) {
        const x = clone(g1);
        x.streams.econ = (x.streams.econ + 7919 * (k + 1)) >>> 0;
        x.rng = x.streams.econ;
        const y = E.advanceMonth(x, parcels, bbls, adjacency);
        const v = y.varianceLog?.[site];
        verdicts.push(v ? `${v.granted ? "granted" : "refused"} ${v.far}` : "undecided");
      }
      check(new Set(verdicts).size === 1 && !verdicts[0].startsWith("undecided"),
        `six states of the economy's stream, one verdict (${verdicts.join(" · ")})`);
      const withApp = E.advanceMonth(clone(g1), parcels, bbls, adjacency);
      const noApp = clone(g1); delete noApp.varianceApps[site];
      const without = E.advanceMonth(noApp, parcels, bbls, adjacency);
      check(withApp.streams.econ === without.streams.econ && withApp.econ.indexRate === without.econ.indexRate,
        `the hearing draws nothing: the economy's stream after the month is the same with and without it (${withApp.streams.econ} / ${without.streams.econ})`);
      const v = withApp.varianceLog?.[site];
      // the verdict is the findings on the record as heard — which a month on
      // can differ from counsel's read at filing (the site's own building
      // cost is the month's, value.ts resolveRec: the record moves)
      // Use the paired month without the decision. The granted FAR in
      // withApp would make a second request for the same relief redundant.
      const heard = E.varianceFindings(without, parcels, site, 6);
      const before = E.resolveRec(parcels, g1, site).farMaxComm, after = E.resolveRec(parcels, withApp, site).farMaxComm;
      check(!!v && !!heard && v.why === heard.why && v.granted === heard.granted,
        `the verdict is the findings on the record as heard (${v ? `${v.granted ? "granted" : "refused"}, ${v.why}` : "none"}; recomputed: ${heard ? E.findingsLine(heard) : "none"})`);
      check(!!v && (v.granted ? after === +(before + v.far).toFixed(2) : after === before),
        `the envelope moves by exactly what was granted (${before} → ${after} FAR)`);
      // an old save's application: odds, no target
      const old = clone(g1);
      old.varianceApps[site] = { bbl: site, filedM: old.month - 10, decideM: old.month + 1, cost: 100_000, grant: 4, odds: 0.5 };
      let threw = null, ov;
      try { ov = E.advanceMonth(old, parcels, bbls, adjacency).varianceLog?.[site]; } catch (e) { threw = e; }
      check(!threw && !!ov, `an old save's application (odds, no target) is decided on its findings (${threw ? threw.message : ov ? `${ov.granted ? "granted" : "refused"} +${ov.far}, ${ov.why}` : "undecided"})`);
      const inv = checkInvariants(E, withApp, parcels);
      check(inv.length === 0, `invariants hold${inv.length ? ` — ${inv.slice(0, 2).map((x) => x.code ?? x).join("; ")}` : ""}`);
    }
  }
  for (const [p, a, c, r] of saved) { p.bldgArea = a; p.farMaxComm = c; p.farMaxRes = r; }
}

console.log(bad ? `\n${bad} FAILED` : "\nvariance-findings: OK");
process.exit(bad ? 1 : 0);
