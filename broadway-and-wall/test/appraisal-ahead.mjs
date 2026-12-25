// RS_TYPED=<typed build> node test/appraisal-ahead.mjs [--say]
// JANUARY'S APPRAISAL, SAID DURING THE YEAR (FINDINGS_FIRST_TIME_PLAYER.md). Buildings are bought and held for three
// years. Each month the engine is asked what January would strike today; in January that is held to what it struck: how
// far off the estimate was in June, September and December, whether a large fall was seen coming, and that the parts it
// is told in (market, leases, condition, price paid) add up to the change.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rsEngine, typedDir } from "./rs-engine.mjs";
import { loadCity, appWhere } from "./city.mjs";

const SEEDS = (process.env.SEEDS ?? "4242,12007,31337").split(",").map(Number), say = process.argv.includes("--say");
const mid = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

async function runSeed(seed) {
  const E = await rsEngine(), city = loadCity(), { parcels, adjacency } = city, bbls = Object.keys(parcels), out = [];
  let g = E.firstListings(E.newGame(seed, parcels, 120e6, undefined, appWhere(city)), parcels, bbls), n = 0;
  for (const li of g.listings) {
    const rec = E.resolveRec(parcels, g, li.bbl);
    if (n >= 12 || !rec || rec.class === "land" || !(rec.bldgArea > 0) || li.halfBuilt || li.ask > 8e6) continue;
    const r = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
    if (!r.err) { g = r.s; n++; }
  }
  const value = () => Object.fromEntries(Object.values(g.holdings).map((h) => [h.bbl, E.ownedHoldingValue(g, parcels, h)]));
  for (let y = 0; y < 3; y++) {
    const est = {};
    let was = {};
    for (let k = 0; k < 12; k++) {
      if (g.month % 12 !== 0 || k) {
        const rows = E.nextAppraisals(g, parcels);
        for (const r of rows) if (r.why) assert.ok(Math.abs(r.why.market + r.why.income + r.why.condition + r.why.paid - (r.to - r.from)) <= 3, `${r.bbl}: ${JSON.stringify(r)}`);
        was = value();
        if ([5, 8, 11].includes(g.month % 12)) est[g.month % 12] = Object.fromEntries(Object.entries(was).map(([b, v]) => [b, rows.find((r) => r.bbl === b)?.to ?? v]));
      }
      g = E.advanceMonth(g, parcels, bbls, adjacency);
      if (g.month % 12 === 0) break;
    }
    const now = value();
    for (const b of Object.keys(now)) {
      if (was[b] === undefined) continue;
      const w = g.holdings[b].yrWhy;
      if (w) { assert.equal(w.from, Math.round(was[b]), `${b}: told against what it was carried at`); assert.ok(Math.abs(w.market + w.income + w.condition + w.paid - (now[b] - w.from)) <= 3, `${b}: ${JSON.stringify(w)} against ${now[b]}`); }
      out.push({ seed, y, bbl: b, was: was[b], now: now[b], jun: est[5]?.[b], sep: est[8]?.[b], dec: est[11]?.[b], why: w ?? null });
    }
  }
  return out;
}

if (process.env.APPR_CHILD) process.stdout.write(JSON.stringify(await runSeed(SEEDS[0])));
else {
  process.env.RS_TYPED = typedDir();
  const out = (await Promise.all(SEEDS.map((seed) => new Promise((yes, no) => {
    const ch = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, SEEDS: String(seed), APPR_CHILD: "1" }, stdio: ["ignore", "pipe", "inherit"] });
    let text = ""; ch.stdout.on("data", (d) => { text += d; });
    ch.on("close", (code) => (code ? no(new Error(`seed ${seed} failed`)) : yes(JSON.parse(text))));
  })))).flat();
  if (say) for (const r of out) console.log(JSON.stringify(r));
  const off = (k) => mid(out.filter((r) => r[k]).map((r) => Math.abs(r[k] - r.now) / r.now));
  const told = out.filter((r) => r.why).length, falls = out.filter((r) => r.now < r.was * 0.95 && r.sep);
  // each town's January, as the player is told it: the whole portfolio
  const books = Object.values(Object.groupBy(out, (r) => `${r.seed} ${r.y}`)).map((rs) => { const t = (k) => rs.reduce((n, r) => n + (r[k] ?? r.was), 0); return { seed: rs[0].seed, y: rs[0].y, sepSaid: +(t("sep") / t("was") - 1).toFixed(3), struck: +(t("now") / t("was") - 1).toFixed(3) }; });
  const seen = falls.filter((r) => r.sep < r.was * 0.975).length;
  assert.ok(out.length >= 40 && told >= out.length * 0.9, JSON.stringify({ rows: out.length, told }));
  assert.ok(off("dec") < 0.03 && off("sep") < 0.08, JSON.stringify({ dec: off("dec"), sep: off("sep") }));
  assert.ok(falls.length < 4 || seen >= falls.length / 2, `${seen} of ${falls.length} falls over 5% seen in September`);
  console.log("January's appraisal, said ahead", { buildings: out.length, middleMiss: Object.fromEntries(["jun", "sep", "dec"].map((k) => [k, `${(100 * off(k)).toFixed(1)}%`])), fallsOver5: falls.length, seenInSeptember: seen });
  console.table(books);
}
