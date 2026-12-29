// RS_TYPED=<typed build> node test/buy-page-after.mjs [--say]
// THE BUYING PAGE AGAINST THE MONTH AFTER (FINDINGS_FIRST_TIME_PLAYER.md 2, 3, 5, 9). Twenty buildings of each type for
// sale, over seven seeds, each bought at its asking price: the figures the page shows before the offer, worked out by the
// page's own code, against the deed and the firm's books a month after it closes. A seed is a process of its own.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { rsEngine, typedDir } from "./rs-engine.mjs";
import { loadCity, appWhere } from "./city.mjs";

const SEEDS = (process.env.SEEDS ?? "4242,12007,31337,777,90210,22,550991").split(",").map(Number);
const TYPES = ["multifamily", "office", "retail", "industrial"], EACH = 4, say = process.argv.includes("--say");
const sum = (xs) => xs.reduce((a, x) => a + x, 0), mid = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

async function runSeed(seed) {
  const E = globalThis.__engine = await rsEngine();
  const root = fileURLToPath(new URL("../src/", import.meta.url));
  // the page's own modules, their engine calls answered by the engine under test
  const { outputFiles } = await build({ stdin: { contents: `export { purchaseOffers } from "@/ui/panels/purchaseTerms"; export { cashToClose } from "@/ui/afford";`, resolveDir: root, loader: "ts" },
    bundle: true, platform: "node", format: "esm", write: false, alias: { "@": root },
    plugins: [{ name: "engine", setup(b) {
      b.onResolve({ filter: /iface\/(gen\/|runtime$)/ }, (a) => ({ path: a.path, namespace: "engine" }));
      b.onLoad({ filter: /runtime$/, namespace: "engine" }, () => ({ contents: "export const withReadStatus = (f) => ({ value: f(), pending: false, placeholder: false });" }));
      b.onLoad({ filter: /.*/, namespace: "engine" }, (a) => ({ contents: [...readFileSync(root + a.path.replace("@/", "") + ".ts", "utf8").matchAll(/^export const (\w+)/gm)]
        .map(([, n]) => `export const ${n} = (...a) => globalThis.__engine[${JSON.stringify(n)}](...a);`).join("\n") }));
    } }] });
  const { purchaseOffers, cashToClose } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  const city = loadCity(), { parcels, adjacency } = city, bbls = Object.keys(parcels), out = [];
  const g = E.firstListings(E.newGame(seed, parcels, 2000e6, undefined, appWhere(city)), parcels, bbls);
  const books = (s) => { const b = s.booksMonthly?.at(-1) ?? {}; return { noi: b.noi ?? 0, ds: b.debtSvc ?? 0, capex: b.capex ?? 0, ga: b.ga ?? 0 }; }, idle = books(E.advanceMonth(g, parcels, bbls, adjacency)).ga;
  // the same firm buys each building, one game each
  for (const type of TYPES) {
    let n = 0;
    for (const li of g.listings) {
      if (n >= EACH) break;
      const rec = E.resolveRec(parcels, g, li.bbl);
      if (!rec || rec.class !== type || li.halfBuilt) continue;
      const ip = E.inPlace(rec, g, li.bbl, li.ask);
      if (!ip.h) continue;
      // before: what the page shows
      const cut = cashToClose(g, parcels, li.bbl, li.ask), id = cut.usualId ?? cut.loanId ?? "cash";
      const loan = id === "cash" ? null : purchaseOffers((p, l) => E.buyQuote(g, parcels, li.bbl, li.ask, p, l)).select(id, 1);
      const due = sum(E.partSchedule(g, rec, ip.h, 0, 0).map((r) => r.cost));
      const soon = JSON.stringify(E.partSchedule(g, rec, ip.h, 0, 2));
      const upkeep = E.capPlanBillMo(E.replacementCost(rec, g.econ), E.condWear(rec, g.month), ip.h.plan === 0 ? 0 : 1);
      const free = E.remainingAbatement(ip.h, g.month);
      const uses = ["office", "retail", "industrial"].filter((u) => E.useVacantSf(rec, ip.h, u, g.month) >= 1);
      const who = uses.map((u) => E.leaseOutlook(g, parcels, li.bbl, u, li.ask));
      const b = E.executePurchase(g, parcels, li.bbl, li.ask, id, false, 1);
      if (b.err) { if (say) console.log(seed, type, li.bbl, b.err); continue; }
      // after: the deed on the day, then the month's books
      const day = b.s.holdings[li.bbl], whoAfter = uses.map((u) => E.leaseOutlook(b.s, parcels, li.bbl, u)), let_ = E.portfolioFreeRent(b.s, parcels);
      const freeAfter = E.remainingAbatement(day, g.month);
      assert.equal(JSON.stringify(E.partSchedule(b.s, E.resolveRec(parcels, b.s, li.bbl), day, 0, 2)), soon, `${li.bbl}: parts that wear out within two years`);
      const s = E.advanceMonth(b.s, parcels, bbls, adjacency), h = s.holdings[li.bbl], r2 = E.resolveRec(parcels, s, li.bbl), bk = books(s);
      const key = (t) => `${t.name}/${t.use ?? ""}/${t.sf}/${t.rentPsf}`, had = new Set(day.tenants.map(key));
      const freeMo = E.portfolioFreeRent(s, parcels).mo;
      out.push({ seed, type, bbl: li.bbl, sf: rec.bldgArea, moved: h.tenants.length !== day.tenants.length || h.tenants.some((t) => !had.has(key(t))),
        noi: [ip.noi / 12, bk.noi + freeMo], ds: [(loan?.annualDs ?? 0) / 12, bk.ds], upkeep: [upkeep, bk.capex], ga: [(E.gaAddedYr(li.ask) - E.gaSavedYr(g, parcels, li.bbl)) / 12, bk.ga - idle],
        due: [due, sum(E.partSchedule(s, r2, h, 0, 0).map((r) => r.cost))], equity: [loan ? loan.selected.equity : cut.cash, g.cash - b.s.cash],
        free: [free, freeAfter], freeLeft: let_.left, who: [who, whoAfter], rent: type === "multifamily" ? [ip.h.resRentPsf, h.resRentPsf] : null });
      n++;
    }
  }
  return out;
}

const off = ([a, b]) => (a ? b / a - 1 : b ? 1 : 0), far = (r, k) => Math.abs(off(r[k]));
if (process.env.BUY_PAGE_CHILD) process.stdout.write(JSON.stringify(await runSeed(SEEDS[0])));
else {
  process.env.RS_TYPED = typedDir();
  const queue = [...SEEDS], out = [];
  await Promise.all(Array.from({ length: Math.min(queue.length, availableParallelism()) }, async () => {
    for (let seed; (seed = queue.shift()) !== undefined;) out.push(...await new Promise((yes, no) => {
      const ch = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, SEEDS: String(seed), BUY_PAGE_CHILD: "1" }, stdio: ["ignore", "pipe", "inherit"] });
      let text = ""; ch.stdout.on("data", (d) => { text += d; });
      ch.on("close", (code) => (code ? no(new Error(`seed ${seed} failed`)) : yes(JSON.parse(text))));
    }));
  }));
  if (say) for (const r of out) console.log(JSON.stringify(r));
  const seen = {};
  for (const type of TYPES) {
    const rows = out.filter((r) => r.type === type), still = rows.filter((r) => !r.moved);
    assert.ok(rows.length >= 18 && still.length >= 8, `${type}: ${rows.length} bought, ${still.length} with the same tenants a month on`);
    for (const r of rows) {
      const at = `${type} ${r.bbl}, seed ${r.seed}`;
      assert.ok(far(r, "ds") < 1e-3, `${at}: debt service ${r.ds}`);
      assert.ok(far(r, "equity") < 1e-3, `${at}: cash to close ${r.equity}`);
      assert.ok(far(r, "due") < 0.01, `${at}: replacements due ${r.due}`);
      assert.deepEqual(r.free[0], r.free[1], `${at}: free rent left`);
      assert.ok(Math.abs(r.freeLeft - r.free[1]) < 1, `${at}: the firm's free rent ${r.freeLeft} against the building's ${r.free[1]}`);
      // who could take the empty space: the count exactly, the chances within a tenth of a tenant
      r.who[0].forEach((a, i) => { const b = r.who[1][i]; assert.equal(!!a, !!b, at); if (a) { assert.equal(a.fit, b.fit, `${at}: tenants that fit`); assert.ok(Math.abs(a.would - b.would) < 0.1, `${at}: would sign ${a.would} ${b.would}`); } });
    }
    // (charged on the building's value, which moves with the market in the month)
    assert.ok(Math.abs(mid(rows.map((r) => off(r.ga)))) < 0.1, `${type}: added G&A ${rows.map((r) => r.ga.map(Math.round))}`);
    for (const r of still) {
      const at = `${type} ${r.bbl}, seed ${r.seed}`;
      // (building costs move by a percent or so in a month)
      assert.ok(far(r, "upkeep") < 0.02, `${at}: upkeep ${r.upkeep}`);
      if (type !== "multifamily") assert.ok(far(r, "noi") < 2e-3, `${at}: a month's NOI ${r.noi}`);
      // (apartments turn over every month: the rent is the building's, the occupancy the month's)
      else if (r.sf >= 15_000) assert.ok(far(r, "rent") < 0.06, `${at}: apartment rent ${r.rent}`);
    }
    if (type === "multifamily") assert.ok(Math.abs(mid(still.map((r) => off(r.noi)))) < 0.05, "apartments: the middle building's NOI a month on");
    seen[type] = { bought: rows.length, sameTenants: still.length, noiMid: +(100 * mid(still.map((r) => off(r.noi)))).toFixed(2) + "%", upkeepOfNoi: +(100 * mid(rows.map((r) => r.upkeep[0] / Math.max(1, r.noi[0])))).toFixed(1) + "%" };
  }
  const empty = out.flatMap((r) => r.who[0]).filter(Boolean);
  assert.ok(empty.length >= 8 && empty.some((o) => o.fit < o.looking) && out.some((r) => r.due[0] > 0) && out.some((r) => r.free[0] > 0),
    JSON.stringify({ empty: empty.length, due: out.filter((r) => r.due[0] > 0).length, free: out.filter((r) => r.free[0] > 0).length }));
  console.log("The buying page against the month after", seen, { emptySpaces: empty.length, noneWouldSign: empty.filter((o) => o.would < 0.05).length, freeRent: out.filter((r) => r.free[0] > 0).length });
}
