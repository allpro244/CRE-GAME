// Open a state fuzz.mjs saved: `const { E, g, P, B, A } = await openState(file)`. Test script only.
import { readFileSync } from "node:fs"; import { gunzipSync } from "node:zlib";
import { rsEngine, reviver, replacer } from "../../test/rs-engine.mjs"; import { makeCity, PROCEDURAL } from "../../src/citygen/index.mjs";
export async function openState(file) {
  const E = await rsEngine(process.env.RS_TYPED), s = JSON.parse(gunzipSync(readFileSync(file)).toString(), reviver);
  const made = makeCity(PROCEDURAL, s.citySeed, { planV: s.cityPlan, size: s.citySize, streets: s.cityStreets }); E.normalizeParcels(made.parcels);
  const P = made.parcels, A = made.adjacency, B = Object.keys(P); E.reloadTown(P, A);
  if (s.cutOrder?.length || s.splits?.length) { E.rs.creation_json("restoreCuts", "[]", JSON.stringify(s, replacer)); const got = E.rs.creation_json("parcelsDump", "[]", "null"), cut = JSON.parse(JSON.parse(got.slice(got.indexOf("\u0001") + 1))); for (const [b, x] of Object.entries(cut)) if (!P[b]) { P[b] = x; B.push(b); } for (const sp of s.splits ?? []) if (cut[sp.parent]) P[sp.parent] = cut[sp.parent]; E.reloadTown(P, A); }
  const g = E.prepareSaveForResume(s).state;
  return { E, g, P, B, A };
}
