/**
 * THE OLDER WALLS' OWN CONTROLS (owner, 2026-12-07: "you still can't edit the facade and looks with the same freedom you
 * used to"). What the building is, is chosen in pictures (DesignPicker.tsx); this holds what a facade on the plain block, a
 * form or the player's own steps can carry beside that:
 *
 *   forms and steps   the setback forms the lot takes at this height, and the player's own steps (priced: the floor area)
 *   WallDetails       depth, a second material, the corners and the trim
 *   StreetDetails     the shopfronts, entrance or docks, with their metal, stone and awnings
 *   RoofAndCrown      a pitched roof up to its height, or a crown from 6 floors
 *
 * Tops follow the facade. Height and footprint limits are shown on the remaining choices.
 * Apart from the forms and steps nothing priced reads the look.
 */
import { floorsOf } from "@/ui/format";
import { useEffect, useMemo, useState } from "react";
import { roofFacade, topMatches } from "@/godot/designFit";
import { TRIM_PAINTS, ROOF_CHOICES, CROWN_CHOICES, SKYLINE, DECKS, isDeck } from "@/map/real/RealCity";
import { SECONDARY_MATERIALS, secondaryFacade, styleOf } from "@/godot/facades";
import { withoutWhole } from "@/godot/masonDesign";
import { FRONTAGES, PAINTS, fitSky, frontages, paintsOf, readSky, writeSky, type Paint } from "@/godot/streetSky";
import { useStore } from "@/state/store";
import type { BuildingDesign } from "@/shared/engineTypes";
import { CUSTOM_FORM } from "@/citygen/forms.mjs";
import { StackEditor, withStack, firstSteps, restack, lotForms, type StackSite, type LotForm } from "./StackEditor";
import "./desks.css";

/** The ground storey (BuildingDesign.base). A trading ground floor keeps its shops: arcade only. */
export const BASES: { key: NonNullable<BuildingDesign["base"]>; name: string; blurb: string; minFloors: number; shops: boolean }[] = [
  { key: "lobby", name: "Glass lobby", blurb: "Double-height glass lobby", minFloors: 3, shops: false },
  { key: "stone", name: "Stone base", blurb: "A ground floor of rough stone with arched openings", minFloors: 3, shops: false },
  { key: "columns", name: "Columns", blurb: "The building stands on columns, with the lobby set back", minFloors: 3, shops: false },
  { key: "arcade", name: "Arcade", blurb: "Round arches along the street", minFloors: 2, shops: true },
  { key: "plain", name: "Same as facade", blurb: "The facade runs down to the pavement", minFloors: 1, shops: false },
];

type DepthAdd = NonNullable<BuildingDesign["depthAdd"]>[number];
const DEPTH_ADD_KEYS = ["bands", "balconies", "bays"] as const;
/** What stands out of the front (BuildingDesign.depth, and the add-ons of depthAdd). */
export const DEPTHS: { key: NonNullable<BuildingDesign["depth"]>; name: string; blurb: string; minFloors: number }[] = [
  { key: "flat", name: "Flat", blurb: "A plain front, nothing standing out of it", minFloors: 1 },
  { key: "bands", name: "Floor bands", blurb: "A white ledge at every floor", minFloors: 2 },
  { key: "frames", name: "Window frames", blurb: "A box frame standing out round every window", minFloors: 1 },
  { key: "balconies", name: "Balconies", blurb: "A balcony on every bay of every upper floor", minFloors: 2 },
  { key: "loggias", name: "Loggias", blurb: "Balconies set into the wall: open-air rooms behind a parapet, on alternate bays", minFloors: 3 },
  { key: "grid", name: "Deep grid", blurb: "A deep grid of posts and beams stands out of the wall", minFloors: 2 },
  { key: "bays", name: "Pop-out bays", blurb: "Glass and metal boxes stand out of the street front", minFloors: 4 },
];
/** How the wall itself is modelled: one of these (BuildingDesign.depth). */
export const DEPTH_WALLS = DEPTHS.filter((d) => !(DEPTH_ADD_KEYS as readonly string[]).includes(d.key));
/** What stands off the wall: any of these (BuildingDesign.depthAdd). */
export const DEPTH_ADDS = DEPTHS.filter((d) => (DEPTH_ADD_KEYS as readonly string[]).includes(d.key)) as unknown as { key: DepthAdd; name: string; blurb: string; minFloors: number }[];

/** Where a second cladding goes (BuildingDesign.second.at). */
export const SECOND_ATS: { key: NonNullable<BuildingDesign["second"]>["at"]; name: string; blurb: string; minFloors: number }[] = [
  { key: "corners", name: "Corners", blurb: "Every corner in a second material, standing out a little", minFloors: 2 },
  { key: "middle", name: "Centre", blurb: "A centre section on each front in a second material", minFloors: 2 },
  { key: "stripes", name: "Stripes", blurb: "Vertical stripes in a second material", minFloors: 2 },
  { key: "top", name: "Top floors", blurb: "The top floor or two in a second material", minFloors: 4 },
];
/** The second cladding (a facade family key). */
export const SECOND_MATS = SECONDARY_MATERIALS;

/** How the building turns its corners (BuildingDesign.corner). */
export const CORNERS: { key: NonNullable<BuildingDesign["corner"]>; name: string; blurb: string; minFloors: number }[] = [
  { key: "square", name: "Square", blurb: "Square corners, whatever its neighbors have", minFloors: 1 },
  { key: "chamfer", name: "Cut", blurb: "Corners cut on the diagonal", minFloors: 1 },
  { key: "round", name: "Rounded", blurb: "Corners rounded in a curve", minFloors: 1 },
  { key: "tower", name: "Corner tower", blurb: "A tower at the main corner, one floor taller than the roof. It takes the second material, if you chose one", minFloors: 3 },
];

export function Chip({ on, onClick, children, title, disabled, tab }: { on: boolean; onClick: () => void; children: React.ReactNode; title?: string; disabled?: boolean; tab?: boolean }) {
  return (
    <button type="button" className={"bd-chip" + (tab ? " tab" : "") + (on ? " on" : "")} onClick={onClick} title={title} disabled={disabled} aria-pressed={on}>
      {children}
    </button>
  );
}

const fromFloors = (n: number) => `From ${n} floors`;
/** A limit of height, shown on the greyed choice itself. */
const Limit = ({ why }: { why?: string }) => (why && /^(From|Up to) /.test(why) ? <span className="bd-sub"> · {why}</span> : null);

/** The one word for "the street decides" (DESIGN_PANEL_PLAN D1: it was Auto, Fits the street, Shopfronts…). */
export const STREETS = "Picked for you";

/** One part of a step: a heading, what is chosen now, and its choices. */
export function Sec({ title, note, children }: { title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="bd-sec">
      <div className="bd-sec-h"><span className="bd-sec-t">{title}</span>{note && <span className="bd-sec-n">{note}</span>}</div>
      {children}
    </section>
  );
}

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
    {forms.length === 0 && <span className="bd-terms bd-inline">{`No other form fits at ${floorsOf(floors)}`}</span>}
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
          <Chip on={stepped} title="Choose how many floors each step is, and how far back it sits"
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

const change = (design: BuildingDesign, onDesign: (d: BuildingDesign) => void) => (patch: Partial<BuildingDesign>) => {
  const nd = { ...design, ...patch } as BuildingDesign;
  for (const k of Object.keys(nd) as (keyof BuildingDesign)[]) if (nd[k] === undefined) delete nd[k];
  onDesign(nd);
};
interface Details { design: BuildingDesign; floors: number; onDesign: (d: BuildingDesign) => void }

/** One paint of the street front, the frames or the roof, as swatches. */
function Paints({ design, onDesign, paint, title }: Omit<Details, "floors"> & { paint: Paint; title: string }) {
  const now = readSky(design.kit)[paint];
  const set = (key?: string) => onDesign(writeSky(design, { ...readSky(design.kit), [paint]: key }));
  const name = (key: string) => key[0].toUpperCase() + key.slice(1);
  return (
    <Sec title={title} note={now ? name(now) : "Matches the facade"}>
      <div className="bd-paints" role="radiogroup" aria-label={title}>
        <button type="button" role="radio" aria-checked={!now} className={"bd-paint auto" + (now ? "" : " on")} onClick={() => set()}>
          <span className="bd-paint-dot" aria-hidden /><span className="bd-paint-name">{STREETS}</span>
        </button>
        {Object.entries(PAINTS[paint]).map(([key, color]) => (
          <button key={key} type="button" role="radio" aria-checked={now === key} className={"bd-paint" + (now === key ? " on" : "")} onClick={() => set(key)}>
            <span className="bd-paint-dot" style={{ background: "#" + color }} aria-hidden /><span className="bd-paint-name">{name(key)}</span>
          </button>))}
      </div>
    </Sec>
  );
}

/** The street front of an older wall: only what suits its use, height and ground floor. `cls` is what it opens as. */
export function StreetDetails({ design, floors, onDesign, cls, shops }: Details & { cls: string; shops: boolean }) {
  const fronts = frontages(design, cls, shops, floors), now = fitSky(design, cls, shops, floors).frontage, show = paintsOf(design, now);
  const set = (frontage?: typeof now) => onDesign(writeSky(design, { ...readSky(design.kit), frontage }));
  const docks = cls === "industrial" && !shops;
  const names = docks ? { ...FRONTAGES, steel: "Steel dock frames", metal: "Dock canopy" } : FRONTAGES;
  return (
    <div className="bd-look">
      <Sec title={docks ? "Loading docks" : shops || cls === "retail" ? "Shopfronts" : "Entrance"} note={now ? names[now] : "Same as its neighbors"}>
        <div className="bd-opts">
          <Chip on={!now} onClick={() => set()}>{STREETS}</Chip>
          {fronts.map((k) => <Chip key={k} on={now === k} onClick={() => set(k)}>{names[k]}</Chip>)}
        </div>
      </Sec>
      {show.awningColor && <Paints design={design} onDesign={onDesign} paint="awningColor" title="Awnings" />}
      {show.metalFinish && <Paints design={design} onDesign={onDesign} paint="metalFinish" title="Metal" />}
      {show.baseStone && <Paints design={design} onDesign={onDesign} paint="baseStone" title="Stone" />}
    </div>
  );
}

/** What an older wall can carry (a whole design sets its own): its depth, a second material, its corners and its trim. */
export function WallDetails({ design, floors, onDesign, wall }: Details & {
  /** the wall that stands there, the street's choice included */
  wall?: string;
}) {
  const setDesign = change(design, onDesign);
  // WHAT THE LOT AS DRAWN CAN TAKE (deskMeasure.ts): nothing is greyed before it is known
  const fits = useStore((s) => s.designSigFits);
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
  const depthNote = [wallDepth ? DEPTH_WALLS.find((d) => d.key === wallDepth)?.blurb : "The wall as this facade usually has it",
    ...adds.map((a) => DEPTH_ADDS.find((d) => d.key === a)?.name.toLowerCase())].filter(Boolean).join(", plus ");
  // the second materials the wall that stands there pairs with: none on a curtain wall
  const famNow = styleOf(wall)?.key ?? fits?.find((t) => t.startsWith("fam:"))?.slice(4);
  const glassFront = styleOf(famNow)?.group === "glass";
  const secondMats = SECOND_MATS.map((m) => m.key).filter((key) => key.split("#")[0] !== famNow);
  const currentSecond = design.second && secondaryFacade(design.second.facade);
  const secondMat = currentSecond && secondMats.includes(currentSecond) ? currentSecond : secondMats[0];
  return (
    <div className="bd-look">
      <Sec title="Depth" note={depthNote}>
        <div className="bd-sub-h">The wall</div>
        <div className="bd-opts">
          <Chip on={!wallDepth} onClick={() => setDesign({ depth: undefined })}>{STREETS}</Chip>
          {DEPTH_WALLS.map((d) => { const why = floors < d.minFloors ? fromFloors(d.minFloors) : undefined; return <Chip key={d.key} on={wallDepth === d.key} disabled={!!why} title={why ? `${d.blurb} · ${why}` : d.blurb} onClick={() => setDesign({ depth: d.key })}>{d.name}<Limit why={why} /></Chip>; })}
        </div>
        <div className="bd-sub-h">Added details</div>
        <div className="bd-opts">
          {DEPTH_ADDS.map((d) => {
            const on = adds.includes(d.key);
            const why = floors < d.minFloors ? fromFloors(d.minFloors) : !on && d.key === "balconies" && adds.includes("bays") ? "Pop-out bays are in the way. Take them off first"
              : !on && d.key === "bays" && adds.includes("balconies") ? "Balconies are in the way. Take them off first"
              : !on && d.key === "balconies" && wallDepth === "loggias" ? "This wall has loggias, which are its balconies" : undefined;
            return <Chip key={d.key} on={on} disabled={!!why} title={why ? `${d.blurb} · ${why}` : d.blurb} onClick={() => toggleAdd(d.key)}>{d.name}<Limit why={why} /></Chip>;
          })}
        </div>
      </Sec>
      {secondMats.length > 0 && <Sec title="Second material" note={glassFront ? "An all-glass wall has one material" : design.second ? SECOND_ATS.find((a) => a.key === design.second!.at)?.blurb : "One material throughout"}>
        <div className="bd-pair">
          <span className="bd-pair-k">Where</span>
          <div className="bd-opts">
            <Chip on={!design.second || glassFront} onClick={() => setDesign({ second: undefined })}>None</Chip>
            {SECOND_ATS.map((a) => {
              const why = glassFront ? "A glass front takes no second material" : floors < a.minFloors ? fromFloors(a.minFloors)
                : a.key !== "top" && fits && !fits.includes("second:bays") ? "A second material needs at least 20 ft of street front" : undefined;
              return <Chip key={a.key} on={!glassFront && design.second?.at === a.key} disabled={!!why} title={why ? `${a.blurb} · ${why}` : a.blurb} onClick={() => setDesign({ second: { facade: secondMat, at: a.key } })}>{a.name}<Limit why={why} /></Chip>;
            })}
          </div>
        </div>
        {design.second && !glassFront && <div className="bd-pair">
          <span className="bd-pair-k">In</span>
          <div className="bd-opts">
            {SECOND_MATS.filter((m) => secondMats.includes(m.key)).map((m) => <Chip key={m.key} on={currentSecond === m.key} onClick={() => setDesign({ second: { ...design.second!, facade: m.key } })}>{m.name}</Chip>)}
          </div>
        </div>}
      </Sec>}
      <Sec title="Corners" note={design.corner ? CORNERS.find((c) => c.key === design.corner)?.blurb : "Same as its neighbors, mostly square"}>
        <div className="bd-opts">
          <Chip on={!design.corner} title="Same as its neighbors" onClick={() => setDesign({ corner: undefined })}>{STREETS}</Chip>
          {CORNERS.map((c) => {
            const why = floors < c.minFloors ? fromFloors(c.minFloors)
              : c.key === "tower" && fits && !fits.includes("corner:tower") ? "A corner tower needs two sides over 20 ft that meet, on the top floor" : undefined;
            return <Chip key={c.key} on={design.corner === c.key} disabled={!!why} title={why ? `${c.blurb} · ${why}` : c.blurb} onClick={() => setDesign({ corner: c.key })}>{c.name}<Limit why={why} /></Chip>; })}
        </div>
      </Sec>
      <Sec title="Trim" note={design.trim === undefined ? "Matches the facade" : TRIM_PAINTS[design.trim]?.name}>
        <div className="bd-paints" role="radiogroup" aria-label="Trim">
          <button type="button" role="radio" aria-checked={design.trim === undefined} className={"bd-paint auto" + (design.trim === undefined ? " on" : "")} title="Matches the facade" onClick={() => setDesign({ trim: undefined })}>
            <span className="bd-paint-dot" aria-hidden /><span className="bd-paint-name">{STREETS}</span>
          </button>
          {TRIM_PAINTS.map((p, i) => (
            <button key={p.name} type="button" role="radio" aria-checked={design.trim === i} className={"bd-paint" + (design.trim === i ? " on" : "")} title={p.name} onClick={() => setDesign({ trim: i })}>
              <span className="bd-paint-dot" style={{ background: paintCss(p.rgb) }} aria-hidden /><span className="bd-paint-name">{p.name}</span>
            </button>))}
        </div>
      </Sec>
      {paintsOf(design).frameFinish && <Paints design={design} onDesign={onDesign} paint="frameFinish" title="Window frames" />}
    </div>
  );
}

/** The older walls' roofs and crowns, for a building with one plain top. They take the place of a rooftop. */
export function RoofAndCrown({ design, floors, onDesign }: Details) {
  const setDesign = change(design, onDesign);
  const pickTop = (patch: Partial<BuildingDesign>) => setDesign({ ...patch, kit: withoutWhole(design).kit });
  const fits = useStore((s) => s.designSigFits);
  // WHAT THE MAP DREW, so a choice it cannot draw is greyed with the reason up front: a row of houses or a block round a
  // court has no one top to crown; a mansard is slate over masonry
  const layout = fits?.includes("layout:court") ? "court" : fits?.includes("layout:row") ? "row" : null;
  const roofFront = roofFacade(design, fits?.find((f) => f.startsWith("fam:"))?.slice(4));
  const matches = ({ key }: { key: string }) => topMatches(key, roofFront);
  const flat = isDeck(design.roof) || design.roof === "flat";
  const tops = [
    ...ROOF_CHOICES.filter(matches).map((r) => ({ id: `roof:${r.key}`, name: r.name, patch: { roof: r.key, crown: undefined } as Partial<BuildingDesign>,
      why: floors > r.maxFloors ? `Up to ${r.maxFloors} floors`
        : r.key !== "flat" && r.key !== "mansard" && fits && !fits.includes(`roof:${r.key}`) ? r.key === "sawtooth"
          ? "A sawtooth roof needs four straight sides and over 1,300 sf on the top floor. Try square corners."
          : "A pitched roof needs a top with four sides. Try square corners." : undefined })),
    ...CROWN_CHOICES.filter(matches).map((c) => ({ id: `crown:${c.key}`, name: c.name, patch: { crown: c.key, roof: flat ? design.roof : undefined } as Partial<BuildingDesign>,
      why: floors < c.minFloors ? fromFloors(c.minFloors)
        : layout === "court" ? "This building stands around a courtyard, so it has no single top for a crown"
        : layout === "row" ? "This is a row of houses, so it has no single top for a crown" : undefined })),
  ];
  // a crown the desk no longer offers (the wedding cake, now the Setbacks form) reads as the street's top, as the map draws it
  const crownOk = !design.crown || tops.some((o) => o.id === `crown:${design.crown}` && !o.why);
  const now = design.crown && crownOk ? `crown:${design.crown}` : design.roof ? `roof:${design.roof}` : "auto";
  const note = [isDeck(design.roof) ? DECKS[design.roof] : null, tops.find((o) => o.id === now)?.name].filter(Boolean).join(" · ");
  const chip = (o: (typeof tops)[number], on: boolean) => <Chip key={o.id} on={on} disabled={!!o.why} title={o.why} onClick={() => pickTop(o.patch)}>{o.name}<Limit why={o.why} /></Chip>;
  return (
    <div className="bd-look">
      <Sec title="Roof and crown" note={now === "auto" ? "Same as its neighbors" : note}>
        <div className="bd-pair">
          <span className="bd-pair-k">Roof</span>
          <div className="bd-opts">
            <Chip on={now === "auto"} onClick={() => pickTop({ roof: undefined, crown: undefined })}>{STREETS}</Chip>
            {tops.filter((o) => o.id.startsWith("roof:")).map((o) => chip(o, o.id === "roof:flat" ? flat : now === o.id))}
          </div>
        </div>
        <div className="bd-pair">
          <span className="bd-pair-k">Flat finish</span>
          <div className="bd-opts">
            {(Object.keys(DECKS) as (keyof typeof DECKS)[]).map((roof) => <Chip key={roof} on={design.roof === roof} onClick={() => pickTop({ roof })}>{DECKS[roof]}</Chip>)}
          </div>
        </div>
        {(SKYLINE.some(matches) ? ["Skyline", "Crown"] : ["Crown"]).map((group) => <div key={group} className="bd-pair">
          <span className="bd-pair-k">{group}</span>
          <div className="bd-opts">
            {tops.filter((o) => o.id.startsWith("crown:") && SKYLINE.some((c) => o.id === `crown:${c.key}`) === (group === "Skyline")).map((o) => chip(o, now === o.id))}
          </div>
        </div>)}
        {paintsOf(design).roofMetal && <Paints design={design} onDesign={onDesign} paint="roofMetal" title="Roof metal" />}
        <div className="bd-sub">These follow the {styleOf(roofFront)?.name ?? "upper"} facade.</div>
      </Sec>
    </div>
  );
}
