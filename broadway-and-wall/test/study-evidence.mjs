// THE MARKET STUDY'S EVIDENCE IS THE GAME'S OWN RECORD.
//
//   pnpm study-evidence
//
// ui-revamp/BUILD_DESK_PLAN.md rows 3.1 and 3.2. The build studio shows two
// sheets beside the boxes the player guesses in (ui/panels/file/comps.ts):
//   - "Buildings sold nearby" (saleComps), under the exit cap: deeds on the
//     city's comps sheet, with the cap rate each buyer went in at;
//   - "New buildings nearby" (newBuildings), under the months to let: every
//     building that opened in the last five years, the month it opened and
//     how much of it is let today on its own roll.
// Both are raw record: this fails if a row carries a figure the game does not
// hold (a sale that is not on the comps sheet, a building with no "delivered"
// entry, a let share that is not its roll over its rentable feet), if the
// subject, a lot or another use gets on a sheet, or if the order is not
// nearest first.
//
// Two parts: a made-up record on a fresh city, where every rule can be
// checked against a known answer; then a real run of MONTHS months, where
// every row the sheets show is checked back against the game's state.
//
// Like test/build-studio.mjs this reads UI code, so it builds its own bundle.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
const ENTRY = join(HERE, ".study-evidence.ts");
const OUT = join(HERE, ".study-evidence.mjs");

writeFileSync(ENTRY, String.raw`
import { saleComps, newBuildings, NEW_BUILDING_WINDOW_M } from "@/ui/panels/file/comps";
import { newGame, firstListings, advanceMonth } from "@/engine/sim";
import { normalizeParcels } from "@/engine/mix";
import { resolveRec, streetLetShare, useRentableSf } from "@/engine/value";
import { makeCity, PROCEDURAL, REFERENCE_SEED } from "@/citygen/index.mjs";
import type { BuiltClass, GameState } from "@/engine/types";

const MONTHS = +(process.env.MONTHS ?? 48);
const built = makeCity(PROCEDURAL, REFERENCE_SEED, {});
normalizeParcels(built.parcels);
const parcels = built.parcels;
const bbls = Object.keys(parcels);
let g: GameState = firstListings(newGame(550991, parcels), parcels, bbls);

let fails = 0;
const ok = (name: string, pass: boolean, detail = "") => { console.log((pass ? "PASS  " : "FAIL  ") + name + (detail ? " — " + detail : "")); if (!pass) fails++; };
const km = (a: [number, number], b: [number, number]) => {
  const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180);
  return Math.hypot((a[0] - b[0]) * 111.32 * Math.cos(lat), (a[1] - b[1]) * 110.57);
};

// ---------------------------------------------------------------- 1. a made-up record
{
  const s: GameState = JSON.parse(JSON.stringify(g));
  s.month = 100;
  const recs = bbls.map((b) => resolveRec(parcels, s, b)!).filter(Boolean);
  const here = recs.find((r) => r.class === "land" && r.lotArea >= 5000)!;
  const by = (cls: string) => recs.filter((r) => r.class === cls && r.bldgArea > 0 && r.bbl !== here.bbl)
    .sort((a, b) => km(here.centroid, a.centroid) - km(here.centroid, b.centroid));
  const off = by("office"), shop = by("retail"), dirt = recs.filter((r) => r.class === "land" && r.bbl !== here.bbl);
  const comp = (r: typeof here, m: number, price: number, o: object = {}) => ({ m, bbl: r.bbl, address: r.address, cls: r.class, price, sf: r.class === "land" ? 0 : r.bldgArea,
    psf: price / Math.max(1, r.class === "land" ? r.lotArea : r.bldgArea), capRate: 6.25, buyer: "A", seller: "B", ...o });
  s.comps = [
    comp(off[3], 60, 9e6),                       // far, older
    comp(off[0], 70, 5e6),                       // the nearest, sold twice: this is the older deed
    comp(dirt[0], 80, 1e6),                      // a lot
    comp(shop[0], 85, 2e6),                      // another use
    comp(off[0], 90, 6e6, { distress: true }),   // the nearest again, by a receiver
    comp(off[1], 95, 7e6, { capRate: -1.2, offMarket: true }), // an empty building: it ran at a loss
    comp(here, 96, 3e6),                         // the subject itself
  ] as GameState["comps"];
  const rows = saleComps(s, parcels, here.bbl, ["office"]);
  ok("sales: only buildings of the use asked for, and never the subject", rows.length === 3 && rows.every((r) => r.use === "office" && r.bbl !== here.bbl), rows.map((r) => r.bbl).join(" "));
  ok("sales: nearest first", rows.map((r) => r.bbl).join() === [off[0], off[1], off[3]].map((r) => r.bbl).join());
  ok("sales: a building sold twice shows its latest deed, and a receiver's sale says so", rows[0].price === 6e6 && rows[0].soldM === 90 && rows[0].forced);
  ok("sales: a building that ran at a loss keeps the deed's own figure, and a deed never marketed says so", rows[1].capRate === -1.2 && rows[1].offMarket);
  ok("sales: both uses of a mixed scheme are read", saleComps(s, parcels, here.bbl, ["office", "retail"]).some((r) => r.use === "retail"));

  // new buildings: A has a roll and opened ten months ago; B opened too long ago; C has no roll;
  // D opened as flats and is an office now; E is yours, with tenants; the subject is never listed
  const [A, B, C, D, E] = off;
  const cap = (r: typeof here) => useRentableSf(r, "office");
  s.econ.streetRolls = { ...(s.econ.streetRolls ?? {}) };
  s.econ.streetRolls[A.bbl] = { ...(s.econ.streetRolls[A.bbl] ?? {}), t: [{ sf: cap(A) * 0.4, rentPsf: 30, startM: 95, endM: 155, use: "office" }] } as never;
  delete s.econ.streetRolls[C.bbl];
  s.holdings = { ...s.holdings, [E.bbl]: { bbl: E.bbl, tenants: [{ sf: cap(E) * 0.25, rentPsf: 30, startM: 96, endM: 156 }] } as never };
  const opened = (m: number, use = "office") => [{ m, kind: "delivered", use, sf: 1, floors: 1 }];
  s.propertyLog = { [A.bbl]: opened(90), [B.bbl]: opened(100 - NEW_BUILDING_WINDOW_M - 1), [C.bbl]: opened(92), [D.bbl]: opened(93, "multifamily"), [E.bbl]: opened(94), [here.bbl]: opened(95) } as GameState["propertyLog"];
  const nb = newBuildings(s, parcels, here.bbl, ["office"]);
  const a = nb.find((r) => r.bbl === A.bbl), e = nb.find((r) => r.bbl === E.bbl);
  ok("new buildings: one with a roll is listed with its month and its let share", !!a && a.openedM === 90 && Math.abs(a.let - 0.4) < 1e-9, a ? a.openedM + " · " + a.let : "missing");
  ok("new buildings: yours is read from its own tenants", !!e && Math.abs(e.let - 0.25) < 1e-9, e ? String(e.let) : "missing");
  ok("new buildings: left out when opened over five years ago, with no roll, changed use, or the subject",
    ![B, C, D, here].some((r) => nb.some((x) => x.bbl === r.bbl)), nb.map((r) => r.bbl).join(" "));
  ok("new buildings: nearest first", nb.every((r, i) => i === 0 || nb[i - 1].km <= r.km));
}

// ---------------------------------------------------------------- 2. a real run
const t0 = Date.now();
for (let m = 0; m < MONTHS; m++) { g = advanceMonth(g, parcels, bbls, {}); if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 }; }
const USES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];
const lots = bbls.map((b) => resolveRec(parcels, g, b)!).filter((r) => r && r.class === "land" && r.lotArea >= 2500).slice(0, 40);
let sales = 0, news = 0, wrong = 0;
const say = (what: string) => { if (wrong++ < 8) console.log("  " + what); };
for (const lot of lots) for (const u of USES) {
  const sr = saleComps(g, parcels, lot.bbl, [u], 50);
  for (const r of sr) {
    sales++;
    const c = [...(g.comps ?? [])].reverse().find((x) => x.bbl === r.bbl);
    if (!c || c.price !== r.price || c.m !== r.soldM || c.cls !== u || !(c.sf > 0)) say("sale not on the sheet as shown: " + r.address);
    else if (r.capRate !== c.capRate) say("cap differs from the deed's: " + r.address);
  }
  if (sr.some((r, i) => i > 0 && sr[i - 1].km > r.km)) say("sales out of order at " + lot.address);
  const nr = newBuildings(g, parcels, lot.bbl, [u], 50);
  for (const r of nr) {
    news++;
    const ev = (g.propertyLog?.[r.bbl] ?? []).filter((x) => x.kind === "delivered").pop();
    const rec = resolveRec(parcels, g, r.bbl)!;
    if (!ev || ev.m !== r.openedM || g.month - ev.m > NEW_BUILDING_WINDOW_M || rec.class !== u) { say("no opening on record as shown: " + r.address); continue; }
    const h = g.holdings[r.bbl];
    const want = h ? (u === "multifamily" ? h.occ : (h.tenants ?? []).reduce((a, t) => a + ((t.use ?? rec.class) === u ? t.sf : 0), 0) / useRentableSf(rec, u)) : streetLetShare(rec, g.econ, u);
    if (want === undefined || Math.abs(Math.min(1, want) - r.let) > 1e-9) say("let share is not the roll's: " + r.address + " shows " + r.let + ", roll says " + want);
  }
}
// what the game holds, to show the sheets are not empty by construction
const from = g.month - NEW_BUILDING_WINDOW_M;
let delivered = 0, listed = 0;
for (const [b, log] of Object.entries(g.propertyLog ?? {})) {
  const ev = log.filter((x) => x.kind === "delivered").pop();
  if (!ev || ev.m < from) continue;
  delivered++;
  const rec = resolveRec(parcels, g, b);
  if (rec && USES.includes(rec.class as BuiltClass) && newBuildings(g, parcels, lots[0].bbl, [rec.class as BuiltClass], 1e6).some((r) => r.bbl === b)) listed++;
}
const builtSales = (g.comps ?? []).filter((c) => c.sf > 0).length;
console.log("      " + MONTHS + " months in " + ((Date.now() - t0) / 1000).toFixed(0) + " s: " + (g.comps ?? []).length + " deeds on the sheet (" + builtSales + " buildings), " + delivered + " buildings opened, " + listed + " of them with a roll to show");
ok("a real run: every sale shown is a deed on the sheet, with the deed's cap", wrong === 0 && sales > 0, sales + " rows checked");
ok("a real run: every new building shown has its opening on record and its let share is its roll's", wrong === 0 && news > 0, news + " rows checked");
process.exit(fails ? 1 : 0);
`);

const { build } = await import("esbuild");
try {
  await build({
    entryPoints: [ENTRY], bundle: true, format: "esm", platform: "node", logLevel: "warning",
    alias: { "@": join(APP, "src") }, loader: { ".css": "empty" },
    external: ["react", "react-dom", "zustand", "maplibre-gl", "three", "pmtiles"],
    banner: { js: "globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {}; globalThis.document = globalThis.document ?? { addEventListener() {}, removeEventListener() {} };" },
    outfile: OUT,
    plugins: [{
      name: "vite-worker-stub",
      setup(b) {
        b.onResolve({ filter: /\?worker/ }, (a) => ({ path: a.path, namespace: "worker-stub" }));
        b.onLoad({ filter: /.*/, namespace: "worker-stub" }, () => ({ contents: "export default class {}", loader: "js" }));
      },
    }],
  });
} catch { process.exit(1); }
const run = spawnSync(process.execPath, [OUT], { stdio: "inherit", cwd: APP });
process.exit(run.status ?? 1);
