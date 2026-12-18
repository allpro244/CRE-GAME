// THE PARCEL TABLE AT THE DOOR (moved from engine/mix.ts normalizeParcels, TS_RETIRE_PLAN.md step 5): legacy parcel
// data carries class "mixed" with no mix; each such lot gets its derived mix (a deterministic split by its floors,
// its residential units and a hash of its BBL) and its biggest leg as its class. Idempotent, deterministic, cheap.
// Rust's parcels_load does the same to the engine's copy; this is the page's copy (the map and the panels read it).
import type { ParcelRecord } from "@/data/types";
import type { BuiltClass, UseMix } from "@/shared/engineTypes";

/** A leg smaller than this is not a use the building has. */
const MATERIAL = 0.04;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
function hash01(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}
/** Drop immaterial legs and rescale to 1. */
function normalize(raw: UseMix): UseMix {
  const out: UseMix = {};
  let total = 0;
  for (const k of Object.keys(raw) as BuiltClass[]) {
    const v = raw[k] ?? 0;
    if (v > MATERIAL) { out[k] = v; total += v; }
  }
  if (total <= 0) return { office: 1 };
  for (const k of Object.keys(out) as BuiltClass[]) out[k] = +((out[k] ?? 0) / total).toFixed(4);
  return out;
}
function deriveMix(rec: ParcelRecord): UseMix {
  const j = hash01(rec.bbl);
  const floors = Math.max(1, rec.floors || 1);
  // grade-level retail runs a bit deeper than an average floor plate
  const retail = clamp((1 / floors) * (1.05 + 0.3 * j), 0.06, 0.42);
  const rest = 1 - retail;
  // the residential signal is already in the record; where it is silent, the split leans commercial
  const resLean = rec.unitsRes > 0 ? 0.58 + 0.3 * j : 0.18 + 0.34 * j;
  const multifamily = rest * resLean;
  const office = rest - multifamily;
  return normalize({ retail, multifamily, office });
}

export function normalizeParcels(table: Record<string, ParcelRecord>): Record<string, ParcelRecord> {
  for (const bbl of Object.keys(table)) {
    const rec = table[bbl];
    if ((rec.class as string) !== "mixed") continue;
    const m = deriveMix(rec);
    (rec as ParcelRecord & { mix?: UseMix }).mix = m;
    rec.class = (Object.keys(m) as BuiltClass[]).sort((a, b) => (m[b] ?? 0) - (m[a] ?? 0))[0] as ParcelRecord["class"];
  }
  return table;
}
