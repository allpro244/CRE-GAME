/**
 * THE DESIGN, IN FIVE CHOICES OF PICTURES (owner, 2026-12-22: "I just want to feel good when at the build desk"): the
 * design, its shape, its street level, its materials and its rooftop, in that order. Every card is the player's own
 * building on its own lot, drawn by the game (cardPictures.ts), so what is on the card is what will stand there.
 *
 * A design is one of
 *   a whole design    shape, street level, materials and rooftop drawn to go together (godot/masonDesign.ts WHOLES), or
 *                     among them a signature tower, with one shape and one street level of its own
 *   an older wall     a facade (godot/facades.ts) on the plain block, a form or the player's own steps
 *   a landmark        an older signature tower with its own shape and top
 * and with none chosen the street's choice stands, which the later steps start from. Only the forms, the player's own
 * steps and shops at street level are priced: the desk hands those controls in (`shapeOf`, `streetTop`).
 *
 * Used by the property file's Build tab (panels/file/Build.tsx) and the full desk (BuildDesk.tsx).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { GODOT } from "@/godot/bridge";
import { fitFinishes } from "@/godot/designFit";
import { FACADE_STYLES, facadeAllowed, preferredFacade, shapeAdvice, styleOf, type FacadeStyle } from "@/godot/facades";
import { FIT, RETIRED } from "@/godot/facades.gen";
import { ROOFS, WHOLES, barWhy, readWhole, roofFits, roofKind, roofLook, wholeOf, wholeWhy, withoutWhole, writeWhole, type Bar, type Finish, type Pick3, type Stands, type Whole, type WholeDesign } from "@/godot/masonDesign";
import { SIGNATURE_FORMS, standsAs } from "@/godot/signature/signature";
import { facadeRuns } from "@/map/deskShapes";
import { lotsNow } from "@/ui/deskMeasure";
import { useStore, type DesignPreview } from "@/state/store";
import { CUSTOM_FORM } from "@/citygen/forms.mjs";
import type { BuildingDesign } from "@/shared/engineTypes";
import { useCardPictures, type CardPicture } from "./cardPictures";
import { readSky, writeSky, frontages } from "@/godot/streetSky";
import { BASES, RoofAndCrown, STREETS, StreetDetails, WallDetails } from "./LookPicker";
import "./desks.css";

type Step = "design" | "shape" | "street" | "wall" | "top";
const STEPS: [Step, string][] = [["design", "Design"], ["shape", "Shape"], ["street", "Street level"], ["wall", "Materials"], ["top", "Rooftop"]];
type Group = "best" | "modern" | "glass" | "historic" | "landmarks";
const GROUPS: [Group, string][] = [["best", "Best here"], ["modern", "Modern"], ["glass", "Glass"], ["historic", "Historic"], ["landmarks", "Landmarks"]];
/** Where the player left it, so the desk opens there again. */
let stepKept: Step = "design", groupKept: Group = "best";
let lotKept: string | undefined;
/** The options last chosen for each whole design on each lot: going back to a design finds them as they were. */
const picksKept = new Map<string, Whole>();

interface Card {
  id: string; name: string; sub?: string; title?: string;
  design: BuildingDesign;
  on?: boolean;
  /** why it cannot be chosen */
  why?: string;
  /** what keeps it off is only the height: shown standing at the fewest floors it takes */
  aim?: number;
  /** its colours, while there is no picture: "#wall/#second" */
  paint?: string;
}
type Part = CardPicture["view"]["part"];
/** said of a step that has nothing to choose: the design brings it */
const FIXED = "Comes with it";
/** the tab an older wall is under */
const tabOf = (f: FacadeStyle): Group => f.group === "glass" ? "glass" : f.group === "postwar" || f.group === "new" ? "modern" : "historic";
const picked = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
/** a form or steps of the player's own */
const shaped = (d: BuildingDesign) => !!d.form || (d.stack?.length ?? 0) > 1;

/** How the cards lie: so many across, each picture this wide for its height, and whether they are large ones. */
interface Lay { across: number; shape: number; large: boolean }
/** (a few shapes only, so a picture drawn once serves again) */
const SHAPES = [0.62, 0.75, 0.9, 1, 1.15, 1.33, 1.6, 1.8];
/** The largest `n` cards that all show at once in `wide` by `high`, each with `words` px under its picture; none if they cannot. */
function layCards(n: number, wide: number, high: number, words: number, flat: number, slim: number): Lay | null {
  let best: Lay | null = null, most = 0;
  for (let across = Math.min(2, n); across <= Math.min(n, 8); across++) {
    const w = (wide - 12 * (across - 1)) / across, rows = Math.ceil(n / across), h = (high - 14 * (rows - 1)) / rows - words;
    const shape = w >= 120 && h > 0 ? SHAPES.find((x) => x >= slim && x <= flat && w / x <= h) : undefined;
    const seen = shape ? ((w * w) / shape) * (n / (across * rows)) : 0;      // (a last row of one card is a hole)
    if (!shape || seen <= most * 1.02) continue;
    most = seen;
    best = { across, shape, large: w * Math.min(2, window.devicePixelRatio || 1) > 300 };
  }
  return best;
}

/** What a design is called: the whole design, the landmark or the older wall it wears; nothing where the street decides. */
export function designName(d: BuildingDesign): string | undefined {
  const mark = d.signature ? standsAs(d.signature) : undefined;
  return mark ? SIGNATURE_FORMS.find((f) => f.key === mark)?.name : wholeOf(readWhole(d)?.key)?.name ?? (d.facade ? styleOf(RETIRED[d.facade.split("#")[0]] ?? d.facade)?.name : undefined);
}

export function DesignPicker({ scheme, design, projectUse, onDesign, onPeek, hold = false, shapeOf, streetTop, onPart }: {
  /** the scheme as the 3D view gets it: every card is this building in another design */
  scheme: DesignPreview;
  /** the design in hand (the scheme's own) */
  design: BuildingDesign;
  projectUse: string;
  onDesign: (d: BuildingDesign) => void;
  /** show a design in the large view while it is pointed at; null puts the chosen one back */
  onPeek?: (d: BuildingDesign | null) => void;
  /** a hand is on the drawing: new pictures wait for it */
  hold?: boolean;
  /** the forms and the player's own steps: priced */
  shapeOf?: ReactNode;
  /** shops or not at street level: priced */
  streetTop?: ReactNode;
  /** the part of the building the open step is about, for the large view to look at, and what the town picked where the player has not */
  onPart?: (part: "street" | "wall" | "top" | undefined, picked?: string) => void;
}) {
  // (another lot starts from its designs)
  const [step, setStepRaw] = useState<Step>(() => { if (lotKept !== scheme.bbl) { lotKept = scheme.bbl; stepKept = "design"; groupKept = "best"; } return stepKept; });
  const setStep = (s: Step) => { stepKept = s; setStepRaw(s); };
  const [group, setGroupRaw] = useState<Group>(groupKept);
  const setGroup = (g: Group) => { groupKept = g; setGroupRaw(g); };
  const [own, setOwn] = useState(shaped(design));   // the forms and steps are open under a whole design
  const { bbl, floors, shops = false, product } = scheme;
  const year = scheme.year ?? 2000, cls = scheme.cls ?? (projectUse === "mixed" ? "office" : projectUse);

  const fit = (d: BuildingDesign) => fitFinishes(d, projectUse, floors, !!product);
  const tall = floors > 8 || (step === "design" && group === "landmarks" && !product);
  // (as large as the cards are shown, in their shape)
  const [lay, setLay] = useState<Lay | null>(null);
  const viewOf = (part?: Part, by: Lay | null = lay): CardPicture["view"] => {
    const shape = by?.shape ?? (part || !tall ? 4 / 3 : 3 / 4), feet = by?.large ? 270_000 : part ? 120_000 : 145_000;
    const width = Math.round(Math.sqrt(feet * shape) / 10) * 10, size = { zoom: 1, width, height: Math.round(width / shape) };
    return part ? { az: 0, el: part === "top" ? 0.8 : part === "wall" ? 0.18 : 0.1, ...size, part } : { az: 0, el: tall ? 0.3 : 0.42, ...size };
  };
  const whole = useRef<Lay | null>(null);      // the design step's, which the building as it is now is drawn for at every step

  // ------------------------------------------------------------------------------------- what stands there now
  const written = readWhole(design);
  const chosen = wholeOf(written?.key);
  const rooftop = written?.roof ?? "";
  const landmark = design.signature ? standsAs(design.signature) : undefined;
  const plain = (!design.facade || !!chosen) && !design.form && !landmark;
  const form = shaped(design);      // (a form, or steps of the player's own)
  /** (an older game's draft in a style that has gone: what stands there in its place is what the cards show as chosen) */
  const gone = !!design.facade && !chosen && !landmark && !!RETIRED[design.facade.split("#")[0]];
  const nowCard: CardPicture = { id: "now", scheme: { ...scheme, design: fit(design) }, view: viewOf(undefined, whole.current) };

  // ------------------------------------------------------------------------------------- what a choice writes
  /** the design without the look of the last one: its form, steps and rooftop stay */
  const bare = (): BuildingDesign => {
    const { facade: _f, kit: _k, kitColour: _c, ground: _g, top: _t, bays: _b, signature: _s, ...rest } = withoutWhole(design);
    return rest;
  };
  const roofed = (d: BuildingDesign) => (rooftop ? writeWhole(d, { key: "", shape: 1, ground: 1, finish: 1, roof: rooftop }) : d);
  // (one older wall for another keeps the street front and the colours)
  const inWall = (facade?: string) => roofed(facade ? writeSky({ ...bare(), facade }, readSky(design.kit)) : bare());
  const inWhole = (w: WholeDesign): BuildingDesign => {
    const was = w.key === chosen?.key ? written! : picksKept.get(bbl + w.key);
    return writeWhole(design, was ? { ...was, roof: rooftop } : { key: w.key, shape: 1, ground: w.streets[shops ? 1 : 0], finish: 1, roof: rooftop });
  };
  // a landmark brings its own top; the player's steps ride on it
  const inLandmark = (key: string): BuildingDesign => {
    const { kit: _k, roof: _r, crown: _c, ...rest } = withoutWhole(design);
    if ((rest.stack?.length ?? 0) > 1) return { ...rest, signature: key };
    const { form: _f, formRetained: _a, formSkin: _s, ...block } = rest;
    return { ...block, signature: key };
  };
  const put = (d: BuildingDesign) => {
    const w = readWhole(d);
    if (w?.key) picksKept.set(bbl + w.key, w);
    onDesign(d);
  };

  // ------------------------------------------------------------------------------------- the cards of the step in hand
  const fits = useStore((s) => s.designSigFits);       // the landmarks this lot takes (deskMeasure.ts)
  const runs = useMemo(() => facadeRuns(lotsNow(), bbl, scheme.cov, floors, cls, year, design),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bbl, scheme.cov, floors, cls, year, design, fits]);
  // WHAT STANDS THERE, as Godot drew it (the first picture asked for is the building as it is): the street's own choice
  // where none is made, the roof it leaves open, and the designs this lot can take. The last answer holds until the next.
  const [street, setStreet] = useState<Stands>();
  const [drew, setDrew] = useState<{ of: string; as: Stands }>();
  const nowOf = JSON.stringify([written?.key, written?.shape, written?.ground, chosen ? [design.form, design.stack] : design]);   // (its roof and finish change neither)
  const as = plain && !chosen ? street : drew?.of === nowOf ? drew.as : undefined;
  const takes = drew?.as.fits;
  const cur: Whole | null = landmark ? null
    : chosen && !wholeWhy(chosen, floors) && (!as || as.key === chosen.key) ? written
    : (plain || gone) && !chosen && as?.key ? { key: as.key, shape: as.shape!, ground: as.ground!, finish: as.finish!, roof: rooftop } : null;
  const w = wholeOf(cur?.key);
  const town = fits?.find((x) => x.startsWith("fam:"))?.slice(4);      // (what the page works out, until Godot has said)
  const wallNow = design.facade && !chosen && !gone ? design.facade
    : as?.wall ?? (gone ? RETIRED[design.facade!.split("#")[0]] : town && !as ? RETIRED[town] ?? town : undefined);
  const style = w ? undefined : styleOf(wallNow);
  const lit = landmark || (plain && !chosen) ? undefined : chosen ?? (gone ? w : undefined) ?? style;      // the design whose card is lit
  const change = (patch: Partial<Whole>) => writeWhole(design, { ...cur!, ...patch });

  /** what is in a design's way on this lot at this height */
  const barred = (x: WholeDesign) => {
    if (!takes || takes.includes(x.key)) return wholeWhy(x, floors);
    const bar = drew?.as.bars?.[x.key];
    return bar ? barWhy(bar, [x.floors[0], x.floors[3]]) : wholeWhy(x, floors) ?? "It does not fit this lot";
  };
  const wholes = WHOLES.filter((x) => x.uses.includes(projectUse) && x.kind !== "landmark");
  const here = wholes.filter((x) => !barred(x));
  const towers = WHOLES.filter((x) => x.uses.includes(projectUse) && x.kind === "landmark");
  const inRange = ([, from, to]: WholeDesign["floors"]) => floors >= from && floors <= to;
  const walls = FACADE_STYLES.filter((f) => !RETIRED[f.key] && facadeAllowed(f.key, projectUse));
  const usual = (f: FacadeStyle) => { const [min, , , max, , , uses] = FIT[f.key]; return floors >= min && floors <= max && uses.includes(projectUse); };
  const wallCard = (f: FacadeStyle): Card => ({ id: f.key, name: f.name, sub: f.era, design: inWall(f.key), on: lit === f,
    why: floors > f.maxFloors ? `Up to ${f.maxFloors} floors` : undefined,
    title: [f.era, shapeAdvice(f.key, runs)].filter(Boolean).join(" · "), paint: `${f.variants[0].wall}/${f.variants[0].trim}` });
  // (its own words tell of its first materials: in others the card names those)
  const blurbOf = (x: WholeDesign) => { const f = readWhole(inWhole(x))?.finish ?? 1; return f > 1 ? x.finishes[f - 1] ?? x.blurb : x.blurb; };
  const wholeCard = (x: WholeDesign): Card => ({ id: "w:" + x.key, name: x.name, sub: blurbOf(x), design: inWhole(x), on: lit === x,
    title: [x.blurb, x.after && `After ${x.after}`].filter(Boolean).join(". "), paint: x.paints[(readWhole(inWhole(x))?.finish ?? 1) - 1] });
  const streetName = as?.key ? wholeOf(as.key)?.name : styleOf(wallNow)?.name;
  const streetCard: Card = { id: "street", name: STREETS, sub: plain && !chosen && streetName ? streetName : "What the town would put here", design: inWall(), on: plain && !chosen };

  const forms = SIGNATURE_FORMS.filter((f) => year >= f.from || f.key === landmark);
  const landmarkBar = (f: (typeof forms)[number]): Bar | undefined => {
    if (!fits) return floors < f.minFloors ? ["from", f.minFloors] : undefined;
    const [, , rule, n] = fits.find((x) => x.startsWith(`no:${f.key}:`))?.split(":") ?? [];
    return rule ? [rule as Bar[0], +n] : undefined;
  };

  const cards: Card[] = [], high: Card[] = [], others: Card[] = [];
  let part: Part;
  if (step === "design") {
    const kind = (x: { kind: string }) => x.kind === group;
    if (product) {
      cards.push(streetCard, ...here.map(wholeCard), ...walls.filter((f) => usual(f)).map(wallCard));
      others.push(...walls.filter((f) => !usual(f)).map(wallCard));
    } else if (group === "best") {
      const best = walls.filter((f) => preferredFacade(f.key, floors, projectUse, year) && !shapeAdvice(f.key, runs));
      // (a dozen designs, those of today first; WHOLES names the everyday ones before the bold ones)
      const [modern, glass, historic] = ["modern", "glass", "historic"].map((k) => here.filter((x) => x.kind === k && inRange(x.floors)));
      const some = glass.slice(0, 3);
      const first = [...modern.slice(0, Math.max(6, 12 - some.length - historic.length)), ...some, ...historic].slice(0, 12);
      cards.push(streetCard, ...first.map(wholeCard), ...best.map(wallCard).slice(0, Math.max(3, 9 - first.length)));
      if (lit && !cards.some((c) => c.on)) cards.splice(1, 0, "shapes" in lit ? wholeCard(lit) : wallCard(lit));
    } else if (group === "landmarks") {
      for (const x of towers) {
        const why = barred(x), bar = drew?.as.bars?.[x.key];
        const aim = why && bar?.[0] === "from" ? bar[1] : undefined;
        (why && lit !== x && !aim ? others : aim && lit !== x ? high : cards).push({ ...wholeCard(x), why, aim });
      }
      for (const f of forms) {
        const bar = landmarkBar(f), why = bar && barWhy(bar, [f.minFloors]);
        const aim = bar?.[0] === "from" ? bar[1] : undefined;
        (why && landmark !== f.key ? (aim ? high : others) : cards).push({ id: "l:" + f.key, name: f.name, sub: f.blurb, title: f.blurb, design: inLandmark(f.key), on: landmark === f.key, why, aim });
      }
      high.sort((a, b) => a.aim! - b.aim!);
    } else {
      const of = walls.filter((f) => tabOf(f) === group);
      const order = (f: FacadeStyle) => (preferredFacade(f.key, floors, projectUse, year) ? 0 : 1);
      cards.push(...here.filter(kind).sort((a, b) => +!inRange(a.floors) - +!inRange(b.floors)).map(wholeCard), ...of.filter(usual).sort((a, b) => order(a) - order(b)).map(wallCard));
      others.push(...of.filter((f) => !usual(f)).map(wallCard),
        ...wholes.filter((x) => kind(x) && !here.includes(x)).map((x) => ({ ...wholeCard(x), why: barred(x) })));
    }
  } else if (step === "shape" && w) {
    // (a shape of its own takes the place of a form or steps, and is priced as the plain block again)
    const { form: _f, stack: _k, formRetained: _a, formSkin: _s, ...straight } = design;
    w.shapes.forEach((name, i) => cards.push({ id: "s" + i, name, design: writeWhole(straight, { ...cur!, shape: (i + 1) as Pick3 }), on: !form && cur!.shape === i + 1, paint: w.paints[cur!.finish - 1] }));
  } else if (step === "street") {
    part = "street";
    if (w) w.grounds.forEach((name, i) => cards.push({ id: "g" + i, name, design: change({ ground: (i + 1) as Pick3 }), on: cur!.ground === i + 1, paint: w.paints[cur!.finish - 1] }));
    else if (!landmark && !product) {
      const { base: _b, ...rest } = design;
      cards.push({ id: "b", name: STREETS, sub: shops ? "Shopfronts along the street" : "Same as its neighbors", design: rest, on: !design.base });
      for (const b of BASES) cards.push({ id: "b:" + b.key, name: b.name, sub: b.blurb, design: { ...design, base: b.key }, on: design.base === b.key,
        why: floors < b.minFloors ? `From ${b.minFloors} floors` : shops && !b.shops ? "Shops keep their shopfronts"
          : (b.key === "columns" || b.key === "arcade") && design.base !== b.key && fits?.includes("base:narrow") ? "Needs a building 33 ft wide" : undefined });
    }
  } else if (step === "wall") {
    part = "wall";
    if (w) w.finishes.forEach((name, i) => cards.push({ id: "f" + i, name, design: change({ finish: (i + 1) as Finish }), on: cur!.finish === i + 1, paint: w.paints[i] }));
    else if (landmark) {
      // a landmark is clad in its own glass or stone, or in any wall made for towers
      const { facade: _f, ...rest } = design;
      cards.push({ id: "own", name: "As designed", design: rest, on: !design.facade });
      for (const f of walls.filter((f) => FIT[f.key][2] >= 30)) for (const v of f.variants)
        cards.push({ id: v.key, name: v.name, sub: f.name, design: { ...design, facade: v.key }, on: design.facade === v.key, paint: `${v.wall}/${v.trim}` });
    } else if (style) for (const v of style.variants)
      cards.push({ id: v.key, name: v.name, sub: style.name, design: { ...design, facade: v.key }, on: (wallNow ?? "") === v.key || (v.key === style.key && !style.variants.some((x) => x.key === wallNow)), paint: `${v.wall}/${v.trim}` });
  } else if (step === "top" && !landmark) {
    part = "top";
    const { roof: _r, crown: _c, ...open } = withoutWhole(design);
    const on = (roof: string) => (cur ? change({ roof }) : roof ? writeWhole(design, { key: "", shape: 1, ground: 1, finish: 1, roof }) : open);
    const room = w ? (as?.key ? as.tray : undefined) : runs && ([runs.roof.side, runs.roof.area / runs.roof.side] as [number, number]);
    if (!(w && as?.key && !as.tray)) {
      cards.push({ id: "r", name: STREETS, sub: "What a building like it has", design: on(""), on: !rooftop && !design.roof && !design.crown },
        { id: "r:none", name: "Bare", sub: "A plain roof", design: on("none"), on: rooftop === "none" });
      for (const r of ROOFS) cards.push({ id: "r:" + r.key, name: r.name, sub: r.blurb, design: on(roofKind(rooftop) === r.key ? rooftop : r.key + 1), on: roofKind(rooftop) === r.key,
        why: room && !roofFits(r.key, ...room) ? `Needs ${(Math.round(r.area * 10.764 / 100) * 100).toLocaleString("en-US")} sf of open roof, ${Math.round(r.side * 3.281)} ft wide` : undefined });
      const now = ROOFS.find((r) => r.key === roofKind(rooftop));
      if (now) now.plans.forEach((name, i) => others.push({ id: "p" + i, name, design: on(now.key + (i + 1)), on: roofLook(rooftop) === i + 1 }));
    }
  }

  // ------------------------------------------------------------------------------------- their pictures
  const plans = step === "top" ? others : [];
  const drawn = [...cards, ...high, ...plans];
  const picture = useCardPictures([nowCard, ...drawn.filter((c) => !c.why || c.aim).map((c) => ({ id: c.id, view: viewOf(part),
    scheme: { ...scheme, floors: c.aim ?? floors, design: c.aim ? fitFinishes(c.design, projectUse, c.aim, !!product) : fit(c.design) } }))], hold);
  const nowPic = picture("now");
  const nowAs = nowPic?.fresh ? nowPic.as : undefined;
  useEffect(() => {
    if (!nowAs) return;
    setDrew({ of: nowOf, as: nowAs });
    if (plain && !chosen) setStreet(nowAs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nowAs, nowOf]);

  // THE CARD POINTED AT is shown in the large view after a moment, so a sweep across the cards draws nothing
  const wait = useRef(0);
  const peek = (c: Card | null) => {
    if (!onPeek) return;
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(() => onPeek(c && !c.on ? c.design : null), c ? 140 : 60);
  };
  useEffect(() => () => window.clearTimeout(wait.current), []);
  const take = (c: Card) => { window.clearTimeout(wait.current); put(c.design); };

  const surprise = () => {
    const pool = [...here.filter((x) => inRange(x.floors)).map((x) => () => {
      const roof = Math.random() < 0.6 ? picked(ROOFS) : undefined;
      return writeWhole(design, { key: x.key, shape: picked([1, 2, 3] as Pick3[]), finish: picked(x.finishes.map((_, i) => (i + 1) as Finish)),
        ground: shops ? x.streets[1] : picked(([1, 2, 3] as Pick3[]).filter((g) => g !== x.streets[1] || g === x.streets[0])), roof: roof ? roof.key + (1 + Math.floor(Math.random() * roof.plans.length)) : "" });
    }), ...walls.filter((f) => preferredFacade(f.key, floors, projectUse, year) && !shapeAdvice(f.key, runs)).slice(0, 4).map((f) => () => inWall(picked(f.variants).key))];
    if (!pool.length) return;
    setGroup("best");      // (where the one it lands on is always a card)
    put(picked(pool)());
  };

  // ------------------------------------------------------------------------------------- the words
  const steps = (design.stack?.length ?? 0) > 1;
  const formName = design.form === CUSTOM_FORM || steps ? "Your own steps" : design.form ? "A form with setbacks" : "Plain block";
  const roofName = rooftop === "none" ? "Bare" : ROOFS.find((r) => r.key === roofKind(rooftop))?.name;
  const said: Record<Step, string> = {
    design: landmark ? forms.find((f) => f.key === landmark)?.name ?? "A landmark" : lit?.name ?? STREETS,
    shape: w ? (form ? formName : w.shapes[cur!.shape - 1] ?? FIXED) : landmark && !steps ? FIXED : formName,
    street: w ? w.grounds[cur!.ground - 1] ?? FIXED : landmark ? FIXED : BASES.find((b) => b.key === design.base)?.name ?? (shops ? "Shopfronts" : STREETS),
    wall: w ? w.finishes[Math.min(cur!.finish, w.finishes.length) - 1] : landmark && !design.facade ? "As designed"
      : style?.variants.find((v) => v.key === wallNow)?.name ?? style?.variants[0].name ?? STREETS,
    top: landmark || (w && as?.key && !as.tray) ? FIXED : roofName ?? (design.roof || design.crown ? "Your own top" : STREETS),
  };
  const badly = chosen && barred(chosen);
  // a landmark has its own street level (with shops or none) and top; a design that does not go here has nothing to change
  // until it does, and a standard product (a flex building, a warehouse) in an older wall comes in one shape with one
  // street front
  const tower = w?.kind === "landmark";
  const closed = !!w && !!as?.key && !as.tray;      // (it finishes every roof itself)
  const off = (s: Step) => (landmark ? s === "top" || (s === "street" && !streetTop) : !!badly ? s !== "design"
    : tower ? s === "shape" || (s === "street" && !streetTop) || (s === "wall" && w!.finishes.length < 2) || (s === "top" && closed)
    : !!product && !w && (s === "shape" ? !shapeOf : s === "street" && !streetTop));
  const now = off(step) ? "design" : step;
  const looksAt = now === "street" || now === "wall" || now === "top" ? now : undefined;
  const townPick = plain && !chosen ? streetName : undefined;
  useEffect(() => { onPart?.(looksAt, townPick); }, [looksAt, townPick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onPart?.(undefined), []); // eslint-disable-line react-hooks/exhaustive-deps
  // each step's cards start from the top
  const body = useRef<HTMLDivElement>(null);
  // (the street's choice, and what fits, are Godot's to say: until the first answer the cards wait for it)
  const waiting = GODOT && (plain && !chosen ? !street : !takes);
  // THE CARDS FILL THE ROOM UNDER THE STEPS: as large as lets every one of them show at once, or their usual size, to scroll
  const [room, setRoom] = useState("");
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setRoom(`${Math.round(e.contentRect.width)}x${Math.round(e.contentRect.height)}`));
    watch.observe(body.current!);
    return () => watch.disconnect();
  }, []);
  const layOf = JSON.stringify([now, group, cards.length, high.length, plans.length, floors, room, waiting]), tries = useRef({ of: "", n: 0 });
  useLayoutEffect(() => {
    const el = body.current!, grids = [...el.querySelectorAll<HTMLElement>(":scope > .dp-cards")], main = grids[0];
    if (tries.current.of !== layOf) tries.current = { of: layOf, n: 0 };
    if (tries.current.n++ > 3) return;
    const css = getComputedStyle(el), fixed = css.overflowY === "auto" && main && !waiting && !high.length;
    let next: Lay | null = null;
    if (fixed) {
      const gap = parseFloat(css.rowGap) || 0, kids = [...el.children] as HTMLElement[];
      const others = kids.reduce((t, k) => t + (k === main ? 0 : k.offsetHeight + gap), 0);
      const words = Math.max(...[...main.children].map((c) => (c as HTMLElement).offsetHeight - (c.firstElementChild as HTMLElement).offsetHeight));
      next = layCards(main.childElementCount, main.clientWidth, el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom) - others, words, part ? 1.8 : tall ? 1.15 : 1.6, part ? 0.75 : tall ? 0.62 : 0.9);
    }
    if (now === "design") whole.current = next;
    if (JSON.stringify(next) !== JSON.stringify(lay)) setLay(next);
  });
  useEffect(() => { body.current?.scrollTo(0, 0); }, [now, group]);
  // a design that Surprise me or Undo brings in is scrolled to, where its card is among these
  const litKey = JSON.stringify([written?.key, design.facade, landmark]);
  useEffect(() => { if (now === "design") body.current?.querySelector(".dp-card.on")?.scrollIntoView({ block: "nearest" }); }, [litKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const about = now === "design" ? (w && chosen ? `${cur!.finish === 1 ? w.blurb : said.wall}${w.after ? `, after ${w.after}` : ""}.` : landmark ? forms.find((f) => f.key === landmark)?.blurb + "." : undefined) : undefined;

  const grid = (list: Card[], small = false) => (
    <div className={"dp-cards" + (small ? " small" : "") + (part || !tall ? " wide" : "") + (list.length === 3 ? " three" : "")}
      style={lay && !small ? { gridTemplateColumns: `repeat(${lay.across}, minmax(0, 1fr))`, "--dp-shape": lay.shape } as CSSProperties : undefined} role="radiogroup" aria-label={STEPS.find(([k]) => k === now)![1]} onPointerLeave={() => peek(null)}>
      {list.map((c) => {
        const pic = picture(c.id)?.url;
        const [a, b] = (c.paint ?? "").split("/");
        return (
          <button key={c.id} type="button" role="radio" aria-checked={!!c.on} disabled={!!c.why} title={c.why ? `${c.title ?? c.name} · ${c.why}` : c.title} className={"dp-card" + (c.on ? " on" : "") + (c.aim ? " aim" : "")}
            onPointerEnter={() => peek(c)} onClick={() => take(c)}>
            <span className={"dp-pic" + (pic ? "" : GODOT && (!c.why || c.aim) ? " waits" : "")} style={pic ? undefined : a ? { background: `linear-gradient(${a} 0 70%, ${b || a} 70%)` } : undefined}>
              {pic && <img src={pic} alt="" draggable={false} />}
            </span>
            <b>{c.name}</b>
            {(c.why || c.sub) && <span className="dp-sub" title={c.sub}>{c.why ?? c.sub}</span>}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="build-desk dp">
      <div className="dp-steps" role="tablist" aria-label="Design">
        {STEPS.map(([k, name]) => (
          <button key={k} type="button" role="tab" aria-selected={now === k} disabled={off(k)} className={"dp-step" + (now === k ? " on" : "")} onClick={() => { peek(null); setStep(k); }}>
            <span>{name}</span><b title={said[k]}>{said[k]}</b>
          </button>
        ))}
      </div>

      <div className={"dp-bar" + ((now === "street" && streetTop) || (now === "shape" && !w) ? " dp-none" : "")}>
        {now === "design" && !product && <div className="bd-tabs" role="tablist" aria-label="Kind of design">
          {GROUPS.map(([k, name]) => <button key={k} type="button" role="tab" aria-selected={group === k} className={"bd-tab" + (group === k ? " on" : "")} onClick={() => setGroup(k)}>{name}</button>)}
        </div>}
        {now !== "design" && <span className="dp-about">{now === "shape" ? (w ? (form ? `Pick one in place of your ${steps ? "steps" : "form"}, at the plain block's price.` : "Looks only: area and cost stay those of full floors.") : null)
          : now === "street" && streetTop ? null
          : now === "top" && closed ? `${w!.name} finishes its own roof.` : "Looks only: the price stays the same."}</span>}
        <span className="dp-acts">
          {now === "design" && <button type="button" className="bd-chip" title="A design, shape, materials and rooftop that suit this lot" onClick={surprise}>Surprise me</button>}
        </span>
      </div>
      <div className="dp-body" ref={body}>
      {badly && <div className="dp-note">{chosen!.name}: {badly.toLowerCase()}. Town design shown.</div>}
      {about && !badly && <div className="dp-about">{about}</div>}
      {now === "design" && !product && group === "landmarks" && !cards.length && !high.length && <div className="dp-about">No landmark fits.</div>}
      {now === "design" && group === "landmarks" && form && !landmark && (towers.some((x) => !barred(x)) || (!steps && forms.some((f) => !landmarkBar(f)))) &&
        <div className="dp-about">{steps ? "Most landmarks" : "Landmarks"} replace your {steps ? "steps" : "form"}.</div>}

      {now === "street" && streetTop && <><div className="bd-sub-h">What is there <b className="pf-tag pf-tag-priced">changes the price</b></div>{streetTop}{cards.length > 0 && <div className="bd-sub-h">How it looks</div>}</>}
      {waiting && (now === "design" ? group === "best" : plain && !chosen && now !== "top") ? <div className={"dp-cards" + (tall ? "" : " wide")} aria-hidden>{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="dp-card"><span className="dp-pic waits" /></span>)}</div>
        : now === "shape" && !w ? shapeOf : cards.length > 0 && grid(cards)}
      {high.length > 0 && <><div className="bd-sub-h">Needs more floors</div>{grid(high)}</>}

      {now === "design" && others.length > 0 && (
        <div className="dp-others">
          <span>{group === "landmarks" ? "Not here" : "For other heights and uses"}</span>
          {others.map((c) => (
            <button key={c.id} type="button" className={"bd-chip" + (c.on ? " on" : "")} disabled={!!c.why} title={c.title} onClick={() => take(c)}>
              {c.name}{c.why && <span className="bd-sub"> · {c.why.toLowerCase()}</span>}
            </button>
          ))}
        </div>
      )}
      {now === "top" && plans.length > 0 && <><div className="bd-sub-h">Its plan</div>{grid(plans, true)}</>}

      {now === "shape" && w && shapeOf && (
        <details className="dp-more" open={own} onToggle={(e) => setOwn(e.currentTarget.open)}>
          <summary>Custom setbacks <b className="pf-tag pf-tag-priced">changes area, cost</b></summary>
          {own && shapeOf}
        </details>
      )}
      {now === "street" && !w && !landmark && !product && !waiting && frontages(design, cls, shops, floors).length > 0 && (
        <details className="dp-more"><summary>Street details</summary>
          <StreetDetails design={design} floors={floors} onDesign={onDesign} cls={cls} shops={shops} />
        </details>
      )}
      {now === "wall" && !w && !landmark && !product && (
        <details className="dp-more"><summary>Wall details</summary>
          <WallDetails design={design} floors={floors} onDesign={onDesign} wall={wallNow} />
        </details>
      )}
      {now === "top" && !w && !product && (
        <details className="dp-more"><summary>Roofs and crowns</summary>
          <RoofAndCrown design={design} floors={floors} onDesign={onDesign} />
        </details>
      )}
      </div>
    </div>
  );
}
