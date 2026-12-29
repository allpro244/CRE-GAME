// LEASING A JOB BEFORE IT OPENS (owner, 2026-12-21: "allow you to turn on auto leasing and hiring an exclusive when
// your building is under construction"). The same lot and job, run to delivery with and without a broker:
//
//   1. a broker is hired on the frame and is still there every month to delivery;
//   2. with one, more interest builds on the frame than without, over the months before either run has a letter (a letter
//      uses the interest up);
//   3. each lease it brings is kept at 6%, and none is without a broker;
//   4. auto-lease set on the job leaves no small pre-lease letter waiting, and stays set at delivery;
//   5. every pre-lease moves in, unless its company has closed.
//
//   RS_TYPED=<typed build> node test/job-leasing.mjs
import { rsEngine } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

let bad = 0;
const ok = (c, msg) => { console.log(`  ${c ? "OK  " : "FAIL"} ${msg}`); if (!c) bad++; };
process.env.BW_SIZE ??= "hamlet";
const E = await rsEngine();
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
E.reloadTown(parcels, adjacency);
const month = (g) => { const n = E.advanceMonth(g, parcels, bbls, adjacency); return n.gameOver ? { ...n, gameOver: null, cash: 1e8 } : n; };

let on = 0, off = 0, runs = 0, letters = 0, signed = 0, paid = 0;
for (const seed of [12007, 41, 1, 4]) {
  let g = E.firstListings(E.newGame(seed, parcels, 120_000_000), parcels, bbls);
  let bbl = null;
  for (let m = 0; m < 36 && !bbl; m++) {
    for (const l of g.listings) {
      const rec = E.resolveRec(parcels, g, l.bbl);
      if (rec?.class !== "land" || rec.bldgArea > 0) continue;
      const b = E.executePurchase(g, parcels, l.bbl, l.ask, "cash", false, 1);
      if (b.err || !b.s.holdings[l.bbl]) continue;
      for (const use of ["office", "retail", "industrial"]) {
        const fl = Math.max(1, Math.round(E.maxFloorsFor(rec, 0.6, use) * 0.8));
        const d = E.startDevelopment(b.s, parcels, l.bbl, use, fl, 0.6, "gmp");
        if (!d.err && d.s.developments[l.bbl]?.sf > 8000) { g = d.s; bbl = l.bbl; break; }
      }
      if (bbl) break;
    }
    if (!bbl) g = month(g);
  }
  if (!bbl) { console.log(`  ..   seed ${seed}: no commercial job to start`); continue; }
  runs++;
  const built = {};   // interest on the frame by month, to the first letter
  for (const broker of [true, false]) for (const ripe of [false, true]) {
    let s = structuredClone(g);
    // ripe: tenants' interest already built up, so letters are written whatever the town's size
    if (ripe) s.developments[bbl].preletAcc = 60_000;
    const who = `seed ${seed}, ${broker ? "broker" : "in-house"}${ripe ? ", ripe" : ""}`;
    if (broker) {
      const r = E.setBroker(s, parcels, bbl, true);
      ok(!r.err, `${who}: hired on the frame${r.err ? `: ${r.err}` : ""}`);
      s = r.s;
    }
    s = E.setAutoLease(s, parcels, bbl, true);
    let kept = true, waiting = 0, last = [], acc = 0, wrote = false;
    const track = [];
    for (let m = 0; m < 72 && s.developments[bbl]; m++) {
      last = s.developments[bbl].signed ?? [];
      acc = s.developments[bbl].preletAcc ?? 0;
      s = month(s);
      if (s.developments[bbl] && broker && !s.holdings[bbl].broker) kept = false;
      wrote ||= (s.developments[bbl]?.signed ?? []).length > 0 || (s.autoLeaseLog ?? []).some((x) => x.bbl === bbl) || s.lois.some((l) => l.bbl === bbl);
      if (!wrote && s.developments[bbl]) track.push(s.developments[bbl].preletAcc ?? 0);
      if (s.developments[bbl]) waiting += s.lois.filter((l) => l.bbl === bbl && l.kind === "prelease" && !l.referred).length;
    }
    const n = (s.autoLeaseLog ?? []).filter((x) => x.bbl === bbl).length;
    if (ripe) { letters += n; signed += last.length; } else built[broker] = track;
    ok(!s.developments[bbl], `${who}: delivered; ${n} letters answered in its last year, ${last.length} pre-leases, ${Math.round(acc)} sf of interest left`);
    ok(kept, `${who}: the broker stays through the job`);
    ok(last.every((x) => (broker ? x.fee === 0.06 : x.fee === undefined)), `${who}: the rate is kept with each lease`);
    if (broker) paid += last.filter((x) => x.fee === 0.06).length;
    ok(waiting === 0, `${who}: auto-lease left no letter waiting (${waiting})`);
    ok(s.holdings[bbl]?.autoLease === true, `${who}: auto-lease still on at delivery`);
    const names = new Set((s.holdings[bbl]?.tenants ?? []).map((t) => t.name));
    const closed = new Set((s.econ.streetFailed ?? []).filter((x) => x.why !== "left").map((x) => x.fid));
    ok(last.every((x) => names.has(x.name) || closed.has(x.loi?.fid)), `${who}: every pre-lease moved in, but for a company that closed`);
  }
  const shared = Math.min(built.true.length, built.false.length);
  if (shared) { on += built.true[shared - 1]; off += built.false[shared - 1]; }
  console.log(`  ..   seed ${seed}: ${shared} months before a letter`);
}
ok(runs > 0, `${runs} jobs run`);
// (over ten towns 13 pre-leases were signed, and 14 on 27 December: two towns alone often sign none)
ok(letters > 0 && signed > 0 && paid > 0, `the letters are real: ${letters} answered, ${signed} pre-leases, ${paid} through a broker`);
ok(on > off, `interest on the frame, summed: ${Math.round(on)} sf with a broker, ${Math.round(off)} without`);
process.exit(bad ? 1 : 0);
