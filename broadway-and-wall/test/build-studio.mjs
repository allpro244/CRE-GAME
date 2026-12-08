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
//     sits on top of another.
//
// Measured before the fix (2026-12-08): the footprint for a height was found
// by adding 0.01 in floating point, so 135 of 16,387 schemes on 400 lots drew
// one floor more than the engine would build, above the outline.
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

let schemes = 0, drawn = 0;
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
if (schemes < 500) { console.log("FAIL  too few schemes to mean anything (" + schemes + ")"); fails++; }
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
