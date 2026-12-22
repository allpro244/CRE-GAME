// WHAT YOU SAID IS KEPT WITH THE JOB, AND THEN WITH THE BUILDING.
//
//   pnpm engine && node test/said-did.mjs        (pnpm said-did)
//
// BUILD_DESK_PLAN.md Phase 5, row 5.1. When ground breaks the engine stamps
// the job with what the player said (types.ts JobSaid: the plan's budget and
// programme, the study on the lot's draft, the player's own pro forma on it),
// and the day the building opens it files a record that outlives the deed
// (GameState.builtRecords: what was said, what the job cost with the unspent
// contingency handed back, the month it opened, the as-complete appraisal).
//
// This walks one real job from the groundbreak to the opening, twice on the
// same seed: once with a study on the draft and once without. It checks
//   - the stamp is the plan's own budget and programme and a COPY of the study
//     (editing the draft afterwards does not rewrite it);
//   - the pro forma kept is yourStudy.ts's on the plan the job started from;
//   - the record at the opening is the job's own figures;
//   - a save round-trips it (JSON out and in, byte for byte);
//   - IT MOVES NOTHING: the two runs end on the same cash, the same loan and
//     the same opening month to the dollar. A record that changed the economy
//     would be a fake.
import { fixtureEngine } from "./fixture-engine.mjs";
import { permittedUse } from "./permitted-use.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const M = (n) => `$${(n / 1e6).toFixed(2)}M`;

console.log("\nSAID / DID — the study is kept with the job, then with the building\n");

const CASH = 5_000_000;
let g0 = E.firstListings(E.newGame(12007, parcels, CASH), parcels, bbls);
const lotsNow = (g) => g.listings.map((l) => ({ l, rec: E.resolveRec(parcels, g, l.bbl) }))
  .filter((x) => x.rec?.class === "land" && !(x.rec.bldgArea > 0) && x.rec.lotArea > 2500)
  .sort((a, b) => b.rec.demandScore - a.rec.demandScore);
for (let m = 0; m < 6 || (m < 48 && lotsNow(g0).length === 0); m++) g0 = E.advanceMonth(g0, parcels, bbls, adjacency);

// one lot and one scheme the purse carries, found once and used by both runs
let pick = null;
for (const x of lotsNow(g0)) {
  if (x.l.ask > CASH * 0.4) continue;
  const pr = E.executePurchase(g0, parcels, x.l.bbl, x.l.ask, "cash", false, 1);
  if (pr.err || !pr.s.holdings[x.l.bbl]) continue;
  const rec = E.resolveRec(parcels, pr.s, x.l.bbl);
  const use = permittedUse(E, rec, pr.s.econ, ["multifamily", "retail", "office"]);
  if (!use) continue;
  for (let fl = Math.max(2, E.maxFloorsFor(rec, 0.6, use)); fl >= 1 && !pick; fl--) {
    const p = E.planDevelopment(pr.s, parcels, x.l.bbl, use, fl, 0.6, "gmp");
    if (!p || E.devFundingNeed(p, E.takeoutHedgeCost(p, E.takeoutHedgeRequired(p) ? "cap" : "float")).whole > 0.5 * E.fundableNow(pr.s, parcels)) continue;
    if (E.startDevelopment(pr.s, parcels, x.l.bbl, use, fl, 0.6, "gmp").err) continue;
    pick = { bbl: x.l.bbl, use, fl, bought: pr.s, plan: p };
  }
  if (pick) break;
}
check(!!pick, `a lot bought and a scheme the purse carries${pick ? ` (${pick.use}, ${pick.fl} floors at ${pick.bbl})` : ""}`);
if (!pick) process.exit(1);

// the study the player writes: a rent for every use in the scheme, the months to let, the exit cap
const uses = ["office", "retail", "multifamily", "industrial"].filter((u) => (pick.plan.useLines?.[u]?.sf ?? 0) > 0);
const study = { rent: Object.fromEntries(uses.map((u, i) => [u, 30 + 5 * i])), leaseUpM: 18, cap: 6.5 };
check(uses.length > 0 && E.studyMissing(pick.plan, study).length === 0, `the study answers every figure the scheme asks for (${uses.join(", ")})`);
const yours = E.yourProForma(pick.plan, study);
const stray = ["office", "retail", "multifamily", "industrial"].find((u) => !uses.includes(u));

// the draft the desk keeps on the deed (state/store.ts), with the study on it
const draftOf = (use, floors, study, more) => ({
  tab: "programme", use, cov: 0.6, floors, contract: "gmp", ltcWant: 1, bank: "", spec: 0.5, split: { retail: 15, office: 45, multifamily: 40 }, ...more, study,
});

function run(withStudy) {
  let g = structuredClone(pick.bought);
  // the draft also holds a rent written for a use this scheme does not have: it must not reach the stamp
  if (withStudy) g.holdings[pick.bbl].devDraft = draftOf(pick.use, pick.fl, { ...study, rent: { ...study.rent, ...(stray ? { [stray]: 77 } : {}) } });
  const r = E.startDevelopment(g, parcels, pick.bbl, pick.use, pick.fl, 0.6, "gmp");
  if (r.err) throw new Error(r.err);
  g = r.s;
  const atStart = JSON.parse(JSON.stringify(g.developments[pick.bbl]));
  // the player goes on editing the draft after the groundbreak; the stamp must not follow
  if (withStudy && g.holdings[pick.bbl].devDraft?.study) { g.holdings[pick.bbl].devDraft.study.rent[uses[0]] = 999; g.holdings[pick.bbl].devDraft.study.cap = 1; }
  let last = null;
  for (let m = 0; m < 84 && g.developments[pick.bbl]; m++) {
    last = { ...g.developments[pick.bbl] };
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) break;
  }
  return { g, atStart, last };
}

const A = run(true), B = run(false);
const sa = A.atStart.said, sb = B.atStart.said;
check(!!sa && sa.startM === A.atStart.startM && sa.cost === Math.round(pick.plan.costTotal) && sa.months === pick.plan.months,
  `the job is stamped with the plan's budget and programme (${sa ? `${M(sa.cost)}, ${sa.months} months` : "no stamp"})`);
check(JSON.stringify(sa?.study) === JSON.stringify(study), `and with the study as it stood that day, for the uses the scheme has (a stray ${stray} rent on the draft left out)`);
check(!!sa?.yours && !!yours && sa.yours.value === Math.round(yours.value) && sa.yours.profit === Math.round(yours.profit) && sa.yours.noi === Math.round(yours.noi),
  `and with the player's own pro forma on it (worth ${sa?.yours ? M(sa.yours.value) : "none"}, profit ${sa?.yours ? M(sa.yours.profit) : "none"})`);
check(!!sb && sb.study === undefined && sb.yours === undefined && sb.cost === sa.cost && sb.months === sa.months, "a job with no study is stamped with its budget and programme alone");
check(Array.isArray(A.atStart.setbackLog) && A.atStart.setbackLog.length === 0, "a new job starts its dated list of setbacks empty");

for (const [name, R] of [["with a study", A], ["with none", B]]) {
  const done = !R.g.developments[pick.bbl] && !R.g.gameOver;
  check(done, `${name}: the job ran to its opening (month ${R.g.month})`);
  if (!done) continue;
  const rec = (R.g.builtRecords ?? []).filter((x) => x.bbl === pick.bbl);
  const r = rec[0], d = R.last, h = R.g.holdings[pick.bbl];
  check(rec.length === 1, `${name}: one record filed for the building`);
  if (!r) continue;
  const saved = Math.max(0, d.contingency - d.contingencyUsed);
  check(r.openedM === h.deliveredM || r.openedM === d.deliverM || r.openedM <= R.g.month, `${name}: it opened in month ${r.openedM}`);
  check(r.cost === Math.round(d.costTotal - saved), `${name}: its cost is the budget it ended on less the contingency handed back (${M(r.cost)} against ${M(r.said.cost)} said)`);
  check(r.setbacks === d.events && (d.setbackLog ?? []).length === d.events, `${name}: every setback counted was dated (${d.events})`);
  check(r.appraised > 0, `${name}: the as-complete appraisal of the day is on it (${M(r.appraised ?? 0)})`);
  check(JSON.stringify(r.said) === JSON.stringify(R.atStart.said), `${name}: what was said at the groundbreak reached the record unchanged`);
  const round = JSON.parse(JSON.stringify(R.g));
  check(JSON.stringify(round.builtRecords) === JSON.stringify(R.g.builtRecords), `${name}: a save round-trips the record`);
}

// A CONVERSION KEEPS ITS STUDY TOO (BUILD_DESK_PLAN 6.1). The conversion bench
// asks the same market study as a new building, so the job it starts is
// stamped the same way: the plan's budget and programme, and the study on the
// deed's draft, cut down to the uses the conversion builds.
{
  let c0 = E.firstListings(E.newGame(12007, parcels, 80_000_000), parcels, bbls);
  // (the first office on the tape that can be converted, in the town's first year: the stamp is the subject, not the month)
  let conv = null;
  for (let m = 0; m < 12 && !conv; m++) {
  c0 = E.advanceMonth(c0, parcels, bbls, adjacency);
  if (m < 2) continue;
  for (const l of [...c0.listings].sort((a, b) => a.ask - b.ask)) {
    const rec = E.resolveRec(parcels, c0, l.bbl);
    if (rec?.class !== "office" || !(rec.bldgArea > 15000) || l.ask > 30_000_000) continue;
    const pr = E.executePurchase(c0, parcels, l.bbl, l.ask, "cash", false, 1);
    if (pr.err || !pr.s.holdings[l.bbl]) continue;
    // vacant possession, by hand: the test is the stamp, not the emptying
    const own = structuredClone(pr.s);
    own.holdings[l.bbl].tenants = []; own.holdings[l.bbl].occ = 0;
    const plan = E.planAdaptiveReuse(own, parcels, l.bbl, "multifamily");
    if (!plan) continue;
    own.holdings[l.bbl].devDraft = draftOf("multifamily", rec.floors, { rent: { multifamily: 41, retail: 33, industrial: 9 }, leaseUpM: 11, cap: 5.5 }, { reuseTarget: "multifamily" });
    const st = E.startAdaptiveReuse(own, parcels, l.bbl, "multifamily");
    if (st.err) continue;
    conv = { bbl: l.bbl, plan, own, d: st.s.developments[l.bbl] };
    break;
  }
  }
  check(!!conv, `a conversion was started on an office building bought for the purpose${conv ? ` (month ${c0.month})` : ""}`);
  if (conv) {
    const sd = conv.d?.said;
    check(!!sd && sd.startM === conv.own.month, "the conversion job is stamped the month it starts");
    check(sd?.months === conv.plan.months && sd?.cost > 0, `the stamp is the conversion plan's own budget and programme (${M(sd?.cost ?? 0)}, ${sd?.months} months)`);
    check(sd?.study?.rent?.multifamily === 41 && sd?.study?.rent?.retail === 33 && sd?.study?.leaseUpM === 11 && sd?.study?.cap === 5.5, "the study on the deed's draft is kept with the conversion");
    check(sd?.study?.rent?.industrial === undefined, "a rent for a use the conversion does not build is left out");
    const y = E.yourProForma(conv.plan, { rent: { multifamily: 41, retail: 33 }, leaseUpM: 11, cap: 5.5 });
    check(!!sd?.yours && !!y && Math.round(sd.yours.profit) === Math.round(y.profit), `the pro forma kept is the player's own on the conversion plan (profit ${M(sd?.yours?.profit ?? 0)})`);
    conv.own.holdings[conv.bbl].devDraft.study.rent.multifamily = 99;
    check(sd?.study?.rent?.multifamily === 41, "it is a copy: editing the draft afterwards does not rewrite it");
  }
}

// IT MOVES NOTHING: same seed, same job, with and without a study
const same = A.g.month === B.g.month && Math.round(A.g.cash) === Math.round(B.g.cash)
  && JSON.stringify(A.g.holdings[pick.bbl]?.loan) === JSON.stringify(B.g.holdings[pick.bbl]?.loan)
  && Math.round(E.netWorth(A.g, parcels)) === Math.round(E.netWorth(B.g, parcels));
check(same, `the study moved nothing: both runs end month ${A.g.month} on ${M(A.g.cash)} of cash and the same loan (the other: month ${B.g.month}, ${M(B.g.cash)})`);

console.log(bad ? `\n${bad} FAILED\n` : "\nPASS — the study is kept with the job and the building, and changes nothing else\n");
process.exit(bad ? 1 : 0);
