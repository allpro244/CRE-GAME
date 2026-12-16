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

const PL = await import("data:text/javascript;base64," + Buffer.from(buildSync({ entryPoints: [join(HERE, "../src/godot/signature/plan.ts")], bundle: true, format: "esm", write: false, platform: "node", alias: { "@": join(HERE, "../src") }, logLevel: "error" }).outputFiles[0].text).toString("base64"));

// A FORM MUST END (plan.ts MAX_OPS, "Invalid array length" on a metropolis lot seeded 1): the
// stacked forms on an absurd height, and any form held to a tiny cap, are refused, not run away
const lot = [[0, 0], [40, 0], [40, 30], [0, 30]];
for (const key of ["pencil", "jenga"]) {
  const t0 = Date.now();
  let r;
  try { r = PL.signaturePlan(lot, 1e9, "glass", 12345, key, { seed: 1 }); } catch (e) { fail(key, "threw on a billion-metre tower:", e.message); }
  if (r) fail(key, "planned a billion-metre tower");
  if (Date.now() - t0 > 2000) fail(key, "took", Date.now() - t0, "ms to refuse");
}
if (PL.signaturePlan(lot, 200, "glass", 12345, "pencil", { seed: 1, maxOps: 3 })) fail("a form over its part cap should be refused");
if (!PL.signaturePlan(lot, 200, "glass", 12345, "pencil", { seed: 1 })) fail("a sane pencil tower should plan");

let total = 0, most = 0;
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
    most = Math.max(most, l.parts.length);
  }
  total += a.length;
}
if (!total) fail("no landmarks in three grown towns");
if (most > PL.MAX_OPS / 4) fail("a real landmark comes near the part cap", most, PL.MAX_OPS);
if (fails) process.exit(1);
console.log(`godot-landmarks: ${total} landmarks over three towns (at most ${most} parts; cap ${PL.MAX_OPS}), a runaway form refused, planned without three.js (bundle: ${inputs.length} files, none of the old map's renderer)`);
