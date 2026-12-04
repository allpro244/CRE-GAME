// THE OPENING DEALT FROM THE DATA (step 2b PR3a: setup `sourcedOpening`, off
// by default). For each map size the app's opening (with `where`) is dealt
// with the flag on, and the harness opening once without it, and the roster
// is held to the town's own target as the opening read it (rivals.ts
// openingProbe; composition.ts townTarget):
//
//   - the count is CBP's under the ceiling less the opening builders, and the
//     seats per kind are largest remainder's on the kinds' expected deeds;
//   - every deed a firm holds is the one the running quotas dealt its kind,
//     and no firm holds a deed the quotas gave the holders; so in every cell
//     (floor-area band x class) the firms together are within one deed of
//     their target, and each kind within one deed of its share of the firms'
//     deeds town-wide; and the firms' share of the whole stock within one
//     deed (the town's largest) of the target;
//   - every seat holds a deed, runs on its kind's money (sourceOf), is cast
//     as the design's table says and never as a slumlord; a REIT's mandate
//     is its sector;
//   - the dealing draws nothing from the game's RNG (dealt again on a copy
//     of the state, every stream unmoved);
//   - books, debt, cash and equity are finite; a firm owes what the loans on
//     the record say; no land and nothing uncalled; the reserve is under a
//     quarter of the equity times the setup's capital choice.
//
// It prints the opening by size: firms, the mix by kind, the firms' share of
// the stock against the target, and the books.
//
//   pnpm engine && node test/dealt-opening.mjs
//   SIZES=town node test/dealt-opening.mjs
//   SEED=12007 node test/dealt-opening.mjs     another seed (the town is the same)
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity } = await import("./city.mjs");

let fail = 0;
const check = (ok, msg) => { console.log(`${ok ? "  ok  " : "  FAIL"}  ${msg}`); if (!ok) fail++; };
const pct = (x) => (100 * x).toFixed(1);
const $M = (x) => (x / 1e6).toFixed(1);
const SIZES = (process.env.SIZES ?? "hamlet,town,city,metro,giant").split(",");
const SEED = Number(process.env.SEED ?? 7919);
const KINDS = E.FIRM_KINDS;
const CAST = {
  reit_listed: ["officeReit", "retailReit", "residentialReit", "industrialReit"],
  reit_nontraded: ["officeReit", "retailReit", "residentialReit", "industrialReit"],
  pension_sma: ["core"], core_open_end: ["core", "netLease", "highStreet", "contrarian"],
  value_add_fund: ["valueAdd"], syndicator: ["valueAdd"], cross_border: ["foreignTrophy"],
  private_operator: ["neighbourhood", "highStreet", "netLease"],
};
const SECTOR = { officeReit: "office", retailReit: "retail", residentialReit: "multifamily", industrialReit: "industrial" };
const streams = (s) => JSON.stringify([s.rng, s.streams]);

E.openingProbe.on = true;
const runs = SIZES.map((size) => ({ size, app: true }));
if (!process.env.SIZES) runs.push({ size: "", app: false });
for (const { size, app } of runs) {
  process.env.BW_SIZE = size;
  const c = loadCity(0, E.normalizeParcels);
  const parcels = JSON.parse(JSON.stringify(c.parcels));   // the opening writes the table
  const where = app ? { citySize: size, cityLots: c.bbls.length } : undefined;
  const t0 = Date.now();
  const g = E.newGame(SEED, parcels, undefined, { sourcedOpening: true }, where);
  const ms = Date.now() - t0;
  const P = E.openingProbe.last;
  const label = app ? size : "harness city (no where)";
  console.log(`\n== ${label} · seed ${SEED} · town ${c.seed} · newGame ${ms} ms ==`);
  const T = P.target, stock = T.stock;
  const firms = g.rivals.filter((r) => !r.builderProf);
  const N = KINDS.reduce((a, k) => a + P.seats[k], 0);

  // ---- the count and the seats
  const b0 = E.builderTarget(E.openingTrade(g.econ));
  check(P.builders0 === b0 && N === E.cbpFirms(g.econ.population, b0) && firms.length === N,
    `${firms.length} firms: CBP ${E.cbpRate(g.econ.population).toFixed(2)} per 100k on ${g.econ.population.toLocaleString()} people, under the ceiling less ${b0} builders → ${E.cbpFirms(g.econ.population, b0)}`);
  const want = E.apportion(N, Object.fromEntries(KINDS.map((k) => [k, T.deeds[k]])));
  const have = Object.fromEntries(KINDS.map((k) => [k, firms.filter((r) => r.capital === k).length]));
  check(KINDS.every((k) => have[k] === want[k] && P.seats[k] === want[k]),
    `seats by largest remainder: ${KINDS.filter((k) => have[k]).map((k) => `${k} ${have[k]}`).join(", ")}`);
  check(firms.every((r) => E.sourceOf(r) === r.capital), "every firm runs on the money it was dealt (sourceOf)");

  // ---- the deal: each deed where the running quotas put it
  const owner = new Map();
  for (const r of firms) for (const b of r.bbls) owner.set(b, r);
  const misplaced = T.rows.filter((row) => {
    const p = P.party[row.id], r = owner.get(row.id);
    return KINDS.includes(p) ? r?.capital !== p : r !== undefined;
  });
  const strays = [...owner.keys()].filter((b) => !(b in P.party));
  check(!misplaced.length && !strays.length, `every deed is where the quota dealt it (${owner.size} to firms, ${T.rows.length - owner.size} to holders)${misplaced.length ? `; ${misplaced.length} elsewhere` : ""}${strays.length ? `; ${strays.length} not in the stock` : ""}`);
  const byValue = (a, b) => b.v - a.v || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const seated = KINDS.filter((k) => P.seats[k]);
  const firmShare = (row) => { const f = E.foldShares(row.s, P.seats); return seated.reduce((a, k) => a + f[k], 0); };
  const cells = new Map();
  for (const row of T.rows) { const key = `${E.cbecsBand(row.sf)}:${row.k}`; (cells.get(key) ?? cells.set(key, []).get(key)).push(row); }
  let worst = 0;
  for (const cell of cells.values()) {
    cell.sort(byValue);
    let exp = 0, got = 0;
    for (const row of cell) {
      exp += row.v * firmShare(row);
      if (owner.has(row.id)) got += row.v;
      worst = Math.max(worst, Math.abs(got - exp) / cell[0].v);
    }
  }
  check(worst <= 1, `the firms together within one deed of their target in each of ${cells.size} cells (worst ${worst.toFixed(2)} of the cell's largest deed)`);
  const held = T.rows.filter((row) => owner.has(row.id)).sort(byValue);
  const kexp = {}, kgot = {};
  let kworst = 0;
  for (const row of held) {
    const f = E.foldShares(row.s, P.seats), fs = firmShare(row);
    kgot[owner.get(row.id).capital] = (kgot[owner.get(row.id).capital] ?? 0) + row.v;
    for (const k of seated) {
      kexp[k] = (kexp[k] ?? 0) + row.v * f[k] / fs;
      kworst = Math.max(kworst, Math.abs((kgot[k] ?? 0) - kexp[k]) / held[0].v);
    }
  }
  check(kworst <= 1, `each kind within one deed of its share of the firms' deeds, town-wide (worst ${kworst.toFixed(2)} of the largest)`);

  // ---- the seats themselves
  const empty = firms.filter((r) => !r.bbls.length);
  check(!empty.length, `every seat holds a book${empty.length ? ` (empty: ${empty.map((r) => r.name).join(", ")})` : ""}`);
  const miscast = firms.filter((r) => !CAST[r.capital].includes(r.profile) || r.profile === "slumlord"
    || (r.capital.startsWith("reit") && (r.classes?.length !== 1 || r.classes[0] !== SECTOR[r.profile])));
  check(!miscast.length, `cast as the design's table (never a slumlord; a REIT's mandate is its sector)${miscast.length ? `: ${miscast.map((r) => `${r.name} ${r.capital}/${r.profile}`).join(", ")}` : ""}`);
  check(new Set(firms.map((r) => r.name)).size === firms.length, "every firm has its own name");

  // ---- the money
  const loans = new Map();
  for (const x of Object.values(g.cityLoans ?? {})) loans.set(x.obligorId, (loans.get(x.obligorId) ?? 0) + x.balance);
  const mult = E.rivalCapitalMult(g.setup?.rivalCapital);
  const bad = firms.filter((r) => {
    const eq = r.basis - r.debt;
    return ![r.cash, r.debt, r.basis, eq].every(Number.isFinite) || r.cash < 0 || r.debt < 0 || eq < 0
      || Math.abs(r.debt - (loans.get(r.id) ?? 0)) > 1 || (r.uncalled ?? 0) !== 0
      || r.cash > E.SUCCESSOR_DRY_SHARE * mult * eq + 1
      || r.bbls.some((b) => !(parcels[b]?.bldgArea > 0) || parcels[b].class === "land");
  });
  check(!bad.length, `books, debt, cash and equity finite; debt is the loans on the record; no land, nothing uncalled; reserve under ${E.SUCCESSOR_DRY_SHARE} x equity${bad.length ? ` (off: ${bad.map((r) => r.name).join(", ")})` : ""}`);

  // ---- no dice: deal it again on a copy, every stream unmoved
  const h = structuredClone(g);
  h.rivals = []; h.cityLoans = {};
  const before = streams(h);
  const again = E.initRivals(h, parcels, Object.keys(parcels));
  check(streams(h) === before && again.length === N, `dealing draws nothing from the game's RNG (dealt again: ${again.length} firms, streams unmoved)`);

  // ---- the opening, printed
  const book = (k) => firms.filter((r) => r.capital === k).reduce((a, r) => a + r.basis, 0);
  const firmV = KINDS.reduce((a, k) => a + book(k), 0);
  const targetV = KINDS.reduce((a, k) => a + T.value[k], 0);
  const seatedV = T.rows.reduce((a, row) => a + row.v * KINDS.reduce((x, k) => x + E.foldShares(row.s, P.seats)[k], 0), 0);
  const top = Math.max(...T.rows.map((row) => row.v));
  check(Math.abs(firmV - seatedV) <= top, `the firms' share of the stock within one deed of the target: ${pct(firmV / stock)}% against ${pct(seatedV / stock)}% (${((firmV - seatedV) / top).toFixed(2)} of the largest deed, $${$M(top)}M)`);
  const debt = firms.reduce((a, r) => a + r.debt, 0), cash = firms.reduce((a, r) => a + r.cash, 0);
  console.log(`  firms hold ${pct(firmV / stock)}% of the $${$M(stock)}M stock (target ${pct(targetV / stock)}%, seated ${pct(seatedV / stock)}%) · ${owner.size} of ${T.rows.length} deeds · employer share ${pct(T.emp)}%`);
  console.log(`  books $${$M(firmV)}M · debt $${$M(debt)}M (${pct(debt / firmV)}% of book) · equity $${$M(firmV - debt)}M · reserve cash $${$M(cash)}M`);
  for (const k of KINDS) {
    if (!have[k]) continue;
    const fs = firms.filter((r) => r.capital === k), b = book(k), d = fs.reduce((a, r) => a + r.debt, 0);
    const tk = T.rows.reduce((a, row) => a + row.v * E.foldShares(row.s, P.seats)[k], 0);
    const prof = [...new Set(fs.map((r) => r.profile))].join("/");
    console.log(`    ${k.padEnd(17)}${String(have[k]).padStart(3)} · ${pct(b / firmV).padStart(5)}% of firm $ (target ${pct(tk / seatedV).padStart(5)}%) · book ${$M(b / fs.length).padStart(6)}M each · ltv ${pct(d / b).padStart(5)}% · ${prof} · ${fs.slice(0, 3).map((r) => r.name).join("; ")}${fs.length > 3 ? " ..." : ""}`);
  }
}

// ---- the street before the opportunity funds: no value-add seat, its share spread over the rest of its row
{
  process.env.BW_SIZE = "town";
  const c = loadCity(0, E.normalizeParcels);
  const g = E.newGame(SEED, JSON.parse(JSON.stringify(c.parcels)), undefined, { sourcedOpening: true, field: "prefunds" }, { citySize: "town", cityLots: c.bbls.length });
  const P = E.openingProbe.last, firms = g.rivals.filter((r) => !r.builderProf);
  check(!P.seats.value_add_fund && P.target.value.value_add_fund === 0 && !firms.some((r) => r.capital === "value_add_fund")
    && firms.length === KINDS.reduce((a, k) => a + P.seats[k], 0),
    `before the opportunity funds: no value-add money (${firms.length} firms: ${KINDS.filter((k) => P.seats[k]).map((k) => `${k} ${P.seats[k]}`).join(", ")})`);
}

// ---- and the default is today's opening, not this one
process.env.BW_SIZE = "hamlet";
const c = loadCity(0, E.normalizeParcels);
E.openingProbe.last = undefined;
const g0 = E.newGame(SEED, JSON.parse(JSON.stringify(c.parcels)), undefined, undefined, { citySize: "hamlet", cityLots: c.bbls.length });
check(!E.openingProbe.last && g0.rivals.every((r) => r.capital === undefined), "with the flag off the opening is today's (nothing dealt from the data, no firm labelled)");

console.log(fail ? `\ndealt-opening: ${fail} FAILED` : "\ndealt-opening: ok");
process.exit(fail ? 1 : 0);
