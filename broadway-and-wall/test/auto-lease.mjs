// AUTO-LEASE — ONE RULE: is this lease worth more than waiting for the next one?
//
//   pnpm engine && node test/auto-lease.mjs
//
// The desk (engine/leasing.ts autoAccept) signs a letter whose net effective
// is at or over
//     accept = askNE x (1 + i)^-T  -  carry x A(T) / A(term)
// where askNE is the owner's own ask with the street's package, T the months
// to the next letter, i the owner's cost of money, carry the bills on the
// empty feet. Two optional caps (free rent, fit-out) in months of rent per
// year of term. What this asserts:
//   - a letter at the owner's ask is always signed (any posture, any cut)
//   - the owner's cut ask is the target, not the market (playtest 2026-12-07:
//     a 15% cut still judged its one tenant against market and passed)
//   - the accept rent falls as the space sits empty, and falls further in distress
//   - nothing signs under the accept line in force that month
//   - nothing signs over a cap; every letter is settled the month it lands
//   - a pass says what the desk would take
//   - over 36 months on a building, never under the rule (ask at market, ask
//     cut 15%, owner in default)
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
console.log("\nAUTO-LEASE — one rule, two caps\n");

const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
let g0 = E.firstListings(E.newGame(9001, parcels, 80_000_000), parcels, bbls);
let bbl = null;
for (const minSf of [8_000, 1]) {
  for (const L of g0.listings ?? []) {
    const rec = E.resolveRec(parcels, g0, L.bbl);
    if (!rec || rec.class === "land" || rec.class === "multifamily" || L.ask > g0.cash || !(rec.bldgArea >= minSf)) continue;
    const r = E.executePurchase(g0, parcels, L.bbl, L.ask, "cash", false, 1);
    if (!r.err) { g0 = r.s; bbl = L.bbl; break; }
  }
  if (bbl) break;
}
if (!bbl) throw new Error("no commercial building");
const rec = E.resolveRec(parcels, g0, bbl);
const use = rec.class === "retail" ? "retail" : rec.class === "industrial" ? "industrial" : "office";
g0.holdings[bbl].tenants = [];
g0.lois = [];
g0.asks = [];
g0.cash = Math.max(g0.cash, 50_000_000);
// (no space under 2,000 sf, the smallest suite a building is cut to, is let: tables.rs COMMERCIAL_SUITE_MIN)
const suite = Math.min(Math.round(rec.bldgArea * 0.5), Math.max(2000, Math.round(rec.bldgArea * 0.2)));
console.log(`  ..    ${rec.address}: ${use}, ${Math.round(rec.bldgArea).toLocaleString()} sf\n`);

const letter = (g, id, over) => {
  const ask = E.currentAskPsfYr(rec, g.econ, g.holdings[bbl], use);
  return {
    id, bbl, kind: "new", use, name: `Tenant ${id}`, sector: "tech", credit: 1, sf: suite,
    rentPsf: +ask.toFixed(2), termM: 60, tiPsf: 0, freeM: 0, net: true,
    expiresM: g.month + 3, arrivedM: g.month, ...over,
  };
};
const reseed = (g, seed) => { if (g.streams) g.streams.econ = (g.streams.econ ?? g.rng) ^ (seed * 2654435761); else g.rng ^= seed * 2654435761; };
const run = (setup, l, seed) => {
  let g = structuredClone(g0);
  if (seed !== undefined) reseed(g, seed);
  setup?.(g);
  g.lois = [l(g)];
  return E.setAutoLease(g, parcels, bbl, true);
};
const signed = (g) => g.news.find((x) => x.text.startsWith("Auto-lease signed"));
const passed = (g) => g.news.find((x) => x.text.startsWith("Auto-lease passed"));
const ruleOf = (g, l) => E.autoAccept(g, rec, g.holdings[bbl], l);
// a letter at the street's package on the building's own ask, at a share of it
const atAsk = (g, id, share = 1, over = {}) => {
  const l = letter(g, id, {});
  const pkg = E.streetPackage(g, rec, g.holdings[bbl], l);
  return { ...l, rentPsf: +(l.rentPsf * share * pkg.faceMid).toFixed(2) + 0.01, tiPsf: Math.floor(pkg.tiMid), freeM: Math.floor(pkg.freeMid), ...over };
};

// 1. A LETTER AT THE OWNER'S ASK IS ALWAYS SIGNED
{
  let n = 0, ok = 0;
  for (const pct of [-30, -15, 0, 10, 25]) {
    const g = run((g) => { g.holdings[bbl].stance = E.askStanceOfPct(pct); }, (g) => atAsk(g, 100 + n), 1 + n);
    n++;
    if (signed(g)) ok++;
    else console.log(`  ..    ask ${pct}%: ${passed(g)?.text ?? "no answer"}`);
  }
  check(ok === n, `a letter at the owner's ask, with the street's package, is signed at every posture (${ok} of ${n})`);
}

// 2. THE CUT ASK IS THE TARGET: a tenant at 86% of market on a building asking
//    15% under market is signed
{
  const mkt = E.currentAskPsfYr(rec, g0.econ, { ...g0.holdings[bbl], stance: 0 }, use);
  const at86 = (g) => {
    const own = E.currentAskPsfYr(rec, g.econ, g.holdings[bbl], use);
    return atAsk(g, 200, (mkt * 0.86) / own);
  };
  const cut = run((g) => { g.holdings[bbl].stance = E.askStanceOfPct(-15); }, at86, 5);
  check(!!signed(cut), `ask cut 15%: a tenant at 86% of market is signed${signed(cut) ? "" : ` (${passed(cut)?.text ?? "no answer"})`}`);
}

// 3. THE ACCEPT RENT FALLS AS THE SPACE SITS EMPTY, AND IN DISTRESS
{
  const at = (dark, distress) => {
    const g = structuredClone(g0);
    g.holdings[bbl].darkMs = dark;
    if (distress) g.cash = -1;
    return ruleOf(g, letter(g, 300, {}));
  };
  const r0 = at(0), r12 = at(12), r24 = at(24), rD = at(24, true);
  console.log(`  ..    accept: fresh $${r0.acceptNE.toFixed(2)} (T ${r0.waitM.toFixed(0)} mo) · 12 dark $${r12.acceptNE.toFixed(2)} (T ${r12.waitM.toFixed(0)}) · 24 dark $${r24.acceptNE.toFixed(2)} (T ${r24.waitM.toFixed(0)}) · in distress $${rD.acceptNE.toFixed(2)} (${rD.ratePct.toFixed(1)}%) · ask nets $${r0.askNE.toFixed(2)}`);
  check(r0.acceptNE <= r0.askNE + 1e-9, "the accept line is never over the ask");
  check(r0.waitM < r12.waitM && r12.waitM < r24.waitM, `months to the next letter grow with months dark and no letters (${r0.waitM.toFixed(1)} -> ${r12.waitM.toFixed(1)} -> ${r24.waitM.toFixed(1)})`);
  check(r0.acceptNE > r12.acceptNE && r12.acceptNE > r24.acceptNE, "the accept rent falls month by month as the space sits empty");
  check(rD.acceptNE < r24.acceptNE, "an owner in distress takes less (money costs more)");
}

// 4. NOTHING SIGNS UNDER THE RULE; EVERY LETTER IS SETTLED THE MONTH IT LANDS
{
  let n = 0, s = 0, under = 0, open = 0, why = 0;
  for (let i = 0; i < 80; i++) {
    const g = run((g) => { g.holdings[bbl].stance = E.askStanceOfPct((i % 3 - 1) * 10); g.holdings[bbl].darkMs = (i % 4) * 8; },
      (g) => atAsk(g, 400 + i, 0.5 + 0.01 * i, { tiPsf: (i % 5) * 5, freeM: i % 4 }), 40 + i);
    n++;
    if (g.lois.length) open++;
    const e = (g.autoLeaseLog ?? []).find((x) => x.v === "signed");
    if (e) { s++; if (e.deal + 0.005 < e.floor) under++; }
    const p = passed(g);
    if (p && /auto-lease takes \$[\d.]+\/sf or better today/.test(p.text)) why++;
  }
  check(under === 0, `${s} of ${n} letters at 50-129% of the ask signed; none under the accept line that month (${under} under)`);
  check(open === 0, `every letter settled the month it landed (${open} left on the desk)`);
  check(why > 0, `a pass says what the desk takes today (${why} passes name it)`);
}

// 5. THE CAPS: nothing signs over them; a letter over one is countered inside it
{
  let n = 0, s = 0, overFree = 0, overTi = 0;
  for (let i = 0; i < 60; i++) {
    const caps = { free: 0.5 + 0.1 * (i % 6), ti: 0.3 + 0.1 * (i % 5) };
    const termM = 36 + 12 * (i % 6);
    const g = run((g) => { g.autoCaps = caps; },
      (g) => letter(g, 500 + i, {
        termM, freeM: Math.round((termM / 12) * (0.5 + 0.25 * (i % 5))),
        tiPsf: Math.round(E.currentAskPsfYr(rec, g.econ, g.holdings[bbl], use) / 12 * (0.2 + 0.2 * (i % 4)) * termM / 12),
      }), 70 + i);
    n++;
    const t = g.holdings[bbl].tenants.find((x) => x.name === `Tenant ${500 + i}`);
    const line = signed(g);
    if (!line || !t) continue;
    s++;
    const lim = E.autoCapLimits(caps, { termM, rentPsf: Number(line.text.match(/sf at \$([\d.]+)\/sf/)?.[1]) });
    const free = Math.max(0, (t.freeUntilM ?? t.startM) - t.startM);
    const ti = Number(line.text.match(/\$(\d+)\/sf TI/)?.[1] ?? 0);
    if (free > lim.freeM) overFree++;
    if (ti > Math.ceil(lim.tiPsf)) overTi++;
  }
  check(overFree === 0 && overTi === 0, `caps: ${s} of ${n} letters signed, none over the free-rent or fit-out cap (${overFree} over free, ${overTi} over fit-out)`);
  check(s > 0, "some tenants take the package trimmed to the caps");
  const b = E.setBuildingAutoCaps(structuredClone(g0), parcels, bbl, { free: 0.3 });
  const both = E.autoCapsOf({ ...b, autoCaps: { free: 1.2, ti: 0.4 } }, b.holdings[bbl]);
  check(both.free === 0.3 && both.ti === 0.4, "a building's own cap overrides the firm's; the other falls back to it");
  const r = E.setAutoCaps(structuredClone(g0), parcels, { free: 3.7, ti: -1 });
  check(r.autoCaps.free === 2 && r.autoCaps.ti === undefined, "caps hold to 0-2 in tenths; a negative lifts it");
}

// 6. THIRTY-SIX MONTHS ON THE BUILDING, THREE OWNERS (the playtest's three runs)
{
  const workout = (g) => ({ bbl, lender: "test", startM: g.month, stage: "notice", cause: "arrears" });
  for (const [name, setup] of [
    ["ask at market", (g) => { g.holdings[bbl].stance = 0; }],
    ["ask cut 15%", (g) => { g.holdings[bbl].stance = E.askStanceOfPct(-15); }],
    ["owner in default", (g) => { g.holdings[bbl].stance = 0; g.workouts = { ...(g.workouts ?? {}), [bbl]: workout(g) }; }],
  ]) {
    let g = structuredClone(g0);
    setup(g);
    g = E.setAutoLease(g, parcels, bbl, true);
    const all = [];
    for (let m = 0; m < 36; m++) {
      g = E.advanceMonth(g, parcels, bbls, adjacency);
      if (g.gameOver) g = { ...g, gameOver: null, cash: 5e7 };
      if (name === "owner in default") (g.workouts ??= {})[bbl] ??= workout(g);
      for (const x of g.autoLeaseLog ?? []) if (x.bbl === bbl && x.m === g.month) all.push(x);
    }
    const sg = all.filter((x) => x.v === "signed");
    const under = sg.filter((x) => x.deal + 0.005 < x.floor).length;
    const leased = g.holdings[bbl]?.tenants.reduce((a, t) => a + t.sf, 0) ?? 0;
    check(under === 0, `${name}: ${sg.length} signed, ${all.filter((x) => x.v === "passed").length} passed, ${all.filter((x) => x.v === "walked").length} walked in 36 months; none under the rule; ${Math.round(100 * leased / Math.max(1, E.rentableSf(rec)))}% let`);
  }
}

console.log(bad ? `\n${bad} FAILED\n` : "\nall OK\n");
process.exit(bad ? 1 : 0);
