// SUCCESSION: what a firm does when its founders have gone (competitor rebuild step 9.12, corporate.rs).
//   pnpm engine && node test/succession.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};
const { parcels } = loadCity(0, E.normalizeParcels);
const Y0 = E.START_YEAR;

// The source: no sheet, no hash, no die.
{
  const src = readFileSync(join(HERE, "..", "engine-rs", "src", "month", "corporate.rs"), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join("\n");
  ok("corporate.rs reads no old firm field", !/\.(sheet|profile|rules)\b/.test(src));
  ok("corporate.rs draws nothing", src.includes("fn succession(") && !/\b(hash01|rng|rrange|hash_normal|draw)\s*\(/.test(src));
}

/** A new game at a January ten years in, every firm's founders retired, the firm's chart set by `eqHist`. */
function setup(seed = 12007) {
  // (dealt whole: before its leases are on record a building is worth more or less by who holds it, mark.rs off_roll)
  const g = E.firstListings(E.newGame(seed, parcels), parcels, Object.keys(parcels));
  g.month = 120;
  E.ensureMinds(g);
  // every firm marked at this month, on none of the appraisals it opened with ten years ago, and a flat chart: the
  // street's return is nothing
  for (const r of E.livingRivals(g)) { delete r.marks; r.aum = Math.round(E.markRival(g, parcels, r).aum); chart(g, r, 1); }
  return g;
}
const retire = (g, r) => { for (const p of r.mind.people) p.born = Y0 + Math.floor(g.month / 12) - E.RETIRE_AGE - 1; };
/** A chart: equity `k` times today's ten years ago (k < 1 grew, k > 1 shrank). */
const chart = (g, r, k) => { r.eqHist = [[g.month / 12 - 10, Math.max(1, E.eqOf(g, r)) * k], [g.month / 12 - 5, Math.max(1, E.eqOf(g, r)) * k]]; };
const capital = (r) => E.sourceOf(r);
const familyFirm = (r) => capital(r) === "family_office";
const SPONSOR = ["value_add_fund", "opportunity_fund", "land_fund", "syndicator", "merchant_builder"];

{
  // Founders in their seats: nothing happens; retired: the case comes, once.
  const g = setup();
  const live = E.livingRivals(g);
  const gone = new Set(live.filter((r) => E.foundersGone(g, r)).map((r) => r.id));
  const key = (r) => JSON.stringify([r.genM, r.runOffM, r.failedM, r.soldToM]);
  const before = new Map(live.map((r) => [r.id, key(r)]));
  E.tickCorporate(g, parcels);
  ok("founders in their seats: no succession", live.every((r) => gone.has(r.id) || key(r) === before.get(r.id)), `${live.length - gone.size} firms`);
  ok("every firm whose founders have gone faced its case", live.every((r) => !gone.has(r.id) || [r.genM, r.runOffM, r.failedM, r.soldToM].includes(g.month)),
    `${gone.size} firms ten years in`);
  const inst = live.find((r) => !gone.has(r.id) && ["core_open_end", "reit_listed", "pension_sma", "cross_border"].includes(capital(r)) && !familyFirm(r));
  if (inst) {
    retire(g, inst);
    ok("the founders have gone", E.foundersGone(g, inst));
    const names = inst.mind.people.map((p) => p.name).join();
    E.tickCorporate(g, parcels);
    ok("an institution is perpetual: new people take the seats", inst.genM === g.month && inst.failedM === undefined && inst.runOffM === undefined
      && inst.mind.people.every((p) => p.joinedM === g.month && Y0 + 10 - p.born < E.RETIRE_AGE) && inst.mind.people.map((p) => p.name).join() !== names,
    inst.mind.people.map((p) => `${p.name} ${Y0 + 10 - p.born}`).join(", "));
    ok("and the case does not come again until they go", !E.foundersGone(g, inst));
  } else ok("an institution on the roster", false);
}

{
  // A sponsor with a record that beat the street, credit open: sold to an institution — where the trade gains
  // (corporate.rs gain_from_trade: the institution's values for the deeds, less the costs, over the sponsor's own keep
  // values). Since #1105 a street building ages with the clock (value.ts unrecordedCondIdx), and this fixture jumps a
  // new game ten years with no work on record: measured, every sponsor's deeds read ten years worn and no pension
  // values them above the sponsor's keep (Ockenden Realty: $6.5M against $17.4M), so none is sold. The sponsor with
  // a gain is taken where there is one; where there is none the check is that none is sold.
  const g = setup();
  g.econ.creditIdx = 1.1;
  const cands = E.livingRivals(g).filter((x) => SPONSOR.includes(capital(x)) && !familyFirm(x) && !x.stressMs && E.eqOf(g, x) > 0)
    .sort((a, b) => E.eqOf(g, a) - E.eqOf(g, b));
  const gains = (x) => E.gainFromTrade(g, parcels, x);
  const r = cands.find(gains) ?? cands[0];
  if (r) {
    const gain = gains(r);
    chart(g, r, 0.05);
    retire(g, r);
    const left = E.poolLeft(g, "endowment") + E.poolLeft(g, "pension"), nav = E.eqOf(g, r);
    E.succession(g, parcels, r);
    if (left >= nav && gain) {
      ok("sold to an institution", r.soldToM === g.month && r.capital === "pension_sma" && r.mind.capital === "pension_sma" && r.failedM === undefined,
        `${r.name}, equity ${Math.round(nav)}, pools ${Math.round(left)}`);
      ok("the pools paid its equity", Math.abs(E.poolLeft(g, "endowment") + E.poolLeft(g, "pension") - (left - nav)) <= 1);
      ok("the institution's leverage", r.targetLtv <= 0.40 + 1e-9 && r.mind.horizon.kind === "indefinite");
    } else if (left >= nav) ok("no gain from trade for any institution: not sold", r.soldToM === undefined, `${cands.length} sponsors, ${r.name} first`);
    else ok("no money for the platform: not sold", r.soldToM === undefined);
  } else ok("a sponsor on the roster", false);
}

{
  // A sponsor whose record lost money, credit shut: no sale, no raise; a merger at NAV, or a run-off.
  const g = setup();
  g.econ.creditIdx = 0.9;
  const cands = E.livingRivals(g).filter((x) => SPONSOR.includes(capital(x)) && !familyFirm(x) && x.bbls.length);
  let merged = 0, ran = 0;
  for (const r of cands) {
    const into0 = new Map(E.livingRivals(g).map((x) => [x.id, E.eqOf(g, x)]));
    chart(g, r, 40);
    retire(g, r);
    const nav = Math.max(0, E.eqOf(g, r));
    ok(`${r.name}: its successors could not raise`, E.nextTeamWeight(g, r) < 0.25);
    E.succession(g, parcels, r);
    if (r.endReason === "absorbed") {
      merged++;
      const into = g.rivals.find((x) => x.id === r.takenOverBy);
      const gain = E.eqOf(g, into) - into0.get(into.id);
      ok(`${r.name} merged into ${into.name} at its equity`, Math.abs(gain - nav) <= Math.max(2, 0.02 * nav), `NAV ${Math.round(nav)}, taker's equity +${Math.round(gain)}`);
    } else {
      ran++;
      ok(`${r.name} runs off`, r.runOffM === g.month && r.failedM === undefined && E.dealRoom(g, r) === 0 && r.sellByM !== undefined && r.sellByM >= g.month
        && (r.uncalled === undefined || r.fundEndM === g.month));
    }
    if (merged && ran) break;
  }
  ok("some sponsor reached a merger or a run-off", merged + ran > 0, `${merged} merged, ${ran} ran off`);
}

{
  // Heirs: keep a family firm that matched the street, sell up one that did not.
  const g = setup();
  const fams = E.livingRivals(g).filter((x) => familyFirm(x) || ["private_operator", "developer_owner"].includes(capital(x)));
  if (fams.length >= 2) {
    const [a, b] = fams;
    chart(g, a, 0.05); chart(g, b, 40);
    retire(g, a); retire(g, b);
    E.tickCorporate(g, parcels);
    ok("the heirs keep a firm that beat the street", a.genM === g.month && a.runOffM === undefined && a.failedM === undefined);
    ok("and sell one that did not (or keep the buildings, wound up in kind)", (b.runOffM === g.month && b.sellByM === E.heirsSellByM(g, b) && E.dealRoom(g, b) === 0) || (b.failedM === g.month && b.endReason === "retired"), `runOff ${b.runOffM} sellBy ${b.sellByM} vs ${E.heirsSellByM(g, b)} room ${E.dealRoom(g, b)} failed ${b.failedM} ${b.endReason}`);
  } else ok("two family firms on the roster", false);
}

console.log(fails ? `\n${fails} FAILED` : "\nall clear");
process.exit(fails ? 1 : 0);
