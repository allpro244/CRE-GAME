// WHO A HOLDER IS (month/holderlife.rs, month/life.rs).
//
// The scaled life table gives
// Chetty's life expectancy; deaths among the register's principals over ten
// years match the sum of their chances within two standard errors; heads'
// ages fall in the SCF bands; the couples share and children per family are
// the sources'; the holder's best plan (K_h) against its keep (month/
// holderfloor.rs holder_keep) by kind. Then the state: a new game anchors at
// its opening, a save without an anchor at its load month, a second load
// changes nothing, and reading lives writes nothing.
//
//   node test/holder-lives.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const pct = (x) => `${(100 * x).toFixed(1)}%`;

const loaded = loadCity(0, E.normalizeParcels);
const P = loaded.parcels;
const opening = E.firstListings(E.newGame(7919, P), P, loaded.bbls);
E.hold(opening);
// the same town's register on another seed, before anything has happened to it (its people and firms left out)
const { households, economy, ...town } = opening;
const onSeed = (seed) => ({ ...town, seed, month: 0, lifeAnchorM: 0, rivals: [] });

// ------------------------------------------------------------- the table
{
  for (const sex of ["m", "f"]) {
    const k = E.kappaOf(sex);
    let T = 0, Tr = 0;
    for (let a = 40; a < 120; a += 1 / 12) { T += E.survival(sex, a) / E.survival(sex, 40) / 12; Tr += E.survival(sex, a, true) / E.survival(sex, 40, true) / 12; }
    const want = sex === "m" ? 45.4 : 47.9;
    check(Math.abs(T - want) < 0.1 && k > 0 && k < 1, `${sex}: κ ${k.toFixed(3)} gives e40 ${T.toFixed(2)} (Chetty p90 ${want}); the SSA table alone ${Tr.toFixed(2)}`);
    // inverse survival round trip and the conditional draw
    let worst = 0;
    for (const a of [30, 55, 80]) for (const u of [0.01, 0.3, 0.7, 0.99]) {
      const t = E.deathAgeAfter(sex, a, u);
      worst = Math.max(worst, Math.abs(E.survival(sex, t) / E.survival(sex, a) - u));
    }
    check(worst < 1e-9, `${sex}: S(T)/S(a) = u for the conditional draw (worst ${worst.toExponential(1)})`);
    const b = E.deathAgeBetween(sex, 50, 70, 0.5);
    check(b > 50 && b < 70, `${sex}: a death known to fall between 50 and 70 is drawn inside them (${b.toFixed(1)})`);
  }
  const a1 = E.annuity([{ age: 60, sex: "f" }], 0.05), aj = E.annuity([{ age: 62, sex: "m" }, { age: 60, sex: "f" }], 0.05, "joint"), al = E.annuity([{ age: 62, sex: "m" }, { age: 60, sex: "f" }], 0.05, "last");
  check(aj < a1 && a1 < al && al < 20, `ā at 5%: joint ${aj.toFixed(2)} < single ${a1.toFixed(2)} < last survivor ${al.toFixed(2)}`);
}

// ------------------------------------------------------------- the register's people (many seeds, no game)
{
  const H = 120;
  let obs = 0, exp = 0, varr = 0, fam = 0, couples = 0, kids = 0, heads = 0;
  const bands = [[25, 35, 0.09], [35, 45, 0.14], [45, 55, 0.175], [55, 65, 0.235], [65, 75, 0.23], [75, 90, 0.13]];
  const inBand = bands.map(() => 0);
  const forms = {};
  let holders = 0, t0 = performance.now();
  for (let seed = 1; seed <= 40; seed++) {
    const s = onSeed(seed);
    E.reading(s, () => { for (const h of E.register(s, P)) {
      holders++;
      const L = E.livesOf(s, h);
      forms[L.form] = (forms[L.form] ?? 0) + 1;
      for (const p of [...L.principals, ...L.heirs]) {
        if (p.bornM > 0 || p.diedM <= 0) continue; // alive at the anchor
        const a = -p.bornM / 12;
        const q = 1 - E.survival(p.sex, a + H / 12) / E.survival(p.sex, a);
        exp += q; varr += q * (1 - q);
        if (p.diedM < H) obs++;
      }
      if (L.form === "family") {
        fam++;
        if (L.principals.some((p) => p.role === "spouse")) couples++;
        kids += L.heirs.length;
        const head = L.principals[0];
        if (head && h.id[0] !== "x") {
          heads++;
          const age = -head.bornM / 12;
          const i = bands.findIndex(([lo, hi]) => age >= lo && age < hi);
          if (i >= 0) inBand[i]++;
        }
      }
    } });
  }
  const ms = performance.now() - t0;
  console.log(`  ${holders} holders over 40 seeds in ${ms.toFixed(0)} ms; forms ${JSON.stringify(forms)}`);
  const se = Math.sqrt(varr);
  check(Math.abs(obs - exp) <= 2 * se, `deaths in ten years: ${obs} against Σq ${exp.toFixed(1)} (2 SE ${(2 * se).toFixed(1)})`);
  let bandOk = true;
  const line = bands.map(([lo, hi, w], i) => {
    const sh = inBand[i] / heads, sd = Math.sqrt(w * (1 - w) / heads);
    if (Math.abs(sh - w) > 3 * sd) bandOk = false;
    return `${lo}-${hi} ${pct(sh)}/${pct(w)}`;
  }).join(", ");
  check(bandOk, `family heads by age against SCF (within 3 SE): ${line}`);
  const cs = couples / fam, cse = Math.sqrt(0.75 * 0.25 / fam);
  check(Math.abs(cs - 0.75) <= 3 * cse, `couples ${pct(cs)} of ${fam} families (SCF ${pct(0.75)})`);
  const kpf = kids / fam;
  check(Math.abs(kpf - 1.95) < 0.15, `children per family ${kpf.toFixed(2)} (CPS 2022 women 40-50: 1.95)`);
  check((forms.estate ?? 0) + (forms.trust ?? 0) + (forms.settled ?? 0) > 0 && (forms.llc ?? 0) > (forms.general_partnership ?? 0),
    "estates split into administration, trust and settled; most partnerships are LLCs (SOI)");
}

// ------------------------------------------------------------- the lock-in from lives (8.06)
{
  // The share of a deferred gain's tax a keeper expects to pay, λs·ā(r+λs):
  // under the sale-only share λs/(λs+r) (a death can only wipe it), and lower
  // for older families (their step-up is nearer), by head's age band.
  const r = 0.07, ls = E.lambdaSale(), cap = ls / (ls + r);
  const young = [], old = [];
  let over = 0, n = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const s = onSeed(seed);
    E.reading(s, () => { for (const h of E.register(s, P)) {
      if (h.kind !== "local") continue;
      const x = E.lockInShare(s, h, r);
      if (x === null) continue;
      n++;
      if (x > cap + 1e-9) over++;
      const head = E.livesOf(s, h).principals[0];
      const age = -head.bornM / 12;
      if (age < 50) young.push(x); else if (age >= 75) old.push(x);
    } });
  }
  const mean = (a) => a.reduce((p, q) => p + q, 0) / Math.max(1, a.length);
  check(n > 100 && over === 0, `lock-in share under the sale-only ${cap.toFixed(3)} for all ${n} families`);
  check(mean(young) > mean(old), `older families expect to pay less of a deferred gain: under 50 ${mean(young).toFixed(3)}, 75 and over ${mean(old).toFixed(3)}`);
}

// ------------------------------------------------------------- a town: K_h against the holder's keep
{
  const g = opening;
  check(g.lifeAnchorM === 0, "a new game anchors its holders' lives at the opening");
  const before = JSON.stringify(g);
  const held = E.checkpoint(g);
  const by = {};
  let n = 0;
  E.reading(g, () => { for (const bbl of loaded.bbls.filter((_, i) => i % 9 === 0)) {
    const rec = E.resolveRec(P, g, bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    const h = E.holderOf(g, P, bbl);
    if (!h || h.kind === "lender") continue;
    const hv = E.holderView(g, rec, bbl, h.id);
    if (!hv) continue;
    const kp = E.holderKeepPlan(g, P, h, rec, hv.view);
    const today = E.holderKeep(g, h, hv.view).K;
    if (!kp || !(today > 0)) continue;
    n++;
    (by[h.kind] ??= []).push(kp.value / today);
    E.datedNeeds(g, h); E.estateDeathM(g, h); E.situationCard(g, rec, bbl, h);
  } });
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  console.log(`  K_h / the holder's keep, median by kind: ${Object.entries(by).map(([k, a]) => `${k} ${med(a).toFixed(2)} (n ${a.length})`).join(", ")}`);
  check(n > 20 && Object.values(by).flat().every(Number.isFinite), `${n} deeds priced on the holder's own plans, every K_h finite`);
  check(E.heldText() === held && JSON.stringify(g) === before, "reading lives, minds, plans and situations writes nothing to the game");

  // saves: one without an anchor anchors at its load month; a second load is a no-op
  const old = structuredClone(g);
  delete old.lifeAnchorM;
  old.month = 30;
  const once = E.migrateSaveState(old);
  check(once.lifeAnchorM === 30, "a save from before lives anchors at its load month");
  const again = E.migrateSaveState(structuredClone(once));
  check(again.lifeAnchorM === 30 && JSON.stringify(again.holderLife) === JSON.stringify(once.holderLife), "a second load changes nothing");
}

if (bad) { console.log(`\nholder-lives: ${bad} FAILED`); process.exit(1); }
console.log("\nholder-lives: all clear");
