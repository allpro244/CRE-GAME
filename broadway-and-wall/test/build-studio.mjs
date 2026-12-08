// THE BUILD STUDIO DRAWS THE BUILDING IT PRICES.
//
//   pnpm build-studio
//
// ui-revamp/BUILD_DESK_PLAN.md row 0.3. The studio's section (file/Build.tsx
// BuildStage) is the player's drawing of the scheme; the pro forma beside it
// is the engine's plan. This renders the real stage for 50 vacant lots, every
// use the zoning hosts and every height the desk lets the roof reach, and
// fails if:
//   - the plan the engine prices has fewer floors than the drawing shows;
//   - a storey is drawn outside the dashed zoning outline;
//   - the size label, the zoning note or a drag handle leaves the drawing or
//     sits on top of another;
//   - a form the lot takes (citygen/forms.mjs, the tiers the map draws and
//     the pro forma's `retained` is measured on) has a storey outside the
//     outline: wider or deeper than the block or off to one side of it, a
//     plate over more of the lot than the zoning allows at that height, or a
//     corner off the footprint;
//   - a form keeps more floor area than the block (`retained` above 1), which
//     is floor area drawn that the engine does not build: proforma.ts holds
//     it to 1, and that rail must not bind.
//
// Measured before the fix (2026-12-08): the footprint for a height was found
// by adding 0.01 in floating point, so 135 of 16,387 schemes on 400 lots drew
// one floor more than the engine would build, above the outline.
//
// Measured before forms stood on the footprint (2026-12-08, the reference
// town's 381 vacant lots, 14,988 schemes): 10,527 of 62,666 form offers kept
// more than the block (every Retail base and every Podium and tower, their
// base drawn to the lot line), and 6,071 more had a storey off the footprint
// (the shifted, jenga and twisting stacks), 1,781 of them past the lot line.
//
// Like test/leasing-page.mjs this renders React, so it builds its own bundle.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
const ENTRY = join(HERE, ".build-studio.tsx");
const OUT = join(HERE, ".build-studio.mjs");

writeFileSync(ENTRY, String.raw`
import React from "react";
import { renderToString } from "react-dom/server";
import { BuildStage, StudioCtx } from "@/ui/panels/file/Build";
import { deskScheme, legalUses, topFloors } from "@/ui/next/scheme";
import { newGame, firstListings } from "@/engine/sim";
import { normalizeParcels } from "@/engine/mix";
import { resolveRec } from "@/engine/value";
import { makeCity, PROCEDURAL, REFERENCE_SEED } from "@/citygen/index.mjs";
import { formsFor, floorSpans, schemeFootprint } from "@/citygen/forms.mjs";
import { zoningEnvelope } from "@/engine/proforma";

const built = makeCity(PROCEDURAL, REFERENCE_SEED, {});
normalizeParcels(built.parcels);
const parcels = built.parcels;
const g = firstListings(newGame(550991, parcels), parcels, Object.keys(parcels));

let fails = 0, said = 0;
const bad = (name: string, detail: string) => { fails++; if (said++ < 12) console.log("FAIL  " + name + " — " + detail); };

// 50 vacant lots across the sizes the town has, smallest to largest
const all = Object.keys(parcels).sort().map((b) => resolveRec(parcels, g, b)!).filter((r) => r && r.class === "land" && r.lotArea >= 2500 && !!r.zoneDist)
  .sort((a, b) => a.lotArea - b.lotArea);
const lots = Array.from({ length: Math.min(50, all.length) }, (_, i) => all[Math.floor((i * (all.length - 1)) / Math.max(1, Math.min(50, all.length) - 1))]);

const W = 640, H = 380;
type Box = { x: number; y: number; w: number; h: number; what: string };
const hit = (a: Box, b: Box) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const num = (tag: string, k: string) => +(tag.match(new RegExp("\\s" + k + '="(-?[\\d.]+)"'))?.[1] ?? NaN);
// text is not measured under a server render: a generous width for each glyph (mono 13px, sans 11px)
const textBox = (tag: string, body: string, px: number, per: number, what: string): Box => {
  const x = num(tag, "x"), y = num(tag, "y"), w = body.length * per;
  const anchor = tag.match(/text-anchor="(\w+)"/)?.[1] ?? "start";
  return { x: anchor === "middle" ? x - w / 2 : anchor === "end" ? x - w : x, y: y - px, w, h: px + 3, what };
};

// every deed's outline in metres, as the map projects it (RealCity.project)
type P2 = [number, number];
const deeds: Record<string, P2[]> = {};
{
  const feats = (built.parcelFeatures as { features: { properties: { bbl: string }; geometry: { type: string; coordinates: P2[][] } }[] }).features;
  const [lon0, lat0] = feats[0].geometry.coordinates[0][0];
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  for (const ft of feats) if (ft.geometry.type === "Polygon") deeds[ft.properties.bbl] = ft.geometry.coordinates[0].slice(0, -1).map(([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * 111320]);
}
const M2_SF = 1 / (0.3048 * 0.3048);
const areaM2 = (r: P2[]) => Math.abs(r.reduce((t, p, i) => t + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0)) / 2;
/** How far p stands outside ring, in metres (0 inside). */
const outside = (ring: P2[], p: P2) => {
  let inRing = false, best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inRing = !inRing;
    const dx = xj - xi, dy = yj - yi, L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((p[0] - xi) * dx + (p[1] - yi) * dy) / L2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - (xi + t * dx), p[1] - (yi + t * dy)));
  }
  return inRing ? 0 : best;
};

/**
 * EVERY FORM THE LOT TAKES at this scheme, as the desk solves them
 * (RealCity.formsOn: the footprint from schemeFootprint, the tiers from
 * formsFor). Returns how many forms the lot took.
 */
const formKeys = new Set<string>();
function checkForms(rec: { bbl: string; lotArea: number }, use: string, f: number, cov: number, at: string): number {
  const lot = deeds[rec.bbl];
  if (!lot) { bad("the lot has an outline", at); return 0; }
  const fp = schemeFootprint(lot, cov) as P2[];
  const hM = Math.max(3, f * 3.55);
  const block = floorSpans(fp, [{ ring: fp, base: 0, top: hM }], hM, 1)[0];
  const env = zoningEnvelope(rec as never, use as never);
  const lotSf = areaM2(lot) * M2_SF;
  const forms = formsFor({ bbl: rec.bbl, footprint: fp, lotRing: lot, hM, year: 2000, klass: use === "mixed" ? "office" : use, floors: f });
  for (const fm of forms) {
    formKeys.add(fm.key);
    const who = fm.name + " on " + at;
    if (!(fm.retained <= 1 + 1e-9)) bad("a form keeps no more floor area than the block", who + ": retained " + fm.retained.toFixed(3));
    // in plan: every corner of every tier on the footprint the scheme covers
    let off = 0;
    for (const t of fm.tiers) for (const p of t.ring as P2[]) off = Math.max(off, outside(fp, p));
    if (off > 0.06) bad("every tier of a form stands on the footprint", who + ": " + off.toFixed(2) + " m outside");
    // in section, storey by storey
    const spans = floorSpans(fp, fm.tiers, hM, f);
    for (let i = 0; i < spans.length; i++) {
      const s = spans[i], fl = "storey " + (i + 1) + " of " + who;
      if (!(s.sf > 0)) { bad("every storey of a form has a floor", fl); break; }
      // as the section draws it: no wider or deeper than the block, and not off to a side of it
      // (the block itself is held inside the outline by the checks on the drawing)
      if (s.wFt > block.wFt + 0.5 || s.dFt > block.dFt + 0.5 || s.lo < block.lo - 0.5 || s.lo + s.wFt > block.lo + block.wFt + 0.5) {
        bad("every storey of a form stands inside the zoning outline", fl + ": " + s.wFt.toFixed(1) + " x " + s.dFt.toFixed(1) + " ft from " + s.lo.toFixed(1) + ", the block " + block.wFt.toFixed(1) + " x " + block.dFt.toFixed(1) + " from " + block.lo.toFixed(1));
        break;
      }
      // as the zoning counts it: the plate covers no more of the lot than the outline is wide at this storey
      const allowed = env.find((e) => e.f >= i + 1)?.c ?? 0;
      if (s.sf > lotSf * allowed * 1.001) { bad("every storey of a form covers no more of the lot than the zoning allows", fl + ": " + Math.round(s.sf) + " sf on a " + Math.round(lotSf) + " sf lot allowed " + Math.round(allowed * 100) + "%"); break; }
    }
  }
  return forms.length;
}

let schemes = 0, drawn = 0, forms = 0;
for (const rec of lots) {
  for (const use of legalUses(rec, g.econ)) {
    const top = topFloors(rec, use);
    for (let f = 1; f <= top; f++) {
      const d = deskScheme(g, parcels, rec.bbl, { use, floors: f, product: undefined }, false);
      schemes++;
      const at = rec.bbl + " " + use + " " + f + "f at " + Math.round(d.cov * 100) + "% (top " + top + ", lot " + Math.round(rec.lotArea) + " sf)";
      if (d.floors !== f) bad("the desk keeps the height asked for", at + ": desk says " + d.floors);
      if (d.plan && d.plan.floors !== d.floors) bad("the plan builds the floors that are drawn", at + ": the engine prices " + d.plan.floors);
      if (d.plan && Math.abs(d.plan.coverage - d.cov) > 1e-9) bad("the plan stands on the footprint that is drawn", at + ": the engine prices " + d.plan.coverage);
      forms += checkForms(rec, use, f, d.cov, at);
      const html = renderToString(<StudioCtx.Provider value={{ d, set: () => {}, tryOut: () => {}, trying: false, fresh: false }}><BuildStage game={g} parcels={parcels} bbl={rec.bbl} /></StudioCtx.Provider>);
      const svg = html.match(/<svg[\s\S]*?<\/svg>/)?.[0] ?? "";
      const floors: Box[] = [...svg.matchAll(/<rect[^>]*class="pf-st-floor"[^>]*>/g)].map((m) => ({ x: num(m[0], "x"), y: num(m[0], "y"), w: num(m[0], "width"), h: num(m[0], "height"), what: "floor" }));
      if (floors.length !== f) { bad("the section draws every storey", at + ": " + floors.length + " drawn"); continue; }
      drawn++;
      // the outline: its height at a half-width is the highest point of the path at least that far from the centre
      const path = svg.match(/<path[^>]*class="pf-st-env"[^>]*>/)?.[0] ?? "";
      const pts = [...(path.match(/\sd="([^"]+)"/)?.[1] ?? "").matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]);
      if (!pts.length) { bad("the section draws the zoning outline", at); continue; }
      const cx = W / 2;
      const roofAt = (half: number) => Math.min(...pts.filter(([x]) => Math.abs(x - cx) >= half - 0.06).map(([, y]) => y), Infinity);
      const half = floors[0].w / 2, topY = Math.min(...floors.map((b) => b.y));
      if (!(topY >= roofAt(half) - 0.6)) bad("the scheme stands inside the zoning outline", at + ": roof at y " + topY.toFixed(1) + ", outline at " + roofAt(half).toFixed(1));
      // the words and the handles: inside the drawing, and none on another
      const texts = [...svg.matchAll(/<text([^>]*)>([\s\S]*?)<\/text>/g)].map((m) => ({ tag: m[1], body: m[2].replace(/<!-- -->/g, "").replace(/&[#\w]+;/g, "x") }));
      const big = texts.find((t) => /pf-st-big/.test(t.tag)), note = texts.find((t) => /pf-st-note/.test(t.tag));
      const boxes: Box[] = [];
      if (big) boxes.push(textBox(big.tag, big.body, 13, 8, "the size label"));
      if (note) boxes.push(textBox(note.tag, note.body, 11, 6, "the zoning note"));
      const handles = [...svg.matchAll(/<g class="pf-st-h[^"]*">([\s\S]*?)<\/g>/g)].map((m) => [...m[1].matchAll(/<rect(?![^>]*pf-st-hit)[^>]*>/g)][0]?.[0]).filter(Boolean) as string[];
      handles.forEach((r, i) => boxes.push({ x: num(r, "x"), y: num(r, "y"), w: num(r, "width"), h: num(r, "height"), what: i ? "the width handle" : "the height handle" }));
      for (const b of boxes) if (b.x < 0 || b.y < 0 || b.x + b.w > W || b.y + b.h > H) bad(b.what + " is inside the drawing", at + ": " + JSON.stringify(b));
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (hit(boxes[i], boxes[j])) bad(boxes[i].what + " is clear of " + boxes[j].what, at);
      const body: Box = { x: floors[0].x, y: topY, w: floors[0].w, h: 340 - topY, what: "the building" };
      for (const b of boxes) if (b.what !== "the width handle" && hit(b, body)) bad(b.what + " is clear of the building", at + ": " + JSON.stringify(b));
    }
  }
}
console.log((fails ? "FAIL  " : "PASS  ") + drawn + " of " + schemes + " schemes drawn on " + lots.length + " lots: each inside its outline, priced as drawn, its labels clear" + (fails ? " — " + fails + " faults" : ""));
console.log("      " + forms + " forms taken by those schemes (" + formKeys.size + " kinds), each held storey by storey to the outline and to the block's floor area");
if (schemes < 500) { console.log("FAIL  too few schemes to mean anything (" + schemes + ")"); fails++; }
if (forms < 2000 || formKeys.size < 25) { console.log("FAIL  too few forms to mean anything (" + forms + " of " + formKeys.size + " kinds)"); fails++; }
for (const k of ["retail base", "podium", "base", "shifted", "jenga"]) if (!formKeys.has(k)) { console.log("FAIL  no lot took the form \"" + k + "\", so it was not checked"); fails++; }
process.exit(fails ? 1 : 0);
`);

// (see test/leasing-page.mjs for why the API and the worker stub)
const { build } = await import("esbuild");
try {
  await build({
    entryPoints: [ENTRY], bundle: true, format: "esm", platform: "node", jsx: "automatic", logLevel: "warning",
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
