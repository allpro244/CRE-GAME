/**
 * THE LOOK, EVERY PART (owner, 2026-12-07: "you still can't edit the facade and
 * looks with the same freedom you used to"). One picker, used by the full Build
 * desk (BuildDesk.tsx) and the property file's Look lever (panels/file/Build.tsx):
 *
 *   Form           the setback forms the lot takes at this height (priced: they change the floor area)
 *   Facade         "fits the street", or the whole pattern book by family, with colourways
 *   Ground floor   lobby, stone base, columns, arcade, or the facade to the pavement
 *   Roof and crown a roof up to its height, or a crown (from 6 floors)
 *   Landmark       a signature form from its year, on a tall tower
 *   Trim           a paint over the facade's own
 *
 * Tops follow the facade. Height and footprint limits are shown on the remaining choices.
 * Apart from the form, nothing priced reads the look: the 3D model draws it.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { fitsRoofFeature, frontages, frontageNames, fitSky, isSkyKit, packSky, paints, roofFeatures, skyOptions, unpackSky, type StreetSky } from "@/godot/streetSky";
import { roofFacade, topMatches } from "@/godot/designFit";
import { TRIM_PAINTS, ROOF_CHOICES, CROWN_CHOICES, SKYLINE, DECKS, isDeck } from "@/map/real/RealCity";
import { facadeRuns } from "@/map/deskShapes";
import { lotsNow } from "@/ui/deskMeasure";
import { fitNote, preferredFacade, shapeAdvice, FACADE_STYLES, groupsForUse, SECONDARY_MATERIALS, secondaryFacade, styleOf, drawn, type FacadeGroup } from "@/godot/facades";
import { useStore } from "@/state/store";
import { SIGNATURE_FORMS, SIGNATURE_MIN_FLOORS } from "@/godot/signature/signature";
import type { BuildingDesign } from "@/shared/engineTypes";
import { CUSTOM_FORM } from "@/citygen/forms.mjs";
import { StackEditor, withStack, firstSteps, restack, lotForms, type StackSite, type LotForm } from "./StackEditor";
export type { LotForm };
import "./desks.css";

/** The ground storey (BuildingDesign.base). A trading ground floor keeps its shops: arcade only. */
export const BASES: { key: NonNullable<BuildingDesign["base"]>; name: string; blurb: string; minFloors: number; shops: boolean }[] = [
  { key: "lobby", name: "Glass lobby", blurb: "Double-height glass lobby", minFloors: 3, shops: false },
  { key: "stone", name: "Stone base", blurb: "Rusticated stone ground storey, round-headed openings", minFloors: 3, shops: false },
  { key: "columns", name: "Columns", blurb: "Building on columns, lobby set back 3 m on each side", minFloors: 5, shops: false },
  { key: "arcade", name: "Arcade", blurb: "Round arches with a 3 m inset on every side", minFloors: 2, shops: true },
  { key: "plain", name: "Same as facade", blurb: "Facade runs to the pavement", minFloors: 1, shops: false },
];

type DepthAdd = NonNullable<BuildingDesign["depthAdd"]>[number];
const DEPTH_ADD_KEYS = ["bands", "balconies", "bays"] as const;
/** What stands out of the front (BuildingDesign.depth, and the add-ons of depthAdd). */
export const DEPTHS: { key: NonNullable<BuildingDesign["depth"]>; name: string; blurb: string; minFloors: number }[] = [
  { key: "flat", name: "Flat", blurb: "A plain front, nothing standing out of it", minFloors: 1 },
  { key: "bands", name: "Floor bands", blurb: "The slab edge runs out as a white ledge at every floor", minFloors: 2 },
  { key: "frames", name: "Window frames", blurb: "A box frame standing out round every window", minFloors: 1 },
  { key: "balconies", name: "Balconies", blurb: "A balcony on every bay of every upper floor", minFloors: 2 },
  { key: "loggias", name: "Loggias", blurb: "Balconies set into the wall: open-air rooms behind a parapet, on alternate bays", minFloors: 3 },
  { key: "grid", name: "Deep grid", blurb: "Piers and spandrels stand out of the wall as an egg-crate", minFloors: 2 },
  { key: "bays", name: "Pop-out bays", blurb: "Glass and metal boxes stand out of the street front, a floor up to a floor short of the top", minFloors: 4 },
];
/** How the wall itself is modelled: one of these (BuildingDesign.depth). */
export const DEPTH_WALLS = DEPTHS.filter((d) => !(DEPTH_ADD_KEYS as readonly string[]).includes(d.key));
/** What stands off the wall: any of these (BuildingDesign.depthAdd). */
export const DEPTH_ADDS = DEPTHS.filter((d) => (DEPTH_ADD_KEYS as readonly string[]).includes(d.key)) as unknown as { key: DepthAdd; name: string; blurb: string; minFloors: number }[];

/** Where a second cladding goes (BuildingDesign.second.at). */
export const SECOND_ATS: { key: NonNullable<BuildingDesign["second"]>["at"]; name: string; blurb: string; minFloors: number }[] = [
  { key: "corners", name: "Corners", blurb: "The bays at every corner in a second material, standing a little proud", minFloors: 2 },
  { key: "middle", name: "Centre", blurb: "A centre section on each front in a second material", minFloors: 2 },
  { key: "stripes", name: "Stripes", blurb: "Alternate bays in a second material, as vertical stripes", minFloors: 2 },
  { key: "top", name: "Top floors", blurb: "The top storey or two clad in a second material", minFloors: 4 },
];
/** The second cladding (a facade family key). */
export const SECOND_MATS = SECONDARY_MATERIALS;

/** How the building turns its corners (BuildingDesign.corner). */
export const CORNERS: { key: NonNullable<BuildingDesign["corner"]>; name: string; blurb: string; minFloors: number }[] = [
  { key: "square", name: "Square", blurb: "Square corners, whatever the street does", minFloors: 1 },
  { key: "chamfer", name: "Cut", blurb: "Corners cut on the diagonal", minFloors: 1 },
  { key: "round", name: "Rounded", blurb: "Corners rounded in a curve", minFloors: 1 },
  { key: "tower", name: "Corner tower", blurb: "A tower at the main corner, proud of both fronts and a storey over the roof (in the second material, if there is one)", minFloors: 3 },
];

export function Chip({ on, onClick, children, title, disabled, tab }: { on: boolean; onClick: () => void; children: React.ReactNode; title?: string; disabled?: boolean; tab?: boolean }) {
  return (
    <button type="button" className={"bd-chip" + (tab ? " tab" : "") + (on ? " on" : "")} onClick={onClick} title={title} disabled={disabled} aria-pressed={on}>
      {children}
    </button>
  );
}

/** The one word for "the street decides" (DESIGN_PANEL_PLAN D1: it was Auto, Fits the street, Shopfronts…). */
export const STREETS = "Street's choice";

/** The parts of the look, each a tab of the studio's Design panel (DESIGN_PANEL_PLAN D3). */
export type LookPart = "facade" | "sky" | "details";

/** One part of a step: a heading, what is chosen now, and its choices. */
export function Sec({ title, note, children }: { title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="bd-sec">
      <div className="bd-sec-h"><span className="bd-sec-t">{title}</span>{note && <span className="bd-sec-n">{note}</span>}</div>
      {children}
    </section>
  );
}

/** A facade's swatch: the wall paint Godot draws it in, banded with its trim. */
const swatchOf = (v: { wall: string; trim: string }) => ({ background: `linear-gradient(${v.wall} 0 72%, ${v.trim} 72% 82%, ${v.wall} 82%)` });
/** Whether a chosen facade is a curtain wall (glass group); false for "Fits the street". */
const glassFrontOf = (facade: string | undefined) => styleOf(facade)?.group === "glass";
/** A trim paint as the swatch shows it: the paint's tint over a stone base. */
const paintCss = (rgb: number[]) => `rgb(${[214, 206, 190].map((b, i) => Math.round(Math.min(255, b * (rgb[i] ?? 1)))).join(",")})`;

/** The forms this lot takes at this height (the 3D city solves them on the lot's ring), kept in step with the design. */
export function useLotForms(bbl: string, floors: number, cov: number, cls: string, year: number, product: boolean,
  design: BuildingDesign, setDesign: (d: BuildingDesign) => void, active = true) {
  const forms = useMemo((): LotForm[] => (product || !active ? []
    : lotForms({ bbl, floors, cov, cls, year })),
    [bbl, floors, cov, cls, year, product, active]);
  const formNow = design.form ? forms.find((f) => f.key === design.form) : undefined;
  const stepped = !product && (design.stack?.length ?? 0) > 1;
  useEffect(() => {
    if (!active) return;
    // THE PLAYER'S OWN STEPS ride on whatever the building is (the block, a
    // form, a landmark): re-fitted to the floors and the lot and re-measured
    // on the building they step, and gone only where it cannot take them
    if (stepped) { const nd = restack({ bbl, floors, cov, year, cls }, design); if (nd) setDesign(nd); return; }
    if (!design.form) return;
    // the block with its steps taken away is the block
    if (design.form === CUSTOM_FORM) { setDesign(withStack(design, [], null)); return; }
    // a form the lot no longer takes goes; one it still takes is re-measured
    if (!formNow) setDesign({ ...design, form: undefined, formRetained: undefined, formSkin: undefined });
    else if (Math.abs((design.formRetained ?? 1) - formNow.retained) > 0.005 || Math.abs((design.formSkin ?? 1) - formNow.skin) > 0.005)
      setDesign({ ...design, formRetained: formNow.retained, formSkin: formNow.skin });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forms, design.form, design.signature, active, stepped, stepped ? JSON.stringify(design.stack) : "", stepped ? floors : 0, stepped ? cov : 0]);
  return forms;
}

/** The design with no form (its steps, if any, stay: on the block they are the form). */
export const plainForm = (design: BuildingDesign): BuildingDesign => {
  const { form: _f, formRetained: _r, formSkin: _s, ...rest } = design;
  return rest.stack && rest.stack.length > 1 ? { ...rest, form: CUSTOM_FORM } : rest;
};

/** The setback forms as chips (the block stepped by the player is still the block here: its steps are their own row). */
export function FormChips({ design, forms, floors, setDesign }: { design: BuildingDesign; forms: LotForm[]; floors: number; setDesign: (d: BuildingDesign) => void }) {
  const block = !design.form || design.form === CUSTOM_FORM;
  return <>
    <Chip on={block} onClick={() => setDesign(plainForm(design))}>Plain block</Chip>
    {forms.map((f) => (
      <Chip key={f.key} on={design.form === f.key} title={f.blurb}
        onClick={() => setDesign({ ...design, form: f.key, formRetained: f.retained, formSkin: f.skin })}>
        {f.name}<span className="bd-sub"> {f.retained >= 1 ? "+" : ""}{Math.round((f.retained - 1) * 100)}% floor area</span>
      </Chip>
    ))}
    {forms.length === 0 && <span className="bd-terms bd-inline">Only this form: {floors} floors</span>}
  </>;
}

/**
 * THE STEPS ROW (StackEditor.tsx): straight up, or stepped by the player, on
 * whatever the building is — the block, the form chosen, or the landmark.
 * Stepped opens the building in elevation with its grips.
 */
export function StepsRow({ site, design, setDesign, product }: { site: StackSite; design: BuildingDesign; setDesign: (d: BuildingDesign) => void; product: boolean }) {
  const [why, setWhy] = useState<string | null>(null);
  if (product || site.floors < 2) return null;
  const stepped = (design.stack?.length ?? 0) > 1;
  const kept = stepped && design.formRetained !== undefined ? design.formRetained : null;
  return (
    <div className="bd-steps-row">
      <div className="bd-row">
        <div className="bd-k">Steps</div>
        <div className="bd-v">
          <Chip on={!stepped} onClick={() => { setWhy(null); setDesign(withStack(design, [], null)); }}>Straight up</Chip>
          <Chip on={stepped} title="Draw the steps yourself: how many floors each tier is and how far it steps back"
            onClick={() => { if (stepped) return; const nd = firstSteps(site, design); if (nd) { setWhy(null); setDesign(nd); } else setWhy(design.signature ? "This landmark cannot step back on this lot" : "This building has no room to step back"); }}>
            Your own steps{kept !== null && <span className="bd-sub"> {Math.round(kept * 100)}% of {design.signature ? "the landmark" : "the block"}</span>}
          </Chip>
          {why && <span className="bd-terms bd-inline">{why}</span>}
        </div>
      </div>
      {stepped && <StackEditor site={site} design={design} setDesign={setDesign} />}
    </div>
  );
}

export function LookPicker({ projectUse, bbl, design, floors, cov, cls, shops, year, product, onDesign, withForm = false, part, groundTop }: {
  bbl: string; design: BuildingDesign; floors: number; cov: number; cls: string; shops: boolean; year: number;
  projectUse: string;
  /** a product (warehouse, strip centre…) takes a facade only */
  product: boolean;
  onDesign: (d: BuildingDesign) => void;
  /** show the setback forms here (the full desk shows them under Size) */
  withForm?: boolean;
  /** one part only (the studio's Design tabs); every part, the landmark included, when left out */
  part?: LookPart;
  /** a priced choice shown at the head of Ground floor (the studio's shops or no shops) */
  groundTop?: ReactNode;
}) {
  const show = (k: LookPart) => !part || part === k;
  const fitted = (d: BuildingDesign) => fitSky(d, projectUse, shops, floors, product);
  const setDesign = (patch: Partial<BuildingDesign>) => {
    const nd = { ...design, ...patch } as BuildingDesign;
    for (const k of Object.keys(nd) as (keyof BuildingDesign)[]) if (nd[k] === undefined) delete nd[k];
    onDesign(fitted(nd));
  };
  // a new facade drops the kit and its parts, which belong to the old one
  const pickFacade = (facade: string | undefined) => {
    const { facade: _f, kitColour: _c, ground: _g, top: _t, bays: _b, ...rest } = design;
    if (!isSkyKit(rest.kit)) delete rest.kit;
    onDesign(fitted(facade ? { ...rest, facade } : rest));
  };
  const forms = useLotForms(bbl, floors, cov, cls, year, product, design, onDesign, withForm);

  const availableGroups = groupsForUse(projectUse);
  const catalog = FACADE_STYLES.filter(f => f.key !== "exchange");
  const styles = catalog.filter((f) => f.maxFloors >= floors);
  const groups = availableGroups.filter((g) => styles.some((f) => f.group === g.key));
  const [lookGroup, setLookGroup] = useState<FacadeGroup>(() => styleOf(design.facade)?.group ?? "street");
  const groupNow = groups.some((g) => g.key === lookGroup) ? lookGroup : groups[0]?.key;
  const saved = styleOf(design.facade);
  const baseStyle = saved?.key === "exchange" ? styleOf("madison") : saved;
  const styleNow = baseStyle?.key === "madison"
    ? { ...baseStyle, variants: [...baseStyle.variants, ...styleOf("exchange")!.variants] }
    : baseStyle;
  // a facade saved before the desk matched Godot ("brick#3") is drawn as its family
  const variantNow = design.facade && drawn(design.facade) ? design.facade : styleNow?.key;
  // THE CATALOGUE OPENS ON ASKING (owner, 2026-12-02): "Fits the street" keeps it shut
  const [picking, setPicking] = useState(() => !!design.facade);
  const showCatalogue = picking || !!design.facade;
  const bases = BASES.filter(b => (!shops || b.shops) && !(projectUse === "industrial" && ["columns", "arcade"].includes(b.key)));
  const sky = unpackSky(fitted(design).kit);
  const setSky = (patch: StreetSky) => setDesign({ kit: packSky({ ...sky, ...patch }) });
  const fronts = frontages(design, projectUse, shops, floors);
  const frontNames = projectUse === "industrial" && !shops
    ? { ...frontageNames, steel: "Dock jambs", metal: "Dock canopy" } : frontageNames;
  const visible = skyOptions(design, sky);
  // WHAT THE LOT AS DRAWN CAN TAKE (RealCity onPreviewFits): the landmarks
  // that fit its footprint, and whether its top is four-sided enough for a
  // pitched roof. Null while no preview is drawn; then nothing is greyed on it.
  const fits = useStore((s) => s.designSigFits);
  // WHAT THE MAP DREW, so a choice it cannot draw is greyed with the reason
  // up front instead of doing nothing: a tower the street gives a landmark
  // form keeps that form and its top; a row of houses or a block round a
  // court has no one top to crown; a mansard is slate over masonry.
  const streetLandmark = !!design.signature || !!fits?.includes("street:landmark");
  const amenities = (Object.keys(roofFeatures) as (keyof typeof roofFeatures)[]).filter(k => k !== "pool" || floors >= 5);
  const available = amenities.filter(k => fitsRoofFeature(k, fits));
  const layout = fits?.includes("layout:court") ? "court" : fits?.includes("layout:row") ? "row" : null;
  const roofFront = roofFacade(design, fits?.find(f => f.startsWith("fam:"))?.slice(4));
  const matches = ({ key }: { key: string }) => topMatches(key, roofFront);
  const landmarkWhy = design.signature
    ? "The landmark sets its own roof, ground floor and details. " + (part ? "Select a different form in Shape to edit them." : "Select None under Landmark tower to edit them.")
    : "This street landmark sets its own roof and details. Choose a facade to change it.";
  // DEPTH IN TWO PARTS (owner, 2026-12-15): the wall, one of; what stands
  // off it, any of. An old design that named an add-on as its depth reads
  // as that add-on on the street's wall.
  const legacyAdd = design.depth && (DEPTH_ADD_KEYS as readonly string[]).includes(design.depth) ? design.depth as DepthAdd : null;
  const wallDepth = legacyAdd ? undefined : design.depth;
  const adds: DepthAdd[] = [...new Set([...(design.depthAdd ?? []), ...(legacyAdd ? [legacyAdd] : [])])];
  const toggleAdd = (k: DepthAdd) => {
    const next = adds.includes(k) ? adds.filter((a) => a !== k) : [...adds, k];
    setDesign({ depthAdd: next.length ? next : undefined, ...(legacyAdd ? { depth: undefined } : {}) });
  };
  const depthNote = [wallDepth ? DEPTH_WALLS.find((d) => d.key === wallDepth)?.blurb : "The wall as the facade's period makes it",
    ...adds.map((a) => DEPTH_ADDS.find((d) => d.key === a)?.name.toLowerCase())].filter(Boolean).join(", plus ");
  const flat = isDeck(design.roof) || design.roof === "flat";
  const tops = [
    ...ROOF_CHOICES.filter(matches).map((r) => ({ id: `roof:${r.key}`, name: r.name, patch: { roof: r.key, crown: undefined } as Partial<BuildingDesign>,
      why: floors > r.maxFloors ? `Up to ${r.maxFloors} floors`
        : streetLandmark ? landmarkWhy
        : r.key !== "flat" && r.key !== "mansard" && fits && !fits.includes(`roof:${r.key}`) ? r.key === "sawtooth"
          ? "Sawtooth roofs need four straight sides and over 120 m² on the highest tier. Check the corner treatment."
          : "A pitched roof needs a four-sided top. Check the corner treatment." : undefined })),
    ...CROWN_CHOICES.filter(matches).map((c) => ({ id: `crown:${c.key}`, name: c.name, patch: { crown: c.key, roof: flat ? design.roof : undefined } as Partial<BuildingDesign>,
      why: floors < c.minFloors ? `From ${c.minFloors} floors`
        : streetLandmark ? landmarkWhy
        : layout === "court" ? "This block stands round a court: it has no one top to crown"
        : layout === "row" ? "This is a row of houses: it has no one top to crown" : undefined })),
  ];
  // a crown the desk no longer offers (the wedding cake, now the Setbacks
  // form) reads as the street's top, as the map draws it
  const crownOk = !design.crown || tops.some(o => o.id === `crown:${design.crown}` && !o.why);

  // THE FRONT THE MAP DRAWS (RealCity onPreviewFits "fam:"), "Fits the street"
  // included, so the second materials offered are the ones it pairs with and
  // the map will draw: none on a curtain wall
  const famNow = fits?.find((t) => t.startsWith("fam:"))?.slice(4) ?? styleNow?.key;
  const glassFront = fits ? fits.includes("front:glass") : glassFrontOf(famNow);
  const secondMats = SECOND_MATS.map(m => m.key).filter(key => key.split("#")[0] !== famNow);
  const currentSecond = design.second && secondaryFacade(design.second.facade);
  const secondMat = currentSecond && secondMats.includes(currentSecond) ? currentSecond : secondMats[0];
  const matName = (k: string) => SECOND_MATS.find((m) => m.key === k)?.name ?? FACADE_STYLES.find((f) => f.key === k)?.name ?? k;
  const summits = tops.filter(o => !o.why && SKYLINE.some(c => o.id === `crown:${c.key}`));
  const crowns = tops.filter(o => !o.why && o.id.startsWith("crown:") && !summits.includes(o));
  const nextCrown = Math.min(...CROWN_CHOICES.filter(c => matches(c) && c.minFloors > floors).map(c => c.minFloors));
  const topNow = design.signature ? "signature" : design.crown && crownOk ? `crown:${design.crown}` : design.roof ? `roof:${design.roof}` : "auto";
  const topNote = [isDeck(design.roof) ? DECKS[design.roof] : null, tops.find(o => o.id === topNow)?.name].filter(Boolean).join(" · ");
  const colors = (field: keyof typeof paints, label: string) => visible[field] && (
    <div className="bd-pair" role="group" aria-label={label}>
      <span className="bd-pair-k">{label}</span>
      <div className="bd-opts">
        <Chip on={!sky[field]} onClick={() => setSky({ [field]: undefined })}>Match</Chip>
        {Object.entries(paints[field]).map(([key, color]) =>
          <Chip key={key} on={sky[field] === key} onClick={() => setSky({ [field]: key })}>
            <span className="bd-finish" aria-hidden style={{ backgroundColor: "#" + color }} />
            {key[0].toUpperCase() + key.slice(1)}
          </Chip>)}
      </div>
    </div>
  );
  const landmarks = SIGNATURE_FORMS.filter((f) => year >= f.from);
  const runs = useMemo(() => showCatalogue && (!part || part === "facade")
    ? facadeRuns(lotsNow(), bbl, cov, floors, cls, year, design) : undefined,
    [showCatalogue, part, bbl, cov, floors, cls, year, design]);
  const recommended = styles.filter(f => preferredFacade(f.key, floors, projectUse, year)
    && !shapeAdvice(f.key, runs)).slice(0, 3);
  const allStyles = catalog.filter((f) => f.group === groupNow);

  return (
    <div className="build-desk bd-look">
      {withForm && !product && (
        <Sec title="Form" note={design.form ? "changes the floor area, so the price" : "the setback the lot takes"}>
          <div className="bd-opts"><FormChips design={design} forms={forms} floors={floors} setDesign={onDesign} /></div>
          <StepsRow site={{ bbl, floors, cov, year, cls }} design={design} setDesign={onDesign} product={product} />
        </Sec>
      )}
      {show("facade") && <Sec title="Facade" note={styleNow ? `${styleNow.name} · ${styleNow.era}` : "Default facade"}>
        <div className="bd-seg" role="radiogroup" aria-label="Facade">
          <button type="button" role="radio" aria-checked={!showCatalogue} className={"bd-seg-b" + (!showCatalogue ? " on" : "")}
            title="Default facade" onClick={() => { setPicking(false); pickFacade(undefined); }}>{STREETS}</button>
          <button type="button" role="radio" aria-checked={showCatalogue} className={"bd-seg-b" + (showCatalogue ? " on" : "")} onClick={() => setPicking(true)}>Choose a facade</button>
        </div>
        {showCatalogue && <>
          {saved && <div className="bd-sub">{[fitNote(saved.key, floors, projectUse, year), shapeAdvice(saved.key, runs)].filter(Boolean).join(" · ")}</div>}
          {recommended.length > 0 && !design.signature && <div className="bd-opts">
            <span className="bd-sub">Suggested</span>
            {recommended.map(f => <Chip key={f.key} on={styleNow?.key === f.key}
              onClick={() => { setLookGroup(f.group); pickFacade(f.key); }}>{f.name}</Chip>)}
          </div>}
          <div className="bd-tabs" role="tablist" aria-label="Family">
            {availableGroups.map((g) => {
              const n = styles.filter((f) => f.group === g.key).length;
              return (
                <button key={g.key} type="button" role="tab" aria-selected={groupNow === g.key} className={"bd-tab" + (groupNow === g.key ? " on" : "")}
                  disabled={!n} title={n ? undefined : FACADE_STYLES.some((f) => f.group === g.key) ? `None of these go to ${floors} floors` : "No facades yet"} onClick={() => setLookGroup(g.key)}>
                  {g.name}<span className="bd-tab-n">{n}</span>
                </button>);
            })}
          </div>
          <div className="bd-cards">
            {allStyles.map((f) => {
              const on = styleNow?.key === f.key, tall = f.maxFloors < floors;
              return (
                <button key={f.key} type="button" className={"bd-card" + (on ? " on" : "")} aria-pressed={on} disabled={tall}
                  title={tall ? `${f.era} · up to ${f.maxFloors} floors` : f.era + " · " + fitNote(f.key, floors, projectUse, year)} onClick={() => pickFacade(f.key)}>
                  <span className="bd-card-img" style={swatchOf(f.variants[0])} aria-hidden />
                  <span className="bd-card-name">{f.name}</span>
                  <span className="bd-card-era">{tall ? `Up to ${f.maxFloors} floors` : f.era}</span>
                </button>);
            })}
          </div>
          {styleNow && !product && styleNow.variants.length > 1 && <>
            <div className="bd-sub-h">Variant</div>
            <div className="bd-swatches">
              {styleNow.variants.map((v) => {
                return (
                  <button key={v.key} type="button" className={"bd-sw" + (variantNow === v.key ? " on" : "")} aria-pressed={variantNow === v.key} title={v.name}
                    onClick={() => setDesign({ facade: v.key })}>
                    <span className="bd-sw-img" style={swatchOf(v)} aria-hidden />
                    <span className="bd-sw-name">{v.name}</span>
                  </button>);
              })}
            </div>
          </>}
        </>}
      </Sec>}
      {!product && <>
        {streetLandmark && (show("sky") || show("details")) && <div className="bd-sub">{landmarkWhy}</div>}
        {show("sky") && <div className="bd-street">
          {groundTop && <Sec title="Ground floor">{groundTop}</Sec>}
          {!streetLandmark && <>
            <Sec title={shops ? "Shopfronts" : "Street entrance"} note={
              (design.base || design.roof || design.crown || isSkyKit(design.kit)) &&
              <button type="button" className="bd-sky-reset" title="Reset the street and roof finishes. Keep the shops decision and the upper facade."
                onClick={() => setDesign({ base: undefined, crown: undefined, roof: undefined, kit: isSkyKit(design.kit) ? undefined : design.kit })}>Reset looks</button>}>
              <div className="bd-pair">
                <span className="bd-pair-k">Base</span>
                <div className="bd-opts">
                  <Chip on={!design.base} onClick={() => setDesign({ base: undefined })}>{STREETS}</Chip>
                  {bases.map(b => {
                    const why = floors < b.minFloors ? `Needs ${b.minFloors}+ floors`
                      : (b.key === "arcade" || b.key === "columns") && fits?.includes("base:narrow")
                        ? "Needs 10 m across and room for a usable core after a 3 m inset" : undefined;
                    return <Chip key={b.key} on={design.base === b.key} disabled={!!why} title={why ?? b.blurb} onClick={() => setDesign({ base: b.key })}>{b.name}</Chip>;
                  })}
                </div>
              </div>
              {fronts.length > 0 && <div className="bd-pair">
                <span className="bd-pair-k">{shops ? "Storefront" : "Entrance"}</span>
                <div className="bd-opts">
                  <Chip on={!sky.frontage} onClick={() => setSky({ frontage: undefined })}>{STREETS}</Chip>
                  {fronts.map(k => <Chip key={k} on={sky.frontage === k} onClick={() => setSky({ frontage: k })}>{frontNames[k]}</Chip>)}
                </div>
              </div>}
            </Sec>
            {(visible.awningColor || visible.metalFinish || visible.frameFinish) && <Sec title="Finishes">
              {colors("awningColor", "Canvas")}
              {colors("metalFinish", "Metal")}
              {colors("baseStone", "Masonry")}
              {colors("frameFinish", "Windows")}
            </Sec>}
          </>}
        </div>}
        {!streetLandmark && show("details") && <Sec title="Depth" note={depthNote}>
          <div className="bd-sub-h">The wall</div>
          <div className="bd-opts">
            <Chip on={!wallDepth} onClick={() => setDesign({ depth: undefined })}>{STREETS}</Chip>
            {DEPTH_WALLS.map((d) => { const why = floors < d.minFloors ? `Needs ${d.minFloors}+ floors` : undefined; return <Chip key={d.key} on={wallDepth === d.key} disabled={!!why} title={why ? `${d.blurb} · ${why}` : d.blurb} onClick={() => setDesign({ depth: d.key })}>{d.name}</Chip>; })}
          </div>
          <div className="bd-sub-h">Added details</div>
          <div className="bd-opts">
            {DEPTH_ADDS.map((d) => {
              const on = adds.includes(d.key);
              const why = floors < d.minFloors ? `Needs ${d.minFloors}+ floors` : !on && d.key === "balconies" && adds.includes("bays") ? "Pop-out bays take the same bays: take them off first"
                : !on && d.key === "bays" && adds.includes("balconies") ? "Balconies take the same bays: take them off first"
                : !on && d.key === "balconies" && wallDepth === "loggias" ? "Loggias are this wall's balconies" : undefined;
              return <Chip key={d.key} on={on} disabled={!!why} title={why ? `${d.blurb} · ${why}` : d.blurb} onClick={() => toggleAdd(d.key)}>{d.name}</Chip>;
            })}
          </div>
        </Sec>}
        {!streetLandmark && show("details") && secondMats.length > 0 && <Sec title="Second material" note={glassFront ? "A curtain wall is one material" : design.second ? SECOND_ATS.find((a) => a.key === design.second!.at)?.blurb : "One material, as the facade is"}>
          <div className="bd-pair">
            <span className="bd-pair-k">Where</span>
            <div className="bd-opts">
              <Chip on={!design.second || glassFront} onClick={() => setDesign({ second: undefined })}>None</Chip>
              {SECOND_ATS.map((a) => {
                const why = glassFront ? "A glass front takes no second cladding" : floors < a.minFloors ? `Needs ${a.minFloors}+ floors`
                  : a.key !== "top" && fits && !fits.includes("second:bays") ? "A second material needs at least 6 m of frontage" : undefined;
                return <Chip key={a.key} on={!glassFront && design.second?.at === a.key} disabled={!!why} title={why ? `${a.blurb} · ${why}` : a.blurb} onClick={() => setDesign({ second: { facade: secondMat, at: a.key } })}>{a.name}</Chip>;
              })}
              {glassFront && <span className="bd-terms bd-inline" title="Glass is the whole wall here: choose a solid facade for a second material">All glass</span>}
            </div>
          </div>
          {design.second && !glassFront && <div className="bd-pair">
            <span className="bd-pair-k">In</span>
            <div className="bd-opts">
              {secondMats.map((m) => <Chip key={m} on={currentSecond === m} onClick={() => setDesign({ second: { ...design.second!, facade: m } })}>{matName(m)}</Chip>)}
            </div>
          </div>}
        </Sec>}
        {!streetLandmark && show("details") && <Sec title="Corners" note={design.corner ? CORNERS.find((c) => c.key === design.corner)?.blurb : "As the street turns them, mostly square. For a glass corner: Second material, Corners"}>
          <div className="bd-opts">
            <Chip on={!design.corner} title="As the street turns its corners" onClick={() => setDesign({ corner: undefined })}>{STREETS}</Chip>
            {CORNERS.map((c) => {
              const why = floors < c.minFloors ? `Needs ${c.minFloors}+ floors`
                : streetLandmark ? "The landmark form sets its own corners"
                : c.key === "tower" && fits && !fits.includes("corner:tower") ? "A corner tower needs two adjoining sides over 6 m on the highest tier" : undefined;
              return <Chip key={c.key} on={design.corner === c.key} disabled={!!why} title={why ? `${c.blurb} · ${why}` : c.blurb} onClick={() => setDesign({ corner: c.key })}>{c.name}</Chip>; })}
          </div>
        </Sec>}
        {show("sky") && !streetLandmark && <div className="bd-street">
          <Sec title="Roof" note={topNote || "Matches the upper facade"}>
            <div className="bd-pair">
              <span className="bd-pair-k">Shape</span>
              <div className="bd-opts">
                <Chip on={topNow === "auto"} onClick={() => setDesign({ roof: undefined, crown: undefined })}>{STREETS}</Chip>
                {tops.filter(o => o.id.startsWith("roof:")).map(o =>
                  <Chip key={o.id} on={o.id === "roof:flat" ? flat : topNow === o.id} disabled={!!o.why} title={o.why} onClick={() => setDesign(o.patch)}>{o.name}</Chip>)}
              </div>
            </div>
            {visible.roofMetal ? colors("roofMetal", "Metal") : <>
              <div className="bd-pair">
                <span className="bd-pair-k">Flat finish</span>
                <div className="bd-opts">
                  {(Object.keys(DECKS) as (keyof typeof DECKS)[]).map(roof =>
                    <Chip key={roof} on={design.roof === roof} onClick={() => setDesign({ roof })}>{DECKS[roof]}</Chip>)}
                </div>
              </div>
              {visible.roofFeature && !layout && <div className="bd-pair">
                <span className="bd-pair-k">Rooftop</span>
                <div className="bd-opts">
                  <Chip on={!sky.roofFeature || !available.includes(sky.roofFeature)} onClick={() => setSky({ roofFeature: undefined })}>{STREETS}</Chip>
                  {available.map(k =>
                    <Chip key={k} on={sky.roofFeature === k} onClick={() => setSky({ roofFeature: k })}>{roofFeatures[k]}</Chip>)}
                  {available.length < amenities.length && <span className="bd-pair-k" title="Only features with space on the highest roof are available">Limited roof space</span>}
                </div>
              </div>}
            </>}
          </Sec>
          {!layout && <Sec title="Skyline" note={Number.isFinite(nextCrown) ? `More from ${nextCrown} floors` : styleOf(roofFront)?.name}>
            {[summits, crowns].map((options, i) => options.length > 0 && <div key={i} className="bd-pair">
              <span className="bd-pair-k">{i ? "Crown" : "Summit"}</span>
              <div className="bd-opts">
                {options.map(o =>
                  <Chip key={o.id} on={topNow === o.id} title={visible.roofMetal || sky.roofFeature ? "Replaces the current roof shape or rooftop feature" : undefined}
                    onClick={() => setDesign(o.patch)}>{o.name}</Chip>)}
              </div>
            </div>)}
          </Sec>}
        </div>}
        {!part && <Sec title="Landmark tower" note={design.signature ? landmarks.find((f) => f.key === design.signature)?.blurb : floors >= SIGNATURE_MIN_FLOORS ? "A signature form replaces the roof and crown" : `${landmarks.length} forms, from ${SIGNATURE_MIN_FLOORS} floors`}>
          {floors >= SIGNATURE_MIN_FLOORS ? (
            <div className="bd-opts">
              <Chip on={!design.signature} onClick={() => setDesign({ signature: undefined })}>None</Chip>
              {landmarks.map((f) => { const why = floors < f.minFloors ? `needs ${f.minFloors}+ floors` : fits && !fits.includes(f.key) ? ((design.stack?.length ?? 0) > 1 ? "can't take your steps on this lot" : "doesn't fit this lot's footprint") : undefined;
                return <Chip key={f.key} on={design.signature === f.key} disabled={!!why}
                title={why ? `${f.blurb} · ${why}` : f.blurb}
                onClick={() => setDesign({ signature: f.key, crown: undefined, roof: undefined })}>{f.name}</Chip>; })}
            </div>
          ) : <div className="bd-empty">{`Needs ${SIGNATURE_MIN_FLOORS}+ floors`}</div>}
        </Sec>}
        {!streetLandmark && show("details") && <Sec title="Trim" note={design.trim === undefined ? "Matches the facade" : TRIM_PAINTS[design.trim]?.name}>
          <div className="bd-paints" role="radiogroup" aria-label="Trim">
            <button type="button" role="radio" aria-checked={design.trim === undefined} className={"bd-paint auto" + (design.trim === undefined ? " on" : "")} title="Matches the facade" onClick={() => setDesign({ trim: undefined })}>
              <span className="bd-paint-dot" aria-hidden /><span className="bd-paint-name">{STREETS}</span>
            </button>
            {TRIM_PAINTS.map((p, i) => (
              <button key={p.name} type="button" role="radio" aria-checked={design.trim === i} className={"bd-paint" + (design.trim === i ? " on" : "")} title={p.name} onClick={() => setDesign({ trim: i })}>
                <span className="bd-paint-dot" style={{ background: paintCss(p.rgb) }} aria-hidden /><span className="bd-paint-name">{p.name}</span>
              </button>))}
          </div>
        </Sec>}
      </>}
    </div>
  );
}
