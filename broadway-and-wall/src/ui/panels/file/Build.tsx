/**
 * THE BUILD STUDIO. What opens from the What pays best tile on a lot (and "Build" on the
 * file): the old Build desk, on the page, with the building as the control.
 *
 * The stage shows the lot in section. The dashed outline is the edge of
 * what has been built: tall and slim, or wide and low (maxFloorsFor at every
 * footprint the use may cover). Inside it stands the scheme, floor by floor in
 * its uses' map colours. Drag its roof to go taller, its side to go wider; it
 * stays inside the outline. The studio does not price the heights you have
 * not drawn (owner, 2026-12-08: a developer has one market study for the
 * scheme it is drawing and finds the best height itself). The height changes
 * only on a drag (owner, 2026-12-07). A lot nothing is drawn on shows every
 * use the district hosts, each in its own outline, and picks none (owner,
 * 2026-12-08).
 *
 * The card beside the stage holds the rest of the scheme as levers in the
 * order the work goes (use, quality, your market study, contract and loan,
 * tenant and partners, the pro forma). How the building is shaped and how it
 * looks is under the drawing, in five steps of pictures: design, shape, street
 * level, materials, rooftop (ui/kit/DesignPicker.tsx). Under the levers, pinned, the result:
 * total cost, yield on cost and profit on your figures, your cheque and the
 * one button that breaks ground, with a receipt for each change
 * (ui-revamp/BUILD_DESK_PLAN.md Phase 1).
 *
 * Every figure is the engine's own, read through deskScheme (scheme.ts), the
 * same reading the old desk, the map card and the footer use. Every write is
 * the store's own setDevDraft; the button is the store's develop.
 */
import { useClosingCheck } from "@/ui/closingCheck";
import { RebuildStudy } from "@/ui/panels/RebuildDesk";
import { clearingOf } from "@/ui/rebuild";
import { chargeWords, fileDueOn } from "@/ui/loanCharges";
import { fitPlate, isDeck } from "@/godot/designFit";
import { previewFits } from "@/map/deskShapes";
import { mainUse } from "@/godot/dynItems";
import { lotsNow } from "@/ui/deskMeasure";
import { nativeReadsVersion, readsUnanswered, withReadStatus } from "@/iface/runtime";
import { createContext, Fragment, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent, type KeyboardEvent as RKeyboardEvent, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useStore, type DesignPreview } from "@/state/store";
import type { BuildingDesign, BuiltClass, DevDraft, Development, DevSetback, DevUse, GameState } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import { BUILT_CLASSES, START_YEAR } from "@/shared/types";
import { yourProForma, vacOf } from "@/iface/gen/yourStudy";
import type { YourStudy } from "@/shared/types/engine/yourStudy";
import { leaseComps, saleComps, newBuildings } from "./comps";
import { jobLets, jobRead } from "./job";
import type { ParcelTable } from "@/data/types";
import { CLASS_COLOR } from "@/data/types";
import { bestFloors, maxFloorsFor, maxCoverageFor, zoningEnvelope } from "@/iface/gen/proforma";
import { MIN_COVERAGE, maxRetailShare } from "@/shared/proforma";
import { OUT_OF_TOWN } from "@/shared/contractors";
import { demolitionCost, takeoutHedgeCost, takeoutHedgeRequired, takeoutRead, btsTermY, adaptiveReuseEligibility, planAdaptiveReuse, reuseZoneBar, devFundingNeed, groundbreakPurse, openingValue } from "@/iface/gen/dev";
import type { DevPlan } from "@/shared/types/engine/dev";
import { BTS_TERM_MIN_Y, BTS_TERM_MAX_Y, MINI_PERM_SPREAD, APPROVAL_M } from "@/shared/dev";
import { buildTier, resolveRec, gradesAt, physicalOcc } from "@/iface/gen/value";
import { jobStaffYr } from "@/iface/gen/sim";
import { locRate, spendable } from "@/iface/gen/credit";
import type { GradeKey } from "@/shared/types/engine/value";
import { BUILD_TIERS, GRADE_KEYS, GRADE_SHARE, PART_LABEL } from "@/shared/value";
import { gradesCostMult, specCostMult } from "@/iface/gen/proforma";
import type { BuildGrades } from "@/data/types";
import { committedTotal } from "@/iface/gen/investors";
import { heldByRaises } from "@/iface/gen/investors";
import { plainForm, STREETS } from "@/ui/kit/LookPicker";
import { DesignPicker, designName } from "@/ui/kit/DesignPicker";
import { useCardPictures } from "@/ui/kit/cardPictures";
import { GODOT } from "@/godot/bridge";
import { drawsForm, readWhole, wholeOf, withShops } from "@/godot/masonDesign";
import { CUSTOM_FORM, PLAYER_FORMS, STACK_MIN_SF, fitStack, type StackTier } from "@/citygen/forms.mjs";
import { canMeasure, measureStack, settleStack, withStack, sameStack, deepest, refit, lotForms, presetOn, stepMoved, stepAdded, stepRemoved, tidied,
  type StackSite, type StackMeasure, type LotForm } from "@/ui/kit/StackEditor";
import { AssembleHint } from "./Site";
import { CX, G, H, HALF, Neighbours, VW, VX, useBeside, useSpan } from "./StreetLine";
import { deskScheme, holdScheme, PRICING, coverFor, offLabel, plansAt, QUALITY_NOTE, shortBy, type DeskScheme } from "@/ui/kit/scheme";
import { breakGround, BuildSplit, FilePlans } from "@/ui/kit/BuildDesk";
import { devUseLabel } from "@/ui/panels/shared";
import { Facts } from "@/ui/Facts";
import { usd, sf } from "@/ui/format";
import { Gloss } from "@/ui/Glossary";
import type { LeverKey } from "./read";
import { SitePlan } from "./SitePlan";
import { leaseUpRange, marketLeaseUp, StageTable, tenantCost } from "./Stages";
import { Effect, Lever, Acts, Choice, LettersLever, BrokerLever, lettersAuto, type P } from "./Bench";
import { readThen, useNativeReads } from "@/state/nativeReads";
import { firmOrigin } from "@/ui/econView";

const pct2 = (x: number) => `${x.toFixed(2)}%`;
const signed = (v: number) => `${v < 0 ? "−" : ""}${usd(Math.abs(v))}`;

/**
 * YOUR STUDY AFTER THE OWNER'S PROPERTY TAX. The study's `noi` and `yoc` come before tax (its worth already carries the
 * tax in the yield), while every other screen's NOI is after it. The tax is the worth times the owner's tax share, so
 * the income left over the worth is the cap you typed. A rate cap or lock is part of what the building costs you.
 */
function afterTax(p: DevPlan, y: ReturnType<typeof yourProForma>, hedge = 0) {
  if (!y) return null;
  const tax = y.value * p.taxLoadPct / 100, noi = y.noi - tax, spent = p.basisTotal + hedge + y.forgone;
  return { tax, noi, yoc: spent > 0 ? (noi / spent) * 100 : 0, profit: y.profit - hedge };
}
/**
 * SOLD EMPTY, THE DAY IT OPENS: the engine's appraisal of the finished building (dev.rs opening_value) less what it takes
 * to get there. The lease-up reserve is in the total cost and is spent only on tenants, so it is not part of that.
 */
type Opening = ReturnType<typeof openingValue>;
function atOpening(p: DevPlan, o: Opening, hedge = 0) {
  if (!o) return null;
  const cost = p.basisTotal + hedge - p.leaseUp;
  return { value: o.value, cost, profit: o.value - cost, onCost: cost > 0 ? ((o.value - cost) / cost) * 100 : 0, sell: o.value * o.sellPct / 100, leased: o.leased };
}
/** How much of it is leased the day it opens, in words. */
const openedAs = (o: { leased: number }) => (o.leased > 0.005 ? `${Math.round(o.leased * 100)}% leased` : "empty");
type Draft = Partial<DevDraft>;

// ---------------------------------------------------------------- the scheme, shared by the stage and the card

export interface Studio {
  d: DeskScheme;
  /** pin the whole scheme with one thing changed (the draft is the desk) */
  set: (patch: Draft) => void;
  /** try a scheme without keeping it (a drag, a pointed-at bar) */
  tryOut: (patch: Draft | null) => void;
  /**
   * try a scheme that is only pointed at (a form under the cursor). Unlike a
   * drag it is never kept by the next change: `set` goes back to the kept
   * scheme first, so pointing at a form and then pressing a key keeps the key.
   */
  peek: (patch: Draft | null) => void;
  peeking: boolean;
  trying: boolean;
  /** what the last change was, where it can be taken back or done again (a word for the button), and doing so */
  undo: [string, () => void] | null;
  redo: [string, () => void] | null;
  /** nothing drawn yet: no use is picked, and the studio picks none for you (owner, 2026-12-08) */
  fresh: boolean;
}
export const StudioCtx = createContext<Studio | null>(null);
export const useStudioCtx = () => useContext(StudioCtx);

/** Can this lot take the studio: a lot you hold, nothing building, not ground-leased out. */
export function studioFits(game: GameState, parcels: ParcelTable, bbl: string): boolean {
  const h = game.holdings[bbl];
  // the game's record, not the map's: a building you knocked down is land now (game.built)
  const rec = resolveRec(parcels, game, bbl);
  if (!h || !rec || game.developments[bbl]) return false;
  if (rec.class !== "land") return false;
  return !h.groundLeased && !game.groundLeases?.[bbl];
}

/**
 * EVERY CHANGE CAN BE TAKEN BACK (Ctrl+Z), and done again: the drafts a lot went through, newest last. What the studio
 * writes by itself (a design re-fitted, the lender a scheme starts with) belongs to the change that led to it. A draft
 * somebody else wrote (another save, another desk) starts the list anew.
 */
interface Trail { past: [string, DevDraft | undefined][]; next: [string, DevDraft | undefined][]; at: DevDraft | undefined; when: number }
const trails = new Map<string, Trail>();
const TRAIL = 200;
/** Changes of one control within this many ms are one step: a slider run along, a key held down. */
const ONE_STEP = 900;
const WORD: Partial<Record<keyof DevDraft, string>> = { use: "use", product: "building type", floors: "height", cov: "footprint", spec: "quality", grades: "quality", split: "mix", ltcWant: "loan", bank: "lender",
  contract: "contract", takeout: "rate", groundRetail: "retail", study: "market study" };
/** What a patch changes, in a word. */
function wordOf(patch: Draft, was: DevDraft | undefined): string {
  if (!was) return "first building";
  if (patch.use && patch.use !== was.use) return "use";
  const k = (Object.keys(patch) as (keyof DevDraft)[]).find((k) => k !== "design" && WORD[k] && JSON.stringify(patch[k]) !== JSON.stringify(was[k]));
  if (k) return WORD[k]!;
  const a = was.design ?? {}, b = patch.design ?? {}, x = readWhole(a), y = readWhole(b);
  return JSON.stringify([a.form, a.stack]) !== JSON.stringify([b.form, b.stack]) ? "steps" : a.signature !== b.signature || x?.key !== y?.key ? "design"
    : x && y && x.roof !== y.roof ? "rooftop" : x && y && x.finish !== y.finish ? "materials" : x && y && x.ground !== y.ground ? "street level" : x && y && x.shape !== y.shape ? "shape" : "design";
}

export function useStudio(game: GameState, parcels: ParcelTable, bbl: string, on: boolean): Studio | null {
  const draft = useStore((s) => s.game?.holdings[bbl]?.devDraft);
  const whole = useRef<DeskScheme | null>(null);     // the last scheme the engine had priced
  const [live, setLive] = useState<Draft | null>(null);
  const peeked = useRef<Draft | null>(null);
  const cityUp = useCityUp();
  useEffect(() => { if (!on) { peeked.current = null; setLive(null); } }, [on]);
  const d = useMemo(() => {
    if (!on || !studioFits(game, parcels, bbl)) return null;
    // a try-out skips asking the town (townBuilderRead); the kept scheme asks it
    const eff = live ? { ...(draft ?? {}), ...live } : draft ?? undefined;
    const d = holdScheme(deskScheme(game, parcels, bbl, eff, !live), whole.current);
    // THE DESIGN IS HELD TO THE BUILDING IT IS ON. A form or the player's own
    // steps are measured on the floors and footprint as they now are (a roof
    // drag, another use), so the floor area priced is the shape drawn; a form
    // the lot no longer takes goes. One more read, only where the shape moved.
    const site = siteOf(d, bbl, game.month);
    let nd = site ? refit(site, d.design) : null;
    const skin = nd ?? d.design;
    if (site && !live && (skin.second || (!skin.facade && skin.crown) || skin.corner === "tower" ||
        (skin.roof && skin.roof !== "flat" && !isDeck(skin.roof)))) {
      const lots = lotsNow();
      const fits = lots && previewFits(lots, { ...site, heightM: site.floors * 3.55, design: skin }, false);
      if (fits) {
        const fitted = fitPlate(skin, fits);
        if (fitted !== skin) nd = fitted;
      }
    }
    return nd && !d.held ? holdScheme(deskScheme(game, parcels, bbl, { ...(eff ?? {}), design: nd }, !live), whole.current) : d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeReadsVersion(), on, game, parcels, bbl, draft, live, cityUp]);
  // (a try-out asks for less than a kept scheme: what it did not ask for stays as it was)
  if (!d || !draft || (whole.current && whole.current.rec.bbl !== bbl)) whole.current = null;
  // (a lot with no use picked shows nothing of what it would hold)
  if (d && !d.waiting && draft) whole.current = live && whole.current ? { ...d, tiers: whole.current.tiers, street: whole.current.street } : d;
  // a kept scheme whose design was re-fitted is saved as fitted
  const fitted = d && !d.held && !live && draft?.design && d.design !== draft.design ? d.design : null;
  /** written by the studio itself: part of the change before it */
  const settle = (patch: Draft) => { useStore.getState().setDevDraft(bbl, patch); const t = trails.get(bbl); if (t) t.at = useStore.getState().game?.holdings[bbl]?.devDraft; };
  useEffect(() => { if (fitted) settle({ design: fitted }); }, [fitted, bbl]); // eslint-disable-line react-hooks/exhaustive-deps
  // THE LENDER A NEW SCHEME STARTS WITH: the one that leaves you the least to pay, picked once, when the use is, and
  // kept in the draft. A lender you choose is never changed. The price waits for it: it is the first one shown as final.
  const unbanked = !!d?.plan && !d.waiting && !live && !!draft && !draft.bank;
  const { start, choosing } = useMemo(() => {
    if (!unbanked || !d) return { start: null, choosing: false };
    const r = withReadStatus(() => d.quotes.filter((q) => q.open && q.ltcMax > 0.02).reduce<{ bank: string; need: number } | null>((a, q) => {
      const x = deskScheme(game, parcels, bbl, { ...draft, bank: q.lender }, false);
      return x.plan && x.plan.ltcMax > 0 && (!a || x.need.whole < a.need) ? { bank: q.lender, need: x.need.whole } : a;
    }, null));
    return { start: r.pending || r.placeholder ? null : r.value?.bank ?? null, choosing: d.unquoted || r.placeholder || !!r.value };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeReadsVersion(), unbanked, bbl, draft?.use]);
  useEffect(() => { if (start) settle({ bank: start }); }, [start, bbl]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return null;
  const pin = (patch: Draft): Draft => (d.held ? patch : { use: d.use, floors: d.floors, cov: d.cov, spec: d.spec, ...(d.grades ? { grades: d.grades } : {}), ltcWant: d.ltcWant, design: d.design, product: d.product?.key, ...patch });
  let trail = trails.get(bbl);
  if (!trail || trail.at !== draft) trails.set(bbl, trail = { past: [], next: [], at: draft, when: 0 });
  const t = trail;
  const walk = (from: Trail["past"], to: Trail["past"]): Studio["undo"] => {
    const last = from[from.length - 1];
    return last ? [last[0], () => {
      from.pop();
      to.push([last[0], draft]);
      peeked.current = null; setLive(null);
      const s = useStore.getState();
      s.setDevDraft(bbl, null);
      if (last[1]) s.setDevDraft(bbl, last[1]);
      t.at = useStore.getState().game?.holdings[bbl]?.devDraft;
      t.when = 0;
    }] : null;
  };
  // what a peek changed, as it was kept (a peek touches the design only)
  const back = peeked.current ?? {};
  return {
    d: choosing ? { ...d, waiting: true, why: PRICING } : d,
    set: (patch) => {
      const next = pin({ ...back, ...patch }), word = wordOf(next, draft), now = performance.now();
      if (!(now - t.when < ONE_STEP && t.past[t.past.length - 1]?.[0] === word && !["design", "materials", "rooftop", "shape", "street level"].includes(word))) t.past.push([word, draft]);
      if (t.past.length > TRAIL) t.past.shift();
      t.next.length = 0;
      t.when = now;
      peeked.current = null; setLive(null);
      settle(next);
    },
    undo: walk(t.past, t.next),
    redo: walk(t.next, t.past),
    tryOut: (patch) => setLive(patch ? pin({ ...back, ...patch }) : null),
    peek: (patch) => {
      if (!patch) { if (peeked.current) { peeked.current = null; setLive(null); } return; }
      peeked.current ??= { design: d.design };
      // the design alone, on the building as it is kept: a floor added while the mouse rests on a card counts at once
      setLive(draft && !d.held ? patch : pin(patch));
    },
    peeking: !!live && !!peeked.current,
    trying: !!live,
    fresh: !draft || (d.unshaped && !whole.current),
  };
}

// ---------------------------------------------------------------- the stage: the lot in section

/** Floor by floor, bottom up, the use of each storey (shops at grade, offices, then homes). */
function floorUses(d: DeskScheme): string[] {
  return floorUsesOf(d.plan?.mix ?? (d.use === "mixed" ? { retail: 0.15, office: 0.45, multifamily: 0.4 } : { [d.use]: 1 }), d.floors);
}
/** The use of each storey of a building of this mix, ground up: shops at grade, flats at the top (the studio's section and the job's). */
export function floorUsesOf(mix: Partial<Record<BuiltClass, number>>, f: number): string[] {
  const r = Math.round((mix.retail ?? 0) * f), m = Math.round((mix.multifamily ?? 0) * f);
  const ind = (mix.industrial ?? 0) > 0.5;
  return Array.from({ length: f }, (_, i) => ind ? "industrial" : i < Math.max(r, (mix.retail ?? 0) > 0.001 ? 1 : 0) ? "retail" : i >= f - m ? "multifamily" : (mix.office ?? 0) > 0.001 ? "office" : "multifamily");
}

/** The drawing's key. The drawing fills whole floors, so a small use may have none: every use of the mix is named with its share. */
export function UseKey({ mix, drawn }: { mix: Partial<Record<BuiltClass, number>> | undefined; drawn: string[] }) {
  const at = (u: string) => (drawn.includes(u) ? drawn.indexOf(u) : drawn.length);   // ground up, as drawn
  const shares = Object.entries(mix ?? {}).filter(([, v]) => (v ?? 0) >= 0.005).sort((a, b) => at(a[0]) - at(b[0]));
  const uses: [string, number | undefined][] = shares.length > 1 ? shares : [...new Set(drawn)].map((u) => [u, undefined]);
  return <>{uses.map(([u, v]) => <span key={u}><i style={{ background: CLASS_COLOR[u as keyof typeof CLASS_COLOR] }} />{devUseLabel(u as DevUse)}{v ? ` ${Math.round(v * 100)}%` : ""}</span>)}</>;
}

/**
 * The outline of a use: the union of every building that could stand,
 * all centred on the lot. At a given half-width it is as tall as the tallest
 * allowed scheme at least that wide. `env` is widest first (zoningEnvelope).
 */
function outlineOf(env: { c: number; f: number }[], cx: number, half: (c: number) => number, y: (f: number) => number, ground: number): { d: string; top: number } {
  if (!env.length) return { d: "", top: 0 };   // the engine has not answered yet (a lot always allows something)
  const tall = env.map((e) => e.f);
  for (let i = 1; i < tall.length; i++) tall[i] = Math.max(tall[i], tall[i - 1]);
  const left: [number, number][] = [[cx - half(env[0].c), ground], [cx - half(env[0].c), y(tall[0])]];
  for (let i = 1; i < env.length; i++) { left.push([cx - half(env[i].c), y(tall[i - 1])]); left.push([cx - half(env[i].c), y(tall[i])]); }
  const right = left.map(([x, yy]) => [2 * cx - x, yy] as [number, number]).reverse();
  return { d: [...left, ...right].map(([x, yy], i) => `${i ? "L" : "M"}${x.toFixed(1)},${yy.toFixed(1)}`).join(" "), top: tall[tall.length - 1] };
}

/** The scheme a use starts from once it is picked: the height that pays best, on the widest plate that carries it. */
function startOf(rec: DeskScheme["rec"], use: DevUse): Draft {
  const floors = bestFloors(rec, use) ?? 1;
  return { use, product: undefined, floors, cov: coverFor(rec, use, floors) };
}

/**
 * NOTHING IS DRAWN YET. The lot on its own block, with nothing on it, and for
 * every use the district hosts the building it would start from: pointed at,
 * it stands there. The studio does not pick one (owner, 2026-12-08: no use
 * picked, no hand-holding): the first move is yours.
 */
function UsePicker({ st, bbl, month, join, model }: { st: Studio; bbl: string; month: number; join?: ReactNode; model?: (look: Look) => ReactNode }) {
  useNativeReads();
  const { rec, legal } = st.d;
  const picked = st.d.draft.use;      // (while the engine reads it, a moment)
  const starts = legal.map((u) => ({ u, s: startOf(rec, u) }));
  const schemeOf = ({ u, s }: { u: DevUse; s: Draft }): DesignPreview => ({ bbl, use: u, cls: u === "mixed" ? "office" : u, floors: s.floors ?? 1, cov: s.cov ?? 1, design: {},
    shops: u === "mixed" || u === "retail", year: START_YEAR + Math.floor(month / 12) + 2 });
  // (each on this lot, in the design the street would give it; Godot draws them)
  const two = starts.length > 3;
  const picture = useCardPictures(starts.map((x) => ({ id: x.u, view: { az: 0.5, el: 0.34, zoom: 1, ...(model ? { width: two ? 480 : 640, height: 320 } : { width: 420, height: 525 }) }, scheme: schemeOf(x) })));
  const tallest = Math.max(4, ...starts.map((x) => x.s.floors ?? 1));
  // the one pointed at stands on the lot after a moment, so a sweep across them builds nothing
  const [at, setAt] = useState<DevUse | null>(null);
  const wait = useRef(0), held = useRef<DevUse | null>(null);      // (the card with the focus stands again once the pointer has gone)
  const point = (u: DevUse | null) => { window.clearTimeout(wait.current); wait.current = window.setTimeout(() => setAt(u ?? held.current), u ? 140 : 220); };
  const hold = (u: DevUse | null) => { held.current = u; point(u); };
  useEffect(() => () => window.clearTimeout(wait.current), []);
  const shown = starts.find((x) => x.u === (picked ?? at));
  const w = 150, h = 190, g = 168, per = (g - 14) / tallest;
  const row = (
    <div className={"pf-usepick-row" + (two ? "" : " one")}>
      {starts.map(({ u, s }) => {
        const f = s.floors ?? 1, half = 52 * (s.cov ?? 1);
        return (
          <button key={u} type="button" className={"pf-usepick-card" + (picked === u ? " on" : "")} onClick={() => st.set(s)}
            onPointerEnter={() => point(u)} onPointerLeave={() => point(null)} onFocus={() => hold(u)} onBlur={() => hold(null)}>
            {GODOT ? <span className={"pf-usepick-pic" + (picture(u)?.url ? "" : " waits")}>{picture(u)?.url && <img src={picture(u)!.url!} alt="" draggable={false} />}</span>
              : <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${devUseLabel(u)}: starts at ${f} floors`}>
                <rect x={w / 2 - 62} y={g} width={124} height={6} className="pf-lot-dirt" />
                <rect x={w / 2 - half} y={g - f * per} width={2 * half} height={f * per} className="pf-st-env" style={{ fill: `color-mix(in srgb, ${CLASS_COLOR[(u === "mixed" ? "office" : u) as keyof typeof CLASS_COLOR]} 22%, transparent)` }} />
              </svg>}
            <b>{devUseLabel(u)}</b>
            <span>{f} floor{f === 1 ? "" : "s"}, {Math.round((s.cov ?? 1) * 100)}% of lot</span>
          </button>
        );
      })}
      {model && starts.length % 2 === 1 && two && <div className="pf-usepick-join">{join}</div>}
    </div>
  );
  if (!model || !starts.length) return <div className="pf-studio pf-usepick"><div className="pf-usepick-h">Select use</div>{row}<div className="pf-studio-read">{sf(rec.lotArea)} lot</div>{join}</div>;
  return (
    <div className="pf-studio pf-usepick pf-usepick-lot">
      <div className="pf-usepick-view">{model({ scheme: schemeOf(shown ?? starts[0]), lot: tallest * 3.55, bare: !shown,
        title: shown ? devUseLabel(shown.u) : rec.address, says: shown ? undefined : `${sf(rec.lotArea)}, vacant` })}</div>
      <div className="pf-usepick-side">
        <div className="pf-usepick-h">Select use</div>
        {row}
        {!(starts.length % 2 === 1 && two) && join}
      </div>
    </div>
  );
}

/** Is the 3D city up to measure a building? It comes up a moment after a game starts: watch for it. */
export function useCityUp(): boolean {
  const [up, setUp] = useState(canMeasure);
  useEffect(() => {
    if (up) return;
    const id = window.setInterval(() => { if (canMeasure()) setUp(true); }, 700);
    return () => window.clearInterval(id);
  }, [up]);
  return up;
}

/**
 * AN ACTION RUNS ON THE KEPT SCHEME. While a form is only pointed at, the
 * scheme in hand is the try-on; a key or a button pressed then (the mouse
 * parked over the forms, the hand on the keyboard) puts the try-on back first
 * and runs on the next render, on the building that is really kept.
 */
function useOnKept<A>(st: Studio, run: (a: A) => void): (a: A) => void {
  const pending = useRef<A | null>(null), fn = useRef(run);
  fn.current = run;
  useEffect(() => { if (!st.peeking && pending.current !== null) { const a = pending.current; pending.current = null; fn.current(a); } });
  return (a) => { if (st.peeking) { pending.current = a; st.peek(null); } else run(a); };
}

/** The lot and the building on it as the 3D city measures them (its use, the year it completes); none for a product. */
function siteOf(d: DeskScheme, bbl: string, month: number): StackSite | null {
  const pv = previewOf(d, bbl, month);
  return pv && !d.product ? { bbl, floors: d.floors, cov: pv.cov, year: pv.year, cls: pv.cls } : null;
}

/** What the large view looks at: the part of the building the step in hand is about, and the design's name. */
export interface Look { part?: "street" | "wall" | "top"; title?: string; says?: string; scheme?: DesignPreview; lot?: number; bare?: boolean }

export function BuildStage({ game, parcels, bbl, model, onSite }: { game: GameState; parcels: ParcelTable; bbl: string;
  /** the 3D model of the kept scheme, in the middle of the desk (under the drawing on a narrow window) */
  model?: (look: Look) => ReactNode;
  /** opens the site's own bench: the lots that could join this one */
  onSite?: () => void }) {
  const st = useStudioCtx();
  if (!st) return null;
  if (st.fresh) return <UsePicker st={st} bbl={bbl} month={game.month} model={GODOT ? model : undefined} join={onSite && <AssembleHint bbl={bbl} game={game} parcels={parcels} onOpen={onSite} />} />;
  return <Section st={st} bbl={bbl} month={game.month} game={game} parcels={parcels} model={model} />;
}

/** What a hand is on: the roof, the footprint's side, the step line over tier i, or tier i's side. */
type Grab = { k: "roof" } | { k: "side" } | { k: "step"; i: number } | { k: "tier"; i: number };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * THE SECTION: the building as the map will draw it, floor by floor (the 3D
 * city's own measure of the form, the landmark and the player's steps), inside
 * the outline. Everything about its shape is changed here:
 * the roof, the footprint, every step line and every tier's side drag, and
 * each takes the arrow keys when it has the focus (BUILD_DESK_PLAN Phase 2).
 */
function Section({ st, bbl, month, game, parcels, model }: { st: Studio; bbl: string; month: number; game: GameState; parcels: ParcelTable; model?: (look: Look) => ReactNode }) {
  useNativeReads();
  const svg = useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = useState<Grab | null>(null);
  // the tier picked (-1: the top one), and how many steps a pyramid is asked for
  const [sel, setSel] = useState(-1);
  const [steps, setSteps] = useState(5);
  const [why, setWhy] = useState<string | null>(null);
  // the scheme a drag wants next, and the frame that will try it (see `move`)
  const want = useRef<Draft | null>(null), frame = useRef(0), stRef = useRef(st);
  stRef.current = st;
  useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current); }, []);
  const cityUp = useCityUp();
  const { d } = st;
  const { rec, use, design } = d;
  const prod = !!d.product;
  const beside = useBeside(game, parcels, bbl, rec.lotFront, rec.lotDepth);
  const [left, wide] = useSpan(svg, !prod);
  // a product's own site plan, as the engine laid it out (proforma.ts: plan.product.site)
  const prodSite = prod ? d.plan?.product?.site ?? null : null;
  const cov = coverageOf(d);
  const [look, setLook] = useState<Pick<Look, "part" | "title">>({});
  const pv = siteOf(d, bbl, month);
  const siteKey = pv ? `${pv.bbl}|${pv.floors}|${pv.cov}|${pv.year}|${pv.cls}` : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const site = useMemo(() => pv, [nativeReadsVersion(), siteKey]);
  const stack = useMemo(() => fitStack(design.stack ?? [{ floors: d.floors, insetFt: 0 }], d.floors), [nativeReadsVersion(), design.stack, d.floors]);
  const stepped = stack.length > 1 && !prod;
  const shaped = stepped || !!design.form || !!design.signature;
  const m = useMemo(() => (site && cityUp && shaped ? measureStack(site, design, stack) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [site, cityUp, shaped, design.form, design.signature, stack]);
  const cur = stepped ? clamp(sel < 0 ? stack.length - 1 : sel, 0, stack.length - 1) : 0;
  // the picked tier lights up in the 3D model
  const setTierLit = useStore((s) => s.setDesignTier);
  const below = stack.slice(0, cur).reduce((a, t) => a + t.floors, 0);
  const f0 = below / Math.max(1, d.floors), f1 = (below + (stack[cur]?.floors ?? 0)) / Math.max(1, d.floors);
  const [atStep, setAtStep] = useState(false);
  useEffect(() => { setTierLit(stepped && (atStep || drag?.k === "step" || drag?.k === "tier") ? { f0, f1 } : null); }, [f0, f1, stepped, atStep, drag?.k, setTierLit]);
  useEffect(() => () => setTierLit(null), [setTierLit]);
  const maxCache = useRef(new Map<string, number>());

  const cap = maxCoverageFor(use);
  // the envelope: the tallest this use stands at each footprint it may cover
  const env = zoningEnvelope(rec, use);
  // THE DRAWING FITS THE BUILDING (DESIGN_PANEL_PLAN D2). It was scaled to
  // the tallest that could stand, so a 7-floor scheme where 37 could was a
  // sliver at the foot of an empty frame. Now it is scaled to the scheme with
  // room to grow by half again; the envelope runs off the top where it is
  // taller, and says how tall it goes. The scale holds while a handle is in
  // the hand (a roof dragged up would otherwise move the frame under it) and
  // is taken again on release, so each drag can grow the building by half.
  const envTop = Math.max(d.top, ...env.map((e) => e.f), 1);
  const fitF = Math.min(Math.max(envTop, d.floors, 4), Math.max(d.floors + 4, Math.ceil(d.floors * 1.5), 8));
  const scaleRef = useRef(fitF);
  if (!drag) scaleRef.current = fitF;
  const topF = scaleRef.current;
  // headroom over the tallest scheme for its size label and the roof handle,
  // so neither is cut off at the top of the drawing (BUILD_DESK_PLAN 0.3)
  const per = (G - 52) / topF;              // pixels a storey
  const y = (f: number) => G - f * per;
  const xs = (c: number) => (c <= 0 ? 0 : HALF * c);   // half-width at a coverage
  // the dashed outline (outlineOf): a stepped ziggurat
  const zone = outlineOf(env, CX, xs, y, G);

  const fl = floorUses(d);
  const bw = xs(cov);
  // EVERY STOREY'S OWN EDGES. The footprint is drawn bw either side of the
  // centre; a storey the form or a step makes narrower is drawn in proportion,
  // from the city's measure in feet. None is wider: every form stands on the
  // footprint (citygen/forms.mjs; test/build-studio.mjs).
  const ftPx = m && m.wFt > 0 ? (2 * bw) / m.wFt : 0;
  const spans = fl.map((_, i): [number, number] | null => {
    const q = m?.floors[i];
    if (!q || !ftPx) return [CX - bw, CX + bw];
    return q.wFt > 0 ? [CX + q.lo * ftPx, CX + (q.lo + q.wFt) * ftPx] : null;
  });
  const whole: [number, number] = [CX - bw, CX + bw];
  let done = 0;
  const boxes = stack.map((t, i) => {
    const from = done;
    done += t.floors;
    let x0 = Infinity, x1 = -Infinity;
    for (let f = from; f < done; f++) { const s = spans[f]; if (s) { x0 = Math.min(x0, s[0]); x1 = Math.max(x1, s[1]); } }
    if (!isFinite(x0)) [x0, x1] = whole;
    return { i, t, from, to: done, x0, x1, y0: y(done), y1: y(from), sf: m?.floors[from]?.sf ?? 0 };
  });
  const roof = spans[d.floors - 1] ?? whole, foot = spans[0] ?? whole;
  // the footprint's side runs up as far as the building keeps its ground-floor edge
  let footTo = 1;
  while (footTo < (stepped ? stack[0].floors : d.floors) && Math.abs((spans[footTo]?.[1] ?? -1) - foot[1]) < 0.5) footTo++;
  /** the building's right edge anywhere between two heights of the drawing */
  const rightIn = (ya: number, yb: number) => spans.reduce((r, s, i) => (s && y(i + 1) < yb && y(i) > ya ? Math.max(r, s[1]) : r), CX);

  // DRAGGING. The roof sets the storeys (narrowing the plate when the outline
  // demands it), the side sets the footprint (no wider than the outline allows
  // at this height), a step line moves a step a floor at a time and a tier's
  // side steps it back or brings it out. Live while dragging, kept on release.
  const pt = (e: RPointerEvent) => {
    const at = svg.current?.getScreenCTM();       // (the drawing keeps its shape in the room it is given)
    if (!at) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(at.inverse());
    return { x: p.x, y: p.y };
  };
  const roofAt = (floors: number): Draft | null => {
    const f = clamp(floors, 1, d.top);
    return f === d.floors ? null : { floors: f, cov: maxFloorsFor(rec, cov, use) >= f ? cov : coverFor(rec, use, f) };
  };
  const sideAt = (c: number): Draft | null => {
    const v = +clamp(c, MIN_COVERAGE, Math.min(coverFor(rec, use, d.floors), cap)).toFixed(2);
    return v === d.cov ? null : { cov: v };
  };
  /** these tiers on the building, held to what stands; null where nothing changes */
  const settle = (next: StackTier[] | null): Draft | null => {
    if (!next || !site) return null;
    if (next.length < 2) return stepped ? { design: withStack(design, next, null) } : null;
    const r = settleStack(site, design, next);
    return r && !sameStack(design.stack, r.stack) ? { design: withStack(design, r.stack, r.m) } : null;
  };
  const maxAt = (i: number) => {
    if (!site) return 0;
    const k = JSON.stringify([site, design.form, design.signature, stack, i]);
    let v = maxCache.current.get(k);
    if (v === undefined) { v = deepest(site, design, stack, i); maxCache.current.set(k, v); }
    return v;
  };
  const stepAt = (i: number, floorsBelow: number): Draft | null => {
    if (i + 1 >= stack.length) return null;
    return settle(stepMoved(stack, i, clamp(floorsBelow, 1, stack[i].floors + stack[i + 1].floors - 1) - stack[i].floors));
  };
  const tierAt = (i: number, insetFt: number): Draft | null => {
    const v = clamp(Math.round(insetFt), 0, maxAt(i));
    return v === stack[i]?.insetFt ? null : settle(stack.map((t, j) => (j === i ? { ...t, insetFt: v } : t)));
  };
  const to = (g: Grab, p: { x: number; y: number }): Draft | null => {
    if (g.k === "roof") return roofAt(Math.round((G - p.y) / per));
    if (g.k === "side") return sideAt((p.x - CX) / HALF);
    const b = boxes[g.i];
    if (!b) return null;
    if (g.k === "step") return stepAt(g.i, Math.round((G - p.y) / per) - b.from);
    // the side to the pointer: the setback grows by what the half-width lost, in whole feet
    if (!ftPx) return null;
    const halfNow = Math.max(Math.abs(b.x0 - CX), Math.abs(b.x1 - CX)) / ftPx;
    return tierAt(g.i, stack[g.i].insetFt + halfNow - Math.abs(p.x - CX) / ftPx);
  };
  const down = (g: Grab) => (e: RPointerEvent<SVGElement>) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    if (g.k === "step") setSel(g.i + 1); else if (g.k === "tier") setSel(g.i);
    setWhy(null);
    setDrag(g);
  };
  // A DRAG RE-PRICES ONLY WHEN THE BUILDING CHANGES, and once a frame at most.
  // A mouse reports far more often than a storey passes under it; every move
  // used to re-read the whole scheme whether or not the drawing had changed.
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const next = to(drag, pt(e));
    want.current = next;
    if (next && !frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; if (want.current) stRef.current?.tryOut(want.current); want.current = null; });
  };
  const up = (e: RPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const next = to(drag, pt(e));
    setDrag(null);
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = 0; want.current = null;
    // keep where the hand let go; a drag that came back to where it began keeps what was tried
    if (next) keep(next); else if (st.trying) keep({ design });
  };
  /** Kept: a step dragged out to nothing is gone, not left as a line across the block. */
  const keep = (next: Draft) => st.set(next.design && site ? { ...next, design: tidied(site, next.design) } : next);
  // THE KEYBOARD: a handle with the focus moves a floor, a percent or a foot an
  // arrow (five with Shift), and each press is kept.
  const nudge = useOnKept(st, ({ g, n }: { g: Grab; n: number }) => {
    const next = g.k === "roof" ? roofAt(d.floors + n) : g.k === "side" ? sideAt(d.cov + n / 100)
      : !stack[g.i] ? null : g.k === "step" ? stepAt(g.i, stack[g.i].floors + n)
      // its right side: right brings it out, left steps it back
      : tierAt(g.i, stack[g.i].insetFt - n);
    if (next) keep(next);
  });
  const key = (g: Grab) => (e: RKeyboardEvent<SVGElement>) => {
    const vert = e.key === "ArrowUp" || e.key === "ArrowDown";
    if (!vert && e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    // the roof and a step line go up and down, the sides go left and right
    if (vert !== (g.k === "roof" || g.k === "step")) return;
    e.preventDefault();
    nudge({ g, n: (e.key === "ArrowUp" || e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 5 : 1) });
  };
  const on = (g: Grab) => !!drag && drag.k === g.k && (!("i" in drag) || !("i" in g) || drag.i === g.i);

  // where the handles sit: each clear of the building beside it and of each other
  const sideY = Math.min(G - 22, (y(footTo) + G) / 2 - 8);
  const sideX = rightIn(sideY, sideY + 16) + 4;
  const tb = stepped && cur > 0 ? boxes[cur] : null;
  const tierY = tb ? Math.min((tb.y0 + tb.y1) / 2 - 8, sideY - 19) : 0;
  const tierShown = !!tb && tierY >= y(d.floors) + 2;
  const tierX = tb ? rightIn(tierY, tierY + 16) + 4 : 0;
  const tierLab = tb ? `Setback ${tb.t.insetFt} ft` : "";

  return (
    <div className="pf-studio">
      <div className="pf-room-left">
      <div className="pf-room-draw" onPointerEnter={() => setAtStep(true)} onPointerLeave={() => setAtStep(false)}>
      {prodSite ? (
        <SitePlan site={prodSite} lotSf={rec.lotArea} short={d.product!.short} color={CLASS_COLOR[d.product!.use]} viewBox={`${VX} 0 ${VW} ${H}`}
          caption={`${sf(rec.lotArea)} lot`} />
      ) : (
      <svg ref={svg} viewBox={`${left} 0 ${wide} ${H}`} preserveAspectRatio="xMidYMax meet" className={"pf-studio-svg" + (drag ? " dragging" : "")} role="group"
        aria-label={`Scheme: ${d.floors} floors on ${Math.round(cov * 100)}% of the lot${stepped ? `, in ${stack.length} tiers` : ""}`}
        onPointerMove={move} onPointerUp={up} onPointerCancel={() => { setDrag(null); st.tryOut(null); }}>
        {/* what stands either side of it, and the lot */}
        <Neighbours beside={beside} per={per} left={left} width={wide} />
        <rect x={CX - HALF} y={G} width={2 * HALF} height={10} className="pf-lot-dirt" />
        <line x1={left} x2={left + wide} y1={G} y2={G} className="pf-st-ground" />
        <text x={CX} y={G + 26} className="pf-st-cap" textAnchor="middle">{sf(rec.lotArea)} lot</text>
        {/* the outline: how tall the use could stand (in the legend under the drawing) */}
        {!prod && <path d={zone.d} className="pf-st-env" />}
        {/* the scheme, storey by storey, each as wide as the building is there */}
        {fl.map((u, i) => {
          const s = spans[i];
          return s && (
            <rect key={i} x={s[0]} y={y(i + 1)} width={Math.max(0.6, s[1] - s[0])} height={Math.max(0.6, per - (per > 5 ? 1 : 0))}
              fill={CLASS_COLOR[u as keyof typeof CLASS_COLOR] ?? "#999"} className="pf-st-floor" />
          );
        })}
        {/* the tiers: pick one, drag the line over it, drag its sides */}
        {stepped && boxes.map((b) => (
          <g key={b.i} className={"pf-st-tier" + (b.i === cur ? " on" : "")}>
            <rect x={b.x0} y={b.y0} width={Math.max(1, b.x1 - b.x0)} height={b.y1 - b.y0} className="pf-st-box" onPointerDown={() => setSel(b.i)} />
            {b.i > 0 && b.i !== cur && <>
              <rect x={b.x0 - 5} y={b.y0} width={10} height={b.y1 - b.y0} className="pf-st-grip v" onPointerDown={down({ k: "tier", i: b.i })} />
              <rect x={b.x1 - 5} y={b.y0} width={10} height={b.y1 - b.y0} className="pf-st-grip v" onPointerDown={down({ k: "tier", i: b.i })} />
            </>}
          </g>
        ))}
        {stepped && boxes.slice(0, -1).map((b) => {
          const a = boxes[b.i + 1], x0 = Math.min(b.x0, a.x0), x1 = Math.max(b.x1, a.x1);
          return (
            <g key={"s" + b.i} className={"pf-st-step" + (on({ k: "step", i: b.i }) ? " on" : "")} tabIndex={0} role="slider" aria-orientation="vertical"
              aria-label={`Step ${b.i + 1}: the floor it sits on`} aria-valuemin={b.from + 1} aria-valuemax={a.to - 1} aria-valuenow={b.to}
              onPointerDown={down({ k: "step", i: b.i })} onKeyDown={key({ k: "step", i: b.i })} onFocus={() => setSel(b.i + 1)}>
              <line x1={x0} x2={x1} y1={b.y0} y2={b.y0} />
              <rect x={x0} y={b.y0 - 4} width={Math.max(1, x1 - x0)} height={8} className="pf-st-grip h" />
            </g>
          );
        })}
        {/* height and size */}
        <text x={CX} y={y(d.floors) - 26} textAnchor="middle" className="pf-st-big">{d.floors} {d.floors === 1 ? "floor" : "floors"}{d.plan && <tspan className={d.waiting ? "pf-waits" : ""}>, {sf(d.plan.sf)}</tspan>}</text>
        {!prod && (
          <>
            <g className={"pf-st-h" + (on({ k: "roof" }) ? " on" : "")} tabIndex={0} role="slider" aria-orientation="vertical" aria-label="Height in floors"
              aria-valuemin={1} aria-valuemax={d.top} aria-valuenow={d.floors} onPointerDown={down({ k: "roof" })} onKeyDown={key({ k: "roof" })}>
              <rect x={CX - 34} y={y(d.floors) - 19} width={68} height={16} rx={8} />
              <text x={CX} y={y(d.floors) - 7.5} textAnchor="middle">Height</text>
              <rect x={roof[0]} y={y(d.floors) - 4} width={Math.max(1, roof[1] - roof[0])} height={8} className="pf-st-hit" />
            </g>
            <g className={"pf-st-h" + (on({ k: "side" }) ? " on" : "")} tabIndex={0} role="slider" aria-label="Footprint, percent of the lot"
              aria-valuemin={Math.round(MIN_COVERAGE * 100)} aria-valuemax={Math.round(cap * 100)} aria-valuenow={Math.round(cov * 100)} onPointerDown={down({ k: "side" })} onKeyDown={key({ k: "side" })}>
              <rect x={foot[1] - 4} y={y(footTo)} width={8} height={G - y(footTo)} className="pf-st-hit" />
              <rect x={sideX} y={sideY} width={84} height={16} rx={8} />
              <text x={sideX + 42} y={sideY + 11.5} textAnchor="middle">{Math.round(cov * 100)}% of lot</text>
            </g>
            {tb && (
              <g className={"pf-st-h pf-st-h-tier" + (on({ k: "tier", i: cur }) ? " on" : "")} tabIndex={0} role="slider" aria-label={`Tier ${cur + 1}: feet stepped back`}
                aria-valuemin={0} aria-valuenow={tb.t.insetFt} onPointerDown={down({ k: "tier", i: cur })} onKeyDown={key({ k: "tier", i: cur })}>
                <rect x={tb.x0 - 5} y={tb.y0} width={10} height={tb.y1 - tb.y0} className="pf-st-hit" />
                <rect x={tb.x1 - 5} y={tb.y0} width={10} height={tb.y1 - tb.y0} className="pf-st-hit" />
                {tierShown && <>
                  <rect x={tierX} y={tierY} width={tierLab.length * 6.2 + 12} height={16} rx={8} />
                  <text x={tierX + (tierLab.length * 6.2 + 12) / 2} y={tierY + 11.5} textAnchor="middle">{tierLab}</text>
                </>}
              </g>
            )}
          </>
        )}
        {/* under the size label, over the roof (a product has no roof handle) */}
        {prod && <text x={CX} y={y(d.floors) - 9} textAnchor="middle" className="pf-st-note">{d.product!.short}, single-story site plan</text>}
      </svg>
      )}
      <div className="pf-studio-foot">
        <div className="pf-studio-read">
          {prodSite ? <>Site plan. Layout is illustrative.</>
            : prod ? <>Standard site plan. Street buildings can be shaped.</>
            : <>Drag the roof{stepped ? ", side or step" : " or side"}, or use arrow keys.</>}
        </div>
        <div className="pf-legend">
          <UseKey mix={d.plan?.mix} drawn={fl} />
          {!prod && zone.top > 0 && <span><i className="pf-lg-env" />Zoning max {zone.top} floors</span>}
        </div>
      </div>
      </div>
      <DesignPanel st={st} bbl={bbl} month={month} onPart={(part, picked) => setLook({ part, title: picked })} shape={!prod && site && d.floors >= 2 ? (
        <Shape st={st} site={site} cityUp={cityUp} stack={stack} m={m} cur={cur} setSel={setSel} steps={steps} setSteps={setSteps}
          why={why} setWhy={setWhy} sfAt={boxes[cur]?.sf ?? 0} maxHere={stepped && cur > 0 ? maxAt(cur) : 0} />
      ) : null} />
      </div>
      {model && <div className="pf-studio-model">{model({ part: look.part, title: designName(design) ?? look.title })}</div>}
    </div>
  );
}

/**
 * The floor area a form keeps, as it is priced: never more than the block's (a
 * base that fills the lot past the footprint is not floor area the coverage
 * limit gives it; proforma.ts formKept).
 */
const areaOf = (retained: number) => { const cut = Math.round((1 - Math.min(1, retained)) * 100); return cut > 0 ? `−${cut}% area` : "same area"; };
/** One step to start from: the upper third of the building stepped back 10 ft. */
const oneStep = (floors: number): StackTier[] => { const up = Math.max(1, Math.round(floors / 3)); return [{ floors: floors - up, insetFt: 0 }, { floors: up, insetFt: 10 }]; };
const sfShort = (x: number) => x >= 10000 ? `${Math.round(x / 1000)}k sf` : `${(Math.round(x / 100) * 100).toLocaleString()} sf`;

function BayPlan({ ring }: { ring: number[][] }) {
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return <svg className="pf-shape-sil" aria-hidden viewBox={`${x-1} ${y-1} ${Math.max(...xs)-x+2} ${Math.max(...ys)-y+2}`}>
    <polygon fill="currentColor" points={ring.map(p => p.join(",")).join(" ")} />
  </svg>;
}

/** A building's outline from the city's floor-by-floor measure, fitted to a small box (the Shape row's pictures). */
function Silhouette({ m, floors }: { m: StackMeasure | null; floors: number }) {
  const w = 40, h = 40;
  const fs = m?.floors.length ? m.floors : Array.from({ length: Math.max(1, floors) }, () => ({ wFt: 1, lo: -0.5 }));
  const lo = Math.min(...fs.filter((q) => q.wFt > 0).map((q) => q.lo), 0), hi = Math.max(...fs.filter((q) => q.wFt > 0).map((q) => q.lo + q.wFt), 0);
  const sx = (w - 4) / Math.max(1e-6, hi - lo), per = (h - 2) / fs.length;
  // one rectangle a run of like storeys
  const runs: { x: number; wd: number; from: number; to: number }[] = [];
  fs.forEach((q, i) => {
    if (!(q.wFt > 0)) return;
    const x = 2 + (q.lo - lo) * sx, wd = q.wFt * sx, last = runs[runs.length - 1];
    if (last && last.to === i && Math.abs(last.x - x) < 0.3 && Math.abs(last.wd - wd) < 0.3) last.to = i + 1; else runs.push({ x, wd, from: i, to: i + 1 });
  });
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="pf-shape-sil" aria-hidden>
      {runs.map((r, i) => <rect key={i} x={r.x} y={h - r.to * per} width={Math.max(1, r.wd)} height={(r.to - r.from) * per + 0.3} />)}
    </svg>
  );
}

/** The forms by what they do (DESIGN_PANEL_PLAN D5): how the building steps as it rises, or its sculpture. Show the bays in plan so the recess is visible. */
type FormGroup = "setbacks" | "sculpted";
const SCULPTED_FORMS = new Set(["twinbays", "twist", "jenga"]);
const groupOf = (k: string): FormGroup => (SCULPTED_FORMS.has(k) ? "sculpted" : "setbacks");
const GROUPS: { key: FormGroup; name: string; blurb: string }[] = [
  { key: "setbacks", name: "Setbacks", blurb: "Upper floors step back." },
  { key: "sculpted", name: "Sculpted", blurb: "Bays, twists and offset floors." },
];
/** the group last looked at, so the Shape tab opens where the player left it */
let groupKept: FormGroup | null = null;

/**
 * THE SHAPE TAB, under the drawing (DESIGN_PANEL_PLAN D5). First the form,
 * in three groups (setbacks, sculpted, landmarks), each a small
 * picture of its own geometry with the floor area it keeps; point at one and
 * the drawing tries it on. Then the player's own steps, said to be theirs:
 * add a step, or start from even steps, terraces or a slim top, and set the
 * picked tier exactly. Forms, steps and steps on a landmark are priced: the
 * floor area they give up and the facade they add.
 */
function Shape({ st, site, cityUp, stack, m, cur, setSel, steps, setSteps, why, setWhy, sfAt, maxHere }: {
  st: Studio; site: StackSite; cityUp: boolean; stack: StackTier[]; m: StackMeasure | null; cur: number; setSel: (i: number) => void;
  steps: number; setSteps: (f: (n: number) => number) => void; why: string | null; setWhy: (s: string | null) => void; sfAt: number; maxHere: number;
}) {
  useNativeReads();
  const { design } = st.d;
  const stepped = stack.length > 1;
  const block = !design.form || design.form === CUSTOM_FORM;
  // the forms and their pictures stand at the last kept scheme while one is tried on
  const forms = useKept(() => {
    if (!cityUp) return [];
    const { stack: _s, signature: _g, ...bare } = design;
    const one = [{ floors: site.floors, insetFt: 0 }];
    return lotForms(site).map((f) => ({ f, m: measureStack(site, { ...bare, form: f.key }, one) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site, cityUp], st.trying);
  // (the one that is on is the kept one, not the one pointed at)
  const onKey = useKept(() => (block ? "" : design.form ?? ""), [design.form], st.trying);
  const counts: Record<FormGroup, number> = { setbacks: 0, sculpted: 0 };
  for (const { f } of forms) counts[groupOf(f.key)]++;
  const [want, setWant] = useState<FormGroup>(() => groupKept ?? (!block && design.form ? groupOf(design.form) : "setbacks"));
  const group = counts[want] ? want : GROUPS.find((g) => counts[g.key])?.key ?? "setbacks";
  const formed = (f: LotForm): BuildingDesign => ({ ...design, form: f.key, formRetained: f.retained, formSkin: f.skin });
  // (a whole design is drawn in the forms whose parts stand on one another; the others come with a plain wall)
  const whole = wholeOf(readWhole(design)?.key);
  const plainly = (f: LotForm) => !!whole && !drawsForm(whole.key, f.key);
  const noRoom = design.signature ? "No setbacks for this design on this lot." : "No room for setbacks.";
  const put = (nd: BuildingDesign | null) => { if (nd) { setWhy(null); st.set({ design: nd }); } else setWhy(noRoom); };
  const settle = (next: StackTier[] | null) => {
    if (!next) return;
    if (next.length < 2) { st.set({ design: withStack(design, next, null) }); return; }
    const r = settleStack(site, design, next);
    if (r && !sameStack(design.stack, r.stack)) st.set({ design: tidied(site, withStack(design, r.stack, r.m)) });
  };
  type Act = ["preset", "pyramid" | "cake" | "tower"] | ["straight"] | ["first"] | ["add"] | ["remove"] | ["floors", number] | ["inset", number] | ["form", LotForm | null];
  const act = useOnKept(st, (a: Act) => {
    const at = stack[cur];
    if (a[0] === "form") st.set({ design: a[1] ? formed(a[1]) : plainForm(design) });
    else if (a[0] === "preset") { put(presetOn(site, design, a[1], steps)); setSel(-1); }
    else if (a[0] === "straight") { setWhy(null); st.set({ design: withStack(design, [], null) }); }
    else if (a[0] === "first") {
      // one step to start from; a lot that brings it out to nothing has no room for one
      const r = settleStack(site, design, oneStep(site.floors));
      put(r && r.stack.length > 1 && r.stack[1].insetFt > 0 ? withStack(design, r.stack, r.m) : null);
      setSel(-1);
    }
    else if (a[0] === "add") { settle(stepAdded(stack, cur)); setSel(cur + 1); }
    else if (a[0] === "remove") { settle(stepRemoved(stack, cur)); setSel(Math.max(0, cur - 1)); }
    else if (a[0] === "floors") settle(stepMoved(stack, cur, a[1]));
    else if (at) settle(stack.map((q, j) => (j === cur ? { ...q, insetFt: clamp(q.insetFt + a[1], 0, maxHere) } : q)));
  });
  const t = stack[cur];
  const keptPct = stepped && m?.metrics ? Math.round(Math.min(1, m.metrics.retained) * 100) : null;
  const skinPct = stepped && m?.metrics ? Math.round((m.metrics.skin - 1) * 100) : null;
  const what = design.signature ? "the landmark without steps" : design.form && !block ? "the form without steps" : "the plain block";
  const inGroup = forms.filter(({ f }) => groupOf(f.key) === group);
  const card = (key: string, on: boolean, pic: ReactNode, name: string, sub: string, peek: BuildingDesign | null, pick: () => void, title?: string, walls?: boolean) => (
    <button key={key} type="button" role="radio" aria-checked={on} title={title}
      className={"pf-shape-form" + (on ? " on" : "")} onPointerEnter={() => st.peek(!on && peek ? { design: peek } : null)} onClick={pick}>
      {pic}<b>{name}</b><span>{sub}</span>{walls && <span>plain wall</span>}
    </button>
  );
  return (
    <div className="pf-shape">
      {!design.signature && <div className="pf-shape-sec">
        <div className="pf-shape-head">
          <span className="pf-shape-k">Form</span>
          <div className="pf-shape-groups" role="tablist" aria-label="Kind of form">
            {GROUPS.map((g) => (
              <button key={g.key} type="button" role="tab" aria-selected={group === g.key} disabled={!counts[g.key]}
                title={counts[g.key] ? g.blurb : "None fit this lot and height"}
                className={"pf-shape-group" + (group === g.key ? " on" : "")} onClick={() => { groupKept = g.key; setWant(g.key); }}>
                {g.name}<span>{counts[g.key]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="pf-shape-blurb">{GROUPS.find((g) => g.key === group)!.blurb}</div>
        <div className="pf-shape-forms" role="radiogroup" aria-label="Form" onPointerLeave={() => st.peek(null)}>
          {card("plain", !onKey && !stepped, <Silhouette m={null} floors={site.floors} />, "Plain block", "full floors", onKey ? plainForm(design) : null, () => act(["form", null]))}
          {inGroup.map(({ f, m: fm }) => card(f.key, onKey === f.key,
            f.key === "twinbays" && f.plan?.[0] ? <BayPlan ring={f.plan[0]} /> : <Silhouette m={fm} floors={site.floors} />,
            f.name, areaOf(f.retained), formed(f), () => act(["form", f]), plainly(f) ? `${f.blurb}. ${whole!.name} uses a plain wall on this form` : f.blurb, plainly(f)))}
        </div>
      </div>}
      <div className="pf-shape-sec">
        <div className="pf-shape-head">
          <span className="pf-shape-k">Custom setbacks</span>
          <span className="pf-shape-blurb">{stepped ? "Drag on the drawing, or edit the selected tier." : ""}</span>
        </div>
        <div className="pf-shape-steps">
          {stepped
            ? <button type="button" className="pf-shape-chip" disabled={t.floors < 2} onClick={() => act(["add"])}>Add setback</button>
            : <button type="button" className="pf-shape-chip" onClick={() => act(["first"])}>Add setback</button>}
          {stepped && <button type="button" className="pf-shape-chip" onClick={() => act(["straight"])}>Clear setbacks</button>}
          <span className="pf-shape-or">Presets</span>
          <span className="pf-shape-combo">
            <button type="button" className="pf-shape-chip" onClick={() => act(["preset", "pyramid"])}>{steps} even steps</button>
            <span className="pf-shape-n">
              <button type="button" onClick={() => setSteps((n) => Math.max(2, n - 1))} aria-label="Fewer even steps">−</button>
              <button type="button" onClick={() => setSteps((n) => Math.min(Math.max(2, site.floors), n + 1))} aria-label="More even steps">+</button>
            </span>
          </span>
          <button type="button" className="pf-shape-chip" onClick={() => act(["preset", "cake"])}>Terraced</button>
          <button type="button" className="pf-shape-chip" onClick={() => act(["preset", "tower"])}>Podium and tower</button>
          {why && <span className="pf-shape-why">{why}</span>}
        </div>
        {stepped && t && (
          <div className="pf-shape-steps pf-shape-tier">
            <span className="pf-shape-k2">{cur === 0 ? "Base" : cur === stack.length - 1 ? "Top tier" : `Tier ${cur + 1}`}</span>
            <span className="pf-shape-n">
              <button type="button" disabled={cur + 1 >= stack.length || t.floors <= 1} onClick={() => act(["floors", -1])} aria-label="Step one floor lower">−</button>
              {t.floors} {t.floors === 1 ? "floor" : "floors"}
              <button type="button" disabled={cur + 1 >= stack.length || stack[cur + 1].floors <= 1} onClick={() => act(["floors", 1])} aria-label="Step one floor higher">+</button>
            </span>
            {cur > 0 && <span className="pf-shape-n">
              <button type="button" disabled={t.insetFt <= 0} onClick={() => act(["inset", -5])} aria-label="Bring it out 5 ft">−</button>
              set back {t.insetFt} ft
              <button type="button" disabled={t.insetFt >= maxHere} onClick={() => act(["inset", 5])} aria-label="Step back 5 ft">+</button>
            </span>}
            {sfAt > 0 && <span className="pf-shape-fact">{sfShort(sfAt)}/floor</span>}
            <button type="button" className="pf-shape-chip" onClick={() => act(["remove"])}>Remove setback</button>
          </div>
        )}
        {stepped && (
          <div className="pf-shape-fact">
            {keptPct !== null && <>Keeps {keptPct}% of {what}'s floor area, {Math.abs(skinPct!)}% {skinPct! >= 0 ? "more" : "less"} facade per sf. </>}
            every floor needs at least {STACK_MIN_SF.toLocaleString()} sf
          </div>
        )}
      </div>
    </div>
  );
}

/** Shops or not at street level: priced (the ground floor's area is let as shops or to the main use). */
function GroundShops({ st }: { st: Studio }) {
  const { d } = st;
  const pick = useOnKept(st, (k: "auto" | "on" | "off") => st.set({ groundRetail: k, design: withShops(st.d.design, k) }));
  return (
    <div className="pf-choices pf-three">
      {(["auto", "on", "off"] as const).map((k) => (
        <Choice key={k} on={d.groundRetail === k} now={false} label={k === "auto" ? STREETS : k === "on" ? "Retail" : "No retail"}
          blurb={k === "auto" ? "Retail where foot traffic supports it" : k === "on" ? "Always" : "Lobby only"}
          onPick={() => pick(k)} />
      ))}
    </div>
  );
}

/**
 * THE DESIGN PANEL, under the drawing: what the building is, in five choices of pictures (kit/DesignPicker.tsx). The
 * priced parts, the forms and steps and the shops at street level, are the studio's own.
 */
function DesignPanel({ st, bbl, month, shape, onPart }: { st: Studio; bbl: string; month: number; shape: ReactNode | null; onPart?: (p: Look["part"], picked?: string) => void }) {
  const { d } = st;
  // the cards stand at the kept scheme while another is dragged or pointed at
  const kept = useKept(() => ({ pv: previewOf(d, bbl, month), design: d.design }), [d, bbl, month], st.trying);
  const pick = useOnKept(st, (design: BuildingDesign) => st.set({ design }));
  if (!kept.pv) return null;
  const forms = shape ?? (d.product ? null : <div className="pf-shape-blurb">{d.floors < 2 ? "Setbacks need 2 or more floors." : "Loading"}</div>);
  return (
    <div className="pf-design">
      <DesignPicker scheme={kept.pv} design={kept.design} projectUse={d.use} onDesign={pick} onPeek={(design) => st.peek(design && { design })}
        hold={st.trying && !st.peeking} shapeOf={forms} onPart={onPart}
        streetTop={!d.product && (d.use === "office" || d.use === "multifamily") ? <GroundShops st={st} /> : undefined} />
    </div>
  );
}

const compact = (v: number) => v >= 1e6 ? `$${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : `$${Math.round(v / 1000)}K`;

// ---------------------------------------------------------------- the card: your market study and the levers

/**
 * YOUR PRO FORMA, THE FORM. The game writes in what it knows — the builder's
 * price, the operating budget, the tax, the bank's terms and your cheque —
 * and you write in the market: rent and the share leased for each use (95% to start), the months to
 * let it and the cap it sells at. The returns are worked out on your figures
 * (engine/yourStudy.ts) and on nothing else; the studio passes no judgement.
 * The loan is the bank's own reading and does not move with yours.
 */
function YourStudy({ d, st, game, parcels, bbl }: { d: DeskScheme; st: Studio; game: GameState; parcels: ParcelTable; bbl: string }) {
  const p = d.plan;
  if (!p) return <div className="pf-fx-note">{d.none}</div>;
  const g: YourStudy = d.draft.study ?? {};
  return <div className="pf-yours"><StudyForm p={p} g={g} put={(patch) => st.set({ study: { ...g, ...patch } })} game={game} parcels={parcels} bbl={bbl} strip opening={d.opening} /></div>;
}

/** The uses a scheme lets space in, off the plan on screen (no wait for the engine, which reads them the same way). */
const letsTo = (p: DevPlan): BuiltClass[] => BUILT_CLASSES.filter((u) => (p.useLines?.[u]?.sf ?? 0) > 0);
/** The boxes of the study still empty, off the form itself: what the engine needs before it gives the returns. */
function stillToFill(p: DevPlan, g: YourStudy | undefined): string[] {
  const uses = letsTo(p);
  return [...uses.filter((u) => !((g?.rent?.[u] ?? 0) > 0)).map((u) => (uses.length > 1 ? `${devUseLabel(u).toLowerCase()} rent` : "rent")),
    ...(g?.leaseUpM !== undefined && g.leaseUpM >= 0 ? [] : ["lease-up time"]), ...((g?.cap ?? 0) > 0 ? [] : ["exit cap rate"])];
}

/**
 * YOUR MARKET STUDY, THE FORM: rent and the share leased for each use (95% to start) (with the leases
 * signed nearby), the months to let and the exit cap; and, once every figure
 * is in, the returns on them. Shared by a new building and a conversion.
 */
function StudyForm({ p, g, put, game, parcels, bbl, strip, opening }: { p: DevPlan; g: YourStudy; put: (patch: YourStudy) => void; game: GameState; parcels: ParcelTable; bbl: string;
  /** the yield and the profit stand on the studio's pinned strip: the form shows the two figures the strip does not */
  strip?: boolean; opening: Opening }) {
  useNativeReads();
  const uses = letsTo(p);
  // the use with the most floor area: its leases are the sheet that opens with the form
  const main = uses.reduce<BuiltClass | undefined>((a, u) => (a === undefined || (p.useLines?.[u]?.sf ?? 0) > (p.useLines?.[a]?.sf ?? 0) ? u : a), undefined);
  const y = yourProForma(p, g), net = afterTax(p, y);
  const missing = stillToFill(p, g);
  // THE STREET'S WAIT AND CAP (playtest I3): three of the lease-up clock's
  // e-folding months is about 95% let, the form's own reading of "months to let"
  const street = {
    leaseUpM: marketLeaseUp(p),
    cap: p.marketCap > 0 ? Math.round(p.marketCap * 100) / 100 : undefined,
  };
  const leased = (u: BuiltClass) => { const r = withReadStatus(() => vacOf(g, u)); return r.placeholder ? undefined : 100 - r.value; };
  const rentOf = (u: BuiltClass) => Math.round((p.useLines?.[u]?.street ?? 0) * 100) / 100;
  return (
    <>
      <div className={"pf-yours-h" + (strip ? " pf-yours-h-lever" : "")}>{strip ? "Costs are quoted. Enter your market assumptions." : "Market study"}
        <button type="button" className={"btn btn-sm pf-yours-street" + (missing.length ? " btn-buy" : "")}
          onClick={() => put({
            rent: { ...(g.rent ?? {}), ...Object.fromEntries(uses.map((u) => [u, rentOf(u)]).filter(([, v]) => (v as number) > 0)) },
            ...(street.leaseUpM !== undefined ? { leaseUpM: street.leaseUpM } : {}),
            ...(street.cap !== undefined ? { cap: street.cap } : {}),
          })}>
          Use market figures</button>
      </div>
      {uses.map((u) => (
        <div key={u} className="pf-yours-use">
          <Asked name={uses.length > 1 ? `${devUseLabel(u)} rent` : "Rent"}
            today={rentOf(u) > 0 ? `$${rentOf(u).toFixed(2)}` : undefined} onToday={() => put({ rent: { ...(g.rent ?? {}), [u]: rentOf(u) } })}>
            <NumIn label={`Rent, ${devUseLabel(u)}`} unit="$/sf/yr" ok={(x) => x > 0} v={g.rent?.[u]} onSet={(v) => put({ rent: { ...(g.rent ?? {}), [u]: v } })} />
          </Asked>
          <Asked name={uses.length > 1 ? `${devUseLabel(u)} leased` : "Leased"}>
            <NumIn label={`Leased, ${devUseLabel(u)}`} unit="% of space" ok={(x) => x <= 100} v={leased(u)} onSet={(v) => put({ vac: { ...(g.vac ?? {}), [u]: v === undefined ? undefined : 100 - v } })} />
          </Asked>
          <Comps game={game} parcels={parcels} bbl={bbl} use={u} start={u === main && window.innerHeight >= 1200} />
        </div>
      ))}
      <div className="pf-yours-use">
        <Asked name="Lease-up" title="Months from opening to 95% leased"
          today={street.leaseUpM !== undefined ? String(street.leaseUpM) : undefined} onToday={() => put({ leaseUpM: street.leaseUpM })}>
          <NumIn label="Lease-up months" unit={g.leaseUpM !== undefined && g.leaseUpM >= 24 ? `mo (${Math.round(g.leaseUpM / 12)} yr)` : "months"} v={g.leaseUpM} onSet={(v) => put({ leaseUpM: v })} />
        </Asked>
        {leaseUpRange(p) && <div className="pf-fx-note">Half of buildings with {p.letBy!.spaces === 1 ? "one space" : `about ${p.letBy!.spaces} spaces`} take {leaseUpRange(p)} mo.</div>}
        <Opened game={game} parcels={parcels} bbl={bbl} uses={uses} />
      </div>
      <div className="pf-yours-use">
        <Asked name="Exit cap rate"
          today={street.cap !== undefined ? `${street.cap.toFixed(2)}%` : undefined} onToday={() => put({ cap: street.cap })}>
          <NumIn label="Exit cap" unit="%" ok={(x) => x > 0 && x < 100} v={g.cap} onSet={(v) => put({ cap: v })} />
        </Asked>
        <Sold game={game} parcels={parcels} bbl={bbl} uses={uses} />
      </div>
      {y ? (
        <div className="pf-yours-out">
          <div><span>NOI</span><b>{usd(net!.noi)}</b></div>
          {!strip && <div><span><Gloss term="yield on cost">Yield on cost</Gloss></span><b>{pct2(net!.yoc)}</b></div>}
          {strip && y.forgone >= 500 && <div><span title="Counted as a cost">Lease-up rent loss</span><b>{usd(y.forgone)}</b></div>}
          <div><span>Stabilized value</span><b>{usd(y.value)}</b></div>
          {opening && <div><span title="Sold the day it opens, appraised at today's market">Value, {openedAs(opening)}</span><b>{usd(opening.value)}</b></div>}
        </div>
      ) : null}
      <BankView p={p} />
      {missing.length > 0 && <div className="pf-fx-note">Enter {missing.length > 3 ? "the market study" : missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}` : missing[0]} for returns.</div>}
    </>
  );
}

/** One question of the study: its box, and what the market says today, which a press writes in. */
function Asked({ name, title, today, onToday, children }: { name: string; title?: string; today?: string; onToday?: () => void; children: ReactNode }) {
  return (
    <div className="pf-asked">
      <span title={title}>{name}</span>
      {children}
      {today !== undefined && <button type="button" className="pf-asked-today" onClick={onToday}>Market {today}</button>}
    </div>
  );
}

/** A figure you type: kept as you type, taken when you leave the box or press Enter. */
function NumIn({ label, unit, v, onSet, ok }: { label: string; unit: string; v: number | undefined; onSet: (v: number | undefined) => void; ok?: (x: number) => boolean }) {
  const [txt, setTxt] = useState(v === undefined ? "" : String(v));
  useEffect(() => { setTxt(v === undefined ? "" : String(v)); }, [v]);
  const take = () => {
    const x = txt.trim() === "" ? undefined : Number(txt.replace(/[$,%\s]/g, ""));
    if (x === undefined || (Number.isFinite(x) && x >= 0 && (!ok || ok(x)))) { if (x !== v) onSet(x); } else setTxt(v === undefined ? "" : String(v));
  };
  return (
    <label className="pf-num">
      <input type="text" inputMode="decimal" aria-label={label} value={txt} placeholder=""
        onChange={(e) => setTxt(e.target.value)} onBlur={take} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      <em>{unit}</em>
    </label>
  );
}

/** A sheet of evidence under a box of the study: closed until asked for, and read from the game only once open. */
function Fold({ title, start = false, children }: { title: string; start?: boolean; children: () => ReactNode }) {
  const [open, setOpen] = useState(start);
  return (
    <div className="pf-comps">
      <button type="button" className="pf-comps-t" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "−" : "+"} {title}</button>
      {open && children()}
    </div>
  );
}
const away = (km: number) => (km < 0.3 ? `${Math.round(km * 3280.84)} ft` : `${(km * 0.621371).toFixed(1)} mi`);
const usesWord = (uses: BuiltClass[]) => uses.map((u) => devUseLabel(u).toLowerCase()).join(" or ");

/** While a sheet is being read: never "none", which would be an answer. */
const LOOKING = <div className="pf-fx-note">Loading</div>;
const leaseWord = (u: BuiltClass) => (u === "multifamily" ? "Apartment" : devUseLabel(u));

/** Leases signed nearby: the broker's comp sheet, raw (comps.ts). Open for the first use where the screen has the height for it, so the four boxes stay together on a small one. */
function Comps({ game, parcels, bbl, use, start }: { game: GameState; parcels: ParcelTable; bbl: string; use: BuiltClass; start?: boolean }) {
  useNativeReads();
  return <Fold title={`${leaseWord(use)} lease comps`} start={start}>{() => <LeaseRows game={game} parcels={parcels} bbl={bbl} use={use} />}</Fold>;
}
function LeaseRows({ game, parcels, bbl, use }: { game: GameState; parcels: ParcelTable; bbl: string; use: BuiltClass }) {
  useNativeReads();
  const { value: rows, placeholder } = useMemo(() => withReadStatus(() => leaseComps(game, parcels, bbl, use)), [nativeReadsVersion(), game.month, bbl, use]); // eslint-disable-line react-hooks/exhaustive-deps
  if (rows.length === 0 && placeholder) return LOOKING;
  if (rows.length === 0) return <div className="pf-fx-note">No {leaseWord(use).toLowerCase()} lease comps in 2 yr.</div>;
  return (
    <div className="pf-comps-wrap"><table className="pf-comps-tab"><thead><tr><th>Building</th><th>Rent</th><th>RSF</th><th>Signed</th><th>Quality</th><th>Demand</th></tr></thead>
      <tbody>{rows.map((c, i) => (
        <tr key={c.bbl + c.signedM + i}>
          <td title={c.address}>{c.address}<em>{away(c.km)} away</em></td>
          <td className="mono">${c.rentPsf.toFixed(2)}{c.freeM > 0 ? <em>+{c.freeM} mo free</em> : null}</td>
          <td className="mono">{Math.round(c.sf).toLocaleString("en-US")}</td>
          <td>{monthLabel(c.signedM)}</td>
          <td>{c.grade}, {c.quality}</td>
          <td className="mono">{c.demand}</td>
        </tr>
      ))}</tbody></table>
      <div className="pf-fx-note">Subject demand {Math.round(parcels[bbl]?.demandScore ?? 0)}/100</div></div>
  );
}

/**
 * NEW BUILDINGS NEARBY, under the months to let (plan row 3.2): each building
 * of the scheme's uses that opened in the last five years, the month it
 * opened and how much of it is let today (comps.ts newBuildings). The
 * lease-ups that happened, not a forecast of this one.
 */
function Opened({ game, parcels, bbl, uses }: { game: GameState; parcels: ParcelTable; bbl: string; uses: BuiltClass[] }) {
  return <Fold title="New deliveries nearby">{() => <OpenedRows game={game} parcels={parcels} bbl={bbl} uses={uses} />}</Fold>;
}
function OpenedRows({ game, parcels, bbl, uses }: { game: GameState; parcels: ParcelTable; bbl: string; uses: BuiltClass[] }) {
  useNativeReads();
  const { value: rows, placeholder } = useMemo(() => withReadStatus(() => newBuildings(game, parcels, bbl, uses)), [nativeReadsVersion(), game.month, bbl, uses.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  if (rows.length === 0 && placeholder) return LOOKING;
  if (rows.length === 0) return <div className="pf-fx-note">No {usesWord(uses)} deliveries in 5 yr.</div>;
  return (
    <div className="pf-comps-wrap"><table className="pf-comps-tab pf-opened-tab"><thead><tr><th>Building</th><th>RSF</th><th>Opened</th><th>Open for</th><th>Leased</th></tr></thead>
      <tbody>{rows.map((c) => (
        <tr key={c.bbl}>
          <td title={c.address}>{c.address}<em>{uses.length > 1 ? `${devUseLabel(c.use)}, ` : ""}{away(c.km)} away</em></td>
          <td className="mono">{Math.round(c.sf).toLocaleString("en-US")}</td>
          <td>{monthLabel(c.openedM)}</td>
          <td className="mono">{game.month - c.openedM} mo</td>
          <td className="mono">{Math.round(c.let * 100)}%</td>
        </tr>
      ))}</tbody></table></div>
  );
}

/**
 * BUILDINGS SOLD NEARBY, under the exit cap (plan row 3.1): the deeds on the
 * city's comps sheet for the scheme's uses, with the price a foot and the cap
 * the buyer went in at (comps.ts saleComps).
 */
function Sold({ game, parcels, bbl, uses }: { game: GameState; parcels: ParcelTable; bbl: string; uses: BuiltClass[] }) {
  return <Fold title="Sale comps">{() => <SoldRows game={game} parcels={parcels} bbl={bbl} uses={uses} />}</Fold>;
}
function SoldRows({ game, parcels, bbl, uses }: { game: GameState; parcels: ParcelTable; bbl: string; uses: BuiltClass[] }) {
  useNativeReads();
  const { value: rows, placeholder } = useMemo(() => withReadStatus(() => saleComps(game, parcels, bbl, uses)), [nativeReadsVersion(), game.month, game.comps?.length, bbl, uses.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  if (rows.length === 0 && placeholder) return LOOKING;
  if (rows.length === 0) return <div className="pf-fx-note">No recent {usesWord(uses)} sales.</div>;
  return (
    <div className="pf-comps-wrap"><table className="pf-comps-tab pf-sold-tab"><thead><tr><th>Building</th><th title="Year 1 NOI after property tax / price">Cap rate</th><th>Price</th><th>$/sf</th><th>Sold</th></tr></thead>
      <tbody>{rows.map((c) => (
        <tr key={c.bbl}>
          <td title={c.address}>{c.address}<em>{uses.length > 1 ? `${devUseLabel(c.use)}, ` : ""}{away(c.km)} away</em></td>
          <td className="mono">{c.capRate > 0 ? `${c.capRate.toFixed(2)}%` : "none"}{c.capRate > 0 ? null : <em>negative NOI</em>}</td>
          <td className="mono">{compact(c.price)}</td>
          <td className="mono">${Math.round(c.psf)}</td>
          <td>{monthLabel(c.soldM)}{c.forced ? <em>forced sale</em> : c.offMarket ? <em>private sale</em> : null}</td>
        </tr>
      ))}</tbody></table></div>
  );
}

/**
 * THE BANK'S OWN VIEW, beside yours (plan row 3.3). The construction desk
 * sizes its loan on its own reading whatever the study says, and when that
 * reading is what held the loan down the plan carries it (proforma.ts
 * ltcSizedBy): its appraisal of the finished building at today's rents, or
 * the share it expects let when the construction loan must be taken out.
 * Stated as the bank's, with no comment on yours.
 */
function BankView({ p }: { p: DevPlan }) {
  const z = p.ltcSizedBy;
  if (!z || !(p.ltcMax > 0)) return null;
  if (z.test === "value") return <div className="pf-yours-bank"><span>Lender's as-stabilized appraisal</span><b>{usd(z.value)}</b><em>Loan is sized on this, not your study.</em></div>;
  if (z.test === "takeout") return <div className="pf-yours-bank"><span>Lender underwriting, {z.afterM} mo after opening</span><b>{Math.round(z.letShare * 100)}% leased</b><em>Loan sized to {z.dscr}x DSCR.</em></div>;
  return null;
}

/** Dollars a foot, as a pro forma writes them: whole dollars from $100, cents below. */
function perFoot(v: number, feet: number): string {
  const x = Math.abs(v) / feet;
  return `$${x >= 100 ? Math.round(x).toLocaleString("en-US") : x.toFixed(2)}`;
}

/**
 * THE PRO FORMA, LINE BY LINE: the costs as quoted (the builder's budget, the
 * bank's reserves and fee, the land) and the income on your figures, each
 * line also a foot (owner, 2026-12-11): the costs on the building's gross
 * feet, as a builder quotes them; the income on the rentable feet a tenant
 * pays on (each use's own, where the scheme mixes them); the value and the
 * profit on the gross feet.
 */
function YourProFormaTable({ d, game }: { d: DeskScheme; game: GameState }) {
  useNativeReads();
  const p = d.plan!;
  const y = yourProForma(p, d.draft.study), net = afterTax(p, y, d.hedge);
  // the worth over the income is your cap, plus the repairs a cheaper build needs sooner (or a better one later)
  const cap = d.draft.study?.cap ?? 0, paid = y && net && y.value > 0 ? (net.noi / y.value) * 100 : cap;
  const gross = p.sf;
  const rentable = (y ? y.lines.reduce((t, l) => t + l.sf, 0) : 0) || p.rentable;
  const row = (k: string, v: number | null, o: { sub?: string; neg?: boolean; total?: boolean; per?: number } = {}) => (
    <tr className={o.total ? "pf-total" : undefined}><td>{k}{o.sub && <span className="pf-sub"> {o.sub}</span>}</td>
      <td className="mono">{v === null ? "" : o.neg ? `(${usd(Math.abs(v))})` : usd(v)}</td>
      <td className="mono pf-psf">{v === null || !(o.per && o.per > 0) ? "" : o.neg ? `(${perFoot(v, o.per)})` : perFoot(v, o.per)}</td></tr>
  );
  const head = (per: string) => <tr className="pf-colh"><td /><td>Total</td><td>{per}</td></tr>;
  const debt = p.commitment > 0 ? p.commitment * p.ratePct / 100 : 0;
  const G = { per: gross }, R = { per: rentable };
  // the two ways out, side by side: sold the day it opens, and sold once it is leased on your study
  const o = atOpening(p, d.opening, d.hedge), full = p.basisTotal + d.hedge;
  const out = (k: string, a: ReactNode, b: ReactNode, x: { sub?: string; total?: boolean; bad?: [boolean, boolean] } = {}) => (
    <tr className={x.total ? "pf-total" : undefined}><td>{k}{x.sub && <span className="pf-sub"> {x.sub}</span>}</td>
      <td className={"mono" + (x.bad?.[0] ? " pf-bad" : "")}>{a}</td><td className={"mono" + (x.bad?.[1] ? " pf-bad" : "")}>{b}</td></tr>
  );
  const paren = (v: number) => `(${usd(Math.abs(v))})`, plus = (v: number) => (v < 0 ? paren(v) : usd(v)), pct1 = (v: number) => `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(0)}%`;
  const spent = full + (y?.forgone ?? 0), sellAt = d.opening ? d.opening.sellPct / 100 : 0;
  return (
    <div className="bd-proforma">
      <StageTable p={p} hedge={d.hedge} leaseUpM={d.draft.study?.leaseUpM} from={game.month} waitM={d.waitM} />
      <div className="pf-head">Costs, <span className="pf-sub">{sf(Math.round(gross))} gross</span></div>
      <table className="pf-table"><tbody>
        {head("$/sf")}
        {row("Construction", p.hardCost, { ...G, ...(p.bid ? { sub: `${p.bid.name} bid` } : {}) })}
        {row("Soft costs", p.softCost, G)}
        {p.demo > 0 && row("Demolition", p.demo, G)}
        {row("Contingency", p.contingency, G)}
        {row("Lease-up reserve", p.leaseUp, G)}
        {tenantCost(p) > 500 && row("TI, LC, free rent", tenantCost(p), G)}
        {row("Interest reserve", p.interestReserve, { ...G, sub: p.commitment > 0 ? `${usd(p.commitment)} at ${pct2(p.ratePct)}` : "no loan" })}
        {p.pointsCost > 0 && row("Lender's fee", p.pointsCost, G)}
        {d.hedge > 0 && row(d.takeout === "fixed" ? "Rate lock" : "Rate cap", d.hedge, { ...G, sub: "paid today" })}
        {row("Land", p.landBasis + p.landCarry, { ...G, sub: "incl. carry" })}
        {row("Total cost", p.basisTotal + d.hedge, { ...G, total: true })}
      </tbody></table>
      <div className="pf-head">Income, your study, <span className="pf-sub">{sf(Math.round(rentable))} rentable</span></div>
      <table className="pf-table"><tbody>
        {head("$/sf")}
        {y ? y.lines.map((l) => (
          <Fragment key={l.use}>
            {y.lines.length > 1 && <tr><td colSpan={3} className="pf-sub">{devUseLabel(l.use)}, {sf(Math.round(l.sf))} rentable</td></tr>}
            {row("Potential rent", l.gpr, { per: l.sf })}
            {row("Less vacancy", l.vacancy, { neg: true, per: l.sf, sub: l.gpr > 0 ? `${(100 - (l.vacancy / l.gpr) * 100).toFixed(1).replace(/\.0$/, "")}% leased` : undefined })}
            {l.recovered > 0 && row("Recoveries", l.recovered, { per: l.sf })}
            {row("OpEx", l.opex, { neg: true, per: l.sf })}
            {row("Management", l.mgmt, { neg: true, per: l.sf, sub: "4% of EGI" })}
          </Fragment>
        )) : <tr><td colSpan={3} className="pf-sub">{stillToFill(p, d.draft.study).length ? "Enter the market study for income." : "Pricing"}</td></tr>}
        {y && y.contractNoi > 0 && row("Signed lease", y.contractNoi, { ...R })}
        {y && net && (p.taxLoadPct > 0
          ? row("Property tax", net.tax, { ...R, neg: true, sub: p.taxAbate && p.taxAbate.pct > 0 ? `${Math.round(p.taxAbate.pct * 100)}% abatement, ${p.taxAbate.years} yr` : undefined })
          : row("Property tax", null, { sub: "paid by tenants" }))}
        {row("NOI", net ? net.noi : null, { ...R, total: true, neg: !!net && net.noi < 0 })}
        {row("Loan interest", debt, { ...R, neg: true, sub: p.commitment > 0 ? "IO" : "no loan" })}
        {row("Cash flow", net ? net.noi - debt : null, { ...R, total: true, neg: !!net && net.noi < debt })}
      </tbody></table>
      <div className="pf-head">Returns, <span className="pf-sub">{sf(Math.round(gross))} gross</span></div>
      <table className="pf-table pf-returns pf-ways"><tbody>
        <tr className="pf-colh"><td /><td>Sold {o ? openedAs(o) : "empty"}, at opening</td><td>Sold leased</td></tr>
        {out("Value", o ? usd(o.value) : "", y ? usd(y.value) : "", { sub: y ? `appraised, or at your ${pct2(cap)} cap rate${Math.abs(paid - cap) >= 0.005 ? ` (${pct2(paid)} after repairs at this quality)` : ""}` : "appraised" })}
        {out("Value per gross sf", o ? perFoot(o.value, gross) : "", y ? perFoot(y.value, gross) : "")}
        {out("Total cost", paren(full), y ? paren(full) : "")}
        {p.leaseUp >= 500 && out("Lease-up reserve not spent", o ? usd(p.leaseUp) : "", "")}
        {out("Lease-up rent loss", "", y ? paren(y.forgone) : "", { sub: "beyond the reserve" })}
        {out("Profit", o ? plus(o.profit) : "", net ? plus(net.profit) : "", { total: true, bad: [(o?.profit ?? 0) < 0, (net?.profit ?? 0) < 0] })}
        {out("Profit on cost", o ? pct1(o.onCost) : "", net && spent > 0 ? pct1((net.profit / spent) * 100) : "")}
        {out("Selling costs", o ? paren(o.sell) : "", y && sellAt > 0 ? paren(y.value * sellAt) : "", { sub: "not in profit" })}
        <tr><td><Gloss term="yield on cost">Yield on cost</Gloss><span className="pf-sub"> incl. lease-up loss</span></td><td /><td className="mono">{net ? pct2(net.yoc) : ""}</td></tr>
      </tbody></table>
    </div>
  );
}

/**
 * THE COSTS AND THE INCOME IN THE ROOM THE LEVERS LEAVE: the pro forma's own lines, short, beside each other, and what the
 * building comes to in feet. It stands wherever it fits whole (file.css .pf-sheet), and moves as the building is drawn. The
 * line under each figure is its share: of the total cost, or of the rent at full occupancy.
 */
function MoneySheet({ d, onStudy, onAll }: { d: DeskScheme; onStudy?: () => void; onAll: () => void }) {
  useNativeReads();
  const p = d.plan!;
  const y = yourProForma(p, d.draft.study), net = afterTax(p, y, d.hedge);
  const cost = p.basisTotal + d.hedge, land = p.landBasis + p.landCarry, cash = cost - p.commitment - land;
  const rentable = (y ? y.lines.reduce((t, l) => t + l.sf, 0) : 0) || p.rentable;
  const line = (k: string, v: number, of: number, per: number, o: { less?: boolean; total?: boolean } = {}) => (
    <div key={k} className={"pf-sheet-r" + (o.total ? " total" : "") + (o.less ? " less" : "") + (o.total && v < 0 ? " neg" : "")}>
      <span>{k}</span><b>{o.less || v < 0 ? `(${usd(Math.abs(v))})` : usd(v)}</b><em>{per > 0 ? perFoot(v, per) : ""}</em>
      {!o.total && of > 0 && <i style={{ width: `${Math.max(0, Math.min(100, (Math.abs(v) / of) * 100)).toFixed(1)}%` }} />}
    </div>
  );
  const fact = (k: string, v: string) => <div key={k} className={"pf-sheet-r" + (v ? "" : " blank")}><span>{k}</span><b>{v}</b></div>;
  const head = (k: string, per?: string) => <div className="pf-sheet-h"><span>{k}</span>{per && <em>{per}</em>}</div>;
  const area = (v: number, to = 10) => sf(Math.round(v / to) * to);
  const tenant = tenantCost(p);
  const costs = [
    line("Construction", p.hardCost, cost, p.sf),
    line("Soft costs", p.softCost, cost, p.sf),
    p.demo > 0 && line("Demolition", p.demo, cost, p.sf),
    line("Contingency", p.contingency, cost, p.sf),
    line("Lease-up reserve", p.leaseUp, cost, p.sf),
    tenant > 500 && line("TI, LC, free rent", tenant, cost, p.sf),
    p.interestReserve > 0 && line("Interest reserve", p.interestReserve, cost, p.sf),
    p.pointsCost > 0 && line("Lender's fee", p.pointsCost, cost, p.sf),
    d.hedge > 0 && line(d.takeout === "fixed" ? "Rate lock" : "Rate cap", d.hedge, cost, p.sf),
    line(p.landCarry > 500 ? "Land, incl. carry" : "Land", land, cost, p.sf),
    line("Total cost", cost, 0, p.sf, { total: true }),
  ].filter(Boolean);
  // (what is kept back comes on top of the cost, and so does a land loan paid off at the start: with them it is the strip's "Equity")
  const repaid = d.need.whole > 0 ? d.need.whole - d.need.margin - cash : 0;
  const pays = [
    p.commitment > 0 && line("Loan", p.commitment, cost, 0),
    line("Equity", cash, cost, 0),
    line("Land", land, cost, 0),
    d.need.margin > 0 && fact("Overrun reserve", `+ ${usd(d.need.margin)}`),
    repaid > 500 && fact("Land loan payoff", `+ ${usd(repaid)}`),
  ].filter(Boolean);
  const gives = [
    fact("Gross", area(p.sf)), fact("Rentable", area(rentable, 100)),
    !d.product && fact("Per floor", area(p.sf / Math.max(1, p.floors))),
  ].filter(Boolean);
  // (the lines are of the whole building: what a signed tenant takes earns by its lease, below)
  const open = p.marketShare ?? 1;
  const add = (f: (l: NonNullable<typeof y>["lines"][number]) => number) => (y ? y.lines.reduce((t, l) => t + f(l), 0) * open : 0);
  const rent = add((l) => l.gpr), lease = y?.contractNoi ?? 0, full = rent + lease, debt = p.commitment > 0 ? p.commitment * p.ratePct / 100 : 0;
  const less = (k: string, v: number) => v > 0 && line(k, v, full, rentable, { less: true });
  const earns = y && net ? [
    rent > 0 && line("Potential rent", rent, full, rentable),
    less("Vacancy", add((l) => l.vacancy)),
    add((l) => l.recovered) > 0 && line("Reimbursements", add((l) => l.recovered), full, rentable),
    less("OpEx", add((l) => l.opex)),
    less("Management", add((l) => l.mgmt)),
    lease > 0 && line("Signed lease", lease, full, rentable),
    p.taxLoadPct > 0 && less("Property tax", net.tax),
    line("NOI", net.noi, 0, rentable, { total: true }),
    less("Loan interest", debt),
    debt > 0 && line("Cash flow", net.noi - debt, 0, rentable, { total: true }),
  ].filter(Boolean)
    : ["Potential rent", "Vacancy", "OpEx", "Management", "Property tax", "NOI", ...(debt > 0 ? ["Loan interest", "Cash flow"] : [])].map((k) => fact(k, ""));
  // (every row of both sides is as high as lets the longer side fill the room: file.css --row)
  const rows = { "--all": Math.max(costs.length + pays.length, gives.length + earns.length + (y && net ? 0 : 2)), "--few": Math.max(costs.length, y && net ? earns.length : 0) } as CSSProperties;
  return (
    <div className="pf-sheet"><div className="pf-sheet-in" style={rows} onClick={onAll}>
      <div className="pf-sheet-c">
        {head("Cost", "$/GSF")}{costs}
        <div className="pf-sheet-facts pays">{head("Funding")}{pays}</div>
      </div>
      <div className="pf-sheet-c">
        <div className="pf-sheet-facts">{head("Area")}{gives}</div>
        {head("Annual income", y ? "$/RSF" : undefined)}
        {!(y && net) && (stillToFill(p, d.draft.study).length
          ? onStudy && <div className="pf-sheet-ask"><button type="button" className="btn btn-sm" onClick={(e) => { e.stopPropagation(); onStudy(); }}>Enter market study</button></div>
          : <div className="pf-sheet-ask">Pricing</div>)}
        {earns}
      </div>
    </div></div>
  );
}

// ---------------------------------------------------------------- the strip: the result, always on screen

/** What a scheme comes to, for the strip and its receipts. */
interface Figures { area: number; cost: number; yoc: number | null; profit: number | null; empty: number | null; cheque: number; short: number; what: Record<string, string> }
function figuresOf(d: DeskScheme): Figures | null {
  const p = d.plan;
  if (!p) return null;
  const net = afterTax(p, yourProForma(p, d.draft.study), d.hedge);
  return {
    area: p.sf, cost: p.basisTotal + d.hedge, yoc: net ? net.yoc : null, profit: net ? net.profit : null, empty: atOpening(p, d.opening, d.hedge)?.profit ?? null, cheque: d.need.whole, short: d.short,
    // what the player chose, one string a choice: a receipt names the one that changed
    what: {
      use: d.product ? d.product.short : devUseLabel(d.use),
      floors: `${d.floors} floor${d.floors === 1 ? "" : "s"}`,
      cov: `${Math.round(d.cov * 100)}% of the lot`,
      quality: d.grades ? `Custom, about ${buildTier(d.spec).label}` : buildTier(d.spec).label,
      lender: p.commitment > 0 ? p.lender : "no loan",
      // (the share of the lender's limit you asked for: the loan it comes to moves with everything else)
      loan: d.ltcWant >= 0.999 ? "max loan" : d.ltcWant <= 0.001 ? "no loan" : `${Math.round(d.ltcWant * 100)}% of max`,
      contract: d.contract === "gmp" ? "GMP" : "cost-plus",
      // (the rate asked for: a lender that starts or stops requiring a hedge as the scheme changes is its doing)
      rate: !d.draft.takeout ? "standard" : d.draft.takeout === "float" ? "floating" : d.draft.takeout === "cap" ? "rate cap" : "rate lock",
      ground: d.groundRetail,
      mix: JSON.stringify(d.draft.split ?? null),
      // the form in words; the steps and the look named when they change (the
      // floor area a form keeps is re-measured on every height: not a choice)
      shape: d.design.signature ? "signature" : !d.design.form || d.design.form === CUSTOM_FORM ? "straight" : PLAYER_FORMS.find((f) => f.key === d.design.form)?.name ?? d.design.form,
      steps: JSON.stringify((d.design.stack?.length ?? 0) > 1 ? d.design.stack : null),
      look: designName(d.design) ?? STREETS,
      detail: JSON.stringify({ ...d.design, form: undefined, stack: undefined, formRetained: undefined, formSkin: undefined }),
      study: JSON.stringify(d.draft.study ?? null),
      tenant: d.prospect?.name ?? "on spec",
    },
  };
}
const WHAT: Record<string, string> = { use: "Use", floors: "Height", cov: "Footprint", quality: "Quality", lender: "Lender", loan: "Loan", contract: "Contract", rate: "Rate", ground: "Ground floor", mix: "Mix", shape: "Form", steps: "Setbacks", look: "Design", detail: "Materials and details", study: "Your market study", tenant: "Tenant" };
/** The choices whose before and after read as words (the rest are named, not spelled out). */
const SPELT = new Set(["use", "floors", "cov", "quality", "lender", "loan", "contract", "rate", "tenant", "shape", "look"]);

/**
 * A RECEIPT: what one change did to the four figures. Null when the player
 * changed nothing (a month passing moves prices; that is not a receipt).
 */
function receiptOf(was: Figures | null, now: Figures | null): { head: string; rows: { k: string; v: string; tone?: "good" | "bad" }[] } | null {
  if (!was || !now) return null;
  const ks = Object.keys(now.what).filter((k) => now.what[k] !== was.what[k]);
  if (!ks.length) return null;
  // height and footprint move together on a drag: one line
  const shape = ks.includes("floors") || ks.includes("cov");
  // (steps re-fitted to a new height or a new form are that change's doing, not a second one)
  // (and no loan has no lender: the loan's own line says it)
  const named = ks.filter((k) => k !== "floors" && k !== "cov" && !(k === "steps" && (shape || ks.includes("shape"))) && !(k === "lender" && ks.includes("loan") && now.what.lender === "no loan")
    && !(k === "detail" && (shape || ks.length > 1)));
  const head = [
    ...(shape ? [`${now.what.floors} on ${now.what.cov} (was ${was.what.floors} on ${was.what.cov.replace(" of the lot", "")})`] : []),
    ...named.map((k) => (SPELT.has(k) ? `${WHAT[k]}: ${was.what[k]} to ${now.what[k]}` : WHAT[k])),
  ].join(", ");
  const rows: { k: string; v: string; tone?: "good" | "bad" }[] = [];
  const money = (k: string, a: number, b: number, tone?: (up: boolean) => "good" | "bad") => { if (Math.abs(b - a) >= 500) rows.push({ k, v: `${b > a ? "+" : "−"}${usd(Math.abs(b - a))}`, tone: tone?.(b > a) }); };
  if (Math.abs(now.area - was.area) >= 50) rows.push({ k: "floor area", v: `${now.area > was.area ? "+" : "−"}${sf(Math.abs(now.area - was.area))}` });
  money("cost", was.cost, now.cost);
  if (was.yoc !== null && now.yoc !== null && Math.abs(now.yoc - was.yoc) >= 0.005) rows.push({ k: "yield", v: `${pct2(was.yoc)} to ${pct2(now.yoc)}`, tone: now.yoc > was.yoc ? "good" : "bad" });
  // the study's last figure going in: the returns appear, they do not change
  else if (was.yoc === null && now.yoc !== null) rows.push({ k: "yield", v: pct2(now.yoc) });
  if (was.profit !== null && now.profit !== null) money("profit, leased", was.profit, now.profit, (up) => (up ? "good" : "bad"));
  else if (was.profit === null && now.profit !== null) rows.push({ k: "profit, leased", v: signed(now.profit), tone: now.profit < 0 ? "bad" : "good" });
  if (was.empty !== null && now.empty !== null) money("profit, empty", was.empty, now.empty, (up) => (up ? "good" : "bad"));
  money("equity", was.cheque, now.cheque);
  // a study half written moves nothing yet: no receipt for it
  if (!rows.length && ks.every((k) => k === "study")) return null;
  return { head, rows };
}

/**
 * THE RESULT, PINNED. Total cost, yield on cost and profit on your figures,
 * your cash, and the one button, under the levers and never scrolled away
 * (BUILD_DESK_PLAN 1.1). Under them a receipt: what the last change did to the
 * four, for four seconds, and live while a drag is in hand (1.2). The figures
 * are the scheme's own (deskScheme, yourStudy); the receipt is two of them
 * subtracted.
 */
type Receipt = ReturnType<typeof receiptOf>;
/** The last change's receipt: live while a drag is in hand (`trying`), otherwise shown for four seconds after the change. */
function useReceipt(now: Figures | null, trying: boolean): Receipt {
  const kept = useRef<Figures | null>(now), live = useRef<Receipt>(null), clear = useRef(0);
  const [last, setLast] = useState<Receipt>(null);
  // (keyed on what the figures say, not on the object: a caller may rebuild equal figures every render)
  const key = now ? JSON.stringify(now) : "";
  useEffect(() => {
    // (no figures: the engine is working them out. The change is counted from the last ones to the next)
    if (trying || !now) return;
    const r = receiptOf(kept.current, now);
    kept.current = now;
    if (!r) return;
    window.clearTimeout(clear.current);
    setLast(r);
    clear.current = window.setTimeout(() => setLast(null), 4000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, trying]);
  useEffect(() => () => window.clearTimeout(clear.current), []);
  if (!trying) live.current = null; else if (now) live.current = receiptOf(kept.current, now);
  return trying ? live.current : last;
}
const stripFig = (k: string, v: ReactNode, sub?: ReactNode, bad?: boolean, title?: string) => <div className="pf-strip-fig" title={title}><span>{k}</span><b className={bad ? "pf-bad" : ""}>{v}</b>{sub && <em className={bad ? "pf-bad" : ""}>{sub}</em>}</div>;
/** What "to spare" is counted from. */
const spareNote = (fund: boolean) => (fund ? "From fund cash and uncalled capital" : "From cash and available credit");
function ReceiptLine({ rcpt, trying }: { rcpt: Receipt; trying?: boolean }) {
  return (
    <div className={"pf-rcpt" + (rcpt ? " on" : "")} aria-live="polite">
      {rcpt && <><b>{trying ? "Trying: " : ""}{rcpt.head}</b>{rcpt.rows.length ? rcpt.rows.map((r) => <span key={r.k} className={r.tone ? `pf-${r.tone}` : ""}>{r.k} {r.v}</span>) : <span>no change</span>}</>}
    </div>
  );
}

function ResultStrip({ st, bbl, onStudy }: { st: Studio; bbl: string; onStudy: () => void }) {
  useNativeReads();
  const game = useStore((s) => s.game);
  const { d } = st;
  const p = d.plan;
  const now = useMemo(() => figuresOf(d), [nativeReadsVersion(), d]);
  const rcpt = useReceipt(d.waiting ? null : now, st.trying);
  const fig = stripFig;
  const parcels = useStore((s) => s.parcels);
  const plans = game ? plansAt(game, bbl) : null;
  const ready = plans?.stage === "ready";
  const { err: no } = useClosingCheck(game, parcels, "startDevelopment", p && ready && !d.why && !d.waiting && !st.trying ? [bbl, ...d.commitArgs] : null);
  const ask = p && stillToFill(p, d.draft.study).length === 0 ? "Pricing" : <button type="button" className="pf-link" style={{ margin: 0 }} onClick={onStudy}>Enter study</button>;
  const [taken, take] = useTaken(game);
  const [sure, setSure] = useState(false);
  const missing = p ? stillToFill(p, d.draft.study) : [];
  const go = () => { setSure(false); take(); breakGround(d, bbl); };
  return (
    <div className="pf-strip" data-trying={st.trying || undefined} data-waiting={d.waiting || undefined}>
      {p ? (
        <div className="pf-strip-figs">
          {fig("Total cost", usd(p.basisTotal + d.hedge), `${p.months} mo build`)}
          {fig("Yield on cost", now?.yoc != null ? pct2(now.yoc) : "", now?.yoc != null ? "your study" : ask)}
          {fig(`Profit, ${d.opening ? openedAs(d.opening) : "empty"}`, now?.empty != null ? signed(now.empty) : "", "at opening", (now?.empty ?? 0) < 0, "Sold the day it opens, appraised at today's market. Before selling costs.")}
          {fig("Profit, leased", now?.profit != null ? signed(now.profit) : "", now?.profit != null ? "your study" : ask, (now?.profit ?? 0) < 0, "Before selling costs.")}
          {fig("Equity", d.waiting && !(d.need.whole > 0) ? "…" : usd(d.need.whole), d.waiting && !(d.need.whole > 0) ? "" : d.purse.closed ? d.purse.closed : d.short > 0 ? `short ${usd(d.short)}` : `${compact(d.have - d.need.whole)} left${!d.purse.fund && game && d.have > game.cash ? ", incl. credit" : ""}`, !!d.purse.closed || d.short > 0, spareNote(d.purse.fund))}
        </div>
      ) : <div className="pf-fx-note">{d.none}</div>}
      <ReceiptLine rcpt={rcpt} trying={st.trying} />
      {p && plans && !ready ? <FilePlans bbl={bbl} plans={plans} className="pf-ground" /> : <button type="button" className="btn btn-buy pf-ground" disabled={!!d.why || !!no || st.trying || taken} title={d.why ?? no ?? undefined} onClick={() => (missing.length ? setSure(true) : go())}>
        {d.why && !(d.waiting && p) ? offLabel(d, usd) : taken ? "Breaking ground" : `Break ground, ${usd(d.need.dayOne)} today`}
      </button>}
      {p && plans?.stage === "file" && <div className="pf-fx-note">City approval {APPROVAL_M} mo, answer {monthLabel(plans.at)}. No cash due until ground breaks, then {usd(d.need.dayOne)}.</div>}
      {no && <div className="pf-fx-note pf-bad">{no}</div>}
      {p && game && ready && !d.why && <CashNow game={game} dayOne={d.need.dayOne} fund={d.purse.fund} />}
      {p && <CashLater p={p} margin={d.need.margin} staff={d.purse.fund || !game ? 0 : jobStaffYr(game)} />}
      {sure && p && !d.why && <ProfitUnknown missing={missing} today={d.need.dayOne} cost={p.basisTotal + d.hedge} empty={now?.empty ?? null} verb="Break ground" onGo={go} onStudy={() => { setSure(false); onStudy(); }} onClose={() => setSure(false)} />}
    </div>
  );
}

/** Work about to start with no market study entered: what is spent, what is not known, and the study one click away. */
function ProfitUnknown({ missing, today, cost, empty, verb, onGo, onStudy, onClose }: { missing: string[]; today: number; cost: number; empty: number | null; verb: string; onGo: () => void; onStudy: () => void; onClose: () => void }) {
  return createPortal(
    <div className="modal-backdrop modal-layer-decision">
      <div className="modal" role="dialog" aria-modal="true" aria-label={`${verb} without a market study`}>
        <div className="modal-title">{verb} without a market study</div>
        <div className="modal-sub">Not entered: {missing.join(", ")}.</div>
        <Facts rows={[
          ["Cash today", usd(today)],
          ["Total cost", usd(cost)],
          empty !== null && ["Profit, sold empty at opening", signed(empty), empty < 0 ? "neg" : ""],
          ["Profit, sold once leased", "Unknown", "neg"],
        ]} />
        <div className="modal-actions">
          <button type="button" className="btn btn-buy" onClick={onStudy}>Enter market study</button>
          <button type="button" className="btn" onClick={onGo}>{verb}, {usd(today)}</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>, document.body);
}

/** What the button does not take today: the equity still to come as the work goes on, and the cushion you must be able to fund. */
/** What the button takes past your cash comes off the credit line: "$80K left after" counted the line, and the cash went to $1. */
function CashNow({ game, dayOne, fund }: { game: GameState; dayOne: number; fund?: unknown }) {
  useNativeReads();
  const cash = Math.max(0, game.cash);
  if (fund || dayOne <= cash) return null;
  return <div className="pf-fx-note pf-bad">Takes all {usd(cash)} of your cash and {usd(dayOne - cash)} from your credit line at {locRate(game).toFixed(2)}%.</div>;
}
function CashLater({ p, margin, staff }: { p: DevPlan; margin: number; staff: number }) {
  const later = p.equity - p.equityAtClose;
  return <div className="pf-fx-note">{later >= 500 ? `${usd(later)} during construction, ` : ""}{usd(margin)} overrun reserve.{staff > 0 && ` Adds ${usd(staff)}/yr of staff until it opens.`}</div>;
}
/** A click that has been taken and not yet answered: true until the game changes, or six seconds pass (it was refused). */
function useTaken(game: GameState | null): [boolean, () => void] {
  const [at, setAt] = useState<GameState | null>(null);
  useEffect(() => { if (!at) return; const t = window.setTimeout(() => setAt(null), 6000); return () => window.clearTimeout(t); }, [at]);
  return [!!at && at === game, () => setAt(game)];
}

/** YOUR CASH: what you can put in today against what this scheme needs (devFundingNeed + the land loan), on one bar. */
function Cheque({ d }: { d: DeskScheme }) {
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels)!;
  if (!d.plan) return null;
  const need = d.need.whole, have = d.have;
  const top = Math.max(need, have, 1) * 1.04;
  const w = (v: number) => `${((Math.max(0, v) / top) * 100).toFixed(1)}%`;
  const loan = d.plan.commitment;
  // the purse of a lot you own alone is your cash and what the line of credit still lends: say so, the top bar shows cash only
  const sp = spendable(game, parcels), line = !d.purse.fund && Math.abs(sp.total - d.purse.total) < 1 ? sp.line : 0;
  const below = d.purse.fund ? 0 : Math.max(0, -game.cash);
  return (
    <div className="pf-cheque" title={`All of it: ${usd(d.plan.equity)} of the building cost, the lender's fee of ${usd(d.plan.pointsCost)}, ${usd(d.need.margin)} (6%) kept back for overruns${d.hedge > 0 ? `, ${usd(d.hedge)} for the rate ${d.takeout === "fixed" ? "lock" : "cap"}` : ""}${d.siteDebt > 0 ? `, and ${usd(d.siteDebt)} to repay the loan on the land` : ""}. ${usd(d.need.dayOne)} of it leaves today.`}>
      <div className="pf-cheque-h">
        <span>Equity needed <b className="pf-mono">{usd(need)}</b></span>
        {d.purse.closed ? <span className="pf-bad">{d.purse.closed}</span>
          : d.short > 0 ? <span className="pf-bad">short {usd(d.short)}</span>
          : <span className="pf-good">{usd(have - need)} left after</span>}
      </div>
      <div className="pf-cheque-bar">
        <i className="pf-cheque-have" style={{ width: w(have) }} />
        <b className={"pf-cheque-need" + (d.short > 0 ? " short" : "")} style={{ left: w(need) }} />
        <b className="pf-cheque-day" style={{ left: w(d.need.dayOne) }} />
      </div>
      <div className="pf-cheque-k"><span>{below > 0 ? `Cash overdrawn ${usd(below)}${have > 0 ? `, credit available ${usd(have)}` : ""}` : `Available ${usd(have)}${line > 0 ? `, incl. ${usd(line)} credit` : ""}`}</span></div>
      <div className="pf-cheque-k"><span>{loan > 0 ? `Loan ${usd(loan)} of ${usd(d.plan.costTotal + d.plan.interestReserve)} eligible cost, excl. land` : "No loan"}</span></div>
    </div>
  );
}


function UseLever({ st }: { st: Studio }) {
  useNativeReads();
  const { d } = st;
  const legal = [...new Set([...d.legal, d.use])];
  const split = d.draft.split ?? { retail: 15, office: 45, multifamily: 40 };
  const retailCap = Math.max(0, Math.floor(maxRetailShare(d.floors) * 100));
  const nonRetail = Math.max(1, split.office + split.multifamily);
  const officeShare = Math.round((split.office / nonRetail) * 100);
  const setUse = (u: DevUse) => {
    const fl = Math.max(1, d.floors);
    const { form: _f, formRetained: _r, formSkin: _s, stack: _st, ...look } = d.design;
    st.set({ use: u, product: undefined, floors: fl, cov: coverFor(d.rec, u, fl), design: look });
  };
  return (
    <>
      <div className="pf-amt-marks">
        {legal.map((u) => <button key={u} type="button" className={"pf-amt-mark" + (u === d.use ? " on" : "")} disabled={!d.legal.includes(u) && u !== d.use} onClick={() => setUse(u)}>{devUseLabel(u)}</button>)}
      </div>
      {d.bar && <div className="pf-lever-text pf-bad">{d.bar}</div>}
      {d.prods.length > 0 && (
        <div className="pf-amt-marks">
          <button type="button" className={"pf-amt-mark" + (!d.product ? " on" : "")} onClick={() => st.set({ product: undefined })}>Street building</button>
          {d.prods.map((p) => <button key={p.key} type="button" title={p.label} className={"pf-amt-mark" + (d.product?.key === p.key ? " on" : "")} onClick={() => st.set({ product: p.key })}>{p.short}</button>)}
        </div>
      )}
      {!d.product && (d.use === "office" || d.use === "multifamily") && (
        <div className="pf-fx-note">Ground-floor retail is set under Design, Street level.</div>
      )}
      {!d.product && d.use === "mixed" && (
        <div className="pf-mixed">
          <label>Retail <b>{Math.min(split.retail, retailCap)}%</b> of floor area <span className="pf-dim">(max {retailCap}% at {d.floors} floors)</span>
            <input type="range" className="pf-range" min={0} max={Math.max(1, retailCap)} step={1} value={Math.min(split.retail, retailCap)}
              onChange={(e) => st.set({ split: { ...split, retail: +e.target.value } })} />
          </label>
          <label>Above: <b>{officeShare}% office</b>, <b>{100 - officeShare}% apartments</b>
            <input type="range" className="pf-range" min={0} max={100} step={5} value={officeShare}
              onChange={(e) => st.set({ split: { retail: split.retail, office: +e.target.value, multifamily: 100 - +e.target.value } })} />
          </label>
        </div>
      )}
    </>
  );
}

/**
 * A SIDE READING WAITS FOR THE HAND. The other qualities and the other lenders
 * are each a whole scheme re-priced; while the roof is being dragged the last
 * kept reading stands (dimmed, `.pf-waits`) and the new one is worked out on
 * release. Measured 2026-12-08: with the Quality lever open every pointer move
 * re-priced three more schemes.
 */
function useKept<T>(make: () => T, deps: unknown[], trying: boolean): T {
  const kept = useRef<{ v: T } | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => { if (!trying || !kept.current) kept.current = { v: make() }; return kept.current.v; }, [nativeReadsVersion(), ...deps, trying]);
}

function QualityLever({ st }: { st: Studio }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const { d } = st;
  const custom = !!d.grades;
  const tier = buildTier(d.spec);
  const seen = useRef<Record<string, { need: number | null; short: number; hedge: number }>>({});
  // what each quality costs (the kept scheme's: a try-out does not ask)
  const rows = useKept(() => d.tiers, [d], st.trying || d.waiting || !d.tiers);
  // the cheque at each quality, on this height, use and loan (deskScheme, the desk's own)
  const needs = useKept(() => BUILD_TIERS.map((t) => {
    if (t.spec === d.spec && !custom) return { key: t.key, need: d.need.whole, short: d.short, hedge: d.hedge };
    const x = deskScheme(game, parcels, d.rec.bbl, { ...d.draft, grades: undefined, use: d.use, floors: d.floors, cov: d.cov, spec: t.spec, ltcWant: d.ltcWant, bank: d.bank, contract: d.contract, product: d.product?.key }, false);
    return x.waiting ? { key: t.key, need: null, short: 0, hedge: 0 } : { key: t.key, need: x.need.whole, short: x.short, hedge: x.hedge };
  }), [game, parcels, d], st.trying || d.waiting);
  return (
    <div className={"pf-choices" + (st.trying ? " pf-waits" : "")}>
      {BUILD_TIERS.map((t) => {
        const r = rows?.find((x) => x.key === t.key);
        const m = needs.find((x) => x.key === t.key);
        // (a grade not priced yet shows what it last cost, or that it is being worked out: never a stand-in)
        if (m?.need != null) seen.current[t.key] = m;
        const last = m?.need != null ? m : seen.current[t.key];
        const money = !last ? "Pricing" : last.short > 0 ? `short ${usd(last.short)}` : `equity ${usd(last.need!)}`;
        return <Choice key={t.key} on={!custom && tier.key === t.key} now={false} label={t.label} blurb={QUALITY_NOTE[t.key]}
          right={<>{r && r.cost > 0 && `Cost ${usd(r.cost + (last?.hedge ?? 0))}, `}<span className={last && last.short > 0 ? "pf-bad" : ""}>{money}</span></>} onPick={() => st.set({ spec: t.spec, grades: undefined })} />;
      })}
      <Choice on={custom} now={false} label="Custom"
        blurb={custom ? `About ${tier.label} overall${d.plan ? `, cost ${usd(d.plan.basisTotal + d.hedge)}` : ""}.` : "Set each component."}
        onPick={() => { if (!custom) readThen(() => gradesAt(d.spec), (grades) => st.set({ grades })); }} />
      {custom && d.grades && <GradePickers st={st} grades={d.grades} />}
    </div>
  );
}

/**
 * FIVE GRADES (BUILDING_QUALITY_PLAN.md PR 13). Each row is a part, its four
 * grades, and beside it what that part costs at the grade picked: its share
 * of hard cost (GRADE_SHARE) at the grade's multiplier (specCostMult), on this
 * scheme's hard cost. What the building then lets for and is worth is the
 * scheme's own reading above (the cheque, the yield, the pro forma).
 */
function GradePickers({ st, grades }: { st: Studio; grades: BuildGrades }) {
  useNativeReads();
  const plan = st.d.plan;
  // the hard cost of this scheme at Standard throughout, so each part reads in dollars
  const base = plan ? plan.hardCost / gradesCostMult(grades) : 0;
  const what: Record<GradeKey, string> = { bones: "Structure", roof: "Roof", facade: "Facade", mech: PART_LABEL.mech, lobby: "Lobby" };
  const hint: Record<GradeKey, string> = {
    bones: "Frame, floors and core. Never replaced.",
    roof: "Roof life", facade: "Exterior wall life and appearance",
    mech: "HVAC, elevators and power. Life and efficiency", lobby: "Shortest life",
  };
  return (
    <div className="pf-grades">
      {GRADE_KEYS.map((k) => (
        <div key={k} className="pf-grade-row" title={hint[k]}>
          <span className="pf-grade-k">{what[k]}</span>
          <span className="seg" role="group" aria-label={`${what[k]} grade`}>
            {BUILD_TIERS.map((t) => (
              <button key={t.key} type="button" className={"btn btn-sm" + (grades[k] === t.spec ? " btn-on" : "")} aria-pressed={grades[k] === t.spec}
                onClick={() => st.set({ grades: { ...grades, [k]: t.spec } })}>{t.label}</button>
            ))}
          </span>
          <span className="pf-grade-v">{base > 0 ? usd(base * GRADE_SHARE[k] * specCostMult(grades[k])) : ""}</span>
        </div>
      ))}
    </div>
  );
}

/** How a bid reads against what the work costs the builder: "14.2% over the builder's own cost". */
const bidWord = (m: number) => `${(Math.abs(m) * 100).toFixed(1)}% ${m < 0 ? "under" : "over"}`;

/** What each choice of rate means, for the loan that follows the building work. */
const RATE_NOTE = { float: "Floats with the market.", cap: "Max increase 1.5 points.", fixed: "Locks today's rate." } as const;

function LoanLever({ st, index }: { st: Studio;
  /** the town's average winning bid (the cost index's markup), for the builder's bid to be read against */
  index?: number }) {
  useNativeReads();
  const econ = useStore((s) => s.game)!.econ;
  const { d } = st;
  const plan = d.plan;
  const asked = readsUnanswered();
  const later = plan && plan.commitment > 0 ? takeoutRead(econ, plan, d.takeout) : null;
  const hedge = plan && plan.commitment > 0 ? { cap: takeoutHedgeCost(plan, "cap"), fixed: takeoutHedgeCost(plan, "fixed") } : null;
  const unread = readsUnanswered() !== asked;       // (no price before the engine has one)
  return (
    <>
      {plan && plan.ltcMax > 0 && (
        <div className="pf-loan">
          <div className="pf-ask-top"><span><Gloss term="construction loan">Construction loan</Gloss></span><b>{plan.commitment > 0 ? `${usd(st.trying || d.waiting ? plan.ltcMax * d.ltcWant * (plan.costTotal + plan.interestReserve) : plan.commitment)}, ${Math.round(plan.ltcMax * d.ltcWant * 100)}% LTC` : "none"}</b></div>
          <div className="pf-range-wrap"><input type="range" className="pf-range" min={0} max={1} step={0.05} value={d.ltcWant} aria-label="Construction loan" onChange={(e) => st.set({ ltcWant: +e.target.value })} /></div>
          <div className="pf-loan-ends"><span>No loan</span><span>Max LTC {Math.round(plan.ltcMax * 100)}%</span></div>
          <div className="pf-fx-note">
            {plan.commitment > 0 ? `${pct2(plan.ratePct)}, points ${usd(plan.pointsCost)}, interest reserve ${usd(plan.interestReserve)}.` : "All equity."}
            {plan.ltcSizedBy && plan.ltcSizedBy.test !== "cost" ? ` Limited by ${plan.ltcSizedBy.test === "takeout" ? "DSCR" : plan.ltcSizedBy.test === "value" ? "LTV" : "the signed lease"}.` : ""}
          </div>
        </div>
      )}
      {plan && !(plan.ltcMax > 0) && <div className="pf-lever-text pf-dim">{plan.lenderNote ?? "No lender quoting."}</div>}
      {d.quotes.length > 0 && <LenderLadder st={st} />}
      {plan && plan.ltcMax > 0 && (
        <div className="pf-loan">
          <div className="pf-ask-top"><span>Takeout rate</span><b>{unread ? "…" : later ? `${pct2(later.ratePct)} today` : ""}</b></div>
          <div className="pf-amt-marks">
            {(["float", "cap", "fixed"] as const).map((k) => {
              const off = !(plan.commitment > 0) || (k === "float" && takeoutHedgeRequired(plan));
              return <button key={k} type="button" className={"pf-amt-mark" + (d.takeout === k ? " on" : "")} disabled={off}
                title={!(plan.commitment > 0) ? "Take a loan first." : k === "float" && takeoutHedgeRequired(plan) ? "Lender requires a cap or lock." : RATE_NOTE[k]}
                onClick={() => st.set({ takeout: k })}>{k === "float" ? "Float" : k === "cap" ? "Rate cap" : "Rate lock"} {k !== "float" && hedge ? (unread ? "…" : usd(hedge[k])) : ""}</button>;
            })}
          </div>
          <div className="pf-fx-note">
            {plan.commitment > 0 ? <>{RATE_NOTE[d.takeout]}{takeoutHedgeRequired(plan) ? " Lender requires a cap or lock." : ""} Applies to the <Gloss term="takeout loan">takeout loan</Gloss> at opening.</> : "Take a loan first."}
          </div>
        </div>
      )}
      <div className="pf-loan">
        <div className="pf-ask-top"><span>Construction contract</span><b>{plan?.bid?.name}</b></div>
        <div className="pf-choices pf-two">
          <Choice on={d.contract === "gmp"} now={false} label="GMP" blurb="Contractor pays most overruns" onPick={() => st.set({ contract: "gmp" })} />
          <Choice on={d.contract === "costplus"} now={false} label="Cost-plus" blurb="Lower price. You pay overruns and price increases" onPick={() => st.set({ contract: "costplus" })} />
        </div>
        {/* THE BUILDER AND ITS BID (contractors.ts tenderQuote): the job is priced on the lowest bid it draws today, and signs at it */}
        {plan?.bid && (
          <div className="pf-fx-note">
            Low bid {bidWord(plan.bid.markup)} contractor cost{index !== undefined && Number.isFinite(index) ? `, city average ${bidWord(index)}` : ""}.
            {" "}{plan.bid.gc === OUT_OF_TOWN
              ? "Out-of-town contractor at a premium; local crews are booked."
              : ""} {d.contract === "gmp" ? "Price fixed at groundbreaking." : "Markup fixed at groundbreaking. Labor and materials at cost."}
          </div>
        )}
      </div>
    </>
  );
}

/**
 * EVERY CONSTRUCTION LENDER ON THIS JOB, AT ITS FULL LOAN: the share of cost
 * it will lend (its own test, which can be the rent or its appraisal rather
 * than cost: planDevelopment's ltcSizedBy), the loan, its rate, and the cheque
 * it leaves you against what you have. Each row is the desk's own scheme
 * (deskScheme with that bank), so it is the number Break ground would ask.
 */
function LenderLadder({ st }: { st: Studio }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const { d } = st;
  // (every other desk's terms are a scheme re-priced: on release, not on each move of a drag — useKept)
  const rows = useKept(() => d.quotes.map((q) => {
    const open = q.open && q.ltcMax > 0.02;
    if (!open) return { q, open, ltc: 0, loan: 0, need: 0, short: 0, sized: undefined as string | undefined, wait: false };
    const x = d.bank === q.lender && d.ltcWant >= 0.999 ? d : deskScheme(game, parcels, d.rec.bbl, { ...d.draft, use: d.use, floors: d.floors, cov: d.cov, spec: d.spec, ltcWant: 1, bank: q.lender, contract: d.contract, product: d.product?.key }, false);
    const p = x.plan;
    return { q, open: x.waiting || (!!p && p.ltcMax > 0), ltc: p?.ltcMax ?? 0, loan: p?.commitment ?? 0, need: x.need.whole, short: x.short, sized: p?.ltcSizedBy?.test, wait: x.waiting };
  }).sort((a, b) => (b.open ? 1 : 0) - (a.open ? 1 : 0) || b.ltc - a.ltc), [game, parcels, d], st.trying || d.waiting);
  const picked = d.plan?.lender ?? d.bank;
  const SIZED: Record<string, string> = { takeout: "limited by DSCR", value: "limited by LTV", lease: "limited by the signed lease" };
  return (
    <div className={"pf-lend" + (st.trying ? " pf-waits" : "")}>
      <div className="pf-lend-h"><span>Lender</span><span>Max LTC</span><span>Equity</span></div>
      {rows.map((r) => (
        <button key={r.q.lender} type="button" className={"pf-lend-row" + (r.q.lender === picked ? " on" : "") + (r.open ? "" : " off")} disabled={!r.open}
          title={r.open ? `${r.q.lender}: ${Math.round(r.ltc * 100)}% LTC (${usd(r.loan)}), ${pct2(r.q.ratePct)}, ${(r.q.points * 100).toFixed(1)} points${r.sized && r.sized !== "cost" ? `, ${SIZED[r.sized] ?? ""}` : ""}. Equity ${usd(r.need)}.` : (r.q.why ?? "Will not lend on this job.")}
          onClick={() => { if (r.open) st.set({ bank: r.q.lender }); }}>
          <span className="pf-lend-name">{r.q.lender}<em>{r.open ? `${pct2(r.q.ratePct)}, ${(r.q.points * 100).toFixed(1)} points` : (r.q.why ?? "Declined")}</em></span>
          <span className="pf-lend-bar">{r.open && !r.wait && <><i style={{ width: `${Math.round(r.ltc * 100)}%` }} /><b>{Math.round(r.ltc * 100)}%{r.sized && r.sized !== "cost" ? "*" : ""}</b></>}</span>
          <span className={"pf-lend-need" + (r.open && r.short > 0 ? " pf-bad" : "")}>{r.wait ? "…" : r.open ? (r.short > 0 ? `short ${compact(r.short)}` : compact(r.need)) : ""}</span>
        </button>
      ))}
      {rows.some((r) => r.sized && r.sized !== "cost") && <div className="pf-fx-note">* Below standard LTC: limited by DSCR, LTV or the signed lease.</div>}
    </div>
  );
}

function PartnersLever({ st, bbl, game }: { st: Studio; bbl: string; game: GameState }) {
  useNativeReads();
  const { d } = st;
  const held = game.holdings[bbl];
  const offer = held?.btsOffer;
  const [own, setTermY] = useState<number | null>(null);
  const termY = own ?? Math.max(BTS_TERM_MIN_Y, btsTermY(offer?.termY));
  const raise = game.raises?.[bbl];
  const [use, floors, cov] = d.commitArgs;
  const street = use !== "mixed" ? d.plan?.useLines?.[use]?.street ?? 0 : 0;
  const s = useStore.getState();
  return (
    <>
      {d.use === "multifamily" ? <div className="pf-lever-text pf-dim">Build-to-suit is for office, retail and industrial only.</div>
        : d.use === "mixed" || d.product ? <div className="pf-lever-text pf-dim">Build-to-suit is for single-use street buildings only.</div>
        : d.prospect ? (
          <>
            <div className="pf-lever-text">Built for <b>{d.prospect.name}</b>: {sf(d.prospect.sf)} at ${d.prospect.rentPsf.toFixed(2)}/sf, {Math.round(d.prospect.termM / 12)} yr from opening.
              {d.prospect.startByM !== undefined && <> <b>Break ground by {monthLabel(d.prospect.startByM)}</b> or the tenant leaves.</>}</div>
            <Acts><button type="button" className="btn btn-sm" onClick={() => s.clearBts(bbl)}>Build on spec</button></Acts>
          </>
        ) : (
          <>
            <div className="pf-ask-top"><span>Build-to-suit</span><b>{termY} yr lease</b></div>
            <div className="pf-range-wrap"><input type="range" className="pf-range" min={BTS_TERM_MIN_Y} max={BTS_TERM_MAX_Y} step={1} value={termY} aria-label="Lease term" onChange={(e) => setTermY(+e.target.value)} /></div>
            <Acts>
              <button type="button" className="btn btn-sm" onClick={() => s.proposeBts(bbl, use, floors, cov, termY)}>{offer ? "Update listing" : "Market to tenants"}</button>
              {offer && <button type="button" className="btn btn-sm" onClick={() => s.clearBts(bbl)}>Withdraw listing</button>}
            </Acts>
            {offer?.lastWalk && <div className="pf-fx-note">{offer.lastWalk.name} passed in {monthLabel(offer.lastWalk.m)}: {Number.isFinite(offer.lastWalk.needPsf) && offer.lastWalk.needPsf !== null ? `required $${offer.lastWalk.needPsf.toFixed(2)}/sf, tenant max` : "required rent exceeds the market, tenant max"} ${offer.lastWalk.ceilingPsf.toFixed(2)}.</div>}
            <div className="pf-fx-note">{offer ? `Listed ${monthLabel(offer.sinceM)}.` : "No fee."} Rent near market{street > 0 ? `, $${street.toFixed(2)}/sf` : ""}. Break ground within 12 mo of signing, or of city approval if later.</div>
          </>
        )}
      <div className="pf-lever-text pf-dim">
        {raise ? <>Raising {usd(committedTotal(raise))} of {usd(raise.target)}.</>
          : d.purse.fund ? `Paid by the fund, ${usd(d.purse.total)} available.`
          : "Paid by you."}
      </div>
      {raise && (
        <Acts>
          <button type="button" className="btn btn-sm" disabled={committedTotal(raise) < raise.target / 2} title={committedTotal(raise) < raise.target / 2 ? "Half the equity must be committed first" : undefined} onClick={() => s.closeRaiseNow(bbl)}>Close raise</button>
          <button type="button" className="btn btn-sm" onClick={() => s.cancelRaise(bbl)}>Cancel raise</button>
        </Acts>
      )}
    </>
  );
}

// ---------------------------------------------------------------- the job, once ground breaks

/** One line of the job bench: what it is, the figure, and where there is one the whole it is part of. */
function JobRow({ k, v, of, sub, part, bad, title }: { k: string; v: ReactNode; of?: string; sub?: ReactNode; part?: [number, number]; bad?: boolean; title?: string }) {
  return (
    <div className="pf-job-row" title={title}>
      <span>{k}</span>
      <b className={bad ? "pf-bad" : ""}>{v}{of !== undefined && <em> of {of}</em>}</b>
      {part && <div className="pf-meter"><div className={"pf-meter-fill" + (bad ? " pf-meter-bad" : "")} style={{ width: `${(Math.max(0, Math.min(1, part[1] > 0 ? part[0] / part[1] : 0)) * 100).toFixed(1)}%` }} /></div>}
      {sub && <small>{sub}</small>}
    </div>
  );
}

/**
 * THE JOB BENCH (ui-revamp/BUILD_DESK_PLAN.md row 4.2). Once ground breaks
 * the engine takes no orders on the job, so this is a statement, not a desk:
 * the money, the time, the people and the space, every line a field of the
 * `Development` record read once (file/job.ts jobRead, the read Deals' table
 * makes too). It replaced five lines and a drawer.
 */
const months = (n: number) => `${n} month${n === 1 ? "" : "s"}`;
export const SETBACK_WORD: Record<DevSetback["kind"], string> = {
  bid: "Bid over estimate", retender: "Replacement contractor premium",
  change: "Change order", delay: "Weather and inspections", sub: "Subcontractor failure", gc: "Contractor failure",
};
/** What one setback did, in the engine's own figures: the cost, who paid it, and the months it added. */
export function setbackLine(x: DevSetback): string {
  const parts: string[] = [];
  if (x.cost !== undefined) {
    const over = x.overrun ?? 0;
    parts.push(over <= 0 ? `${usd(x.cost)}, from contingency`
      : over >= x.cost ? `${usd(x.cost)} added to budget`
      : `${usd(x.cost)}: ${usd(over)} added to budget`);
  }
  if (x.months) parts.push(`${months(x.months)} later`);
  return parts.join(", ");
}

function JobBench({ f, game, parcels, dev, lever, toggle }: P & { dev: Development; lever: LeverKey | null; toggle: (k: LeverKey) => void }) {
  useNativeReads();
  const { h } = f;
  // the same two levers a standing building has (Bench.tsx); a build-to-suit is let already, and flats let when they open
  const lets = !h.groundLeased && jobLets(dev);
  const j = jobRead(game, parcels, dev);
  const d = j.d;
  const tk = d.takeout;
  // the record leaves out the cap or lock bought that day, which the Build page's profit was after
  const saidProfit = (d.said?.yours?.profit ?? 0) - (tk ? takeoutHedgeCost({ commitment: d.commitment, months: d.said?.months ?? d.baseMonths }, tk.kind) : 0);
  return (
    <div className="pf-bench pf-job">
      <div className="pf-job-top">
        <b>{d.floors} floor{d.floors === 1 ? "" : "s"}, {devUseLabel(d.use).toLowerCase()}, {sf(d.sf)}</b>
      </div>
      <div className="pf-job-g">
        <div className="pf-job-h">Money</div>
        <JobRow k="Budget" v={usd(j.budget)} sub="excl. land, interest and points" 
          title={`Contract price plus overruns beyond contingency${d.contract === "gmp" ? "" : " and cost changes"}.`} />
        <JobRow k="Paid to contractor" v={usd(j.spent)} of={usd(j.budget)} part={[j.spent, j.budget]} />
        <JobRow k="Equity in" v={usd(j.equityIn)} of={usd(j.equityOf)} part={[j.equityIn, j.equityOf]} sub={[j.waiting >= 500 ? `${usd(j.waiting)} retainage.` : "", j.loan ? "Excl. points and rate cap." : ""].filter(Boolean).join(" ") || undefined} title="Your money goes in first. The lender pays what is left." />
        {j.loan ? (
          <>
            <JobRow k="Loan drawn" v={usd(j.loan.owed)} of={usd(j.loan.of)} part={[j.loan.owed, j.loan.of]} bad={j.stalled}
              sub={j.stalled ? `Lender failed, funding stopped${j.replaceM !== null ? `. Replacement possible by ${monthLabel(j.replaceM)}` : ""}. You fund the work until then.`
                : `at ${j.loan.ratePct.toFixed(2)}%${j.loan.lender ? `, ${j.loan.lender}` : ""}`} />
            <JobRow k="Interest reserve left" v={usd(Math.max(0, j.reserveOf - j.reserveUsed))} of={usd(j.reserveOf)} bad={j.reserveOf > 0 && j.reserveUsed >= j.reserveOf}
              title="You pay interest once it runs out." />
          </>
        ) : <JobRow k="Loan" v="none" sub="all equity" />}
        <JobRow k="Contingency left" v={usd(Math.max(0, j.contingencyOf - j.contingencyUsed))} of={usd(j.contingencyOf)} bad={j.contingencyOf > 0 && j.contingencyUsed >= j.contingencyOf}
          title="Unspent balance is returned at opening. Overruns beyond it are yours." />
        {j.lastCall && <JobRow k="Last equity call" v={usd(j.lastCall.amount)} bad sub={`${monthLabel(j.lastCall.m)}`} />}
      </div>
      <div className="pf-job-g">
        <div className="pf-job-h">Time</div>
        <JobRow k="Construction" v={`${Math.max(0, game.month - j.startM)} of ${j.deliverM - j.startM} mo`} part={[Math.max(0, game.month - j.startM), j.deliverM - j.startM]}
          sub={`${Math.max(0, j.deliverM - game.month)} mo left`} />
        <JobRow k="Started" v={monthLabel(j.startM)} />
        <JobRow k="Opens" v={monthLabel(j.deliverM)} bad={j.slipM > 0}
          sub={j.slipM > 0 ? `was ${monthLabel(j.promisedM)}, ${months(j.slipM)} late` : "on time"} />
        <JobRow k="Delays and change orders" v={String(j.setbacks)} />
        {j.setbackList && j.setbackList.length > 0 && (
          <ul className="pf-job-log">
            {j.setbackList.map((x, i) => (
              <li key={i}>
                <span>{monthLabel(x.m)}</span>
                <b>{SETBACK_WORD[x.kind]}</b>
                <em>{setbackLine(x)}</em>
              </li>
            ))}
          </ul>
        )}
      </div>
      {d.said?.study && (
        <div className="pf-job-g">
          <div className="pf-job-h">Your study, {monthLabel(d.said.startM)}</div>
          {BUILT_CLASSES.filter((u) => d.said!.study!.rent?.[u]! > 0).map((u) => (
            <JobRow key={u} k={`Rent, ${devUseLabel(u).toLowerCase()}`} v={`$${d.said!.study!.rent![u]!.toFixed(2)}/sf`} />
          ))}
          {d.said.study.leaseUpM !== undefined && <JobRow k="Lease-up to 95%" v={months(d.said.study.leaseUpM)} sub={`by ${monthLabel(j.deliverM + d.said.study.leaseUpM)}`} />}
          {d.said.study.cap !== undefined && <JobRow k="Exit cap rate" v={`${d.said.study.cap.toFixed(2)}%`} />}
          {d.said.yours && <JobRow k="Stabilized value" v={usd(d.said.yours.value)} />}
          {d.said.yours && <JobRow k="Profit" v={signed(saidProfit)} bad={saidProfit < 0} />}
        </div>
      )}
      <div className="pf-job-g">
        <div className="pf-job-h">Parties</div>
        <JobRow k="Contractor" v={j.gc ?? "Not selected"} sub={j.gc && j.gcBid !== null ? `bid ${bidWord(j.gcBid)} its cost` : undefined} />
        <JobRow k="Contract" v={d.contract === "gmp" ? "GMP" : "Cost-plus"}
          sub={d.contract === "gmp" ? "Contractor pays price increases and most changes. You pay subcontractor failures."
            : `You pay changes and price increases${d.pricesMoved ? `, ${signed(d.pricesMoved)} to date` : ""}.`} />
        {j.loan && <JobRow k="Lender" v={j.loan.lender ?? "construction lender"} bad={j.stalled} sub={j.stalled ? `failed in ${monthLabel(d.repudiatedM!)}` : undefined} />}
        {j.loan && <JobRow k="Takeout rate" v={!tk ? "floating" : tk.kind === "fixed" ? `locked at ${tk.ratePct.toFixed(2)}%` : `max ${(tk.strike + MINI_PERM_SPREAD).toFixed(2)}%`}
          sub={!tk ? "Floats with the market." : tk.kind === "fixed" ? undefined : `Rate cap to ${monthLabel(tk.expiresM)}.`} />}
      </div>
      <div className="pf-job-g">
        <div className="pf-job-h">Space</div>
        {d.bts && <JobRow k="Built for" v={d.bts.name} sub={`${sf(d.bts.sf)} at $${d.bts.rentPsf.toFixed(2)}/sf, ${Math.round(d.bts.termM / 12)} yr, signed ${monthLabel(d.bts.signedM)}`} />}
        {(d.anchors ?? []).map((a) => <JobRow key={a.name} k="Anchor tenant" v={a.name} sub={`${sf(a.sf)} at $${a.rentPsf.toFixed(2)}/sf, ${Math.round(a.termM / 12)} yr`} />)}
        <JobRow k="Pre-leased" v={j.preletSf > 0 ? sf(j.preletSf) : "None"} of={j.preletSf > 0 ? sf(d.sf) : undefined} part={j.preletSf > 0 ? [j.preletSf, d.sf] : undefined} title="Leased below market for delivery risk." />
        {j.prelets.map((x, i) => (
          <JobRow key={i} k={x.name || `Lease ${i + 1}`} v={sf(x.sf)} sub={[devUseLabel(x.use as DevUse).toLowerCase(), x.loi && `$${x.loi.rentPsf.toFixed(2)}/sf, ${Math.round(x.loi.termM / 12)} yr`, x.loi && firmOrigin(x.loi)].filter(Boolean).join(", ")} />
        ))}
      </div>
      {lets && (
        <div className="pf-job-g">
          <div className="pf-job-h">Leasing</div>
          <Lever label="LOIs" value={lettersAuto(game, h) ? "Auto-lease" : "You answer"} open={lever === "letters"} onToggle={() => toggle("letters")}><LettersLever f={f} game={game} parcels={parcels} /></Lever>
          <Lever label="Leasing broker" value={h.broker ? "Hired, 6% at opening" : "In-house"} open={lever === "broker"} onToggle={() => toggle("broker")}><BrokerLever f={f} game={game} parcels={parcels} /></Lever>
        </div>
      )}
    </div>
  );
}

/** Opens another bench of the file, at a lever. */
type ToBench = (mode: "full" | "debt" | "sale", lever?: LeverKey) => void;

export function BuildBench({ f, game, parcels, lever, setLever, onDesk, onSite, onBench }: P & { lever: LeverKey | null; setLever: (k: LeverKey | null) => void; onDesk: () => void; onSite?: () => void; onBench?: ToBench }) {
  useNativeReads();
  const st = useStudioCtx();
  const { bbl } = f;
  const dev = game.developments[bbl];
  const toggle = (k: LeverKey) => setLever(lever === k ? null : k);
  // an opened lever comes into the box whole, or from its top where it is taller
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const b = box.current, l = b?.querySelector<HTMLElement>(".pf-lever.on");
    if (!b || !l) return;
    const at = l.getBoundingClientRect(), of = b.getBoundingClientRect();
    if (at.top < of.top || at.bottom > of.bottom) b.scrollBy({ top: Math.min(at.top - of.top - 4, Math.max(at.bottom - of.bottom + 8, at.top < of.top ? -1e6 : 0)), behavior: "smooth" });
  }, [lever]);
  // THE MARKET STUDY IS OPEN FROM THE START while it has anything to enter: once a lot, and not over a lever already open
  const asked = useRef<string | null>(null);
  const drawn = !dev && !!st && !st.fresh ? st.d : null;
  useEffect(() => {
    if (!drawn?.plan || drawn.waiting || asked.current === bbl) return;
    asked.current = bbl;
    if (lever === null && stillToFill(drawn.plan, drawn.draft.study).length) setLever("study");
  }, [bbl, drawn, lever, setLever]);
  if (dev) return <JobBench f={f} game={game} parcels={parcels} dev={dev} lever={lever} toggle={toggle} />;
  // (without the file's own opener, its tabs: Leasing, Money and Deal are the same three benches)
  const to: ToBench = onBench ?? ((mode) => useStore.getState().openProperty(bbl, mode === "full" ? "leasing" : mode === "debt" ? "money" : "deal"));
  if (f.built) return <ConvertBench f={f} game={game} parcels={parcels} onBench={to} />;
  if (!st) {
    return (
      <div className="pf-bench">
        <div className="pf-lever-text">{f.h.groundLeased || game.groundLeases?.[bbl] ? "Ground leased. Only the tenant can build until it expires." : "No building allowed on this lot today."}</div>
        <Acts><button type="button" className="btn btn-sm" onClick={onSite ?? onDesk}>Site & assembly</button></Acts>
      </div>
    );
  }
  // nothing is drawn yet: the first screen (UsePicker) has the whole choice
  if (st.fresh) return null;
  const { d } = st;
  const plan = d.plan;
  const tier = buildTier(d.spec);
  const L = (k: LeverKey, label: string, v: ReactNode, body: ReactNode, tone?: "warn") => <Lever key={k} label={label} value={v} tone={tone} open={lever === k} onToggle={() => toggle(k)}>{body}</Lever>;
  const missing = plan ? stillToFill(plan, d.draft.study) : [];
  // THE LEVERS, IN THE ORDER THE WORK GOES: what it is, how good, what the
  // market will pay, who lends, who it is for, and the whole sum (how it is
  // shaped and how it looks is the Design panel's, under the drawing).
  return (
    <div className="pf-build-shell">
      <div className="pf-bench pf-build" ref={box}>
        {onSite && <AssembleHint bbl={bbl} game={game} parcels={parcels} onOpen={onSite} />}
        {L("use", "Use", d.product ? d.product.short : devUseLabel(d.use), <UseLever st={st} />)}
        {L("tier", "Quality", d.grades ? "Custom" : tier.label, <QualityLever st={st} />)}
        {L("study", "Market study", !plan ? "" : missing.length ? `${missing.length} to enter` : "Complete", <YourStudy d={d} st={st} game={game} parcels={parcels} bbl={bbl} />, missing.length ? "warn" : undefined)}
        {L("loan", "Contract and loan", plan ? (plan.commitment > 0 ? `${Math.round(plan.ltc * 100)}% LTC at ${pct2(plan.ratePct)}` : "No loan") : "", <><Cheque d={d} /><LoanLever st={st} index={game.econ.gcs?.idx} /></>)}
        {L("partners", "Tenant and partners", d.prospect ? d.prospect.name : game.raises?.[bbl] ? "Raising equity" : game.holdings[bbl]?.btsOffer ? "Marketed to tenants" : d.use === "multifamily" ? "Leases at opening" : d.use === "mixed" || d.product ? "You" : "None", <><PartnersLever st={st} bbl={bbl} game={game} />{plan && <BuildSplit bbl={bbl} equity={plan.equity} />}</>)}
        {plan && L("proforma", "Pro forma", (() => { const y = afterTax(plan, yourProForma(plan, d.draft.study)); return y ? `NOI ${usd(y.noi)}` : missing.length ? "Costs only" : "Pricing"; })(), <div className="pf-proforma"><YourProFormaTable d={d} game={game} /></div>)}
        {plan && lever !== "proforma" && <MoneySheet d={d} onStudy={lever === "study" ? undefined : () => setLever("study")} onAll={() => setLever("proforma")} />}
      </div>
      <ResultStrip key={bbl} st={st} bbl={bbl} onStudy={() => setLever("study")} />
    </div>
  );
}

/**
 * CONVERTING A STANDING BUILDING, ON THE SAME STUDIO (BUILD_DESK_PLAN 6.1):
 * the choice and your market study above, with the same evidence under it
 * (the leases, the buildings opened and sold nearby, the bank's view), and
 * the same result pinned below: total cost, yield and profit on your
 * figures, your cheque, the one button, and a receipt when you change the
 * programme or the study. The figures are the conversion plan's own
 * (dev.ts planAdaptiveReuse) and yourStudy's on it.
 */
function ConvertBench({ f, game, parcels, onBench }: P & { onBench: ToBench }) {
  useNativeReads();
  const { bbl, rec } = f;
  const saved = game.holdings[bbl]?.devDraft?.reuseTarget;
  const [target, setTarget] = useState<"multifamily" | "mixed">(saved ?? "multifamily");
  const el = adaptiveReuseEligibility(game, parcels, bbl);
  const mixed = target === "mixed" ? { multifamily: 0.70, office: 0.20, retail: 0.10 } : undefined;
  // every reason it cannot be converted yet, each with where to clear it (an engine without the list gives the first)
  const whys = (el as { whys?: { key: string; text: string }[] }).whys ?? (el.why ? [{ key: "never", text: el.why }] : []);
  // THE STUDY STANDS WHATEVER BARS THE START, as the new building's below it does: what clearing the building costs is in its sums
  const never = whys.some((w) => w.key === "never"), leased = whys.some((w) => w.key === "let");
  const bar = never ? null : reuseZoneBar(game, parcels, bbl, target, mixed);
  const plan = !never && !bar ? planAdaptiveReuse(game, parcels, bbl, target, mixed) : null;
  const free = clearingOf(game, parcels, f.h);
  const buyouts = leased ? free.buyouts : 0, clear = leased ? free.clear : 0, first = buyouts + free.penalty;
  const CLEAR: Record<string, [string, () => void]> = {
    let: ["Vacate building", () => onBench("full", "empty")], loan: ["Open loan", () => onBench("debt")],
    facility: ["Open loan", () => onBench("debt")], sale: ["Open sale", () => onBench("sale")],
  };
  // (a building may come down once it is no more than a fifth let: read.ts whyNoRaze)
  const empty = physicalOcc(rec, f.h) <= 0.2;
  const purse = groundbreakPurse(game, parcels, bbl);
  const have = purse.closed ? 0 : Math.max(0, purse.total - (purse.fund ? 0 : heldByRaises(game, bbl)));
  const cash = plan ? devFundingNeed(plan) : { whole: 0, dayOne: 0, margin: 0 };
  const need = cash.whole + (plan ? free.payoff + clear : 0);
  const short = plan ? shortBy(game, need, have, purse.fund || !!purse.closed) : 0;
  const pick = (t: "multifamily" | "mixed") => { setTarget(t); useStore.getState().setDevDraft(bbl, { reuseTarget: t }); };
  const study: YourStudy = game.holdings[bbl]?.devDraft?.study ?? {};
  const net = plan ? afterTax(plan, yourProForma(plan, study), first) : null;
  const opening = plan ? openingValue(game, parcels, bbl, plan, true) : null;
  const [taken, take] = useTaken(game);
  const now: Figures | null = plan ? {
    area: plan.sf, cost: plan.basisTotal + first, yoc: net ? net.yoc : null, profit: net ? net.profit : null, empty: atOpening(plan, opening, first)?.profit ?? null, cheque: need, short,
    what: { use: target === "mixed" ? "Mixed use" : "Apartments", study: JSON.stringify(study) },
  } : null;
  const rcpt = useReceipt(now, false);
  const studyAt = useRef<HTMLDivElement>(null);
  const toStudy = () => studyAt.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  const ask = <button type="button" className="pf-link" style={{ margin: 0 }} onClick={toStudy}>Enter study</button>;
  const [sure, setSure] = useState(false);
  const { err: no } = useClosingCheck(game, parcels, "startAdaptiveReuse", plan && el.ok && short <= 0 && !purse.closed ? [bbl, target, mixed] : null);
  const missing = plan ? stillToFill(plan, study) : [];
  const go = () => { setSure(false); take(); useStore.getState().convertUse(bbl, target, mixed); };
  return (
    <div className="pf-build-shell">
      <div className="pf-bench pf-build">
        <div className="pf-h pf-bench-sub">Conversion</div>
        {!never && <div className="pf-choices pf-two">
          <Choice on={target === "multifamily"} now={false} label="Apartments" blurb="Keep the shell, new apartment interiors" onPick={() => pick("multifamily")} />
          <Choice on={target === "mixed"} now={false} label="Mixed use" blurb="70% apartments, 20% office, 10% retail" onPick={() => pick("mixed")} />
        </div>}
        {whys.map((w) => (
          <Fragment key={w.key}>
            <div className="pf-lever-text pf-bad">{w.text}</div>
            {CLEAR[w.key] && <Acts><button type="button" className="btn btn-sm" onClick={CLEAR[w.key][1]}>{CLEAR[w.key][0]}</button></Acts>}
          </Fragment>
        ))}
        {never ? null
          : bar ? <div className="pf-lever-text pf-bad">{bar}</div>
          : plan ? (
            <>
              <Effect rows={[
                { k: "Building", a: `${sf(rec.bldgArea)} today`, b: `${sf(plan.sf)} ${target === "mixed" ? "mixed" : "apartments"}` },
                { k: "Conversion budget", a: "", b: usd(plan.costTotal) },
                { k: "Existing building value", a: "", b: usd(plan.landBasis) },
                { k: "Interest, points and carry", a: "", b: usd(plan.basisTotal - plan.costTotal - plan.landBasis) },
                ...(buyouts > 0 ? [{ k: "Lease buyouts", a: "", b: usd(buyouts) }] : []),
                ...(free.penalty > 0 ? [{ k: free.release > 0 ? "Release price over its share of the facility" : `Loan ${chargeWords(free.penalty, fileDueOn(f.h))}`, a: "", b: usd(free.penalty) }] : []),
                ...(free.payoff > 0 ? [{ k: free.release > 0 ? "Cash to release it from the facility" : "Cash to pay off the loan", a: "", b: usd(free.payoff) }] : []),
                ...(clear > 0 ? [{ k: "Cash for buyouts and deposits", a: "", b: usd(clear) }] : []),
                { k: plan.commitment > 0 ? `Loan, ${plan.lender}` : "Loan", a: "", b: plan.commitment > 0 ? `${usd(plan.commitment)} at ${pct2(plan.ratePct)}` : "none" },
                { k: "Equity", a: "", b: `${usd(cash.dayOne)} ${el.ok ? "today" : "at the start"}, ${usd(plan.equity - plan.equityAtClose)} later` },
                { k: "Construction", a: "", b: `${plan.months} mo` },
              ]} note="No income during construction." />
              <div className="pf-bv pf-yours" ref={studyAt}>
                <StudyForm p={plan} g={study} put={(patch) => useStore.getState().setDevDraft(bbl, { study: { ...study, ...patch } })} game={game} parcels={parcels} bbl={bbl} opening={opening} />
              </div>
            </>
          ) : <div className="pf-lever-text pf-dim">This conversion is not allowed.</div>}
        {game.landmarks?.[bbl] === undefined && <>
          <RebuildStudy bbl={bbl} game={game} parcels={parcels} />
          <div className="pf-fx-note">{empty ? `New construction requires demolition, ${usd(demolitionCost(rec, game))}.` : "New construction requires vacating and demolishing the building."} City approval {APPROVAL_M} mo.</div>
          {!whys.some((w) => w.key === "let") && <Acts><button type="button" className="btn btn-sm" onClick={() => onBench("full", "empty")}>{empty ? "Demolish" : "Vacate building"}</button></Acts>}
        </>}
      </div>
      {plan && now && (
        <div className="pf-strip pf-strip-convert">
          <div className="pf-strip-figs">
            {stripFig("Total cost", usd(now.cost), `${plan.months} mo build`)}
            {stripFig("Yield on cost", now.yoc != null ? pct2(now.yoc) : "", now.yoc != null ? "your study" : ask)}
            {stripFig(`Profit, ${opening ? openedAs(opening) : "empty"}`, now.empty != null ? signed(now.empty) : "", "at opening", (now.empty ?? 0) < 0, "Sold the day it opens, appraised at today's market. Before selling costs.")}
            {stripFig("Profit, leased", now.profit != null ? signed(now.profit) : "", now.profit != null ? "your study" : ask, (now.profit ?? 0) < 0, "Before selling costs.")}
            {stripFig("Equity", usd(need), purse.closed ? purse.closed : short > 0 ? `short ${usd(short)}` : `${compact(have - need)} left${!purse.fund && have > game.cash ? ", incl. credit" : ""}`, !!purse.closed || short > 0, spareNote(purse.fund))}
          </div>
          <ReceiptLine rcpt={rcpt} />
          <button type="button" className="btn btn-buy pf-ground" disabled={!el.ok || short > 0 || !!purse.closed || !!no || taken}
            title={short > 0 ? `Incl. points and ${usd(cash.margin)} (6%) contingency.` : undefined}
            onClick={() => (missing.length ? setSure(true) : go())}>
            {short > 0 ? `Short ${usd(short)}` : !el.ok ? "Cannot start yet" : taken ? "Starting" : `Convert, ${usd(cash.dayOne)} today`}
          </button>
          {no && <div className="pf-fx-note pf-bad">{no}</div>}
          <CashLater p={plan} margin={cash.margin} staff={purse.fund ? 0 : jobStaffYr(game)} />
          {el.ok && short <= 0 && !purse.closed && <CashNow game={game} dayOne={cash.dayOne} fund={purse.fund} />}
          {sure && <ProfitUnknown missing={missing} today={cash.dayOne} cost={now.cost} empty={now.empty} verb="Convert" onGo={go} onStudy={() => { setSure(false); toStudy(); }} onClose={() => setSure(false)} />}
        </div>
      )}
    </div>
  );
}

/** The share of the lot the scheme stands on: a standard building's is its plan's own. */
const coverageOf = (d: DeskScheme) => (d.waiting && !d.product ? d.cov : d.plan?.coverage ?? d.cov);
/** The scheme as the 3D model draws it, in the year it completes. */
export function previewOf(d: DeskScheme, bbl: string, month: number) {
  const plan = d.plan;
  if (!plan || d.floors < 1) return null;
  const cls = mainUse(plan.mix);
  return { bbl, product: d.product?.key, spec: d.spec, grades: d.grades, use: d.use, floors: d.floors, cov: coverageOf(d), design: d.design, cls, shops: (plan.mix.retail ?? 0) > 0.001, year: START_YEAR + Math.floor((month + d.waitM + plan.months) / 12) };
}
