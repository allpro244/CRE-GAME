// WHO PAYS THE GAINS TAX ON THE TAPE (step 5 PR11: the firm parity tax).
//
//   pnpm engine && node tools/firm-tax-probe.mjs
//   ENGINE=/other/tree/test/.engine.mjs node tools/firm-tax-probe.mjs     the same on another build
//   SEEDS=550991,12007 MONTHS=60 ...                                     the defaults
//
// Runs the reference city with no player and reads the money audit's legs
// (types.ts mleg) of the states the run keeps: every firm sale (a "sale" leg
// on a firm's account), the gains tax each one paid (the "tax" leg its
// settlement books right after the sale and the loan payoff, rivals.ts
// firmSells), by the firm's tax status (holderFloor.ts capitalTaxStatus, written
// out here so the tool reads a build from before it), and every private
// holder's closing and the tax it paid (streetLoans.ts ownerCloses). A
// measurement: it changes nothing in the game.
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const ENGINE = process.env.ENGINE ?? join(HERE, "..", "test", ".engine.mjs");
if (!process.env.ENGINE) (await import(pathToFileURL(join(HERE, "..", "test", "fresh.mjs")).href)).assertFreshBundle();
const E = await import(pathToFileURL(ENGINE).href);
const { loadCity } = await import(pathToFileURL(join(HERE, "..", "test", "city.mjs")).href);

const SEEDS = (process.env.SEEDS ?? "550991,12007").split(",").map(Number);
const MONTHS = Number(process.env.MONTHS ?? 60);
const STATUS = {
  pension_sma: "exempt", core_open_end: "reit", reit_listed: "reit", reit_nontraded: "reit",
  value_add_fund: "partnership", opportunity_fund: "partnership", land_fund: "partnership",
  family_office: "individual", syndicator: "individual", private_operator: "individual", developer_owner: "individual",
  merchant_builder: "corporate", owner_user: "corporate", cross_border: "corporate",
};
const statusOf = (r) => STATUS[r.mind?.capital ?? E.sourceOf(r)] ?? "?";
const M = (x) => `$${(x / 1e6).toFixed(2)}M`;

const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
E.moneyProbe.on = true;
E.moneyProbe.onMonth = (s) => E.mcut(s);
const all = { firm: {}, holder: { sales: 0, taxed: 0, tax: 0, price: 0 } };
for (const seed of SEEDS) {
  const parcels = JSON.parse(JSON.stringify(P0));
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  const firm = {}, holder = { sales: 0, taxed: 0, tax: 0, price: 0 };
  const status = new Map();
  const t0 = Date.now();
  for (let m = 0; m < MONTHS; m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: Math.max(g.cash, 6e6) };
    for (const r of g.rivals ?? []) status.set(`rival:${r.id}`, statusOf(r));
    E.moneyProbe.legs = [];
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    for (const r of g.rivals ?? []) if (!status.has(`rival:${r.id}`)) status.set(`rival:${r.id}`, statusOf(r));
    const valid = E.mancestry(g);
    const legs = E.moneyProbe.legs.filter((l) => valid.has(l.s));
    E.moneyProbe.legs = [];
    const prev = new Map();
    for (const l of legs) {
      const key = `${l.a}`;
      const p = prev.get(key) ?? [];
      if (l.a.startsWith("rival:")) {
        const st = status.get(l.a) ?? "?";
        const row = (firm[st] ??= { sales: 0, price: 0, taxed: 0, tax: 0 });
        if (l.cat === "sale" && l.f === "cash") { row.sales++; row.price += l.d; }
        if (l.cat === "tax" && l.cp === "x:tax" && (p[0] === "sale" || (p[0] === "repay" && p[1] === "sale"))) { row.taxed++; row.tax += -l.d; }
      } else if (l.a.startsWith("holder:") && l.f === "cash") {
        if (l.cat === "saleCosts") holder.sales++;
        if (l.cat === "sale") holder.price += l.d;
        if (l.cat === "tax" && l.cp === "x:tax") { holder.taxed++; holder.tax += -l.d; }
      }
      prev.set(key, [l.cat, ...p].slice(0, 2));
    }
  }
  const sec = ((Date.now() - t0) / 1000).toFixed(0);
  console.log(`\nseed ${seed}, ${MONTHS} months (${sec}s), firms alive ${(g.rivals ?? []).filter((r) => r.failedM === undefined).length}`);
  console.log(`  ${"firm status".padEnd(12)} ${"sales".padStart(6)} ${"price".padStart(11)} ${"taxed".padStart(6)} ${"gains tax".padStart(10)} ${"tax/price".padStart(9)}`);
  for (const [st, r] of Object.entries(firm).sort()) {
    console.log(`  ${st.padEnd(12)} ${String(r.sales).padStart(6)} ${M(r.price).padStart(11)} ${String(r.taxed).padStart(6)} ${M(r.tax).padStart(10)} ${(r.price > 0 ? (100 * r.tax / r.price).toFixed(1) + "%" : "-").padStart(9)}`);
    const a = (all.firm[st] ??= { sales: 0, price: 0, taxed: 0, tax: 0 });
    for (const k of Object.keys(a)) a[k] += r[k];
  }
  console.log(`  holders: ${holder.sales} closings, ${M(holder.price)} of price, ${holder.taxed} paid tax, ${M(holder.tax)} (${holder.price > 0 ? (100 * holder.tax / holder.price).toFixed(1) : "0"}% of price)`);
  for (const k of Object.keys(all.holder)) all.holder[k] += holder[k];
}
const tot = Object.values(all.firm).reduce((a, r) => ({ sales: a.sales + r.sales, price: a.price + r.price, tax: a.tax + r.tax }), { sales: 0, price: 0, tax: 0 });
console.log(`\nall seeds: firm sales ${tot.sales} (${M(tot.price)}), gains tax ${M(tot.tax)}; ` + Object.entries(all.firm).sort().map(([st, r]) => `${st} ${r.sales}/${M(r.tax)}`).join(", "));
console.log(`all seeds: holder closings ${all.holder.sales}, tax ${M(all.holder.tax)}`);
