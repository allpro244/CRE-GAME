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
//   - (Phase 2, row 2.1) a stepped building is not drawn as it is measured: a
//     pyramid whose storeys do not narrow as they rise, a storey outside the
//     outline, a handle on top of the building.
// The 3D city measures a stepped building in the browser (RealCity.stackOn);
// here the same geometry (citygen/forms.mjs) is run on a rectangular lot of
// the parcel's area.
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
import { applyStack, floorSpans, formMetrics, formTiers, formsFor, CUSTOM_FORM } from "@/citygen/forms.mjs";
import { presetOn } from "@/ui/next/StackEditor";

const built = makeCity(PROCEDURAL, REFERENCE_SEED, {});
normalizeParcels(built.parcels);
const parcels = built.parcels;
const g = firstListings(newGame(550991, parcels), parcels, Object.keys(parcels));

// the city's measure of a building (RealCity.stackOn, formsOn) on a 1.6:1 rectangle of the lot's area
const FT = 0.3048;
const ringsOf = (bbl: string, cov: number) => {
  const a = parcels[bbl].lotArea * FT * FT, w = Math.sqrt(a * 1.6), dd = a / w, B = Math.min(0.97, Math.sqrt(cov));
  const lot = [[-w / 2, -dd / 2], [w / 2, -dd / 2], [w / 2, dd / 2], [-w / 2, dd / 2]];
  return { lot, footprint: lot.map(([x, y]) => [x * B, y * B]) };
};
(globalThis as any).__three = {
  stackOn(bbl: string, floors: number, cov: number, stack: { floors: number; insetFt: number }[], o: { form?: string; year?: number; cls?: string } = {}) {
    const { lot, footprint } = ringsOf(bbl, cov);
    const hM = Math.max(3, floors * 3.55);
    let base = [{ ring: footprint, base: 0, top: hM }];
    if (o.form && o.form !== CUSTOM_FORM) {
      const t = formTiers({ bbl, footprint, lotRing: lot, hM, year: o.year ?? 2000, klass: o.cls ?? "office", form: o.form });
      if (!t) return null;
      base = t;
    }
    const r = stack.length > 1 ? applyStack(base, hM, stack) : { tiers: base, bad: -1 };
    const b0 = floorSpans(footprint, [{ ring: footprint, base: 0, top: hM }], hM, 1)[0];
    return { wFt: b0.wFt, dFt: b0.dFt, sf: b0.sf, hFt: hM / FT, floors: floorSpans(footprint, r.tiers ?? base, hM, floors), bad: r.bad, metrics: r.tiers ? formMetrics(footprint, r.tiers, hM) : null };
  },
  formsOn(bbl: string, floors: number, cov: number, cls: string, year: number) {
    const { lot, footprint } = ringsOf(bbl, cov);
    return formsFor({ bbl, footprint, lotRing: lot, hM: Math.max(3, floors * 3.55), year, klass: cls, floors });
  },
};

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

let schemes = 0, drawn = 0, steppedN = 0, smaller = 0;
const KINDS = ["", "pyramid", "cake", "tower"] as const;
for (const rec of lots) {
  for (const use of legalUses(rec, g.econ)) {
    const top = topFloors(rec, use);
    for (let f = 1; f <= top; f++) for (const kind of KINDS) {
      // the presets at the tallest and at six tenths of it (where a new scheme starts)
      if (kind && (f < 4 || (f !== top && f !== Math.max(1, Math.round(top * 0.6))))) continue;
      const d0 = deskScheme(g, parcels, rec.bbl, { use, floors: f, product: undefined }, false);
      let d = d0;
      if (kind) {
        if (!d0.plan) continue;
        const cls = use === "mixed" ? "office" : use;
        const design = presetOn({ bbl: rec.bbl, floors: f, cov: d0.plan.coverage ?? d0.cov, year: 2002, cls }, {}, kind, 5);
        if (!design) continue;                 // the lot gives this preset no room
        d = deskScheme(g, parcels, rec.bbl, { use, floors: f, product: undefined, design }, false);
        steppedN++;
      }
      schemes++;
      const at = rec.bbl + " " + use + " " + f + "f" + (kind ? " " + kind : "") + " at " + Math.round(d.cov * 100) + "% (top " + top + ", lot " + Math.round(rec.lotArea) + " sf)";
      if (d.floors !== f) bad("the desk keeps the height asked for", at + ": desk says " + d.floors);
      if (d.plan && d.plan.floors !== d.floors) bad("the plan builds the floors that are drawn", at + ": the engine prices " + d.plan.floors);
      if (d.plan && Math.abs(d.plan.coverage - d.cov) > 1e-9) bad("the plan stands on the footprint that is drawn", at + ": the engine prices " + d.plan.coverage);
      const html = renderToString(<StudioCtx.Provider value={{ d, set: () => {}, tryOut: () => {}, peek: () => {}, peeking: false, trying: false, fresh: false }}><BuildStage game={g} parcels={parcels} bbl={rec.bbl} /></StudioCtx.Provider>);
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
      const topY = Math.min(...floors.map((b) => b.y));
      // every storey under the outline at its own width (a stepped one is narrower as it rises)
      for (const b of floors) {
        const half = Math.max(Math.abs(b.x - cx), Math.abs(b.x + b.w - cx));
        if (!(b.y >= roofAt(half) - 0.6)) { bad("the scheme stands inside the zoning outline", at + ": a storey at y " + b.y.toFixed(1) + ", outline at " + roofAt(half).toFixed(1)); break; }
      }
      if (kind) {
        // drawn as measured: no storey wider than the one under it, and the top narrower than the base
        const up = [...floors].sort((a, b) => b.y - a.y);
        if (up.some((b, i) => i > 0 && b.w > up[i - 1].w + 0.05)) bad("a stepped building narrows as it rises", at);
        if (!(up[up.length - 1].w < up[0].w - 1)) bad("a " + kind + " is drawn with its steps", at + ": base " + up[0].w.toFixed(1) + " px, top " + up[up.length - 1].w.toFixed(1) + " px");
        // The floor area the steps give up is priced: never more than the block's,
        // and less wherever the block was not already over the FAR the zoning
        // counts (there the steps only cut what the limit had cut already).
        if (!(d.plan && d0.plan && d.plan.sf <= d0.plan.sf)) bad("a stepped building is never priced with more floor area than its block", at + ": " + d.plan?.sf + " sf against the block's " + d0.plan?.sf);
        else if (d.plan.sf < d0.plan.sf) smaller++;
      }
      // the words and the handles: inside the drawing, and none on another
      const texts = [...svg.matchAll(/<text([^>]*)>([\s\S]*?)<\/text>/g)].map((m) => ({ tag: m[1], body: m[2].replace(/<!-- -->/g, "").replace(/&[#\w]+;/g, "x") }));
      const big = texts.find((t) => /pf-st-big/.test(t.tag)), note = texts.find((t) => /pf-st-note/.test(t.tag));
      const boxes: Box[] = [];
      if (big) boxes.push(textBox(big.tag, big.body, 13, 8, "the size label"));
      if (note) boxes.push(textBox(note.tag, note.body, 11, 6, "the zoning note"));
      const handles = [...svg.matchAll(/<g class="pf-st-h[^"]*"[^>]*aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/g>/g)]
        .map((m) => ({ name: m[1], r: [...m[2].matchAll(/<rect(?![^>]*pf-st-hit)[^>]*>/g)][0]?.[0] })).filter((h) => h.r) as { name: string; r: string }[];
      if (handles.length < 2) bad("the roof and the footprint each have a handle", at + ": " + handles.length);
      for (const h of handles) boxes.push({ x: num(h.r, "x"), y: num(h.r, "y"), w: num(h.r, "width"), h: num(h.r, "height"), what: "the handle '" + h.name + "'" });
      // (the drawing is the lot and its handles, from x = 150 to 570: Build.tsx VX, VW)
      const vb = (svg.match(/viewBox="([^"]+)"/)?.[1] ?? "").split(" ").map(Number);
      if (vb.length !== 4 || vb.some((v) => !isFinite(v))) { bad("the drawing has a view box", at); continue; }
      for (const b of [...boxes, ...floors]) if (b.x < vb[0] || b.y < vb[1] || b.x + b.w > vb[0] + vb[2] || b.y + b.h > vb[1] + vb[3]) bad(b.what + " is inside the drawing", at + ": " + JSON.stringify(b));
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (hit(boxes[i], boxes[j])) bad(boxes[i].what + " is clear of " + boxes[j].what, at);
      for (const b of boxes) if (floors.some((fl) => hit(b, fl))) bad(b.what + " is clear of the building", at + ": " + JSON.stringify(b));
    }
  }
}
console.log((fails ? "FAIL  " : "PASS  ") + drawn + " of " + schemes + " schemes drawn on " + lots.length + " lots: each inside its outline, priced as drawn, its labels clear" + (fails ? " — " + fails + " faults" : ""));
if (schemes < 500) { console.log("FAIL  too few schemes to mean anything (" + schemes + ")"); fails++; }
const stepsOk = steppedN >= 100 && smaller >= steppedN / 2;
console.log((stepsOk ? "PASS  " : "FAIL  ") + steppedN + " of them stepped (pyramid, wedding cake, tower on base); " + smaller + " priced with less floor area than the block");
if (!stepsOk) fails++;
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
