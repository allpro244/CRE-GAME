// A FIRM'S PER-DEED LEDGER (competitor rebuild steps 9.14-9.15).
//   pnpm engine && node test/rival-deedledger.mjs [years]
//
// A. The same ledger rule for player and firm: ledgerResult on a hand-made
//    ledger, trusted only when a purchase cheque opened it at or before the
//    deed was bought; a stamped ledger never is.
// B. The same deal gives the same reputation evidence for the player and a
//    firm (9.15: ownMoneyEvidence on equityOut/equityIn, a forced sale capped at −8).
// C. A real game: the firms' ledgers fill, close into realised rows, and the
//    share of exits with a trusted ledger is printed.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
let fails = 0;
const ok = (c, m) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${m}`); if (!c) fails++; };

const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
const g0 = E.firstListings(E.newGame(9501, parcels, 2_500_000), parcels, bbls);

console.log("\nA. one ledger rule");
{
  const l = { cf: [10, -1_000_000, 12, 20_000, 70, 1_500_000], from: 10 };
  const r = E.ledgerResult(l, 10);
  ok(r && r.in === 1_000_000 && r.out === 1_520_000 && r.trusted === 1 && r.irr > 0.08 && r.irr < 0.10, `1.52x over five years: in ${r?.in}, out ${r?.out}, irr ${(100 * (r?.irr ?? 0)).toFixed(1)}%, trusted`);
  ok(!E.ledgerResult({ ...l, from: 11 }, 10).trusted, "opened after the deed was bought: not trusted");
  ok(!E.ledgerResult({ ...l, stamp: 1 }, 10).trusted, "stamped at a mark: not trusted");
  ok(!E.ledgerResult({ ...l, pooled: 1 }, 10).trusted, "pooled with partners: not trusted");
}


console.log("\nB. the same deal, the same evidence");
{
  const r0 = g0.rivals[0];
  for (const [mult, forced] of [[1.8, false], [3.0, false], [0.6, false], [1.2, true], [0.4, true]]) {
    const s = { ...g0, month: 36, exits: [{ bbl: "x", address: "x", boughtM: 0, soldM: 36, price: 1, basis: 1, gain: 0, equityIn: 1e6, equityOut: mult * 1e6, irr: 0.1, ...(forced ? { forced: true } : {}) }], synClosed: [], reputation: { band: "Unknown", score: 0, rank: 1, of: 1, m: 36, ...g0.reputation, held: [] } };
    const r = { ...r0, bornM: 1, heritage: [], stressMs: 0, realised: [{ m: 36, eq: 123, ...(forced ? { forced: true } : {}), deedCf: { in: 1e6, out: mult * 1e6, irr: 0.1, trusted: 1 } }] };
    const pe = E.playerEvidence(s).find((e) => e.m === 36 && e.kind === "own");
    const re = E.rivalEvidence(s, r).find((e) => e.m === 36 && e.kind !== "investor");
    ok(pe && re && Math.abs(pe.ev - re.ev) < 1e-9 && pe.size === re.size, `${mult}x${forced ? " in trouble" : ""}: player ${pe?.ev.toFixed(3)}, firm ${re?.ev.toFixed(3)}`);
    // one loss on its own money, sold by choice, says little of a firm, as it says little of you: a forced sale lands in full
    if (mult < 1) { const sc = E.scoreOf([re], 36).score; ok(forced ? Math.abs(sc - Math.max(-100, re.ev)) < 1e-9 : sc > 0.5 * re.ev, `  and by itself a score of ${sc.toFixed(1)}`); }
  }
  // A row with no trusted ledger keeps the street's view (the transition).
  const read = (deedCf) => E.rivalEvidence({ ...g0, month: 36 }, { ...r0, bornM: 1, heritage: [], stressMs: 0, realised: [{ m: 36, eq: 1e6, ...deedCf }] }).find((e) => e.m === 36);
  const l = { in: 1e6, out: 3e6, irr: 0.3 }, none = read({}), un = read({ deedCf: l }), tr = read({ deedCf: { ...l, trusted: 1 } });
  ok(none && un && tr && un.ev === none.ev && un.size === none.size && tr.ev > none.ev, `an untrusted ledger reads as a deed sold with none: ${un?.ev.toFixed(3)} (none ${none?.ev.toFixed(3)}, trusted ${tr?.ev.toFixed(3)})`);
}

const years = Number(process.argv[2] ?? 8);
if (years > 0) {
console.log(`\nC. a real game, ${years} years`);
{
  let g = g0;
  for (let m = 0; m < years * 12; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  let open = 0, stamped = 0, rows = 0, withL = 0, trusted = 0;
  const cmp = [];
  for (const r of g.rivals ?? []) {
    for (const l of Object.values(r.deedCf ?? {})) { open++; if (l.stamp) stamped++; }
    for (const d of r.realised ?? []) {
      rows++;
      if (d.deedCf) { withL++; if (d.deedCf.trusted) trusted++; if (d.lp && d.irr !== undefined && d.deedCf.irr !== null) cmp.push([d.irr, d.deedCf.irr]); }
    }
    for (const b of Object.keys(r.deedCf ?? {})) if (!r.bbls.includes(b)) { ok(false, `${r.name} keeps a ledger on ${b}, which it does not hold`); break; }
  }
  console.log(`  open ledgers ${open} (stamped ${stamped}); realised rows ${rows}, with a ledger ${withL}, trusted ${trusted} (${rows ? (100 * trusted / rows).toFixed(0) : 0}%)`);
  if (cmp.length) console.log(`  LP rows: noteRealised irr vs deed-ledger irr, mean ${(100 * cmp.reduce((a, c) => a + c[0], 0) / cmp.length).toFixed(1)}% vs ${(100 * cmp.reduce((a, c) => a + c[1], 0) / cmp.length).toFixed(1)}% (n ${cmp.length})`);
  ok(open > 0, "the firms keep per-deed ledgers");
  ok(withL > 0, "realised rows carry their closed ledger");
  const tr = (g.rivals ?? []).flatMap((r) => (r.realised ?? []).filter((d) => d.deedCf?.trusted));
  if (tr.length) {
    const mult = tr.map((d) => d.deedCf.out / d.deedCf.in).sort((a, b) => a - b);
    console.log(`  trusted multiples: p10 ${mult[Math.floor(mult.length * 0.1)].toFixed(2)}x, median ${mult[Math.floor(mult.length / 2)].toFixed(2)}x, p90 ${mult[Math.floor(mult.length * 0.9)].toFixed(2)}x`);
  }
}
}
console.log(fails ? `\n${fails} FAILED` : "\nall OK");
process.exit(fails ? 1 : 0);
