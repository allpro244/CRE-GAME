// THE OLDER LANDMARK TOWERS A PLAYER CAN BUILD (src/godot/landmarks.ts, src/godot/signature/) are planned for Godot
// without the old map: the bundle of the module must not pull in three, maplibre or anything under src/map/real but
// the three-free facade families, and every form on offer stands on some lot, the same each time. No town starts with
// one: its own towers are whole designs (prototypes/street-block/godot/mason.gd).
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const HERE = dirname(fileURLToPath(import.meta.url));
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
if (known.has("halo")) fail("retired crown offered in Build Desk");
if (L.signatureParts("old", lot, 180, "office", 2005, { signature: "halo" }, 1)) fail("legacy crown rendered");
for (const facade of ["harbor#smoke", "garden#warm", "artdeco#midnight"]) {
  const selected = L.signatureParts("test", lot, 180, "office", 2005, { signature: "crystal", facade }, 1);
  if (selected?.fam !== facade || !selected.parts.some(part => part.fam === facade)) fail("lost finish", facade);
}
const savedSkin = L.signatureParts("test", lot, 180, "office", 2005, { signature: "crystal", facade: "brick#3" }, 1);
if (savedSkin?.fam !== "brick") fail("legacy numeric finish lost its base family");
const legacy = PL.signaturePlan(lot, 180, "glass", 1, "halo", { seed: 1 });
if (!legacy || legacy.ops.some(p => p.t === "inst") || legacy.ops.length !== 2) fail("legacy floor plates");

// THE THIRTEEN RETIRED FORMS (signature.ts RETIRED_FORMS): not offered, and a saved building that has one is
// drawn as its stand-in
const retired = Object.entries(S.RETIRED_FORMS);
if (retired.length !== 13 || S.SIGNATURE_FORMS.length !== 23) fail("the catalogue should be 23 forms and 13 retired", S.SIGNATURE_FORMS.length, retired.length);
const saved = (lot, h, signature, facade, stack) => L.signatureParts("saved", lot, h, "office", 2005, { signature, facade, stack }, 1);
for (const [old, now] of retired) {
  if (known.has(old) || !known.has(now)) fail("a retired form offered, or its stand-in is not", old, now);
  const [a, b] = [old, now].map((key) => saved([[0, 0], [80, 0], [80, 45], [0, 45]], 260, key, "artdeco#midnight"));
  if (!a || JSON.stringify(a.parts) !== JSON.stringify(b?.parts)) fail("a saved tower is not drawn as its stand-in", old, now);
}
// ...on the lots the old form took, though the stand-in is not offered on them
const snug = [[0, 0], [34, 0], [34, 23], [0, 23]];
if (!saved(snug, 131, "gate") || saved(snug, 131, "petronas")) fail("a saved gateway lost its lot");
if (saved(snug, 400, "gate")) fail("a saved gateway too tall for its lot drawn as a needle");
// ...and without the player's steps where the stand-in cannot take them
const own = (key) => saved([[0, 0], [50, 0], [50, 40], [0, 40]], 107, key, undefined, [{ floors: 20, insetFt: 0 }, { floors: 10, insetFt: 10 }]);
if (!own("walkie") || own("bullet")) fail("a saved flared top lost over its own steps");
// a lot the plan used to run on for ever on (the rays of the warp)
if (!saved([[0, 0], [28.5, 6], [25, 26.5]], 110, "bullet")) fail("a bullet should stand on a three-cornered lot");

// WHAT THE DESK SAYS OF A LOT (deskShapes.ts landmarkBar): every form has the lots it suits, a form is offered from the
// very floor it starts at, and "to" is the last floor its own plan stands at
const suits = Object.keys(S.SUITS).sort().join(), offered = [...known].sort().join();
if (suits !== offered) fail("signature.ts SUITS and the forms on offer differ", suits, offered);
const D = await import("data:text/javascript;base64," + Buffer.from(buildSync({ entryPoints: [join(HERE, "../src/map/deskShapes.ts")], bundle: true, format: "esm", write: false, platform: "node", alias: { "@": join(HERE, "../src") }, define: { "import.meta.env": "{}" }, logLevel: "silent" }).outputFiles[0].text).toString("base64"));
const [lon, lat] = [-74, 40.7], kx = 111320 * Math.cos(lat * Math.PI / 180);
const box = (w, d) => [[0, 0], [w, 0], [w, d], [0, d]].map(([x, y]) => [lon + x / kx, lat + y / 111320]);
const desk = D.lotsFrom([lon, lat], { square: box(24, 24), thin: box(12, 36), long: box(60, 24) }, {}, 1);
const says = (bbl, floors) => D.previewFits(desk, { bbl, cls: "office", heightM: floors * 3.55, floors, cov: 1, year: 2010 });
if (!says("square", 40).includes("helix") || !says("square", 39).includes("no:helix:from:40")) fail("a helix goes from 40 floors", says("square", 40).filter((x) => /helix/.test(x)));
const top = +says("square", 90).find((x) => x.startsWith("no:shard:to:"))?.split(":")[3];
if (!(top > 45) || !says("square", top).includes("shard") || says("square", top + 1).includes("shard")) fail("the most floors a shard takes", top);
if (!says("thin", 40).includes("no:shard:long") || !says("square", 40).includes("no:petronas:short") || !says("long", 40).includes("petronas")) fail("the lots that are too long or too short", says("thin", 40));

for (const key of ["wave", "vertforest"]) {
  const t0 = Date.now();
  let r;
  try { r = PL.signaturePlan(lot, 1e9, "glass", 12345, key, { seed: 1 }); } catch (e) { fail(key, "threw on a billion-metre tower:", e.message); }
  if (r) fail(key, "planned a billion-metre tower");
  if (Date.now() - t0 > 2000) fail(key, "took", Date.now() - t0, "ms to refuse");
}
if (PL.signaturePlan(lot, 200, "glass", 12345, "notched", { seed: 1, maxOps: 3 })) fail("a form over its part cap should be refused");
if (!PL.signaturePlan(lot, 200, "glass", 12345, "notched", { seed: 1 })) fail("a sane notched tower should plan");

// every form on offer, on a lot and at a height it suits
let most = 0;
for (const f of S.SIGNATURE_FORMS) {
  const plans = [[40, 40], [80, 45], [60, 60], [28, 28]].flatMap(([w, d]) => [30, 45, 60, 80, 110].filter((n) => n >= f.minFloors).map((n) => () =>
    L.signatureParts("lot", [[0, 0], [w, 0], [w, d], [0, d]], n * 3.55, "office", 2005, { signature: f.key }, 1)));
  const plan = plans.find((p) => p()), one = plan?.();
  if (!one) { fail("a form on offer that stands on no lot", f.key); continue; }
  if (JSON.stringify(one) !== JSON.stringify(plan())) fail("not the same twice", f.key);
  if (!one.parts.some((p) => p.t === "vol" || p.t === "loft")) fail("a landmark with no body", f.key);
  most = Math.max(most, one.parts.length);
}
if (most > PL.MAX_OPS / 4) fail("a landmark comes near the part cap", most, PL.MAX_OPS);

if (fails) process.exit(1);
console.log(`godot-landmarks: ${S.SIGNATURE_FORMS.length} landmarks a player can build (at most ${most} parts; cap ${PL.MAX_OPS}), a runaway form refused, planned without three.js (bundle: ${inputs.length} files, none of the old map's renderer)`);
