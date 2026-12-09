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
//   - (Phase 4) the read of a running job (file/job.ts), its stage and its
//     calendar's marks disagree with a job written out by hand;
//   - (Phase 2, row 2.1) a stepped building is not drawn as it is measured: a
//     pyramid whose storeys do not narrow as they rise, a storey outside the
//     outline, a handle on top of the building;
//   - a form the lot takes (citygen/forms.mjs, the tiers the map draws and
//     the pro forma's `retained` is measured on) has a storey outside the
//     outline: on the section as drawn, or on the deed's own outline wider or
//     deeper than the block, off to one side of it, a plate over more of the
//     lot than the zoning allows at that height, or a corner off the footprint;
//   - a form keeps more floor area than the block (`retained` above 1), which
//     is floor area drawn that the engine does not build: proforma.ts holds
//     it to 1, and that rail must not bind.
// The 3D city measures a stepped building in the browser (RealCity.stackOn);
// here the same geometry (citygen/forms.mjs) is run on a rectangular lot of
// the parcel's area for the drawing, and on the deed's own outline for the
// forms.
//
// Measured before forms stood on the footprint (2026-12-08, the reference
// town's 381 vacant lots, 14,988 schemes): 10,527 of 62,666 form offers kept
// more than the block (every Retail base and every Podium and tower, their
// base drawn to the lot line), and 6,071 more had a storey off the footprint
// (the shifted, jenga and twisting stacks), 1,781 of them past the lot line.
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
import { BuildStage, StudioCtx, setbackLine } from "@/ui/panels/file/Build";
import { JobStage } from "@/ui/panels/file/JobStage";
import { jobRead } from "@/ui/panels/file/job";
import { jobMarks } from "@/ui/panels/file/JobCalendar";
import { builderRecord, builtRecordOf, saidDid, saidLines } from "@/ui/panels/file/said";
import { SitePlan, sitePlanOf, stallMarks } from "@/ui/panels/file/SitePlan";
import { layoutProduct, productsForUse } from "@/engine/products";
import { firmShort } from "@/engine/firm";
import { deskScheme, legalUses, productsHere, topFloors } from "@/ui/next/scheme";
import { newGame, firstListings } from "@/engine/sim";
import { normalizeParcels } from "@/engine/mix";
import { resolveRec, lotStatementYr, ownedHoldingNoiYrFromRec, siteAtWork, useRentableSf } from "@/engine/value";
import { makeCity, PROCEDURAL, REFERENCE_SEED } from "@/citygen/index.mjs";
import { applyStack, floorSpans, formMetrics, formTiers, formsFor, schemeFootprint, CUSTOM_FORM } from "@/citygen/forms.mjs";
import { zoningEnvelope } from "@/engine/proforma";
import { presetOn } from "@/ui/next/StackEditor";

const built = makeCity(PROCEDURAL, REFERENCE_SEED, {});
normalizeParcels(built.parcels);
const parcels = built.parcels;
const g = firstListings(newGame(550991, parcels), parcels, Object.keys(parcels));

// the city's measure of a building (RealCity.stackOn, formsOn) on a 1.6:1 rectangle of the lot's area
const FT = 0.3048;
const ringsOf = (bbl: string, cov: number) => {
  const a = parcels[bbl].lotArea * FT * FT, w = Math.sqrt(a * 1.6), dd = a / w;
  const lot = [[-w / 2, -dd / 2], [w / 2, -dd / 2], [w / 2, dd / 2], [-w / 2, dd / 2]];
  return { lot, footprint: schemeFootprint(lot, cov) };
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

// every deed's outline in metres, as the map projects it (RealCity.project)
type P2 = [number, number];
const deeds: Record<string, P2[]> = {};
{
  const feats = (built.parcelFeatures as { features: { properties: { bbl: string }; geometry: { type: string; coordinates: P2[][] } }[] }).features;
  const [lon0, lat0] = feats[0].geometry.coordinates[0][0];
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  for (const ft of feats) if (ft.geometry.type === "Polygon") deeds[ft.properties.bbl] = ft.geometry.coordinates[0].slice(0, -1).map(([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * 111320]);
}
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
 * EVERY FORM THE LOT TAKES at this scheme, on the deed's own outline as the
 * desk solves them (RealCity.formsOn: the footprint from schemeFootprint, the
 * tiers from formsFor). Returns how many forms the lot took.
 */
const formKeys = new Set<string>();
function checkForms(rec: { bbl: string }, use: string, f: number, cov: number, at: string): number {
  const lot = deeds[rec.bbl];
  if (!lot) { bad("the lot has an outline", at); return 0; }
  const fp = schemeFootprint(lot, cov) as P2[];
  const hM = Math.max(3, f * 3.55);
  const block = floorSpans(fp, [{ ring: fp, base: 0, top: hM }], hM, 1)[0];
  const env = zoningEnvelope(rec as never, use as never);
  const lotSf = areaM2(lot) / (FT * FT);
  const took = formsFor({ bbl: rec.bbl, footprint: fp, lotRing: lot, hM, year: 2000, klass: use === "mixed" ? "office" : use, floors: f });
  for (const fm of took) {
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
  return took.length;
}

let schemes = 0, drawn = 0, steppedN = 0, smaller = 0, forms = 0, formsDrawn = 0;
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
      if (!kind) forms += checkForms(rec, use, f, d.cov, at);
      // THE FORMS ON THE DRAWING ITSELF, at the heights the presets are tried:
      // every storey the section draws under the outline at its own width,
      // and the form priced with no more floor area than its block.
      if (!kind && d0.plan && f >= 4 && (f === top || f === Math.max(1, Math.round(top * 0.6)))) {
        const cls = use === "mixed" ? "office" : use, c0 = d0.plan.coverage ?? d0.cov;
        for (const fm of (globalThis as any).__three.formsOn(rec.bbl, f, c0, cls, 2002) as { key: string; name: string; retained: number; skin: number }[]) {
          const df = deskScheme(g, parcels, rec.bbl, { use, floors: f, product: undefined, design: { form: fm.key, formRetained: fm.retained, formSkin: fm.skin } }, false);
          const who = fm.name + " on " + at;
          const sv = renderToString(<StudioCtx.Provider value={{ d: df, set: () => {}, tryOut: () => {}, peek: () => {}, peeking: false, trying: false, fresh: false }}><BuildStage game={g} parcels={parcels} bbl={rec.bbl} /></StudioCtx.Provider>).match(/<svg[\s\S]*?<\/svg>/)?.[0] ?? "";
          const fs: Box[] = [...sv.matchAll(/<rect[^>]*class="pf-st-floor"[^>]*>/g)].map((m) => ({ x: num(m[0], "x"), y: num(m[0], "y"), w: num(m[0], "width"), h: num(m[0], "height"), what: "floor" }));
          if (fs.length !== f) { bad("the section draws every storey of a form", who + ": " + fs.length + " drawn"); continue; }
          const env = [...((sv.match(/<path[^>]*class="pf-st-env"[^>]*>/)?.[0] ?? "").match(/\sd="([^"]+)"/)?.[1] ?? "").matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]);
          const under = (half: number) => Math.min(...env.filter(([x]) => Math.abs(x - W / 2) >= half - 0.06).map(([, y]) => y), Infinity);
          formsDrawn++;
          for (const b of fs) {
            const half = Math.max(Math.abs(b.x - W / 2), Math.abs(b.x + b.w - W / 2));
            if (!(b.y >= under(half) - 0.6)) { bad("every storey of a form is drawn inside the zoning outline", who + ": a storey " + (2 * half).toFixed(1) + " px wide at y " + b.y.toFixed(1) + ", outline at " + under(half).toFixed(1)); break; }
          }
          if (!(df.plan && df.plan.sf <= d0.plan.sf)) bad("a form is never priced with more floor area than its block", who + ": " + df.plan?.sf + " sf against the block's " + d0.plan.sf);
        }
      }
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
// ---------------------------------------------------------------- THE JOB (plan Phase 4)
// One read of a running job (file/job.ts), the stage that draws it and the
// marks on its calendar, on a job written out by hand so every answer is known:
// six floors in a pyramid, ground broken in month 10 on a 20-month programme,
// delivery slipped four months to month 34, read at month 22.
{
  const before = fails;
  const rec = lots.find((r) => legalUses(r, g.econ).some((u) => topFloors(r, u) >= 6))!;
  const use = legalUses(rec, g.econ).find((u) => topFloors(rec, u) >= 6)!;
  const d0 = deskScheme(g, parcels, rec.bbl, { use, floors: 6, product: undefined }, false);
  const site = { bbl: rec.bbl, floors: 6, cov: d0.plan!.coverage ?? d0.cov, year: 2002, cls: "office" };
  const design = presetOn(site, d0.design, "pyramid", 4) ?? d0.design;
  const dev = {
    bbl: rec.bbl, use, mix: d0.plan!.mix, sf: d0.plan!.sf, floors: 6, coverage: site.cov, design,
    costTotal: 10e6, hardCost: 8e6, contract: "gmp", contingency: 5e5, contingencyUsed: 2e5,
    lender: "A bank", commitment: 6e6, drawn: 1e6, loanBalance: 1.05e6, interestReserve: 4e5, reserveUsed: 5e4,
    equityBudget: 4e6, equitySpent: 4e6, ratePct: 7, startM: 10, deliverM: 34, baseMonths: 20, events: 2,
    signed: [{ sf: 1000, use: "office", discount: 0.9, name: "" }], lastCapitalCall: 3e5, lastCapitalCallM: 20,
  } as never;
  const at = { ...g, month: 22 };
  const j = jobRead(at, parcels, dev);
  const eq = (name: string, got: unknown, want: unknown) => { if (got !== want) bad("the job read: " + name, "got " + got + ", want " + want); };
  eq("budget", j.budget, 10e6); eq("paid to the builder", j.spent, 5e6);
  eq("equity in", j.equityIn, 4e6); eq("loan owed", j.loan?.owed, 1.05e6); eq("loan promised", j.loan?.of, 6e6);
  eq("first promised", j.promisedM, 30); eq("months late", j.slipM, 4); eq("share of the schedule", j.done, 0.5);
  eq("setbacks", j.setbacks, 2); eq("pre-let feet", j.preletSf, 1000); eq("last capital call", j.lastCall?.amount, 3e5);
  eq("the takeout falls due five years after delivery", j.dueM, 34 + 60); eq("interest-only for two", j.ioEndsM, 34 + 24);
  eq("no loan, no due date", jobRead(at, parcels, { ...(dev as object), commitment: 0 } as never).dueM, null);
  eq("the calendar's marks", jobMarks(j).map((x) => x.label + " " + x.m).join(", "), "Ground broke 10, First promised 30, Delivers 34, Loan due 94");
  eq("on programme and unborrowed: two marks", jobMarks(jobRead(at, parcels, { ...(dev as object), commitment: 0, deliverM: 30 } as never)).length, 2);
  // the stage: the designed building in outline, filled to the share of the schedule
  const html = renderToString(<JobStage dev={dev} rec={rec} done={j.done} />);
  const ghosts = [...html.matchAll(/<rect[^>]*class="pf-job-ghost"[^>]*>/g)].map((x) => ({ w: num(x[0], "width"), y: num(x[0], "y") })).sort((a, b) => b.y - a.y);
  const up = [...html.matchAll(/<rect[^>]*class="pf-st-floor"[^>]*>/g)].length;
  if (ghosts.length !== 6 || up !== 6) bad("the job's stage draws every storey of the design", ghosts.length + " in outline, " + up + " in colour");
  if (ghosts.some((x, i) => i > 0 && x.w > ghosts[i - 1].w + 0.5) || !(ghosts[ghosts.length - 1]?.w < ghosts[0]?.w - 1)) {
    bad("a stepped building rises stepped", ghosts.map((x) => x.w.toFixed(0)).join(" "));
  }
  const clip = html.match(/<clipPath id="pf-job-up"><rect[^>]*>/)?.[0] ?? "";
  const tall = ghosts.length ? Math.max(...ghosts.map((x) => x.y)) + (ghosts[0].y - (ghosts[1]?.y ?? ghosts[0].y)) - Math.min(...ghosts.map((x) => x.y)) : 0;
  if (!clip || Math.abs(num(clip, "height") / tall - j.done) > 0.02) bad("the filled part is the share of the schedule", "filled " + num(clip, "height").toFixed(1) + " of " + tall.toFixed(1) + " px at " + j.done);
  console.log((fails === before ? "PASS  " : "FAIL  ") + "the job: one read (budget, loan, dates, pre-lets), four marks on its calendar, a pyramid rising as a pyramid, filled to the schedule");

  // THE SETBACKS, DATED (row 4.5): the engine's own list, newest first; a job from before the list has the count alone
  const before2 = fails;
  const log = [
    { m: 14, kind: "change", cost: 300000, overrun: 0 },
    { m: 17, kind: "delay", months: 2 },
    { m: 19, kind: "sub", cost: 500000, overrun: 200000, months: 2 },
    { m: 21, kind: "change", cost: 250000, overrun: 250000 },
  ];
  eq("an old job has no list", j.setbackList, null);
  const jl = jobRead(at, parcels, { ...(dev as object), events: 4, setbackLog: log } as never);
  eq("the list, newest first", jl.setbackList?.map((x) => x.m).join(","), "21,19,17,14");
  eq("a change order the contingency covered", setbackLine(log[0] as never), "$300K, paid from the contingency");
  eq("a delay", setbackLine(log[1] as never), "2 months later");
  eq("a failed subcontractor", setbackLine(log[2] as never), "$500K: $200K of it added to the budget · 2 months later");
  eq("a change order past the contingency", setbackLine(log[3] as never), "$250K, added to the budget");
  eq("a contract let over the estimate", setbackLine({ m: 10, kind: "bid", cost: 805000, overrun: 0 } as never), "$805K, paid from the contingency");

  // A BUILDING SITE IS NOT A CAR PARK: the lot's statement drops the takings once ground breaks, for whoever owns it
  const lot = lots.map((r) => ({ r, st: lotStatementYr(r, g.econ) })).find((x) => x.st.park > 0);
  if (!lot) bad("a lot that pays as a car park exists", "none of " + lots.length);
  else {
    const h = { bbl: lot.r.bbl, tenants: [], condition: "B" } as never;
    const idle = ownedHoldingNoiYrFromRec(g, lot.r, h);
    const working = { ...g, developments: { ...g.developments, [lot.r.bbl]: dev } };
    const onSite = ownedHoldingNoiYrFromRec(working, lot.r, h);
    eq("the waiting lot books its car park less the carry", Math.round(idle), Math.round(lot.st.park - lot.st.carry));
    eq("the site books the carry alone", Math.round(onSite), Math.round(-lot.st.carry));
    eq("the site's statement has no takings", lotStatementYr(lot.r, g.econ, true).park, 0);
    eq("no job, no site", siteAtWork(g, lot.r.bbl), false);
    eq("the player's job makes a site", siteAtWork(working, lot.r.bbl), true);
    const firms = (startM: number) => ({ developments: {}, month: 22, cityJobs: [{ bbl: lot.r.bbl, startM }] }) as never;
    eq("a firm's job makes a site once ground breaks", siteAtWork(firms(20), lot.r.bbl), true);
    eq("a firm's job not yet started does not", siteAtWork(firms(25), lot.r.bbl), false);
  }
  console.log((fails === before2 ? "PASS  " : "FAIL  ") + "the job's setbacks are the engine's dated list, and a lot with ground broken takes nothing as a car park");

  // YOU SAID / IT DID (Phase 5): a building written out by hand, so every pair is known. Budget $10M on
  // 20 months, opened four months late at $10.6M; rent said $38, let at $40 on half and $30 on a quarter;
  // 95% let said in 9 months, the deed's record shows it by month 42 (opened 34); worth said $12M.
  const before3 = fails;
  const built = Object.values(parcels).find((r) => r.class === "office" && r.bldgArea > 20000 && useRentableSf(r, "office") > 0 && useRentableSf(r, "retail") === 0 && useRentableSf(r, "multifamily") === 0);
  if (!built) bad("an office building to stand for one the player built", "none");
  else {
    const osf = useRentableSf(built, "office");
    const record = {
      bbl: built.bbl, use: "office", sf: built.bldgArea, floors: built.floors, openedM: 34, cost: 10.6e6, setbacks: 2, appraised: 8e6,
      said: { startM: 10, cost: 10e6, months: 20, study: { rent: { office: 38 }, leaseUpM: 9, cap: 6 }, yours: { noi: 7e5, value: 12e6, yoc: 7, profit: 2e6 } },
    };
    const lease = (sfT: number, rentPsf: number) => ({ name: "T", use: "office", sector: "tech", credit: "regional", sf: sfT, rentPsf, net: false, startM: 34, endM: 154 });
    const hold = {
      bbl: built.bbl, tenants: [lease(osf * 0.5, 40), lease(osf * 0.25, 30)], condition: "good", costBasis: 10.6e6, boughtM: 5, deliveredM: 34,
      loan: null, mezz: null, hist: [[36, 400, 3000, 1e5], [39, 700, 3500, 3e5], [42, 960, 3667, 6e5], [45, 750, 3667, 6e5]],
    };
    const world = { ...g, month: 46, holdings: { [built.bbl]: hold }, developments: {}, builtRecords: [record] } as never;
    eq("the record of the building on a lot", builtRecordOf(world, built.bbl), record);
    eq("no record, no strip", builtRecordOf(g, built.bbl), null);
    const x = saidDid(world, parcels, record as never);
    const name = (m: number) => "m" + m;
    const L = saidLines(x, name);
    const line = (k: string) => { const l = L.find((y) => y.k === k); return l ? [l.said, l.did, l.note ?? "", l.tone ?? ""].join(" | ") : "missing"; };
    eq("the pairs", L.map((l) => l.k).join(", "), "Cost, Time to build, Rent, office, 95% let, Worth");
    eq("cost", line("Cost"), "$10.00M | $10.60M | $600K (6%) over | bad");
    eq("time", line("Time to build"), "20 months | 24 months | 4 months late | bad");
    eq("rent on the leases signed, by feet", line("Rent, office"), "$38.00 | $36.67 | 4% below, on 75% of the space | bad");
    eq("the lease-up, off the deed's own record", line("95% let"), "in 9 months | within 8 months | by m42 | good");
    eq("worth said", x.worth?.said, 12e6); eq("appraised the day it opened", x.worth?.opened, 8e6);
    if (!(x.worth?.today! > 0)) bad("the appraisal the deed carries today", String(x.worth?.today));
    // nothing let, and past the date
    const empty = saidDid({ ...(world as object), holdings: { [built.bbl]: { ...hold, tenants: [], hist: [] } } } as never, parcels, record as never);
    const E2 = saidLines(empty, name);
    eq("nothing let", E2.find((y) => y.k === "Rent, office")?.did, "nothing let yet");
    eq("empty and past the date", [E2.find((y) => y.k === "95% let")?.did, E2.find((y) => y.k === "95% let")?.note, E2.find((y) => y.k === "95% let")?.tone].join(" | "), "0% after 12 months | 3 months past your date | bad");
    // sold: the cost and the time stand, the worth is the price it fetched
    const soldW = { ...(world as object), month: 52, holdings: {}, propertyLog: { [built.bbl]: [{ m: 50, kind: "trade", party: "A buyer", otherParty: firmShort(g), amount: 11e6 }] } } as never;
    const S = saidLines(saidDid(soldW, parcels, record as never), name);
    eq("sold: the pairs", S.map((l) => l.k).join(", "), "Cost, Time to build, Worth");
    eq("sold: the worth is the price", [S[2].said, S[2].did, S[2].note, S[2].tone].join(" | "), "$12.00M | sold for $11.00M | m50 | bad");
    // no study: only what the job itself can answer
    const bare = { ...record, said: { startM: 10, cost: 10e6, months: 20 } };
    eq("no study: cost and time alone", saidLines(saidDid({ ...(world as object), builtRecords: [bare] } as never, parcels, bare as never), name).map((l) => l.k).join(", "), "Cost, Time to build");
    // THE RECORD ACROSS JOBS (5.3): the building above, still held, and a second one built on budget, early, and sold
    const other = Object.values(parcels).find((r) => r.bbl !== built.bbl && r.class === "office" && r.bldgArea > 20000);
    if (!other) bad("a second building for the record", "none");
    else {
      const second = { bbl: other.bbl, use: "office", sf: other.bldgArea, floors: other.floors, openedM: 40, cost: 5e6, setbacks: 0, appraised: 6e6,
        said: { startM: 20, cost: 5e6, months: 22, study: { rent: { office: 30 }, leaseUpM: 6, cap: 6 }, yours: { noi: 4e5, value: 6e6, yoc: 8, profit: 1e6 } } };
      const both = { ...(world as object), builtRecords: [record, second], propertyLog: { [other.bbl]: [{ m: 44, kind: "trade", party: "A buyer", otherParty: firmShort(g), amount: 7.2e6 }] } } as never;
      const R = builderRecord(both, parcels, name);
      eq("the record lists every building, newest first", R.rows.map((r) => r.x.r.bbl).join(), [other.bbl, built.bbl].join());
      eq("the second is off the books", R.rows[0].x.owned, false);
      eq("cost across the jobs", R.sum.cost.toFixed(4), ((10.6e6 + 5e6) / (10e6 + 5e6) - 1).toFixed(4));
      eq("late jobs and the months lost", R.sum.late + " late, " + R.sum.lateMonths + " months", "1 late, 4 months");
      eq("rent, by the feet let", R.sum.rent ? R.sum.rent.pct.toFixed(4) + " in " + R.sum.rent.n : "none", (36.6667 / 38 - 1).toFixed(4) + " in 1");
      eq("lease-ups judged", R.sum.letUp ? R.sum.letUp.made + " of " + R.sum.letUp.n : "none", "1 of 1");
      eq("worth across both: the appraiser for the one held, the price for the one sold", R.sum.worth?.n, 2);
      const held = R.rows[1].x.worth!.today!;
      eq("worth sum", R.sum.worth!.pct.toFixed(4), ((held + 7.2e6) / (12e6 + 6e6) - 1).toFixed(4));
      eq("no buildings, no record", builderRecord(g, parcels, name).rows.length, 0);
    }
  }
  console.log((fails === before3 ? "PASS  " : "FAIL  ") + "you said / it did: cost, time, rent on the leases signed, the lease-up off the deed's record, worth against the appraiser or the sale; and the sums across jobs");
}

// A PRODUCT'S SITE PLAN (6.2). A strip centre or a warehouse is drawn from
// above, off the engine's own layout: the bands' areas are the layout's and
// add up to the lot, every stall and every door is on the drawing, and the
// studio draws that plan (not a section) for the product the plan prices.
{
  const before4 = fails;
  let plans = 0, staged = 0;
  const kinds = new Set<string>();
  // every product on every lot size it takes (a sweep, 7% apart), then the town's own lots
  const sweep: { bbl: string; lotArea: number }[] = [];
  for (let a = 4000; a < 4e6; a *= 1.07) sweep.push({ bbl: "", lotArea: Math.round(a) });
  for (const rec of [...sweep, ...all]) {
    for (const use of ["retail", "industrial"] as const) for (const pt of rec.bbl ? productsHere(use, rec.lotArea) : productsForUse(use)) {
      const site = layoutProduct(pt, rec.lotArea);
      if (!site) continue;
      const at = pt.short + " on " + (rec.bbl || "a lot") + " (" + Math.round(rec.lotArea) + " sf)";
      const P = sitePlanOf(site, rec.lotArea);
      plans++; kinds.add(pt.key);
      const want: Record<string, number> = { building: site.gsf, parking: site.parkingSf, court: site.courtSf, open: site.openSf, excess: site.excessSf };
      for (const b of P.bands) if (b.sf !== want[b.k]) bad("a band's area is the layout's", at + ": " + b.k + " " + b.sf + " against " + want[b.k]);
      for (const k of Object.keys(want)) if (want[k] > 0 && !P.bands.some((b) => b.k === k)) bad("every part of the layout is on the plan", at + ": no " + k);
      const sum = P.bands.reduce((a, b) => a + b.sf, 0);
      if (Math.abs(sum - rec.lotArea) > 2) bad("the bands add up to the lot", at + ": " + sum + " against " + rec.lotArea);
      if (Math.abs(P.wFt * P.dFt - rec.lotArea) > 1e-6 * rec.lotArea) bad("the lot is drawn at its own area", at + ": " + P.wFt * P.dFt);
      let y = 0;
      for (const b of P.bands) {
        if (Math.abs(b.y - y) > 1e-6 || Math.abs(b.d * P.wFt - b.sf) > 1e-6 * Math.max(1, b.sf)) { bad("each band is a strip of its own area, one after the next", at + ": " + b.k); break; }
        y += b.d;
      }
      const park = P.bands.find((b) => b.k === "parking");
      const marks = stallMarks(site.stalls, park?.d ?? 0);
      if (marks.length !== site.stalls) bad("every stall is counted out", at + ": " + marks.length + " marks for " + site.stalls + " stalls");
      if (marks.some((m) => !(m.x > 0 && m.x < 1 && m.y0 >= 0 && m.y1 <= 1 && m.y1 > m.y0))) bad("every stall is inside the car park", at);
      if (new Set(marks.map((m) => m.x.toFixed(6) + "," + m.y0.toFixed(6))).size !== marks.length) bad("no two stalls on one mark", at);
      // the drawing itself
      const svg = renderToString(<SitePlan site={site} lotSf={rec.lotArea} short={pt.short} color="#888" caption="" viewBox="0 0 640 380" />);
      const n = (cls: string) => (svg.match(new RegExp('class="' + cls + '"', "g")) ?? []).length;
      if (n("pf-plan-stall") !== site.stalls) bad("the drawing has every stall", at + ": " + n("pf-plan-stall") + " of " + site.stalls);
      if (n("pf-plan-door") !== (site.courtSf > 0 ? site.doors : 0)) bad("the drawing has every door", at + ": " + n("pf-plan-door") + " of " + site.doors);
      if (!svg.includes(site.stalls.toLocaleString() + " stall")) bad("the stalls are named in figures", at);
      for (const m of svg.matchAll(/<rect[^>]*class="pf-plan-(building|parking|court|open|excess)"[^>]*>/g)) {
        const lot = svg.match(/<rect[^>]*class="pf-plan-lot"[^>]*>/)![0];
        const share = (num(m[0], "width") * num(m[0], "height")) / (num(lot, "width") * num(lot, "height"));
        if (Math.abs(share - want[m[1]] / rec.lotArea) > 0.004) bad("a band is drawn at its share of the lot", at + ": " + m[1] + " drawn " + share.toFixed(3) + ", is " + (want[m[1]] / rec.lotArea).toFixed(3));
      }
      // THE STUDIO draws the plan of the product the engine prices, on the town's own lots
      if (rec.bbl) {
        const d = deskScheme(g, parcels, rec.bbl, { use, product: pt.key }, false);
        if (!d.plan?.product?.site) continue;
        staged++;
        const html = renderToString(<StudioCtx.Provider value={{ d, set: () => {}, tryOut: () => {}, peek: () => {}, peeking: false, trying: false, fresh: false }}><BuildStage game={g} parcels={parcels} bbl={rec.bbl} /></StudioCtx.Provider>);
        const stage = html.match(/<svg[^>]*pf-plan[\s\S]*?<\/svg>/)?.[0] ?? "";
        if (!stage) { bad("the studio draws a product from above", at); continue; }
        const ps = d.plan.product.site;
        if ((stage.match(/class="pf-plan-stall"/g) ?? []).length !== ps.stalls) bad("the studio's plan has the priced plan's stalls", at + ": " + ps.stalls);
        if (!stage.includes(ps.gsf.toLocaleString() + " sf")) bad("the studio's plan names the priced building's feet", at + ": " + ps.gsf);
        if (html.includes("pf-st-floor")) bad("a product has no section", at);
      }
    }
  }
  const plansOk = fails === before4 && plans >= 100 && kinds.size >= 4 && staged >= 3;
  if (!plansOk && fails === before4) { fails++; console.log("FAIL  too few site plans to mean anything (" + plans + " plans, " + kinds.size + " products, " + staged + " in the studio)"); }
  console.log((plansOk ? "PASS  " : "FAIL  ") + plans + " product site plans (" + kinds.size + " products): each band the layout's own area, adding up to the lot, every stall and door counted out; " + staged + " drawn in the studio from the priced plan");
}

if (schemes < 500) { console.log("FAIL  too few schemes to mean anything (" + schemes + ")"); fails++; }
const formsOk = forms >= 2000 && formKeys.size >= 25 && formsDrawn >= 300 && ["retail base", "podium", "base", "shifted", "jenga"].every((k) => formKeys.has(k));
console.log((formsOk ? "PASS  " : "FAIL  ") + forms + " forms checked on those lots' own outlines (" + formKeys.size + " kinds) and " + formsDrawn + " on the drawn section: storey by storey against the outline, and against the block's floor area");
if (!formsOk) fails++;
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
