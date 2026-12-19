import type { BuildingDesign } from "@/shared/engineTypes";
import { defaultGlass, withKit, type Glass, type Section } from "./architecture";
import { CROWN_CHOICES } from "./designFit";

type Finish = Omit<Section, "end">;
const finish = (facade: string, paint: number, glass?: Partial<Glass>): Finish =>
  ({ facade, trim: paint, ...(glass && { glass: { ...defaultGlass, ...glass } }) });
type Concept = {
  name: string;
  material: Finish;
  middleClarity?: number;
  roof: BuildingDesign["roof"];
  crown: NonNullable<BuildingDesign["crown"]>;
  corner?: BuildingDesign["corner"];
  minFloors?: number;
};
// Each concept carries one facade and trim from street to roof. A change in
// glazing can distinguish occupied floors without changing the mullion grid.
export const concepts: Concept[] = [
  { name: "Manhattan Trophy Office", material: finish("facet", 4, { tint: 4, reflect: 2, ratio: 3, frame: 0, fins: 1 }), roof: "membrane", crown: "skylineLantern" },
  { name: "Park Avenue Executive", material: finish("exchange#carbon", 2, {
    tint: 0, reflect: 2, clarity: 2, ratio: 2, frame: 0, metal: 1, pattern: 0, bands: 1, fins: 1, recess: 0,
  }), middleClarity: 1, roof: "pavers", crown: "avenueLantern" },
  { name: "Midtown International", material: finish("avenue#blue", 4), roof: "gravel", crown: "highPlant" },
  { name: "Tribeca Industrial", material: finish("ind1#umber", 2), roof: "tar", crown: "none" },
  { name: "Art Deco Revival", material: finish("artdeco", 0), roof: "tar", crown: "skylineCrown" },
  { name: "Contemporary Luxury Residential", material: finish("harbor", 4, { tint: 1, clarity: 2, reflect: 0, frame: 0 }), roof: "green", crown: "harborCrown", corner: "round" },
  { name: "Modern Minimalist", material: finish("recessed", 4), roof: "membrane", crown: "none" },
  { name: "Boutique Commercial", material: finish("haughwout#iron", 2), roof: "pavers", crown: "none" },
  { name: "Institutional Headquarters", material: finish("breuer", 4), roof: "gravel", crown: "breuerSummit" },
  { name: "Ultra-Luxury Supertall", minFloors: 85, material: finish("prism#ink", 2, { tint: 5, reflect: 2, metal: 1, ratio: 3 }), roof: "membrane", crown: "spire" },
];

function conceptSections(c: Concept, floors: number): Section[] {
  const m = c.material;
  if (c.middleClarity === undefined || !m.glass || floors < 3) return [{ ...m, end: floors }];
  return [
    { ...m, end: Math.round(floors * .25) },
    { ...m, end: Math.min(floors - 1, Math.round(floors * .81)), glass: { ...m.glass, clarity: c.middleClarity } },
    { ...m, end: floors },
  ];
}

// A single zone uses the existing whole-building fields, including when the
// last split is removed. This also keeps the ordinary Facade tab in sync.
export function writeSections(design: BuildingDesign, zones: Section[]) {
  const first = zones[0];
  const next = { ...design, facade: first.facade, trim: first.trim };
  if (first.trim === undefined) delete next.trim;
  return withKit(next, zones.length === 1 ? { sections: [], glass: first.glass } : { sections: zones });
}

export function conceptCrown(c: Concept, floors: number) {
  const requested = CROWN_CHOICES.find(x => x.key === c.crown)!;
  const compact = c.crown === "breuerSummit" || c.crown === "highPlant" ? "offsetPlant" : "none";
  return floors >= requested.minFloors ? requested :
    CROWN_CHOICES.find(x => x.key === compact && floors >= x.minFloors);
}

export function applyConcept(design: BuildingDesign, c: Concept, floors: number): BuildingDesign {
  const crown = conceptCrown(c, floors);
  const next: BuildingDesign = { ...design, roof: c.roof, corner: c.corner ?? "square", crown: crown?.key ?? "none" };
  for (const k of ["second", "depth", "depthAdd", "base", "kit", "kitColour", "bays", "ground", "top"] as const) delete next[k];
  return writeSections(next, conceptSections(c, floors));
}
