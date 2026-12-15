// LOOK SHOTS: a landmark or a facade drawn on one lot of a real game, the way
// the Build studio previews it (store.setDesignPreview), photographed from the
// street. The instrument for judging how a form or a facade LOOKS: the
// catalogue says what a form is; only a picture says whether it reads as one.
//
//   node tools/look-shot.mjs --sig flatiron,shard        landmarks
//   node tools/look-shot.mjs --fac deco,decobrick        facades (a mid-rise)
//   node tools/look-shot.mjs --looks 'gambrel={"roof":"gambrel","facade":"brick","floors":4}'
//   ... --out dir  --floors 60  --views 2  --bbl <lot>  --html playable/broadway-and-wall.html
//
// One game, one lot, one camera for every shot, so two shots differ only by
// what was drawn. Uses the built playable (pnpm package:playable first).
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { mkdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const out = resolve(flag("out", "dist-looks"));
const html = resolve(flag("html", "playable/broadway-and-wall.html"));
const views = Number(flag("views", 2));
const sigArg = flag("sig", ""), facArg = flag("fac", "");
const fixedBbl = flag("bbl", "");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 900, height: 1100 }, deviceScaleFactor: 1 });
const errs = [];
page.on("pageerror", (e) => errs.push(String(e)));
await page.goto("file://" + html);
await page.waitForFunction(() => !!window.__store && [...document.querySelectorAll("button")].some((b) => b.textContent.includes("Break ground")), null, { timeout: 120000 });
await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Break ground"))?.click());
await page.waitForFunction(() => window.__store.getState().phase === "playing" && !!window.__three && !!window.__map, null, { timeout: 180000 });
// the whole 3D city built and drawn (RealCityLayer.live), not the flat stand-ins
await page.waitForFunction(() => window.__three && window.__three.live === true, null, { timeout: 600000 }).catch(() => console.log("3D city never reported ready"));
await page.waitForTimeout(4000);
// the picture only: every panel, card and button hidden
await page.addStyleTag({ content: "body * { visibility: hidden !important } .maplibregl-canvas, .maplibregl-canvas-container, .maplibregl-map { visibility: visible !important }" });


// one lot for every shot: big, a little oblong (twin forms need 1.6), not a corner of nowhere
const lot = await page.evaluate((want) => {
  const ps = Object.values(window.__store.getState().parcels);
  if (want) { const p = ps.find((x) => x.bbl === want); return p && { bbl: p.bbl, c: p.centroid, f: p.lotFront, d: p.lotDepth, a: p.lotArea }; }
  const ok = ps.filter((p) => p.lotArea > 30000 && p.lotArea < 70000 && p.lotFront && p.lotDepth && Math.max(p.lotFront, p.lotDepth) / Math.min(p.lotFront, p.lotDepth) > 1.6 && Math.max(p.lotFront, p.lotDepth) / Math.min(p.lotFront, p.lotDepth) < 2.2);
  // a town without such a lot: the biggest ordinary one
  if (!ok.length) ok.push(...ps.filter((p) => p.lotArea > 15000 && p.lotArea < 90000 && p.lotFront && p.lotDepth));
  ok.sort((a, b) => b.demandScore - a.demandScore);
  const p = ok[0];
  return p && { bbl: p.bbl, c: p.centroid, f: p.lotFront, d: p.lotDepth, a: p.lotArea };
}, fixedBbl);
if (!lot) { console.log("no lot"); process.exit(1); }
console.log("lot", lot.bbl, Math.round(lot.a), "sf", lot.f, "x", lot.d);

async function shoot(name, preview, distM, lookUp) {
  // --resume: a shot already on disk is not taken again
  if (argv.includes("--resume") && existsSync(join(out, `${name}-0.png`))) return;
  await page.evaluate((p) => window.__store.getState().setDesignPreview(p), preview);
  await page.waitForTimeout(2500);
  await page.waitForFunction(() => window.__three && window.__three.live !== false, null, { timeout: 300000 }).catch(() => {});
  for (let v = 0; v < views; v++) {
    await page.evaluate(({ c, distM, lookUp, bearing, zoomT, zoomF }) => {
      const m = window.__map;
      // stand back from the lot along the bearing and look at it, tilted up
      m.jumpTo({ center: c, zoom: lookUp ? zoomT : zoomF, pitch: lookUp ? 74 : 66, bearing });
      m.panBy([0, lookUp ? -260 : -120], { duration: 0 });
      void distM;
    }, { c: lot.c, distM, lookUp, bearing: [-25, 145, 60][v % 3], zoomT, zoomF });
    await page.waitForTimeout(3500);
    // a loaded machine draws slowly: wait long, and once more
    try { await page.screenshot({ path: join(out, `${name}-${v}.png`), timeout: 120000 }); }
    catch { await page.waitForTimeout(5000); await page.screenshot({ path: join(out, `${name}-${v}.png`), timeout: 180000 }); }
  }
  console.log("shot", name);
}

const floors = Number(flag("floors", 0));
const zoomT = Number(flag("zt", 16.9)), zoomF = Number(flag("zf", 17.8));
if (sigArg) {
  const keys = sigArg.split(",");
  for (const key of keys) await shoot("sig-" + key, { bbl: lot.bbl, use: "office", floors: floors || 60, cov: 0.55, design: { signature: key } }, 300, true);
}
if (facArg) {
  for (const fam of facArg.split(",")) {
    const [f, base] = fam.split(":");
    await shoot("fac-" + fam.replace(/[:#]/g, "_"), { bbl: lot.bbl, use: "office", floors: floors || 18, cov: 0.7, design: { facade: f, ...(base ? { base } : {}) } }, 120, false);
  }
}
// --looks 'name={"roof":"gambrel","facade":"brick"};name2={...}': any design, by name
const looksArg = flag("looks", "");
if (looksArg) {
  for (const part of looksArg.split(";").filter(Boolean)) {
    const i = part.indexOf("="), name = part.slice(0, i), design = JSON.parse(part.slice(i + 1));
    const fl = design.floors ?? (floors || 12); delete design.floors;
    await shoot("look-" + name, { bbl: lot.bbl, use: design.use ?? "office", floors: fl, cov: 0.6, design }, 150, fl > 25);
  }
}
if (errs.length) console.log("page errors:", errs.slice(0, 5).join(" | "));
await browser.close();
