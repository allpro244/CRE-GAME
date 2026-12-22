// The payload the game sends Godot, written to a file (for testing Godot without the game).
// Built and run by tools/payload.sh. Args: seed streets(classic|natural|island: the handmade Manhattan) size dev
import { ISLAND, makeCity } from "@/citygen/index.mjs";
import { cityPayload } from "@/godot/cityPayload";
import { writeFileSync } from "node:fs";
const [seed = "12345", streets = "natural", size = "city", dev = "village", out = "payload.json"] = process.argv.slice(2);
const c = streets === "island" ? makeCity(ISLAND, Number(seed), { density: dev }) : makeCity("somewhere", Number(seed), { size, density: dev, streets: streets === "natural" ? "natural" : undefined });
const p = cityPayload(c);
const s = JSON.stringify(p);
writeFileSync(out, s);
console.log(`${p.source.name}: ${p.parcels.length} lots, ${p.buildings.length} volumes, ground kinds ${Object.keys(p.ground).join(",")}; ${(s.length / 1e6).toFixed(2)} MB`);
