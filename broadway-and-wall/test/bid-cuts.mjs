// RS_TYPED=<typed build> node test/bid-cuts.mjs [--say]
// A BUYER WHO CUTS ITS PRICE ONCE YOU ACCEPT (FINDINGS_FIRST_TIME_PLAYER.md). Buildings are bought, listed and the best
// bid taken, half in the month it came and half a month later. A bid taken the month it came is worth what it was: the
// buyer has nothing new to go on. One cut later names what changed since, and the record of who cut is kept.
import { closeSale } from "./close-now.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rsEngine, typedDir } from "./rs-engine.mjs";
import { loadCity, appWhere } from "./city.mjs";

const SEEDS = (process.env.SEEDS ?? "4242,12007,31337,777").split(",").map(Number), say = process.argv.includes("--say");

async function runSeed(seed) {
  const E = await rsEngine(), city = loadCity(), { parcels, adjacency } = city, bbls = Object.keys(parcels), out = [];
  let g = E.firstListings(E.newGame(seed, parcels, 200e6, undefined, appWhere(city)), parcels, bbls);
  let n = 0;
  for (const li of g.listings) {
    const rec = E.resolveRec(parcels, g, li.bbl);
    if (n >= 26 || !rec || rec.class === "land" || !(rec.bldgArea > 0) || li.halfBuilt || li.ask > 9e6) continue;
    const r = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
    if (!r.err) { g = r.s; n++; }
  }
  const month = () => { g = E.advanceMonth(g, parcels, bbls, adjacency); };
  for (let m = 0; m < 3; m++) month();
  for (let round = 0; round < 2; round++) {
    const listed = [];
    for (const bbl of Object.keys(g.holdings)) {
      const h = g.holdings[bbl];
      if (h.sale || (h.pulled && round)) continue;
      const r = E.listForSale(g, parcels, bbl, Math.round(E.ownedHoldingValue(g, parcels, h) * 0.97), "marketed");
      if (!r.err) { g = r.s; listed.push(bbl); }
    }
    const came = {}, taken = new Map();
    for (let m = 0; m < 9; m++) {
      month();
      for (const [k, bbl] of listed.entries()) {
        const live = (g.holdings[bbl]?.sale?.bids ?? []).map((b, i) => ({ i, ...b })).filter((b) => !b.dropped);
        if (!live.length) continue;
        came[bbl] ??= g.month;
        if (g.month < came[bbl] + (k % 2)) continue;   // (every other one waits a month before it answers)
        const b = live.sort((x, y) => y.price - x.price)[0], r = E.acceptBid(g, parcels, bbl, b.i);
        g = r.s;
        const busy = taken.get(b.firmId) === g.month; taken.set(b.firmId, g.month);
        // (one that cuts stays on the list at its lower price, and taken again it signs there)
        const cut = g.holdings[bbl]?.sale?.offer ? null : g.holdings[bbl]?.sale?.bids?.find((x) => x.firmId === b.firmId && !x.dropped) ?? null;
        if (cut) {
          const left = g.holdings[bbl].sale.bids.filter((x) => !x.dropped).length;
          assert.equal(left, live.length, "a cut leaves every other bid standing");
          g = E.acceptBid(g, parcels, bbl, 0, cut.name).s;
          assert.equal(g.holdings[bbl].sale.offer?.price, cut.price, "it signs at the price it cut to");
        }
        const o = g.holdings[bbl]?.sale?.offer;
        out.push({ seed, bbl, busy, cls: E.resolveRec(parcels, g, bbl).class, waited: g.month - (b.read?.m ?? b.atM), price: b.price, now: o?.price ?? 0, why: cut?.note ?? null, msg: r.msg ?? r.err, record: g.bidRecord?.[b.firmId] ?? null });
        if (o) { const c = closeSale(E, g, parcels, bbl); if (!c.err) g = c.s; }
      }
    }
  }
  return out;
}

if (process.env.BID_CUTS_CHILD) process.stdout.write(JSON.stringify(await runSeed(SEEDS[0])));
else {
  process.env.RS_TYPED = typedDir();
  const out = (await Promise.all(SEEDS.map((seed) => new Promise((yes, no) => {
    const ch = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, SEEDS: String(seed), BID_CUTS_CHILD: "1" }, stdio: ["ignore", "pipe", "inherit"] });
    let text = ""; ch.stdout.on("data", (d) => { text += d; });
    ch.on("close", (code) => (code ? no(new Error(`seed ${seed} failed`)) : yes(JSON.parse(text))));
  })))).flat();
  if (say) for (const r of out) console.log(JSON.stringify(r));
  const cut = (xs) => xs.filter((r) => r.why), sum = (xs) => `${cut(xs).length} of ${xs.length}, ${xs.filter((r) => !r.now).length} withdrew`;
  const same = out.filter((r) => r.waited === 0), later = out.filter((r) => r.waited > 0);
  const by = cut(out).map((r) => 1 - r.now / r.price).sort((a, b) => a - b);
  assert.ok(same.length >= 15 && later.length >= 15, JSON.stringify({ same: same.length, later: later.length }));
  // (a firm whose bid on another building you took that month has less money left for this one)
  assert.ok(same.every((r) => r.busy || r.now === r.price), "a bid taken the month it was priced is signed at its price");
  // (now and then one has no plan left for the building at any price)
  const walked = later.filter((r) => /no longer thinks/.test(r.msg)).length;
  assert.ok(walked <= later.length / 10, `${walked} of ${later.length} buyers walked over price: one whose value came down asks for less`);
  assert.ok(cut(out).every((r) => r.now < r.price && / was .* when it bid|its own forecast/.test(r.why)), "a cut says what changed since the bid");
  assert.ok(out.every((r) => r.record?.taken >= 1), "each answer is on the buyer's record");
  console.log("Bids taken", { theMonthTheyCame: sum(same), later: sum(later), middleCut: by.length ? `${(100 * by[by.length >> 1]).toFixed(1)}%` : null, reasons: Object.fromEntries(Object.entries(Object.groupBy(cut(out), (r) => r.why.replace(/[$\d.,KM%]+/g, "#"))).map(([k, v]) => [k, v.length])) });
}
