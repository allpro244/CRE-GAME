import { useState } from "react";
import type { BuildingDesign } from "@/shared/engineTypes";
import { defaultGlass, readKit, withKit, type Glass, type Section } from "@/godot/architecture";
import { FACADE_STYLES, groupsForUse, facadeAllowed, styleOf } from "@/godot/facades";
import { CROWN_CHOICES } from "@/godot/designFit";
import "./architecture.css";

type Props = {
  design: BuildingDesign;
  floors: number;
  use: string;
  onDesign: (d: BuildingDesign) => void;
  part: "concept" | "sections" | "glass";
};

// Indices follow world.gd DESK_TRIM. The first zone begins at street level.
const trim = [["Stone", "#d6cebe"], ["Green", "#5a7156"], ["Black", "#403e3d"], ["Terracotta", "#d2885f"], ["Grey", "#aba598"]];
const tint = ["#bdcbd0", "#b6cec6", "#768388", "#95745b", "#698398", "#444950"];
const glassFields: [keyof Glass, string, string[]][] = [
  ["tint", "Tint", ["Clear", "Low iron", "Smoke", "Bronze", "Blue grey", "Charcoal"]],
  ["reflect", "Reflection", ["Low", "Medium", "High"]],
  ["clarity", "Clarity", ["Low", "Medium", "High"]],
  ["ratio", "Glazing", ["40%", "55%", "70%", "85%"]],
  ["frame", "Frame", ["Slim", "Standard", "Heavy"]],
  ["metal", "Metal", ["Aluminum", "Black", "Bronze", "Champagne"]],
  ["pattern", "Grid", ["Vertical", "Square", "Horizontal"]],
  ["bands", "Floor bands", ["Concealed", "Slim", "Expressed"]],
  ["fins", "Fins", ["None", "Subtle", "Deep"]],
  ["recess", "Reveal", ["Flush", "Inset"]],
];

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
const concepts: Concept[] = [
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

function colors(key: string) {
  const style = styleOf(key);
  return style?.variants.find(v => v.key === key) ?? style?.variants[0];
}

function Schemes({ design, use, floors, onDesign }: Props) {
  return <>
    <p>Choose a starting palette. This replaces finishes and glass, keeping the floor area, shape and setbacks.</p>
    <div className="arch-cards">{concepts.map(c => {
      // Scale the top to mid-rise projects without dropping the glass or base.
      const requested = CROWN_CHOICES.find(x => x.key === c.crown)!;
      const compact = c.crown === "breuerSummit" || c.crown === "highPlant" ? "offsetPlant" : "none";
      const crown = floors >= requested.minFloors ? requested :
        CROWN_CHOICES.find(x => x.key === compact && floors >= x.minFloors);
      const min = c.minFloors ?? (c.middleClarity === undefined ? 1 : 3);
      const why = !facadeAllowed(c.material.facade, use) ? "Industrial projects only"
        : floors < min ? `Needs ${min}+ floors` : undefined;
      const apply = () => {
        const next: BuildingDesign = { ...design, roof: c.roof, corner: c.corner ?? "square", crown: crown?.key ?? "none" };
        for (const k of ["second", "depth", "depthAdd", "base", "kit", "kitColour", "bays", "ground", "top"] as const) delete next[k];
        onDesign(writeSections(next, conceptSections(c, floors)));
      };
      return <button type="button" key={c.name} className="arch-concept" disabled={!!why} onClick={apply}>
        <span className="arch-colors" aria-hidden><span style={{ background: colors(c.material.facade)?.wall, borderBottomColor: trim[c.material.trim!][1] }} /></span>
        <strong>{c.name}</strong>
        <small>{why ?? styleOf(c.material.facade)?.name}</small>
        {!why && <small>{!crown || crown.key === "none" ? "Flat roof" : crown.name}</small>}
      </button>;
    })}</div>
  </>;
}

// A single zone uses the existing whole-building fields, including when the
// last split is removed. This also keeps the ordinary Facade tab in sync.
function writeSections(design: BuildingDesign, zones: Section[]) {
  const first = zones[0];
  const next = { ...design, facade: first.facade, trim: first.trim };
  if (first.trim === undefined) delete next.trim;
  return withKit(next, zones.length === 1 ? { sections: [], glass: first.glass } : { sections: zones });
}

const start = (zones: Section[], i: number) => (zones[i - 1]?.end ?? 0) + 1;
function range(zones: Section[], i: number) {
  const lo = start(zones, i), hi = zones[i].end;
  return lo === hi ? `Floor ${lo}` : `Floors ${lo}–${hi}`;
}

function GlassControls({ value, change }: { value?: Glass; change: (v?: Glass) => void }) {
  const g = value ?? defaultGlass;
  return <>
    <div className="arch-heading"><strong>Curtain wall</strong><button type="button" disabled={!value} onClick={() => change()}>Restore original glass</button></div>
    {!value && <p>The original glazing is active. Choose a setting to customize it using the defaults below.</p>}
    {glassFields.map(([field, name, options]) =>
      <div key={field} className="arch-options" role="group" aria-label={name}>
        <span>{name}</span><div>{options.map((label, n) =>
          <button type="button" key={label} aria-pressed={!!value && g[field] === n} onClick={() => change({ ...g, [field]: n })}>
            {field === "tint" && <i style={{ background: tint[n] }} />}{label}
          </button>)}</div>
      </div>)}
  </>;
}

function Sections({ design, floors, use, onDesign, part }: Props) {
  const kit = readKit(design);
  const zones: Section[] = kit.sections.length ? kit.sections : [{ end: floors, facade: design.facade ?? "", trim: design.trim, glass: kit.glass }];
  const glassOnly = part === "glass";
  const isGlass = (z: Section) => styleOf(z.facade)?.group === "glass";
  const [selected, select] = useState(0);
  const index = Math.min(selected, zones.length - 1);
  const i = glassOnly && !isGlass(zones[index]) ? zones.findIndex(isGlass) : index;
  if (i < 0) return <p>Select a curtain wall in Sections to edit its glass. Masonry and precast windows keep their original glazing.</p>;
  const zone = zones[i], low = start(zones, i), count = zone.end - low + 1;
  const current = styleOf(zone.facade);
  const set = (next: Section[]) => onDesign(writeSections(design, next));
  const patch = (v: Partial<Section>) => set(zones.map((z, j) => j === i ? { ...z, ...v } : z));
  const tooTall = zones.some((z, j) => z.end - start(zones, j) + 1 > (current?.maxFloors ?? Infinity));
  const mixed = zones.some(z => z.facade !== zone.facade || z.trim !== zone.trim);
  const differentGlass = zones.some(z => glassFields.some(([key]) => z.glass?.[key] !== zone.glass?.[key]));
  const match = () => set(zones.map(z => ({ ...zone, end: z.end })));
  const split = () => {
    const next = zones.slice();
    next.splice(i, 0, { ...zone, end: low - 1 + Math.ceil(count / 2) });
    set(next);
    select(i + 1);
  };
  const neighbor = i === zones.length - 1 ? i - 1 : i + 1;
  const adjacent = zones[neighbor];
  const limit = styleOf(adjacent?.facade)?.maxFloors ?? Infinity;
  const canRemove = adjacent && adjacent.end - start(zones, neighbor) + 1 + count <= limit;
  const remove = () => {
    const next = zones.filter((_, j) => j !== i);
    if (i === zones.length - 1) next[i - 1] = { ...next[i - 1], end: floors };
    set(next);
    select(Math.min(i, next.length - 1));
  };
  const options = groupsForUse(use);
  const choose = (facade: string) => patch({ facade, glass: styleOf(facade)?.group === "glass" ? zone.glass : undefined });
  return <>
    <div className="arch-heading"><strong>{zones.length === 1 ? "Whole building" : `${zones.length} sections`}</strong><small>{floors} {floors === 1 ? "floor" : "floors"}</small></div>
    <div className="arch-elevation">
      <div className="arch-tower" aria-hidden>{zones.map((z, j) =>
        <span key={j} className={j === i ? "active" : ""} style={{ flexGrow: z.end - start(zones, j) + 1, backgroundColor: colors(z.facade)?.wall ?? "var(--bd-line)", backgroundSize: "100% " + (100 / Math.min(24, z.end - start(zones, j) + 1)) + "%, auto" }} />)}</div>
      <div className="arch-levels">{zones.map((z, j) =>
        <button type="button" key={j} aria-pressed={j === i} disabled={glassOnly && !isGlass(z)} onClick={() => select(j)}>
          <i style={{ background: colors(z.facade)?.wall }} /><strong>{range(zones, j)}</strong><span>{styleOf(z.facade)?.name ?? "Street default"}</span>
        </button>)}</div>
    </div>
    {zones.length > 1 && <div className="arch-match">
      <p>{tooTall ? `This facade fits sections up to ${current?.maxFloors} floors. Shorten longer sections to match.`
        : mixed ? "Different materials can break the vertical lines. Match the facade, trim and glass while keeping each floor split."
        : differentGlass ? "The facade and trim match. Matching all sections will also copy the selected glass."
        : "All sections share the same finishes. Edit any section independently."}</p>
      <button type="button" disabled={tooTall || (!mixed && !differentGlass)} onClick={match}>Match all to {range(zones, i).toLowerCase()}</button>
    </div>}
    {glassOnly ? <GlassControls value={zone.glass} change={glass => patch({ glass })} /> : <>
      <div className="arch-heading"><strong>{range(zones, i)}</strong>
        {zones.length > 1 && <button type="button" onClick={remove} disabled={!canRemove} title="Extend the adjoining finish over these floors">Remove section</button>}
        <button type="button" onClick={split} disabled={count < 2 || zones.length === 4 || !zone.facade}>Split section</button>
      </div>
      {adjacent && !canRemove && <p>The adjoining facade covers up to {limit} floors. Change that facade before removing this section.</p>}
      {!zone.facade ? <p>Choose a facade below to start dividing the elevation.</p>
        : zones.length < 4 && count < 2 && <p>Splitting requires at least two floors in the selected section.</p>}
      {zones.slice(0, -1).map((z, j) => {
        const upper = zones[j+1];
        const min = Math.max(start(zones, j), upper.end - (styleOf(upper.facade)?.maxFloors ?? Infinity));
        const max = Math.min(upper.end - 1, start(zones, j) - 1 + (styleOf(z.facade)?.maxFloors ?? Infinity));
        const move = (end: number) => set(zones.map((old, k) => k === j ? { ...old, end } : old));
        return <div key={j} className="arch-boundary">
          <span>Split {j+1} · floor {z.end}</span>
          <button type="button" disabled={z.end <= min} aria-label={`Lower split ${j+1}`} onClick={() => move(z.end-1)}>−</button>
          <input type="range" aria-label={`Split ${j+1} after floor`} min={min} max={max} disabled={max === min} value={z.end} onChange={e => move(e.target.valueAsNumber)} />
          <button type="button" disabled={z.end >= max} aria-label={`Raise split ${j+1}`} onClick={() => move(z.end+1)}>+</button>
        </div>;
      })}
      <label className="arch-family">Facade
        <select value={current?.key ?? ""} onChange={e => choose(e.target.value)}>
          <option value="" disabled>Choose a facade</option>
          {options.map(g => <optgroup key={g.key} label={g.name}>{FACADE_STYLES.filter(f => f.group === g.key).map(f =>
            <option value={f.key} key={f.key} disabled={count > f.maxFloors}>{f.name}{count > f.maxFloors ? ` · max ${f.maxFloors} floors` : ""}</option>)}</optgroup>)}
        </select>
      </label>
      {current && <>
        <div className="arch-palette" role="group" aria-label="Facade color">{current.variants.map(v =>
          <button key={v.key} type="button" aria-pressed={zone.facade === v.key} onClick={() => choose(v.key)}>
            <i style={{ background: v.wall, borderBottomColor: v.trim }} />{v.name}
          </button>)}</div>
        <div className="arch-options" role="group" aria-label="Section trim"><span>Trim</span><div>
          <button type="button" aria-pressed={zone.trim === undefined} onClick={() => patch({ trim: undefined })}>Original</button>
          {trim.map(([name, color], n) => <button key={name} type="button" aria-pressed={zone.trim === n} onClick={() => patch({ trim: n })}><i style={{ background: color }} />{name}</button>)}
        </div></div>
      </>}
    </>}
  </>;
}

export default function Architecture(props: Props) {
  return <section className="build-desk arch-editor">
    {props.design.signature ? <p>This landmark supplies its own elevation. Choose another form in Shape to edit its sections and glass.</p>
      : props.part === "concept" ? <Schemes {...props} /> : <Sections {...props} />}
  </section>;
}
