// THE BUILD DESK'S MEASURES, WITHOUT THE MAP (src/map/deskShapes.ts, RealCity facadeThumb).
//
// The Build desk measured a building (StackEditor stackOn, the Form row's formsOn) and drew its
// facade cards (LookPicker facadeThumb) by asking the old map's 3D layer (window.__three). Under
// the Godot city there is no such layer, so those are pure functions now, and the layer calls
// the same ones. This holds them to what the layer answered before they moved:
//   --record   in the browser game, ask the layer (as the desk did) and write the answers
//   (default)  ask the pure functions (window.__desk, as the desk does now) and the layer
//              (the browser game, unchanged) and compare both with the recording
//
//   node test/desk-shapes.mjs [--record]    PAGE=<one-file build> (default dist/broadway-and-wall.html)
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PAGE = process.env.PAGE ?? join(HERE, "..", "dist", "broadway-and-wall.html");
const GOLDEN = join(HERE, "desk-shapes.golden.json");
const RECORD = process.argv.includes("--record");
const { chromium } = createRequire(import.meta.url)("playwright");

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(pathToFileURL(PAGE).href);
await page.waitForFunction(() => window.__bw?.getState().phase === "menu", null, { timeout: 60000 });
await page.fill("#setup-seed-in", "4242");
await page.keyboard.press("Tab");
await page.getByRole("button", { name: /Break ground/ }).click();
await page.waitForFunction(() => window.__bw.getState().phase === "playing", null, { timeout: 240000 });
// the old layer, built (it answered nothing while it was raising the city)
await page.waitForFunction(() => window.__three?.buildState?.phase === "drawn", null, { timeout: 300000 });

const run = (mode) => page.evaluate(async (mode) => {
  const s = window.__bw.getState();
  const ps = Object.values(s.parcels).filter((p) => p.class !== "land" || true).sort((a, b) => (a.bbl < b.bbl ? -1 : 1));
  const big = [...ps].sort((a, b) => b.lotArea - a.lotArea || (a.bbl < b.bbl ? -1 : 1)).slice(0, 2).map((p) => p.bbl);
  const mid = ps.filter((_, i) => i % Math.max(1, Math.floor(ps.length / 6)) === 0).slice(0, 6).map((p) => p.bbl);
  // one assembled site: the first lot with a neighbour, and that neighbour folded into it
  const parent = ps.find((p) => (s.adjacency?.[p.bbl] ?? []).length)?.bbl;
  const merged = parent ? { [s.adjacency[parent][0]]: parent } : {};
  const sigs = ["cathedral", "sunburst", "halo", "prisms", "crystal"];
  const api = (m) => mode === "layer" ? (window.__three.setSites(m), window.__three) : window.__desk.on(m);
  const ask = (a, bbls) => {
    const out = {};
    for (const b of bbls) {
      const forms = a.formsOn(b, 12, 0.85, "office", 2005);
      const r = { forms, plain: a.stackOn(b, 12, 0.85, [{ floors: 4, insetFt: 0 }, { floors: 8, insetFt: 15 }], {}) };
      if (forms[0]) r.form = a.stackOn(b, 12, 0.85, [{ floors: 6, insetFt: 0 }, { floors: 6, insetFt: 10 }], { form: forms[0].key, year: 2005, cls: "office" });
      out[b] = r;
    }
    return out;
  };
  const res = { lots: ask(api({}), [...mid, ...big]) };
  res.sig = {};
  const a0 = api({});
  for (const b of big) for (const k of sigs) {
    res.sig[b + ":" + k] = a0.stackOn(b, 30, 0.8, [{ floors: 30, insetFt: 0 }], { signature: k });
    res.sig[b + ":" + k + ":steps"] = a0.stackOn(b, 30, 0.8, [{ floors: 18, insetFt: 0 }, { floors: 12, insetFt: 12 }], { signature: k });
  }
  if (parent) res.site = ask(api(merged), [parent]);
  api({});
  // the facade cards: the picture's own bytes, hashed
  const hash = async (u) => u ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(u)))).map((x) => x.toString(16).padStart(2, "0")).join("") : null;
  const thumb = mode === "layer" ? (k) => window.__three.facadeThumb(k) : (k) => window.__desk.facadeThumb(k);
  res.thumbs = {};
  for (const k of ["brick", "brick#2", "glass", "limestone", "metalpanel", "nosuchfacade"]) res.thumbs[k] = await hash(thumb(k));
  return res;
}, mode);

const round = (x) => JSON.parse(JSON.stringify(x, (_, v) => typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v));
let code = 0;
if (RECORD) {
  const got = round(await run("layer"));
  writeFileSync(GOLDEN, JSON.stringify(got) + "\n");
  console.log(`desk-shapes: recorded ${Object.keys(got.lots).length} lots, ${Object.keys(got.sig).length} landmark measures, site ${!!got.site}, ${Object.values(got.thumbs).filter(Boolean).length} facade cards`);
} else {
  if (!existsSync(GOLDEN)) { console.log("desk-shapes: no recording; run with --record on the old code"); process.exit(2); }
  const want = readFileSync(GOLDEN, "utf8").trim();
  for (const mode of ["desk", "layer"]) {
    const got = JSON.stringify(round(await run(mode)));
    const ok = got === want;
    if (!ok) {
      code = 1;
      const a = JSON.parse(want), b = JSON.parse(got);
      for (const k of Object.keys(a)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) console.log(`  ${mode}: ${k} differs`);
    }
    console.log(`desk-shapes: ${mode === "desk" ? "the pure functions (the desk)" : "the old layer (the browser game)"} ${ok ? "match" : "DIFFER from"} the recording`);
  }
  // WHAT THE LOT CAN TAKE (designSigFits): the layer still tells the desk as it draws the scheme
  // (unchanged); the pure previewFits must say the same, less the two notes only a built city has
  const fits = await page.evaluate(async () => {
    const st = window.__bw;
    const s = st.getState();
    const ps = Object.values(s.parcels).sort((a, b) => b.lotArea - a.lotArea || (a.bbl < b.bbl ? -1 : 1));
    const lots = [ps[0], ps[1], ps[Math.floor(ps.length / 3)], ps[Math.floor(ps.length / 2)]].map((p) => p.bbl);
    const designs = [{}, { facade: "brick#2" }, { form: "setback" }, { facade: "glass", corner: "tower" }];
    const out = [];
    for (const bbl of lots) for (const [i, design] of designs.entries()) for (const floors of [8, 30]) {
      st.setState({ designSigFits: null });
      st.getState().setDesignPreview({ bbl, use: "office", floors, cov: 0.8, design });
      let layer = null;
      for (let t = 0; t < 100 && !layer; t++) { await new Promise((r) => setTimeout(r, 50)); layer = st.getState().designSigFits; }
      const city = (layer ?? []).filter((k) => k !== "street:landmark" && !k.startsWith("layout:"));
      const desk = window.__desk.fits();
      out.push({ at: `${bbl} design ${i} ${floors}fl`, ok: !!layer && JSON.stringify(city) === JSON.stringify(desk), layer: layer && city, desk });
    }
    st.getState().setDesignPreview(null);
    return out;
  });
  const bad = fits.filter((f) => !f.ok);
  for (const f of bad.slice(0, 4)) console.log(`  fits ${f.at}: layer ${JSON.stringify(f.layer)}\n        desk  ${JSON.stringify(f.desk)}`);
  if (bad.length) code = 1;
  console.log(`desk-shapes: what the lot can take, ${fits.length - bad.length} of ${fits.length} previews as the layer says`);
}
if (errors.length) { console.log("page errors:\n  " + errors.join("\n  ")); code = 1; }
await browser.close();
process.exit(code);
