// THE GODOT LANDMARKS NEED NO THREE.JS (src/godot/landmarks.ts, src/godot/signature/): the city's
// signature towers are chosen and planned for Godot without the old map. The bundle of the module
// must not pull in three, maplibre or anything under src/map/real but the three-free facade
// families; the plan must be deterministic and must find landmarks in a grown town, each a known
// form with parts. (That the parts are the old map's own, byte for byte, was checked in the page
// when the generator moved out of RealCity: 4 metropolis landmarks, identical JSON both ways.)
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const HERE = dirname(fileURLToPath(import.meta.url));
const { makeCity, PROCEDURAL } = await import(join(HERE, "../src/citygen/index.mjs"));
const out = buildSync({ entryPoints: [join(HERE, "../src/godot/landmarks.ts")], bundle: true, format: "esm", write: false, platform: "node", metafile: true, alias: { "@": join(HERE, "../src") }, logLevel: "error" });
let fails = 0;
const fail = (...a) => { fails++; console.error("FAIL", ...a); };
const inputs = Object.keys(out.metafile.inputs).map((p) => relative(join(HERE, ".."), p));
const bad = inputs.filter((p) => /node_modules\/(three|maplibre)/.test(p) || (p.includes("src/map/real/") && !p.endsWith("src/map/real/facades.ts")));
if (bad.length) fail("the landmarks bundle pulls in the old map:", bad);
const L = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const S = await import("data:text/javascript;base64," + Buffer.from(buildSync({ entryPoints: [join(HERE, "../src/godot/signature/signature.ts")], bundle: true, format: "esm", write: false, platform: "node", logLevel: "error" }).outputFiles[0].text).toString("base64"));
const known = new Set(S.SIGNATURE_FORMS.map((f) => f.key));

let total = 0;
for (const seed of [7, 11, 23]) {
  const city = makeCity(PROCEDURAL, seed, { size: "city", density: "metropolis" });
  const ps = Object.values(city.parcels);
  let lo = 0, la = 0;
  for (const p of ps) { lo += p.centroid[0]; la += p.centroid[1]; }
  const origin = [lo / ps.length, la / ps.length];
  const a = L.landmarks(city.buildings3d, origin, seed), b = L.landmarks(city.buildings3d, origin, seed);
  if (JSON.stringify(a) !== JSON.stringify(b)) fail("not deterministic", seed);
  const keys = new Set();
  for (const l of a) {
    if (!known.has(l.key)) fail("unknown form", l.key);
    if (keys.has(l.key)) fail("a form taken twice", l.key);
    keys.add(l.key);
    if (!l.parts.length || !l.parts.some((p) => p.t === "vol" || p.t === "loft")) fail("a landmark with no body", l.bbl, l.key);
  }
  total += a.length;
}
if (!total) fail("no landmarks in three grown towns");
if (fails) process.exit(1);
console.log(`godot-landmarks: ${total} landmarks over three towns, planned without three.js (bundle: ${inputs.length} files, none of the old map's renderer)`);
