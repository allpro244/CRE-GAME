// The optional BuildingDesign.kit string round-trips through the typed Rust
// save and delivery records. Never interpret an older renderer's kit names.
import type { BuildingDesign } from "@/shared/engineTypes";
import { drawn, facadeAllowed, styleOf } from "./facades";

export const defaultGlass = {
  tint: 0, reflect: 1, clarity: 1, ratio: 2, frame: 1,
  metal: 0, pattern: 0, bands: 1, fins: 0, recess: 0,
};
export type Glass = typeof defaultGlass;
export type Section = { end: number; facade: string; trim?: number; glass?: Glass };
type Kit = { sections: Section[]; glass?: Glass };
const prefix = "bw:skin:1:";
const limits: Glass = { tint: 5, reflect: 2, clarity: 2, ratio: 3, frame: 2,
  metal: 3, pattern: 2, bands: 2, fins: 2, recess: 1 };
const glassKeys = Object.keys(limits) as (keyof Glass)[];
const glassFront = (key?: string) => styleOf(key)?.group === "glass";

function sanitizeGlass(input?: Glass): Glass | undefined {
  if (!input || typeof input !== "object") return undefined;
  const result = { ...defaultGlass };
  for (const k of glassKeys) {
    const value = input[k];
    if (Number.isInteger(value) && value >= 0 && value <= limits[k]) result[k] = value;
  }
  return result;
}

function clean(kit: Kit, facade?: string): Kit {
  const sections: Section[] = [];
  if (Array.isArray(kit.sections)) {
    for (const s of kit.sections.slice(0,4)) {
      if (!s || !Number.isSafeInteger(s.end) || s.end <= (sections.at(-1)?.end ?? 0) ||
          typeof s.facade !== "string" || !drawn(s.facade) || !styleOf(s.facade)?.variants.some(v => v.key === s.facade)) continue;
      const trim = s.trim;
      sections.push({ end: s.end, facade: s.facade,
        trim: trim !== undefined && Number.isInteger(trim) && trim >= 0 && trim <= 4 ? trim : undefined,
        glass: glassFront(s.facade) ? sanitizeGlass(s.glass) : undefined });
    }
  }
  return { sections, glass: !sections.length && glassFront(facade) ? sanitizeGlass(kit.glass) : undefined };
}

export const hasKit = (d: BuildingDesign) => typeof d.kit === "string" && d.kit.startsWith(prefix);
export function readKit(d: BuildingDesign): Kit {
  if (hasKit(d) && d.kit!.length < 4096) {
    try { return clean(JSON.parse(d.kit!.slice(prefix.length)), d.facade); }
    catch { /* A malformed visual option must never block a save from opening. */ }
  }
  return { sections: [] };
}

export function withKit(design: BuildingDesign, kit: Kit): BuildingDesign {
  const d = { ...design };
  const normalized = clean(kit, d.facade);
  const { sections } = normalized;
  if (sections.length) {
    const first = sections[0];
    d.facade = first.facade;
    if (first.trim === undefined) delete d.trim;
    else d.trim = first.trim;
    delete d.second;
    if (sections.length === 1) return withKit(d,{ sections: [], glass: first.glass });
  }
  if (sections.length || normalized.glass) d.kit = prefix + JSON.stringify(normalized);
  else if (hasKit(d)) delete d.kit;
  return d.kit === design.kit && d.facade === design.facade && d.trim === design.trim &&
    d.second === design.second ? design : d;
}

// Preserve absolute podium heights when adding storeys. A shortened tower
// loses only the bands above its roof. No change to the priced stack.
export function resizeKit(d: BuildingDesign, floors: number, use: string, product: boolean): BuildingDesign {
  if (!hasKit(d)) return d;
  if (product || d.signature) return withKit(d, { sections: [] });
  const kit = readKit(d);
  const sections: Section[] = [];
  for (const [i, s] of kit.sections.entries()) {
    const start = sections.at(-1)?.end ?? 0;
    if (start >= floors) break;
    const end = i === kit.sections.length-1 ? floors : Math.min(s.end, floors);
    const legal = facadeAllowed(s.facade, use) && end-start <= (styleOf(s.facade)?.maxFloors ?? 0);
    sections.push(legal ? { ...s, end } : { facade: "parkstone", end });
  }
  return withKit(d, { sections, glass: kit.glass });
}
