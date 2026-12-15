#!/usr/bin/env node
// The desktop game's Godot bridge (src/godot/) must not need the old browser map's drawing:
// no three.js, no MapLibre, nothing from src/map/real (the frozen browser backup).
// Data helpers in src/map (cityVisuals, volume, demandTiers) are fine: they draw nothing.
//
// ALLOW holds the imports still pending: the buildings step is moving the landmark generator
// (the signature forms) out of RealCity.ts into a module without three. When it is gone, delete its entry: the test then fails if the import is still there, and also if an
// allowed import is gone but still listed, so this list cannot go stale.
//   node test/godot-decoupled.mjs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(ROOT, "src/godot");
const ALLOW = {
  // the facade catalogue still lives in src/map/real/facades.ts (which imports three); move its data to a shared module later
  "src/godot/landmarks.ts": ["@/map/real/facades"],
  "src/godot/signature/plan.ts": ["@/map/real/facades"],
  // the Build desk / property 3D views run the old 3D layer headless in the Godot window (stopgap until they are drawn in Godot)
  "src/godot/headlessCity.ts": ["@/map/real/RealCity"],
};

const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx|mts|js|mjs)$/.test(f)) files.push(p);
  }
})(DIR);

const banned = (spec, from) => {
  if (spec === "three" || spec.startsWith("three/") || spec === "maplibre-gl" || spec.startsWith("maplibre-gl/")) return true;
  if (spec.startsWith("@/map/real")) return true;
  if (spec.startsWith(".")) return resolve(dirname(from), spec).startsWith(join(ROOT, "src/map/real"));
  return false;
};

const bad = [];
const seen = {};
for (const f of files) {
  const rel = relative(ROOT, f).split("\\").join("/");
  const src = readFileSync(f, "utf8");
  const re = /(?:^|\n)\s*(?:import|export)[^"'`;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|^\s*import\s*["']([^"']+)["']/gm;
  for (let m; (m = re.exec(src)); ) {
    const spec = m[1] ?? m[2] ?? m[3];
    if (!banned(spec, f)) continue;
    if ((ALLOW[rel] ?? []).includes(spec)) { (seen[rel] ??= new Set()).add(spec); continue; }
    bad.push(`${rel}: imports ${spec}`);
  }
}
const stale = Object.entries(ALLOW).flatMap(([f, specs]) => specs.filter((s) => !seen[f]?.has(s)).map((s) => `${f}: ${s} is allowed but no longer imported; remove it from ALLOW`));

if (bad.length || stale.length) {
  console.error("GODOT NOT DECOUPLED — src/godot must not need the old map's drawing (three, MapLibre, src/map/real):");
  for (const b of [...bad, ...stale]) console.error("  " + b);
  process.exit(1);
}
console.log(`godot-decoupled: ok — ${files.length} files in src/godot, no three / MapLibre / src/map/real (allowed while pending: ${Object.values(ALLOW).flat().length})`);
