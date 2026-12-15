// THE PLAYER'S ACTIONS IN RUST, the replay's shared part (test/rs-action.mjs): the engine and the city, the
// harness's random sequence (reseeded per action by the runner, so which actions run beside one never moves its
// states), the parcels a case is asked about, the helpers more than one module's actions use, and ACTIONS itself
// (filled by the runner from the modules' files, so a prep may call another module's).
import { assertFreshBundle } from "../fresh.mjs";

assertFreshBundle();
// RS_ACTION_E: another bundle of the engine (test/rs-iface.mjs: the engine with the interface switch's wrappers)
export const E = await import(process.env.RS_ACTION_E ?? "../.engine.mjs");
const { loadCity, appWhere } = await import("../city.mjs");
export { appWhere };
export const city = loadCity(0, E.normalizeParcels);
export const { parcels, bbls, adjacency } = city;
/** Every module's actions, merged by the runner (test/rs-action.mjs). */
export const ACTIONS = {};
/** The month-0 state and the month before this one (periodRecap's earlier side), as JSON. */
export const EARLIER = { first: null, prev: null };
let lcg = 0x5bd1e995;
export const rand = () => ((lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0) / 4294967296);
export const pick = (xs) => xs[Math.floor(rand() * xs.length)];

/** The parcels a query is asked about: the player's deeds, a few listings, a bare lot and a building nobody lists. */
export const OTHER = [bbls.find((b) => parcels[b].class === "land" && parcels[b].lotArea > 4000), bbls.find((b) => parcels[b].class === "office" && parcels[b].bldgArea > 20000)].filter(Boolean);
export const held = (s) => Object.keys(s.holdings ?? {});
export const someBbls = (s) => [...held(s), ...s.listings.slice(0, 3).map((l) => l.bbl), ...OTHER];
export const rec = (s, b) => E.resolveRec(parcels, s, b);
export const H = (s, b) => s.holdings[b];
export const USES = ["office", "retail", "industrial", "multifamily"];
export const usesOf = (s, b) => { const r = rec(s, b); return r ? [...new Set([...E.uses(r), "multifamily"])] : []; };
/** The state as JSON with its typed arrays (the Rust side reads them back the same way). */
export function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
export const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView) ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
export const reviver = (_k, v) => {
  if (v && typeof v === "object" && typeof v.__ta === "string" && typeof v.b64 === "string") {
    const bin = atob(v.b64); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new globalThis[v.__ta](u8.buffer);
  }
  return v;
};
/** The runner reseeds the sequence for each action (FNV-1a of the action, the seed, the month and the copy). */
export const reseed = (h) => { lcg = h || 1; };
