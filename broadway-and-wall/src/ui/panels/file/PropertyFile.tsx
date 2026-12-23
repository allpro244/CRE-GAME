/**
 * THE PROPERTY FILE: what opens for every deed you own (owner, 2026-12-03:
 * the classic file was removed for owned deeds). PropertyPage.tsx still draws
 * a building that is not yours, and a house.
 *
 * One screen, built around the building itself:
 *   - six answers across the top: worth, earns, full, rent against market,
 *     debt, building and place;
 *   - the building itself: the very one the map draws, to turn by hand, with
 *     every lease laid on its walls (BuildingViewer), recoloured by expiry,
 *     rent against market or credit. The drawn diagram (Cutaway) is one
 *     switch away, and is what shows where the page has no 3D city yet;
 *   - beside it, what to do next, or whatever you clicked: the tenant, the
 *     empty space, the flats;
 *   - under it, the lease calendar with the loan's dates on the same line.
 *     Drag the date and the building shows what is still let on that day;
 *   - then the money, the debt and the address.
 *
 * The six answers are also the doors (ui-revamp/DESKS_CONCEPT.md). Click one
 * and the card beside the building shows the levers that move it (Bench.tsx),
 * each opening in place with what the change does before it is made. Every
 * desk works this way now (debt Debt.tsx, sale Sale.tsx, build Build.tsx,
 * history History.tsx, site Site.tsx); the classic drawer stays for the facts
 * and the full build desk.
 *
 * Display only. Every figure is the engine's (read.ts says which accessor),
 * and every action is the store's own, so nothing here can disagree with
 * another screen.
 */
import { demandNow } from "@/iface/gen/demand";
import { nativeReadsVersion, withReadStatus } from "@/iface/runtime";
import { cloneElement, memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as RMouseEvent, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useStore, type DesignPreview } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import type { GameState, BuiltClass, LOI } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { CREDIT_LABEL, START_YEAR } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { CLASS_LABEL } from "@/data/types";
import { resolveRec, marketAppraisal, scoreParts, scoreCard, buildingScore, recoveryOf, useRentPsfYr, ownedHoldingNoiYr, landValue, rentableRatio, plateOf, lotStatementYr, siteAtWork } from "@/iface/gen/value";
import { maxBuildable } from "@/iface/gen/dev";
import { loanLender } from "@/iface/gen/debt";
import { blockReport } from "@/iface/gen/demand";
import { renewalIntent, bumpOf, useVacantSf, minLettableSf, suiteFit } from "@/iface/gen/leasing";
import { supportableOcc } from "@/iface/gen/absorption";
import { submarkets, legVacancy, legRent, availability } from "@/iface/gen/space";
import { uses as usesOf, isMixedUse, mixName, districtLabel, useSf } from "@/iface/gen/mix";
import { usd, sf, cover } from "@/ui/format";
import { fundableNow } from "@/iface/gen/credit";
import { moneyInJob, returnsSoFar } from "@/ui/deedMarks";
import { Gloss } from "@/ui/Glossary";
import { letterRead } from "@/ui/panels/LoiNegotiate";
import { BizLink } from "@/ui/BizSheet";
import { ParcelPanel } from "@/ui/panels/ParcelDesk";
import { WorkoutDesk, WORKOUT_ID } from "@/ui/panels/PropertyDesks";
import { band, useLabel, occRead, occTitle, } from "@/ui/panels/shared";
import { readFile, samePick, outlookLine, outlookWhy, askGap, askGapWord, ASK_GAP_WARN, ASK_GAP_BAD, atMarketAsk, billWords, extendRead, longFor, whyNoSale, type FileRead, type Lens, type Move, type Pick, type BenchMode, type LeverKey } from "./read";
import { Bench, Short } from "./Bench";
import { StudioCtx, useStudio, useStudioCtx, BuildStage, BuildBench, previewOf } from "./Build";
import { HistCtx, useHistSel, HistoryStage, HistoryBench } from "./History";
import { SaidDidStrip } from "./SaidDid";
import { WhyButton } from "@/ui/WhyChain";
import { builtRecordOf } from "./said";
import { SiteCtx, useSiteSel, SiteStage, SiteBench, SiteLensCtl } from "./Site";
import { GODOT, siteWatch } from "@/godot/bridge";
import { WalkHere } from "@/ui/WalkDrop";
import SchemeViewer from "@/ui/panels/SchemeViewer";
import NativeSchemeViewer from "@/ui/panels/NativeSchemeViewer";
import { Cutaway, LotView, pickKey } from "./Cutaway";
import BuildingViewer, { canShowBuilding } from "./BuildingViewer";
import { leaseSkin, type LeaseSkin } from "./leaseTable";
import { Calendar } from "./Calendar";
import { JobCalendar } from "./JobCalendar";
import { JobStage, jobScheme } from "./JobStage";
import { designName } from "@/ui/kit/DesignPicker";
import { devUseLabel } from "@/ui/panels/shared";
import type { Development } from "@/shared/types/engine/types";
import { jobRead } from "./job";
import { StageSlot, STAGED } from "./Stage";
import { LENSES, legendFor, tenantFill } from "./colors";
import "./file.css";
import { propertyIncome } from "@/ui/panels/propertyIncome";
import { useNativeReads } from "@/state/nativeReads";
import { tenantTrade } from "@/ui/econView";

const pc0 = (x: number) => `${Math.round(x * 100)}%`;
const psf2 = (x: number) => `$${x.toFixed(2)}`;
const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const overUnder = (x: number) => `${Math.abs(x * 100).toFixed(0)}% ${x >= 0 ? "over" : "under"}`;
const signed = (x: number, digits = 0) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(digits)}%`;
const yrs = (months: number) => months >= 24 ? `${(months / 12).toFixed(1)} yrs` : `${Math.max(0, months)} mo`;
const points = (d: number) => { const n = Math.round(Math.abs(d)); return `${d > 0 ? "up" : "down"} ${n} point${n === 1 ? "" : "s"}`; };
const years = (n: number) => `${n} yr${n === 1 ? "" : "s"}`;

type DeskTab = "summary" | "money";
/** Open a bench, and a lever on it. */
type OpenBench = (mode: BenchMode, lever?: LeverKey) => void;
const DESK_TITLE: Record<DeskTab, string> = { summary: "Facts, position and tax", money: "Money" };


// HOW THE BUILDING IS SHOWN. The real building with its leases laid on the
// walls, the building alone, or the drawn diagram. The choice is kept.
type Show = "leases" | "skin" | "diagram";
const SHOWS: { key: Show; label: string; hint: string }[] = [
  { key: "leases", label: "Leases", hint: "The building, with every lease on its walls" },
  { key: "skin", label: "Building", hint: "The building as it stands. Point at a floor to see who holds it" },
  { key: "diagram", label: "Diagram", hint: "A plain drawing of the floors" },
];
const SHOW_KEY = "bw:fileview";
const savedShow = (): Show => {
  try { const v = localStorage.getItem(SHOW_KEY); if (v === "leases" || v === "skin" || v === "diagram") return v; } catch { /* private window */ }
  return "leases";
};

/** The settings the bench changes that the shared desk signature does not watch: without
 *  them a lever would keep its old reading after its own button was pressed. */
function benchSig(g: GameState | null | undefined, bbl: string): string {
  const h = g?.holdings[bbl];
  if (!g || !h) return "";
  const by = h.stanceBy ? Object.entries(h.stanceBy).map(([k, v]) => `${k}:${v}`).join(",") : "";
  const sp = h.specSuites ? `${h.specSuites.sf}:${h.specSuites.readyM}:${h.specSuites.use}` : "";
  return [h.autoLease ?? "", g.autoLeaseNew ?? "", JSON.stringify(h.autoCaps ?? ""), by, sp, h.flatsPricing ?? "", h.flatsFreeW ?? "", h.flatsRenew ?? ""].join("|");
}

export function PropertyFile({ bbl }: { bbl: string }) {
  useNativeReads();
  useStore((s) => benchSig(s.game, bbl));
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const rec = useMemo(() => resolveRec(parcels, game, bbl), [nativeReadsVersion(), parcels, game, bbl]);
  // THE WHOLE READ, ONCE PER CHANGE TO THIS DEED. `game` here is the held game:
  // it only changes when this building's picture (or the month) does.
  const f = useMemo(() => {
    const { value, placeholder } = withReadStatus(() => (rec ? readFile(game, parcels, rec, bbl) : null));
    return value && placeholder ? { ...value, unread: true } : value;
  }, [nativeReadsVersion(), game, parcels, rec, bbl]);
  const [lens, setLens] = useState<Lens>("use");
  const [pick, setPick] = useState<Pick | null>(null);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [desk, setDesk] = useState<DeskTab | null>(null);
  // the card beside the building: things to do, or a bench with one lever open
  const [bench, setBench] = useState<BenchMode>("todo");
  // the stage element a bench draws its picture into (Stage.tsx)
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [lever, setLever] = useState<LeverKey | null>(null);
  const openBench = useCallback<OpenBench>((mode, lv) => {
    setPick(null); setBench(mode); setLever(lv ?? null);
    // the building answers the question asked
    if (mode === "full") setLens("use"); else if (mode === "rent") setLens(lv === "renew" ? "expiry" : "rent");
    // opened from lower down the page: bring the panel up to where it opens
    requestAnimationFrame(() => {
      const el = document.querySelector(".pf-next-bench");
      if (el && el.getBoundingClientRect().top < 60) el.scrollIntoView({ block: "start", behavior: "smooth" });
      else if (el && el.getBoundingClientRect().top > window.innerHeight - 120) el.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }, []);
  const openDesk = useCallback((t: DeskTab) => setDesk(t), []);
  // THE BUILD STUDIO: one scheme, read once, for the stage and the card
  const studio = useStudio(game, parcels, bbl, bench === "build");
  const histSel = useHistSel();
  const siteSel = useSiteSel();
  // THE 3D MODEL STANDS BESIDE THE SECTION and is the KEPT scheme: it follows a
  // drag when the hand lets go, not on every move (BUILD_DESK_PLAN 2.4). A design
  // or a form pointed at is shown at once where Godot draws the model.
  const keptPreview = useRef<ReturnType<typeof previewOf>>(null);
  if (!studio || studio.fresh) keptPreview.current = null;
  else if (!studio.trying || (GODOT && studio.peeking)) keptPreview.current = previewOf(studio.d, bbl, game.month);
  const preview = keptPreview.current;
  const previewKey = JSON.stringify(preview);
  useEffect(() => {
    useStore.getState().setDesignPreview(preview);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);
  useEffect(() => () => useStore.getState().setDesignPreview(null), []);
  const [show, setShowRaw] = useState<Show>(savedShow);
  const setShow = (v: Show) => { setShowRaw(v); try { localStorage.setItem(SHOW_KEY, v); } catch { /* private window */ } };
  // the real building needs the page's own 3D city, and not for a lot the city cannot stand up
  const [no3d, setNo3d] = useState<string | null>(null);
  // both views show the building the city has, drawn by the city's own renderer, and BuildingViewer stands in for it
  const [noCity, setNoCity] = useState<string | null>(null);
  const asCity = GODOT && show !== "diagram" && noCity !== bbl;
  const bare = asCity && show === "skin";
  // (nothing is laid on it until the engine has said who holds what; while it reads that anew the last answer stays on)
  const lastLaid = useRef<{ bbl: string; skin: LeaseSkin } | null>(null);
  const laid = useMemo(() => {
    if (!asCity || !f?.built) return null;
    const was = lastLaid.current;
    if (f.unread) return was?.bbl === bbl && was.skin.n === Math.max(1, f.floors.length) ? was.skin : { n: f.floors.length, segs: [], keys: [] };
    const skin = leaseSkin(f, lens, asOf);
    lastLaid.current = { bbl, skin };
    return skin;
  }, [nativeReadsVersion(), asCity, f, bbl, lens, asOf]);
  // (the map's city comes up a moment after a game starts: watch for it)
  const [cityUp, setCityUp] = useState(canShowBuilding);
  useEffect(() => {
    if (cityUp) return;
    const id = window.setInterval(() => { if (canShowBuilding()) setCityUp(true); }, 700);
    return () => window.clearInterval(id);
  }, [cityUp]);
  const can3d = cityUp && canShowBuilding() && no3d !== bbl;
  const hotSink = useRef<((k: string | null) => void) | null>(null);
  // a different building is a different file
  // (a building site opens on its job: the job is what there is to read there, and To do is one step back)
  useEffect(() => { setPick(null); setAsOf(null); setDesk(null); setBench(siteJob(useStore.getState().game, bbl) ? "build" : "todo"); setLever(null); siteSel.setPick(null); siteSel.setJoins([]); }, [bbl]); // eslint-disable-line react-hooks/exhaustive-deps
  // a desk asked for by name from elsewhere ("Open the Build desk" on the map card): leasing and
  // operations are this file's benches, the rest open as its drawer
  const asked = useStore((s) => s.propertyTab);
  useEffect(() => {
    if (!asked) return;
    // a link inside the drawer opens a page behind it: the drawer gets out of the way
    setDesk(null);
    if (asked === "ops") openBench("building");
    else if (asked === "leasing") openBench("full");
    else if (asked === "ask") openBench("full", "ask");
    else if (asked === "money") { if (f?.leasedFee) setDesk("money"); else openBench("debt", f?.debt.facility ? "loan" : "refi"); }
    else if (asked === "deal") openBench("sale");
    else if (asked === "build") openBench("build");
    else if (asked === "history") openBench("history");
    // the building by name and nothing more: its To do list (a site with a job on it opens on the job)
    else openBench(siteJob(useStore.getState().game, bbl) ? "build" : "todo");
    useStore.setState({ propertyTab: null });
  }, [asked, openBench]); // eslint-disable-line react-hooks/exhaustive-deps
  // a lease that ended or a suite that filled is no longer something to hold open
  useEffect(() => {
    if (!f || !pick) return;
    if (pick.kind === "tenant" && !f.tenants[pick.idx]) setPick(null);
    if (pick.kind === "vacant" && !f.vac.some((v) => v.use === pick.use && v.vacant > 0.5)) setPick(null);
  }, [f, pick]);

  // CTRL+Z AND CTRL+Y at the Build desk (a box being typed in keeps its own)
  const steps = useRef(studio);
  steps.current = studio;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (k !== "z" && k !== "y") || !steps.current) return;
      const at = e.target as HTMLInputElement | null;
      if (at?.isContentEditable || at?.tagName === "TEXTAREA" || (at?.tagName === "INPUT" && at.type !== "range") || document.querySelector(".modal-backdrop")) return;
      const s = k === "y" || e.shiftKey ? steps.current.redo : steps.current.undo;
      e.preventDefault();
      s?.[1]();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  // THE BUILD DESK HAS THE WHOLE PAGE (file.css .pf-room): its bar stands in the page's head
  const [tools, setTools] = useState<HTMLElement | null>(null);
  useEffect(() => setTools(document.getElementById("page-tools")), []);

  // ESCAPE STEPS BACK ONE THING: the drawer, then the picked block, then the
  // open lever, then the scrubbed date. Only with none of those open does it reach the page (which
  // closes the file). A tenant's sheet or a card on top keeps its own Escape.
  const open = useRef({ desk, pick, asOf, lever, bench });
  open.current = { desk, pick, asOf, lever, bench };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (useStore.getState().bizFocus !== null || document.querySelector(".modal-backdrop")) return;
      const o = open.current;
      if (o.desk) setDesk(null);
      else if (o.pick) setPick(null);
      else if (o.lever) setLever(null);
      else if (o.bench !== "todo") setBench("todo");
      else if (o.asOf !== null) setAsOf(null);
      else return;
      e.stopImmediatePropagation();
      e.preventDefault();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  const root = useRef<HTMLDivElement | null>(null);
  const tip = useRef<HTMLDivElement | null>(null);
  const hot = useRef<string | null>(null);
  const fRef = useRef(f);
  fRef.current = f;
  // HOVER NEVER RE-RENDERS. The lit block, its row on the calendar and the
  // tooltip are set on the DOM directly, so moving the pointer across a
  // forty-storey roll costs a class toggle, not a redraw.
  const setHot = useCallback((k: string | null) => {
    if (k === hot.current) return;
    hot.current = k;
    hotSink.current?.(k);
    const el = root.current;
    if (!el) return;
    el.querySelectorAll(".pf-hot").forEach((e) => e.classList.remove("pf-hot"));
    const t = tip.current;
    if (!k) { if (t) t.style.display = "none"; return; }
    el.querySelectorAll(`[data-k="${k}"]`).forEach((e) => e.classList.add("pf-hot"));
    const lines = tipFor(fRef.current, k);
    if (t && lines) {
      (t.children[0] as HTMLElement).textContent = lines[0];
      (t.children[1] as HTMLElement).textContent = lines[1];
      (t.children[2] as HTMLElement).textContent = lines[2];
      t.style.display = "block";
    }
  }, []);
  const keyAt = (e: RMouseEvent) => (e.target as Element).closest?.("[data-k]")?.getAttribute("data-k") ?? null;
  const onMove = (e: RMouseEvent) => {
    setHot(keyAt(e));
    const t = tip.current;
    if (t && hot.current) {
      const right = e.clientX > window.innerWidth - 300;
      t.style.left = `${right ? e.clientX - 14 : e.clientX + 14}px`;
      t.style.top = `${e.clientY + 16}px`;
      t.style.transform = right ? "translateX(-100%)" : "";
    }
  };
  const onClick = (e: RMouseEvent) => {
    const k = keyAt(e);
    if (!k) return;
    const p: Pick = k === "flats" ? { kind: "flats" } : k.startsWith("v:") ? { kind: "vacant", use: k.slice(2) as "office" } : { kind: "tenant", idx: Number(k.slice(1)) };
    setPick((cur) => (samePick(cur, p) ? null : p));
  };

  // a bench that draws its own picture has the stage (Stage.tsx)
  const staged = STAGED.has(bench) && !pick && !(bench === "sale" && f && !f.h.sale && whyNoSale(game, bbl, f.h));
  // with the early-renewal lever open the calendar sketches each lease out to where it would run
  const showGhosts = bench === "rent" && lever === "renew" && !pick;
  const ghosts = useMemo(() => {
    if (!f || !showGhosts) return null;
    const m = new Map<number, number>();
    for (const x of f.tenants) if (x.extend) m.set(x.idx, x.extend.newEndM);
    return m;
  }, [nativeReadsVersion(), f, showGhosts]);

  // (a deed just bought: the engine has not answered yet)
  if (!rec || !f) return <div className="hint">{game.holdings[bbl] ? "Opening your lot…" : "Nothing to show for this lot."}</div>;
  const doMove = (m: Move) => {
    const a = m.act;
    const st = useStore.getState();
    if (a.kind === "workout") document.getElementById(WORKOUT_ID)?.scrollIntoView({ block: "start", behavior: "smooth" });
    else if (a.kind === "bench") openBench(a.mode, a.lever);
    else if (a.kind === "pick") setPick(a.pick);
    else if (a.kind === "lens") { setLens(a.lens); setPick(null); }
    else if (a.kind === "extend") st.extendLease(bbl, a.idx);
    else if (a.kind === "appeal") st.appealTax(bbl);
    else if (a.kind === "loi") { st.setLoiFocus(a.id); st.setPage("deals"); }
  };
  const dev = game.developments[bbl];
  const builtRec = builtRecordOf(game, bbl);
  const gl = game.groundLeases?.[bbl];
  const lesseeBuilt = f.leasedFee && gl ? (game.built?.[bbl]?.bldgArea ?? gl.sf ?? 0) : 0;
  const uses = f.built ? usesOf(rec) : [];
  const room = !!studio && bench === "build" && !pick;
  // a job under way keeps the desk's page: the building it will be, its drawing and its figures
  const job = !!dev && !f.built && bench === "build" && !pick;

  return (
    <StudioCtx.Provider value={studio}>
    <HistCtx.Provider value={histSel}>
    <SiteCtx.Provider value={siteSel}>
    <StageSlot.Provider value={slot}>
    <div className={"pf" + (room ? " pf-room" : job ? " pf-room pf-room-job" : "")} ref={root} onMouseMove={onMove} onMouseLeave={() => setHot(null)}>
      {room ? <>
        {tools ? createPortal(<RoomBar f={f} game={game} onBench={openBench} />, tools) : null}
        <BuildStage game={game} parcels={parcels} bbl={bbl} onSite={() => openBench("site", "assemble")}
          model={GODOT || can3d ? (look) => <SchemeViewer height="100%" hold={studio.trying && !studio.peeking} {...look} /> : undefined} />
        {!studio.fresh && <div className="pf-room-money"><BuildBench f={f} game={game} parcels={parcels} lever={lever} setLever={setLever} onDesk={() => openDesk("summary")} onSite={() => openBench("site", "assemble")} onBench={openBench} /></div>}
      </> : job ? <>
        {tools ? createPortal(<RoomBar f={f} game={game} onBench={openBench} />, tools) : null}
        <JobStage dev={dev} rec={rec} done={jobRead(game, parcels, dev).done} room
          head={<BrokeGround dev={dev} month={game.month} />} under={<JobCalendar j={jobRead(game, parcels, dev)} month={game.month} narrow />}
          model={GODOT || can3d ? <SchemeViewer height="100%" scheme={jobScheme(dev, rec)} title={designName(dev.design ?? {})} /> : undefined} />
        <div className="pf-room-money"><BuildBench f={f} game={game} parcels={parcels} lever={lever} setLever={setLever} onDesk={() => openDesk("summary")} onBench={openBench} /></div>
      </> : <>
      <IdentityM f={f} game={game} />
      <WorkoutDesk bbl={bbl} />
      <VitalsM f={f} game={game} parcels={parcels} onDesk={openDesk} onBench={openBench} bench={pick ? "todo" : bench} />

      <div className={"pf-main" + (dev && !f.built && !staged ? " pf-main-studio" : "")}>
        <div className={"pf-stage" + (staged ? " pf-stage-benched" : "")} onClick={onClick}>
          {/* A STAGED BENCH DRAWS IN THE SLOT, and the building stays mounted
              under it, hidden: coming back to it shows the last frame at once
              instead of "Raising the building…" while three.js rebuilds it
              (UI_IMPROVEMENTS_PLAN §6). */}
          {staged && <div className="pf-stage-slot" ref={setSlot} />}
          {staged && !f.built ? null : bench === "site" ? (
            <>
              <div className="pf-stage-bar"><span className="pf-stage-t">The block</span><SiteLensCtl /></div>
              <SiteStage bbl={f.bbl} game={game} parcels={parcels} />
            </>
          ) : bench === "history" ? (
            <>
              <div className="pf-stage-bar"><span className="pf-stage-t">The story</span></div>
              <HistoryStage f={f} game={game} />
            </>
          ) : f.built ? (
            <div className={"pf-stage-keep" + (staged ? " pf-stage-hid" : "")} aria-hidden={staged || undefined}>
              <div className="pf-stage-bar">
                <div className="pf-seg-ctl" role="tablist" aria-label="Colour the building by">
                  {LENSES.map((l) => (
                    <button key={l.key} type="button" role="tab" aria-selected={lens === l.key && !bare} title={l.hint}
                      className={"pf-seg-btn" + (lens === l.key && !bare ? " on" : "")}
                      onClick={(e) => { e.stopPropagation(); setLens(l.key); if (bare) setShow("leases"); }}>{l.label}</button>
                  ))}
                </div>
                {asOf !== null && <span className="pf-asof">as of {monthLabel(asOf)}</span>}
                {can3d && (
                  <div className="pf-seg-ctl pf-show" role="tablist" aria-label="Show the building as">
                    {SHOWS.map((v) => (
                      <button key={v.key} type="button" role="tab" aria-selected={show === v.key} title={v.hint}
                        className={"pf-seg-btn" + (show === v.key ? " on" : "")} onClick={(e) => { e.stopPropagation(); setShow(v.key); }}>{v.label}</button>
                    ))}
                  </div>
                )}
              </div>
              {can3d && laid
                ? <div className="pf-3d"><NativeSchemeViewer height="100%" onFailure={() => setNoCity(bbl)}
                    scheme={{ bbl, use: rec!.class as DesignPreview["use"], floors: f.floors.length, cov: 0.78, design: {}, year: rec!.yearBuilt, stands: true }}
                    leases={{ ...laid, all: !bare, pick: pickKey(pick), hotSink }} /></div>
                : can3d && show !== "diagram"
                ? <BuildingViewer f={f} lens={lens} asOf={asOf} pick={pick} leases={show === "leases"} hotSink={hotSink} onFail={() => setNo3d(bbl)} />
                : <Cutaway f={f} lens={lens} asOf={asOf} pick={pick} />}
              {!(can3d && bare) && <div className="pf-legend">
                {legendFor(lens, uses).map((l) => <span key={l.label}><i style={{ background: l.color }} />{l.label}</span>)}
                {f.vac.some((v) => v.vacant > 0.5) && <span><i className="pf-lg-vacant" />empty</span>}
                {f.vac.some((v) => v.turning > 0.5) && <span><i className="pf-lg-turning" />being made ready</span>}
                {f.vac.some((v) => v.dead > 0.5) && <span title="A remainder smaller than any tenant in this market takes"><i className="pf-lg-dead" />too small to let</span>}
                {f.flats && f.flats.leased < f.flats.total && <span><i className="pf-lg-flat" />empty flat</span>}
                {asOf !== null && <span><i className="pf-lg-gone" />lease ended by then</span>}
              </div>}
            </div>
          ) : dev ? (
            <>
              <div className="pf-stage-bar"><span className="pf-stage-t">The building</span></div>
              <JobStage dev={dev} rec={rec} done={jobRead(game, parcels, dev).done}
                model={GODOT || can3d ? <SchemeViewer height="100%" scheme={jobScheme(dev, rec)} /> : undefined} />
            </>
          ) : (
            <LotView f={f} lessee={lesseeBuilt > 0 && gl ? { floors: gl.floors ?? game.built?.[bbl]?.floors ?? 1, sf: lesseeBuilt } : null} />
          )}
        </div>
        <div className="pf-side-col">
          <Inspector f={f} game={game} parcels={parcels} pick={pick} setPick={setPick} doMove={doMove} onBench={openBench}
            bench={f.built || bench === "debt" || bench === "sale" || bench === "build" || bench === "history" || bench === "site" ? bench : "todo"} onDesk={openDesk} lever={lever} setLever={setLever} setLens={setLens} />
          <div className="pf-desks pf-desks-bar">
            <button type="button" className={"btn btn-sm" + (bench === "build" ? " on" : "")} onClick={() => openBench(bench === "build" ? "todo" : "build")}>{f.built ? "Convert" : "Build"}</button>
            <button type="button" className={"btn btn-sm" + (bench === "site" ? " on" : "")} onClick={() => openBench(bench === "site" ? "todo" : "site")}>Site &amp; assembly</button>
            <button type="button" className={"btn btn-sm" + (bench === "history" ? " on" : "")} onClick={() => openBench(bench === "history" ? "todo" : "history")}>History</button>
          </div>
          {f.tenants.length > 0 && <Roster f={f} lens={lens} pick={pick} onClick={onClick} />}
        </div>
      </div>

      {dev && !f.built ? <JobCalendar j={jobRead(game, parcels, dev)} month={game.month} />
        : (f.built || f.pins.length > 0) && (
          // a lease's row picks it, as its block of the building does (the flats' row said "Click for the flats" and nothing listened)
          <div onClick={(e) => { if ((e.target as Element).closest?.(".pf-cal-row[data-k]")) onClick(e); }}>
            <Calendar f={f} lens={lens} asOf={asOf} setAsOf={setAsOf} pick={pick} ghosts={ghosts} />
          </div>
        )}

      {f.built && builtRec && <SaidDidStrip game={game} parcels={parcels} r={builtRec} />}

      <div className="pf-ledgers" onClick={onClick}>
        <IncomeCardM f={f} game={game} parcels={parcels} />
        <DebtCardM f={f} game={game} parcels={parcels} onBench={openBench} />
        <PlaceCardM f={f} game={game} parcels={parcels} />
      </div>
      </>}

      <div className="pf-tip" ref={tip}><b /><span /><em /></div>
      {desk && <DeskDrawer tab={desk} onClose={() => setDesk(null)} onTab={setDesk} f={f} onEmpty={() => { setDesk(null); openBench("full", "empty"); }} />}
    </div>
    </StageSlot.Provider>
    </SiteCtx.Provider>
    </HistCtx.Provider>
    </StudioCtx.Provider>
  );
}

/** Three short lines for the block under the pointer. */
function tipFor(f: FileRead | null, k: string): [string, string, string] | null {
  if (!f) return null;
  if (k === "flats" && f.flats) {
    return [`Flats · ${f.flats.leased} of ${f.flats.total} let`, `${usd(f.flats.roll * f.flats.unitSf / 12)}/mo each, on average`, "Click for the flats"];
  }
  if (k.startsWith("v:")) {
    const v = f.vac.find((x) => x.use === k.slice(2));
    if (!v) return null;
    return [`Empty ${v.use} · ${sf(Math.round(v.vacant))}`, `Asking ${psf2(v.ask)} · market rent ${psf2(v.mkt)}`,
      v.onMarketM !== null && v.onMarketM > 0 ? `${v.onMarketM} mo on the market` : "Click for the space"];
  }
  const x = f.tenants[Number(k.slice(1))];
  if (!x) return null;
  return [
    `${x.t.name} · ${CREDIT_LABEL[x.t.credit]} credit`,
    `${sf(Math.round(x.t.sf))} at ${psf2(x.t.rentPsf)} · ${Math.abs(x.vs) < 0.005 ? "at market" : `${overUnder(x.vs)} the market`}`,
    `Ends ${monthLabel(x.t.endM)} · ${yrs(x.monthsLeft)} left`,
  ];
}

// ---------------------------------------------------------------- the header

/** The deed in a few words. */
function factsOf(f: FileRead, game: GameState): string[] {
  const { rec, h, bbl } = f;
  const year = START_YEAR + Math.floor(game.month / 12);
  const facts: string[] = [];
  if (f.built) {
    const what = isMixedUse(rec) ? mixName(rec) : useLabel(rec);
    facts.push(what.charAt(0).toUpperCase() + what.slice(1));
    facts.push(`${rec.floors} floor${rec.floors === 1 ? "" : "s"}`, `${sf(rec.bldgArea)} gross`, year > rec.yearBuilt ? `built ${rec.yearBuilt} (${years(year - rec.yearBuilt)} old)` : `built ${rec.yearBuilt}`);
  } else {
    // a lot with a job on it is a building site, not vacant land (BUILD_DESK_PLAN 0.2)
    facts.push(f.leasedFee ? "Land leased out" : game.developments[bbl] ? "Building site" : "Vacant land", `${sf(rec.lotArea)} lot`);
  }
  facts.push(districtLabel(rec), `held since ${monthLabel(h.boughtM)}`);
  return facts.filter(Boolean);
}

/** THE BUILD DESK'S BAR, in the page's own head: back to the lot, what the lot is, and what undoes the last change. */
/** What the player has just set going, or how far along it is. */
function BrokeGround({ dev, month }: { dev: Development; month: number }) {
  const what = `${dev.floors} ${dev.floors === 1 ? "floor" : "floors"} of ${devUseLabel(dev.use).toLowerCase()}`, left = dev.deliverM - month;
  return (
    <div className="pf-broke">
      <b>{month === dev.startM ? "You broke ground today" : left > 0 ? `${left} ${left === 1 ? "month" : "months"} to go` : "Opening now"}</b>
      <span>{what[0].toUpperCase() + what.slice(1)}, opening in {monthLabel(dev.deliverM)}. The picture is how it will look.</span>
      <button type="button" className="btn btn-buy" onClick={() => { useStore.getState().focus(dev.bbl, true); if (GODOT && dev.shell === undefined) siteWatch.start(dev.bbl); }}>⌖ Watch it rise on the map</button>
    </div>
  );
}

function RoomBar({ f, game, onBench }: { f: FileRead; game: GameState; onBench: OpenBench }) {
  useNativeReads();
  const st = useStudioCtx();
  const urgent = f.moves.filter((m) => m.tone === "urgent").length;
  const step = (which: "undo" | "redo") => {
    const s = st?.[which], name = which === "undo" ? "Undo" : "Redo";
    return <button type="button" className="btn btn-sm" disabled={!s} aria-label={s ? `${name}: ${s[0]}` : name} title={s ? `${which === "undo" ? "Take back" : "Put back"} the last change (${s[0]}) · Ctrl+${which === "undo" ? "Z" : "Y"}` : `Nothing to ${which}`} onClick={() => s?.[1]()}>
      <span aria-hidden>{which === "undo" ? "↶" : "↷"}</span> {name}</button>;
  };
  return (
    <>
      <button type="button" className={"btn btn-sm" + (urgent > 0 ? " pf-todo-urgent" : "")} onClick={() => onBench("todo")} title="The lot's file: its value, its loan, a sale, and what there is to do">
        ‹ The lot{f.moves.length > 0 && <span className={"pf-count" + (urgent > 0 ? "" : " pf-count-calm")}>{f.moves.length} to do</span>}</button>
      <span className="pf-room-facts">{factsOf(f, game).join(" · ")}</span>
      <span className="pf-room-acts">
        {st && <>{step("undo")}{step("redo")}</>}
        <button type="button" className="btn btn-sm" title="The lots around it: join one to this site" onClick={() => onBench("site")}>Nearby lots</button>
        <button type="button" className="btn btn-sm" title="Show it on the map" onClick={() => useStore.getState().focus(f.bbl, true)}>⌖ Map</button>
        <WalkHere bbl={f.bbl} />
      </span>
    </>
  );
}

function IdentityRaw({ f, game }: { f: FileRead; game: GameState }) {
  useNativeReads();
  const { h, bbl } = f;
  const facts = factsOf(f, game);
  return (
    <div className="pf-id">
      <div className="pf-id-facts">
        {h.sale && <span className="pf-chip pf-chip-sale">Listed · {usd(h.sale.ask)}</span>}
        {h.renovatingUntilM !== undefined && game.month < h.renovatingUntilM && <span className="pf-chip pf-chip-work">Renovating to {monthLabel(h.renovatingUntilM)}</span>}
        {game.developments[bbl] && <span className="pf-chip pf-chip-work">Under construction</span>}
        {h.loan?.sweep && <span className="pf-chip pf-chip-bad">Cash sweep</span>}
        {game.landmarks?.[bbl] !== undefined && <span className="pf-chip">Landmark</span>}
        {game.landmarkCalendar?.[bbl] && <span className="pf-chip" title="A landmark can never be demolished or enlarged. You can contest it under Site & assembly, Zoning.">Landmark vote {monthLabel(game.landmarkCalendar[bbl].voteM)}</span>}
        {facts.map((x, i) => <span key={i} className="pf-fact">{x}</span>)}
      </div>
      <div className="pf-id-btns">
        <button type="button" className="btn btn-sm" title="Show it on the map" onClick={() => useStore.getState().focus(bbl, true)}>⌖ Map</button>
        <WalkHere bbl={bbl} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- six answers

function Ring({ v, bad }: { v: number; bad?: boolean }) {
  const r = 17, c = 2 * Math.PI * r;
  return (
    <svg className="pf-ring" viewBox="0 0 44 44" aria-hidden>
      <circle cx="22" cy="22" r={r} className="pf-ring-bg" />
      <circle cx="22" cy="22" r={r} className={"pf-ring-fg" + (bad ? " pf-ring-bad" : "")}
        strokeDasharray={`${(Math.max(0, Math.min(1, v)) * c).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 22 22)" />
    </svg>
  );
}

/** A value against a line it is tested against. `lo` true: under the line is the bad side. */
function Meter({ v, mark, max, bad, label }: { v: number; mark?: number | null; max: number; bad?: boolean; label?: string }) {
  const w = (x: number) => `${(Math.max(0, Math.min(1, x / max)) * 100).toFixed(1)}%`;
  return (
    <div className="pf-meter" title={label}>
      <div className={"pf-meter-fill" + (bad ? " pf-meter-bad" : "")} style={{ width: w(v) }} />
      {mark !== undefined && mark !== null && <div className="pf-meter-mark" style={{ left: w(mark) }} />}
    </div>
  );
}

/** The last few years of a recorded series, as a line. */
function Spark({ pts }: { pts: number[] }) {
  if (pts.length < 3) return null;
  const lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || 1;
  const d = pts.map((p, i) => `${((i / (pts.length - 1)) * 60).toFixed(1)},${(16 - ((p - lo) / span) * 14).toFixed(1)}`).join(" ");
  return <svg className="pf-spark" viewBox="0 0 60 18" aria-hidden><polyline points={d} /></svg>;
}

export function Vital({ q, k, v, sub, bad, warn, title, children, onClick, door, on }: {
  q: string; k: ReactNode; v: ReactNode; sub?: ReactNode; bad?: boolean; warn?: boolean; title?: string; children?: ReactNode; onClick?: () => void;
  /** what a click opens, in a word */
  door?: string; on?: boolean;
}) {
  return (
    <div className={"pf-vital" + (onClick ? " pf-vital-btn" : "") + (on ? " on" : "")} title={title} onClick={onClick}
      role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined} aria-pressed={onClick ? !!on : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } } : undefined}>
      <div className="pf-vital-q"><span>{q}</span>{door && <em className="pf-vital-door">{door} <i aria-hidden>›</i></em>}</div>
      <div className="pf-vital-row">
        <div>
          <div className={"pf-vital-v" + (bad ? " pf-bad" : warn ? " pf-warn" : "")}>{v}</div>
          <div className="pf-vital-k">{k}</div>
        </div>
        {children}
      </div>
      {sub && <div className="pf-vital-sub">{sub}</div>}
    </div>
  );
}

function VitalsRaw({ f, game, parcels, onDesk, onBench, bench }: {
  f: FileRead; game: GameState; parcels: ParcelTable; onDesk: (t: DeskTab) => void; onBench: OpenBench; bench: BenchMode;
}) {
  useNativeReads();
  // a second click on the open answer puts the card back to the list of things to do
  const door = (m: BenchMode) => () => onBench(bench === m ? "todo" : m);
  const { rec, h, bbl, memo: m, debt } = f;
  const best = maxBuildable(rec);
  const value = m ? m.value : marketAppraisal(game, rec, bbl, h.condition, parcels);
  const br = blockReport(game, parcels, rec.block);
  const drift = br?.drift ?? 0;
  const sp = scoreParts(rec, game.econ, undefined, h.condIdx);
  const b = f.built ? (sp.building ?? buildingScore(rec, { condIdx: h.condIdx }, game)) : null;
  const hist = h.hist ?? [];
  // a lot's NOI is the one the ledger books every month (holdingNOIYr): the car park's takings less the tax and insurance;
  // a lot with ground broken on it takes nothing (value.ts siteAtWork)
  const onSite = !m && !f.leasedFee && siteAtWork(game, bbl);
  const noi = m ? m.noi : ownedHoldingNoiYr(game, parcels, h);
  const cf = noi - debt.dsYr;
  const debtAll = debt.balance + debt.mezz + debt.facility;
  const job = game.developments[bbl];
  const inJob = moneyInJob(game, bbl);
  const equity = (value + inJob - debtAll) * (1 - (h.jv?.share ?? 0));
  const r = m?.roll ? occRead(rec, m.roll) : null;
  const mtm = m && m.inPlaceRent !== null && m.marketOnLet ? m.inPlaceRent / m.marketOnLet - 1 : null;
  const gapAsk = askGap(f);
  const cost = h.costBasis + inJob;
  const gain = h.costBasis > 0 ? (value + inJob) / cost - 1 : null;
  // WHICH NUMBER NET WORTH CARRIES (playtest O8, 2026-12-10: a lot read "Value
  // $2.03M" beside "Land value $1.16M" with nothing saying which counts). Value
  // is the appraisal of record (value.ts ownedHoldingValueFromRec): struck each
  // January and held all year, a deed bought since carried at what it cost
  // until its first January. Land value is today's live read of the dirt
  // (landValue), the number January's appraisal will strike on a plain lot.
  const atCost = h.yrApprY === undefined && h.costBasis > 0;
  const basis = atCost ? "at what it cost" : "valued in January";
  const equityWord = h.fundOwned ? "the fund's equity" : "your equity";
  const landNow = landValue(rec, game.econ);
  const noSale = whyNoSale(game, bbl, h);
  return (
    <div className="pf-vitals">
      <Vital q="Value" door={h.sale ? "Sale" : noSale ? undefined : "Sell"} on={bench === "sale"} onClick={noSale && !h.sale ? undefined : door("sale")} k={inJob > 0 ? `${m ? "building" : "land"} ${usd(value)} + ${usd(inJob)} in the job` : m ? `${basis} · $${Math.round(value / Math.max(1, rec.bldgArea)).toLocaleString()}/sf · ${m.noi > 0 ? `${((m.noi / Math.max(1, value)) * 100).toFixed(1)}% cap rate` : "no income"}` : `in net worth · ${basis}`}
        v={usd(value + inJob)} title={`Appraised value: what net worth and a sale read. ${atCost ? "Bought this year, so it stands at what it cost, closing costs included, until January's appraisal" : "Done each January and kept all year"}. An appraiser could say ${band(bbl, value)}.${inJob > 0 ? " Money spent on the job counts at what it cost until the building opens." : ""}${m && m.noi > 0 && !inJob ? " The cap rate is a year's NOI over the value." : ""}${noSale ? ` ${noSale}` : ""}`}
        sub={gain !== null ? <>{signed(gain)} on {usd(cost)} cost · {equityWord} {usd(equity)}</> : <>{equityWord} {usd(equity)}</>} />
      <Vital q="NOI" door={m ? "Income" : undefined} on={bench === "earn"} onClick={m ? door("earn") : undefined} k={m ? "a year, on today's leases" : f.leasedFee ? "ground rent a year" : onSite ? "a year, as a building site" : "a year, as a car park"}
        v={usd(noi)} bad={noi < 0}
        title={m ? "Net operating income: the rent in today's leases less running costs and property tax. Loan payments are not taken off." : f.leasedFee ? "The ground rent. Whoever leases the land pays the tax and runs the building." : onSite ? "A building site earns nothing: this is the property tax and the insurance on the land, which stay yours while the job runs." : "The lot runs as a surface car park while it waits: its takings, less the property tax and insurance on the lot."}
        sub={debt.dsYr > 0 ? <><span className={cf < 0 ? "pf-bad" : ""}>{usd(cf)}</span> after {usd(debt.dsYr)} of loan payments</> : m ? "no loan payments: all of it is yours" : undefined}>
        {m && <Spark pts={hist.slice(-20).map((x) => x[3])} />}
      </Vital>
      {m ? (
        <Vital q="Occupancy" door="Leasing" on={bench === "full"} onClick={door("full")} k={r?.fullyLet ? "fully let" : `${sf(Math.round(m.rentable * (r?.occ ?? m.occ)))} of ${sf(m.rentable)}`}
          v={r?.fullyLet ? "100%" : pc0(m.occ)} warn={m.occ < 0.75} title={r ? occTitle(r) : undefined}
          sub={m.waltYrs !== null ? <><Gloss term="WALT">WALT</Gloss> <b className={m.waltYrs < 3 ? "pf-warn" : ""}>{m.waltYrs.toFixed(1)} yrs</b> · {f.tenants.length} lease{f.tenants.length === 1 ? "" : "s"}</> : f.flats ? "flats let on yearly leases" : "no leases in place"}>
          <Ring v={m.occ} bad={m.occ < 0.75} />
        </Vital>
      ) : (
        <Vital q="What pays best here" door={f.leasedFee ? undefined : "Build"} on={bench === "build"} onClick={f.leasedFee ? undefined : door("build")} k="at today's rents and costs" v={best.gsf > 0 ? sf(best.gsf) : "none pays"}
          title="The building a builder would put up on this lot at today's rents and costs. You may build taller or lower: only the cost, and what the space lets for, will stop you."
          sub={best.gsf > 0 ? `${best.floors} floor${best.floors === 1 ? "" : "s"}` : undefined} />
      )}
      {m ? (
        <Vital q="Rent vs market" door="Rents" on={bench === "rent"} onClick={door("rent")} k={m.inPlaceRent !== null ? `/sf paid today · market rent ${psf2(m.marketOnLet ?? m.marketRent)}` : "/sf market rent · nothing let"}
          v={psf2(m.inPlaceRent ?? m.marketRent)} warn={mtm !== null && mtm > 0.1}
          title="What tenants here pay on average, against what the same space would sign at today after free rent and fit-out. The gap is the income you stand to gain or lose as leases end."
          sub={<>{mtm === null ? null : Math.abs(mtm) < 0.005 ? "at market" : mtm < 0 ? <><b>{pc0(-mtm)} under</b>: income to come as leases end</> : <><b>{pc0(mtm)} over</b>: at risk as leases end</>}
            {gapAsk && Math.abs(gapAsk.gap) > ASK_GAP_WARN && !(gapAsk.gap > 0 && atMarketAsk(h, gapAsk.use)) && <>{mtm !== null ? " · " : ""}ask <b className={Math.abs(gapAsk.gap) > ASK_GAP_BAD ? "pf-bad" : "pf-warn"}>{askGapWord(gapAsk.gap)}</b></>}</>}>
          {mtm !== null && (
            <div className="pf-bullet" aria-hidden>
              <div className="pf-bullet-mid" />
              <div className={"pf-bullet-dot" + (mtm > 0.03 ? " over" : mtm < -0.03 ? " under" : "")} style={{ left: `${(50 + Math.max(-0.3, Math.min(0.3, mtm)) / 0.3 * 46).toFixed(1)}%` }} />
            </div>
          )}
        </Vital>
      ) : (
        <Vital q="Land value" door="Site" on={bench === "site"} onClick={door("site")} k={usd(landNow) === usd(value) ? "today · the same as Value" : "today · net worth counts Value"} v={usd(landNow)}
          title={`What the lot would fetch today: its car park income, the right to build on it, and what lots nearby sold for. Net worth counts Value, not this${job || f.leasedFee ? "" : "; next January's appraisal moves Value to it"}.`}
          sub={`$${Math.round(landNow / Math.max(1, rec.lotArea)).toLocaleString()}/sf of lot`} />
      )}
      {job && !h.loan ? (
        // THE JOB'S LOAN IS THE DEED'S DEBT while it builds: what the lender has funded of what it promised
        <Vital q="Debt" k={job.commitment > 0 ? `${job.ratePct.toFixed(2)}% construction loan` : "built with your equity"}
          v={job.commitment > 0 ? usd(job.loanBalance) : "No loan"}
          title={job.commitment > 0 ? "Your money goes in first; then the lender pays for the work as it is done. Interest on what is drawn comes out of a reserve inside the loan." : "No construction loan on this job: you pay the builder."}
          sub={job.commitment > 0 ? <>drawn of {usd(job.commitment)}{job.lender ? ` · ${job.lender}` : ""}</> : "nothing borrowed on the job"}>
          {job.commitment > 0 && <div className="pf-vital-meter"><Meter v={job.loanBalance} max={Math.max(1, job.commitment)} /></div>}
        </Vital>
      ) : (
        <Vital q="Debt" door="Manage" on={bench === "debt"} onClick={f.leasedFee ? () => onDesk("money") : door("debt")}
          k={h.loan ? `${h.loan.ratePct.toFixed(2)}% ${(h.loan.floating ?? h.loan.product === "float") ? "floating" : "fixed"}${debt.dscr === null ? "" : debt.dscr > 0 ? ` · coverage ${cover(debt.dscr)}` : " · lost money last year"}` : debt.facility > 0 ? "its share of the portfolio facility" : "nothing borrowed on it"}
          v={debtAll > 0 ? usd(debtAll) : "No debt"}
          bad={debt.sweep || (debt.dscr !== null && debt.minDscr !== null && debt.dscr < debt.minDscr && !!h.loan && game.month >= (h.loan.holidayUntilM ?? h.loan.originM + 12))}
          title={h.loan ? "Everything borrowed against this building. Coverage (DSCR) is the last 12 months' NOI over a year of loan payments; the line on the bar is the least the loan allows." : debt.facility > 0 ? "One loan over several of your buildings. Its balance and payments are shared out by what each building is worth." : "Nothing is borrowed against this building."}
          sub={h.loan ? <>
            {debt.dscr !== null && debt.minDscr !== null && <>needs {debt.minDscr.toFixed(2)}× · </>}
            {debt.ltv !== null && <span title="The loan over the lender's own appraisal, done at closing and again once a year. The Value tile can differ.">{pc0(debt.ltv)} of the lender's {usd(debt.lenderV ?? 0)} appraisal · </span>}
            <span className={debt.monthsToMaturity !== null && debt.monthsToMaturity <= 12 ? "pf-warn" : ""}>{(debt.monthsToMaturity ?? 0) > 0 ? `due in ${yrs(debt.monthsToMaturity!)}` : "due now"}</span>
          </> : debt.facility > 0 && game.facility ? <>one loan over {game.facility.bbls.length} buildings · due {monthLabel(game.facility.maturityM)}</> : "lenders will quote on it"}>
          {h.loan && debt.dscr !== null && debt.minDscr !== null && (
            <div className="pf-vital-meter"><Meter v={debt.dscr} mark={debt.minDscr} max={Math.max(2.5, debt.dscr * 1.1)} bad={debt.dscr < debt.minDscr} /></div>
          )}
        </Vital>
      )}
      <Vital q={b ? "Building" : "Demand"} door={b ? "Manage" : undefined} on={bench === "building"} onClick={b ? door("building") : undefined} k={b ? `Class ${b.grade} · ${h.condition}` : "live demand, as on the map"} v={b ? `${sp.score}` : `${Math.round(demandNow(game, rec))}`}
        title={`Tenant score ${sp.score}/100: location ${sp.location}${b ? `, building ${b.score}` : ""}. Demand at this address ${Math.round(demandNow(game, rec))}/100 (the map's Demand lens and hover read the same).`}
        sub={Math.abs(drift) >= 0.5
          ? <>demand <span className={drift > 0 ? "pf-good" : "pf-warn"}>{points(drift)}</span> since {START_YEAR}</>
          : `demand steady since ${START_YEAR}`}>
        <div className="pf-score" aria-hidden><div style={{ height: `${Math.max(4, Math.min(100, sp.score))}%` }} /></div>
      </Vital>
    </div>
  );
}

// ---------------------------------------------------------------- the side column

function KV({ rows }: { rows: ([ReactNode, ReactNode, { bad?: boolean; warn?: boolean; strong?: boolean; title?: string }?] | null | false | undefined | 0 | "")[] }) {
  return (
    <div className="pf-kv">
      {rows.filter(Boolean).map((r, i) => {
        const [k, v, o] = r as [ReactNode, ReactNode, { bad?: boolean; warn?: boolean; strong?: boolean; title?: string }?];
        return (
          <div key={i} className="pf-kv-row" title={o?.title}>
            <span className="pf-kv-k">{k}</span>
            <span className={"pf-kv-v" + (o?.bad ? " pf-bad" : o?.warn ? " pf-warn" : "") + (o?.strong ? " pf-strong" : "")}>{v}</span>
          </div>
        );
      })}
    </div>
  );
}

/** WHO IS HERE: the roll as a list, biggest rent first; the column heads sort
 *  it by tenant, size, rent a foot or expiry. A row lights its block of the
 *  building and its bar on the calendar; a click opens the lease. */
type RosterSort = "rent" | "name" | "sf" | "psf" | "end";
const ROSTER_SORT: Record<RosterSort, (a: FileRead["tenants"][number], b: FileRead["tenants"][number]) => number> = {
  rent: (a, b) => b.rentYr - a.rentYr,
  name: (a, b) => a.t.name.localeCompare(b.t.name),
  sf: (a, b) => b.t.sf - a.t.sf,
  psf: (a, b) => b.rentYr / Math.max(1, b.t.sf) - a.rentYr / Math.max(1, a.t.sf),
  end: (a, b) => a.monthsLeft - b.monthsLeft,
};
const Roster = memo(function Roster({ f, lens, pick, onClick }: { f: FileRead; lens: Lens; pick: Pick | null; onClick: (e: RMouseEvent) => void }) {
  useNativeReads();
  const [sort, setSort] = useState<{ k: RosterSort; flip: boolean }>({ k: "rent", flip: false });
  const rows = useMemo(() => {
    const cmp = ROSTER_SORT[sort.k];
    return [...f.tenants].sort((a, b) => (sort.flip ? -1 : 1) * (cmp(a, b) || b.rentYr - a.rentYr));
  }, [nativeReadsVersion(), f, sort]);
  const head = (k: RosterSort, label: string, title: string) => {
    const up = (k === "name" || k === "end") !== sort.flip; // name and expiry read up from the top by default
    return (
    <button type="button" className={"pf-roster-sort" + (sort.k === k ? " pf-on" : "")} title={`${title}; click again to reverse`}
      onClick={(e) => { e.stopPropagation(); setSort((s) => s.k === k ? { k, flip: !s.flip } : { k, flip: false }); }}>
      {label}{sort.k === k ? (up ? " ▴" : " ▾") : ""}
    </button>
    );
  };
  return (
    <div className="pf-card pf-roster" onClick={onClick}>
      <div className="pf-h">Who is here <span className="pf-dim">· {rows.length} {rows.length === 1 ? "lease" : "leases"}</span>
        {sort.k !== "rent" && <button type="button" className="pf-link pf-roster-reset" onClick={(e) => { e.stopPropagation(); setSort({ k: "rent", flip: false }); }} title="Back to biggest rent first">by rent</button>}
      </div>
      <div className="pf-roster-row pf-roster-head">
        <i />
        {head("name", "Tenant", "Sort by name")}
        {head("sf", "Size", "Sort by feet leased, biggest first")}
        {head("psf", "$/sf", "Sort by rent a foot a year, highest first")}
        {head("end", "Ends in", "Sort by time left on the lease, soonest first")}
      </div>
      <div className="pf-roster-rows">
        {rows.map((x) => (
          <div key={x.idx} data-k={`t${x.idx}`} className={"pf-roster-row" + (pick?.kind === "tenant" && pick.idx === x.idx ? " pf-on" : "")}>
            <i style={{ background: tenantFill(lens, x) }} />
            <span>{x.t.name}</span>
            <em>{Math.round(x.t.sf).toLocaleString()} sf</em>
            <em title={`${usd(x.rentYr)} a year`}>${(x.rentYr / Math.max(1, x.t.sf)).toFixed(2)}</em>
            <em>{x.monthsLeft <= 0 ? "ending" : x.monthsLeft < 24 ? `${x.monthsLeft} mo` : `${(x.monthsLeft / 12).toFixed(1)} yr`}</em>
          </div>
        ))}
      </div>
    </div>
  );
});

/** A lot with a job running on it: a building site (a conversion's job stands in a building, which keeps its own file). */
const siteJob = (game: GameState | null, bbl: string) => !!game?.developments[bbl] && !(game.built?.[bbl]?.bldgArea ?? 0);

const BENCH_Q: Record<BenchMode, string> = {
  todo: "To do", full: "Occupancy", rent: "Rent vs market", earn: "NOI", building: "Building", debt: "Debt", sale: "Value", build: "Build", history: "History", site: "Site & assembly",
};

function Inspector({ f, game, parcels, pick, setPick, doMove, onBench, bench, lever, setLever, setLens, onDesk }: {
  f: FileRead; game: GameState; parcels: ParcelTable; pick: Pick | null; setPick: (p: Pick | null) => void;
  doMove: (m: Move) => void; onBench: OpenBench; bench: BenchMode; lever: LeverKey | null; setLever: (k: LeverKey | null) => void; setLens: (l: Lens) => void; onDesk: (t: DeskTab) => void;
}) {
  const back = <button type="button" className="pf-link" onClick={() => setPick(null)}>‹ {BENCH_Q[bench]}</button>;
  if (pick?.kind === "tenant" && f.tenants[pick.idx]) return <TenantCard f={f} game={game} parcels={parcels} idx={pick.idx} back={back} onBench={onBench} />;
  if (pick?.kind === "vacant") {
    const v = f.vac.find((x) => x.use === pick.use);
    if (v) return <VacantCard f={f} game={game} parcels={parcels} v={v} back={back} onBench={onBench} />;
  }
  if (pick?.kind === "flats" && f.flats) return <FlatsCard f={f} game={game} back={back} onBench={onBench} />;
  const urgent = f.moves.filter((m) => m.tone === "urgent").length;
  const purse = fundableNow(game, parcels);
  const onJob = !!game.developments[f.bbl];
  // AN ANSWER IS OPEN: the levers that move it, in place of the list
  if (bench !== "todo") {
    return (
      <div className="pf-card pf-next pf-next-bench">
        <button type="button" className={"pf-link pf-todo-back" + (urgent > 0 ? " pf-todo-urgent" : "")} onClick={() => onBench("todo")}
          title={f.moves.length ? `${f.moves.length} thing${f.moves.length === 1 ? "" : "s"} to do here${urgent ? `, ${urgent} this month` : ""}` : "Nothing here needs you this month"}>
          ‹ To do{f.moves.length > 0 && <span className={"pf-count" + (urgent > 0 ? "" : " pf-count-calm")}>{f.moves.length}</span>}
        </button>
        <div className="pf-h pf-bench-h">{bench === "build" && onJob ? "The job" : BENCH_Q[bench]}</div>
        {bench === "history" ? <HistoryBench f={f} game={game} parcels={parcels} />
          : bench === "site" ? <SiteBench f={f} game={game} parcels={parcels} lever={lever} setLever={setLever} onDesk={() => onDesk("summary")} />
          : bench === "build"
          ? <BuildBench f={f} game={game} parcels={parcels} lever={lever} setLever={setLever} onDesk={() => onDesk("summary")} onSite={() => onBench("site", "assemble")} onBench={onBench} />
          : <Bench f={f} game={game} parcels={parcels} mode={bench} lever={lever} setLever={setLever} setLens={setLens} onBench={onBench} />}
      </div>
    );
  }
  return (
    <div className="pf-card pf-next">
      <div className="pf-h">To do{urgent > 0 && <span className="pf-count">{urgent}</span>}</div>
      {f.moves.length === 0 && <div className="pf-dim pf-quiet">Nothing here needs you this month.</div>}
      <div className="pf-moves">
        {f.moves.map((m) => {
          // an appeal is paid from cash alone; a commission from cash, then the line of credit
          const cash = m.act.kind === "appeal" ? game.cash < m.act.fee : m.act.kind === "extend" && m.act.cost > purse;
          return (
            <div key={m.key} className={`pf-move pf-move-${m.tone}`}>
              <div className="pf-move-text">
                <div className="pf-move-verb">{m.verb}</div>
                <div className="pf-move-line">{m.line}</div>
                {m.why && <div className="pf-move-why">{m.why}</div>}
                {cash && <div className="pf-move-why pf-bad">You have {m.act.kind === "appeal" ? `${usd(game.cash)} in cash` : `${usd(purse)} in cash and on the line of credit`}.</div>}
              </div>
              <button type="button" className={"btn btn-sm" + (m.tone === "urgent" ? " btn-buy" : "")} disabled={cash}
                title={m.act.kind === "extend" ? m.act.title : undefined}
                onClick={() => doMove(m)}>{m.act.label}</button>
            </div>
          );
        })}
      </div>
      {f.built && <div className="pf-dim pf-tipline">Click a tile above to work on it. Click any block of the building for its tenant or its empty space.</div>}
    </div>
  );
}

/** Who pays a lease's running costs (value.ts recoveryOf). */
const RECOVERY: Record<string, string> = { gross: "you pay them", base: "tenant pays cost rises", nnn: "tenant pays them" };
const RECOVERY_WHY: Record<string, string> = {
  gross: "A gross lease: the rent covers operating costs and property tax, whatever they come to.",
  base: "A base-year lease (BASE): you pay what the costs were when it began, the tenant pays what they rise by.",
  nnn: "A net lease (NNN): the tenant pays its share of operating costs, insurance and property tax on top of the rent.",
};

/** A letter's worth and cost in a line, the same read every screen prints (letterRead). */
function LetterLine({ game, parcels, l }: { game: GameState; parcels: ParcelTable; l: LOI }) {
  useNativeReads();
  const r = letterRead(game, parcels, l);
  return <>That is {psf2(r.ne)} after free rent and fit-out, {Math.abs(r.vsMkt) < 0.005 ? "the market rent" : `${overUnder(r.vsMkt)} the market`}. {cap1(billWords(r.bill))}.</>;
}

function TenantCard({ f, game, parcels, idx, back, onBench }: { f: FileRead; game: GameState; parcels: ParcelTable; idx: number; back: ReactNode; onBench: OpenBench }) {
  useNativeReads();
  const x = f.tenants[idx];
  const t = x.t;
  const month = game.month;
  // the engine's own read on whether they stay, asked only inside two years of the end, as the rent roll does
  const notice = t.nonRenewM !== undefined || !!t.leavingFor;
  const ri = x.monthsLeft <= 24 && !notice ? renewalIntent(game, f.rec, f.h, t, parcels) : null;
  const rc = recoveryOf(t);
  const staff = suiteFit(t);
  // outgrown and nowhere to grow: the engine's own test for an expansion letter (leasing.ts tickLeasing)
  const noRoom = staff > 1.3
    && Math.max(0, useVacantSf(f.rec, f.h, x.use, month) - (1 - supportableOcc(game.econ, f.rec, x.use)) * useSf(f.rec, x.use)) < minLettableSf(f.rec, x.use);
  const loi = game.lois.find((l) => l.bbl === f.bbl && l.kind !== "new" && l.tenantIdx === idx);
  const e = x.extend;
  const floors = x.floorLo !== null && x.floorHi !== null ? (x.floorLo === x.floorHi ? `Floor ${x.floorLo}` : `Floors ${x.floorLo} to ${x.floorHi}`) : null;
  return (
    <div className="pf-card">
      {back}
      <div className="pf-who">
        <div className="pf-who-name"><BizLink t={t} /></div>
        <span className={`pf-credit pf-credit-${t.credit}`} title="How likely they are to keep paying: AAA is the safest.">Credit {CREDIT_LABEL[t.credit]}</span>
      </div>
      <div className="pf-who-sub">{tenantTrade(game, t)} · here since {START_YEAR + Math.floor(t.startM / 12)}{floors ? ` · ${floors}` : ""}</div>
      <div className="pf-trio">
        <div><b>{psf2(t.rentPsf)}</b><span>rent /sf a year</span></div>
        <div><b className={x.vs > 0.1 ? "pf-warn" : ""}>{Math.abs(x.vs) < 0.005 ? "at market" : overUnder(x.vs)}</b><span>market rent {psf2(x.mkt)}</span></div>
        <div><b className={x.monthsLeft <= 12 ? "pf-warn" : ""}>{yrs(x.monthsLeft)}</b><span>to {monthLabel(t.endM)}</span></div>
      </div>
      <KV rows={[
        ["Space", `${sf(Math.round(t.sf))} · ${pc0(t.sf / Math.max(1, f.memo?.rentable ?? t.sf))} of the building`],
        ["Rent a year", `${usd(x.rentYr)} · ${pc0(x.rentShare)} of ${f.flats ? "the rent, flats aside" : "the building's rent"}`, { strong: true }],
        ["Rent rises", `${bumpOf(t).toFixed(1)}% a year`],
        ["Running costs", RECOVERY[rc] ?? RECOVERY.gross, { title: RECOVERY_WHY[rc] ?? RECOVERY_WHY.gross }],
        ["Free rent", x.free ? `running to ${monthLabel(t.freeUntilM!)}` : "none running", { warn: x.free }],
        ["Fit-out", `last fitted out ${monthLabel(t.fitM ?? t.startM)}`, { title: "When the suite was last fitted out: the start of the lease, or a renewal that paid for new work." }],
        (t.deposit ?? 0) > 0 && ["Deposit held", usd(t.deposit!)],
        staff > 1.3 && ["Headcount", `grown to ${staff.toFixed(1)}× what the space was sized for${noRoom ? ", no room to give it now" : ""}`, { warn: true, title: noRoom ? "They have outgrown the suite and the building has no space to offer them now." : "They have outgrown the suite: they expand here or look elsewhere." }],
        staff < 0.78 && ["Headcount", `down to ${staff.toFixed(1)}× what the space was sized for`, { warn: true, title: "They are paying for space they do not use." }],
        t.strainedM !== undefined && month - t.strainedM < 24 && ["Relations", "strained: you turned them down", { warn: true }],
        notice && ["Notice", `will not renew: ${t.leavingFor ?? t.nonRenewWhy ?? "notice given"}`, { warn: true }],
        !!t.next && ["Moving to", `${resolveRec(parcels, game, t.next.bbl)?.address ?? "another building"}, ${sf(Math.round(t.next.lease.sf))} at ${psf2(t.next.lease.rentPsf)}/sf`, { warn: true, title: "They have signed the lease there. It starts when this one ends." }],
        ri && ["Chance they renew", `${Math.round(ri.p * 100)}%${ri.why[0] ? ` · ${ri.why[0]}` : ""}`, { warn: ri.p < 0.5, strong: true }],
      ]} />
      {loi && (
        <div className="pf-callout">
          <div>Their {loi.kind} letter is on your desk: {psf2(loi.rentPsf)}/sf for {longFor(loi.termM)}. <LetterLine game={game} parcels={parcels} l={loi} /></div>
          <button type="button" className="btn btn-sm btn-buy" onClick={() => { const st = useStore.getState(); st.setLoiFocus(loi.id); st.setPage("deals"); }}>Open the letter</button>
        </div>
      )}
      {e ? (
        <div className="pf-callout">
          <div>
            <b title="Also called blend and extend: a longer lease signed now, at a rent between today's and the market.">Extend early.</b> They would stay {longFor(e.addM)} more, to {monthLabel(e.newEndM)}, at {psf2(e.newRent)}/sf{Math.abs(e.newRent - e.current) < 0.005 ? ", the rent they pay now" : ` (now ${psf2(e.current)})`}.
            <span className="pf-dim"> {extendRead(e)} Commission {usd(e.cost)}, paid now.</span>
          </div>
          <Short need={e.cost} have={fundableNow(game, parcels)} />
          <button type="button" className="btn btn-sm btn-buy" disabled={e.cost > fundableNow(game, parcels)} onClick={() => useStore.getState().extendLease(f.bbl, idx)}>Extend to {monthLabel(e.newEndM)} · {usd(e.cost)}</button>
        </div>
      ) : (
        <div className="pf-dim pf-tipline">An early extension can be offered with between nine months and six years left on the lease.</div>
      )}
      <div className="pf-desks">
        <button type="button" className="btn btn-sm" onClick={() => onBench("rent", e ? "renew" : undefined)}>Rents and extensions</button>
      </div>
    </div>
  );
}

function VacantCard({ f, game, parcels, v, back, onBench }: { f: FileRead; game: GameState; parcels: ParcelTable; v: FileRead["vac"][number]; back: ReactNode; onBench: OpenBench }) {
  useNativeReads();
  // like with like: the market rent is what leases sign at after free rent and fit-out, so the ask is read the same way
  const over = v.mkt > 0 && v.askNet > 0 ? v.askNet / v.mkt - 1 : 0;
  const asOthers = atMarketAsk(f.h, v.use);
  const month = f.month;
  return (
    <div className="pf-card">
      {back}
      <div className="pf-who"><div className="pf-who-name">Empty {v.use} space</div></div>
      <div className="pf-who-sub">{sf(Math.round(v.vacant))} of {sf(Math.round(v.rentable))} {v.use}</div>
      <div className="pf-trio">
        <div><b>{psf2(v.ask)}</b><span>asking /sf</span></div>
        <div><b className={over > 0.04 && !asOthers ? "pf-warn" : ""}>{psf2(v.askNet)}</b><span>after free rent, fit-out</span></div>
        <div><b className={(v.onMarketM ?? 0) >= 12 ? "pf-warn" : ""}>{v.onMarketM !== null ? `${v.onMarketM} mo` : "—"}</b><span>on the market</span></div>
      </div>
      <KV rows={[
        ["Against the market", `${Math.abs(over) < 0.005 ? "at" : overUnder(over)} the ${psf2(v.mkt)} market rent`, { warn: over > 0.04 && !asOthers, title: `${asOthers ? "You ask what other landlords ask. " : ""}Tenants bargain down from an ask; the market rent is where leases sign.` }],
        ["Ready to show", sf(Math.round(v.avail)), { strong: true }],
        v.turning > 0.5 && ["Being made ready", `${sf(Math.round(v.turning))}${v.turningUntilM ? ` · ready ${monthLabel(v.turningUntilM)}` : ""}`],
        v.dead > 0.5 && ["Too small to let", `${sf(Math.round(v.dead))}`, { title: "Less than the smallest suite that lets here. Only a neighbouring tenant can take it." }],
        ["Rent it would add", `${usd(Math.max(0, v.vacant - v.dead) * v.ask)} a year at your ask`, { title: "The empty space a tenant can take times the asking rent, before free rent and fit-out." }],
        ["Tours, last 12 months", `${f.tours12}`, { warn: f.tours12 === 0, title: "Tours of this building, all uses." }],
        ["Firms looking in town", `${v.looking.firms} · ${sf(Math.round(v.looking.sf))} between them`, { warn: v.looking.firms === 0 }],
        v.outlook && ["Who could take it", outlookLine(v.outlook, v.use).split(" · ").slice(1).join(" · "), { warn: v.outlook.would < 1, title: "Firms whose need this space can hold, and how many would sign here today at the least rent you take." }],
        v.outlook && v.outlook.would < 1 && outlookWhy(v.outlook) && ["Why so few tour", outlookWhy(v.outlook), { warn: true }],
        f.h.leasingHold && ["Leasing", "on hold", { warn: true }],
      ]} />
      {v.blocks.length > 0 && (
        <div className="pf-blocks">
          {v.blocks.slice(0, 6).map((b) => (
            <span key={b.id} title={b.kind === "floors" ? "Whole floors" : b.kind === "remnant" ? "A leftover too small for a standard suite" : "Part of a floor"}>
              {b.floorLo === b.floorHi ? `Floor ${b.floorLo}` : `Floors ${b.floorLo} to ${b.floorHi}`} · {sf(Math.round(b.sf))}
            </span>
          ))}
        </div>
      )}
      {v.lois.map((l) => (
        <div className="pf-callout" key={l.id}>
          <div><b>{l.name}</b> wants {sf(l.sf)} at {psf2(l.rentPsf)}/sf for {longFor(l.termM)}. <LetterLine game={game} parcels={parcels} l={l} /> <span className="pf-dim">Answer by {monthLabel(l.expiresM - 1)}.</span></div>
          <button type="button" className="btn btn-sm btn-buy" onClick={() => { const st = useStore.getState(); st.setLoiFocus(l.id); st.setPage("deals"); }}>Open the letter</button>
        </div>
      ))}
      {v.lois.length === 0 && <div className="pf-dim pf-tipline">{v.avail > 0.5 ? `No tenant has written for this space as of ${monthLabel(month)}.` : "Nothing here can be shown yet."}</div>}
      <div className="pf-desks">
        <button type="button" className="btn btn-sm btn-buy" onClick={() => onBench("full", "ask")}>Set the ask</button>
        <button type="button" className="btn btn-sm" onClick={() => onBench("full")}>Leasing</button>
      </div>
    </div>
  );
}

export function FlatsCard({ f, game, back, onBench }: { f: FileRead; game: GameState; back: ReactNode; onBench: OpenBench }) {
  useNativeReads();
  const fl = f.flats!;
  const perMo = fl.roll * fl.unitSf / 12, markMo = fl.mark * fl.unitSf / 12;
  const vs = fl.mark > 0 ? fl.roll / fl.mark - 1 : 0;
  const occ = fl.total > 0 ? fl.leased / fl.total : 0;
  const mkt = useRentPsfYr(f.rec, game.econ, f.h.condition, "multifamily", f.h.condIdx);
  const d = fl.door;
  const whyId = game.households?.flatWhy?.[f.bbl];
  const top = Math.max(1, ...fl.expiries);
  const rentYr = fl.leases ? fl.leases.reduce((t, x) => t + x.flats * x.rentMo * 12, 0) : fl.roll * fl.rentable * occ;
  return (
    <div className="pf-card">
      {back}
      <div className="pf-who"><div className="pf-who-name">The flats</div></div>
      <div className="pf-who-sub">{fl.total} flats averaging {sf(Math.round(fl.unitSf))} · each let to a household for a year</div>
      <div className="pf-trio">
        <div><b className={occ < 0.85 ? "pf-warn" : ""}>{fl.leased} / {fl.total}</b><span>let</span></div>
        <div><b>{usd(perMo)}</b><span>a month, on average</span></div>
        <div><b>{Math.abs(vs) < 0.005 ? "the same" : overUnder(vs)}</b><span>new lettings, {usd(markMo)}</span></div>
      </div>
      {d && (
        <>
          <div className="pf-sub-h pf-flat-h">This month at the door</div>
          <div className="pf-flat-door">
            <div title="Households that toured a flat here this month."><b>{d.leads}</b><span>toured</span></div>
            <div title="Of them, how many would have paid your ask."><b>{d.yes}</b><span>would pay your ask</span></div>
            <div title="Households that signed a lease here this month."><b className={d.signed > 0 ? "pf-good" : ""}>{d.signed}</b><span>signed</span></div>
            <div title="Households that left this month, at a lease end or otherwise."><b className={d.left > 0 ? "pf-warn" : ""}>{d.left}</b><span>left{d.left > 0 && whyId !== undefined ? <> <WhyButton id={whyId} /></> : null}</span></div>
          </div>
        </>
      )}
      <KV rows={[
        ["Empty", `${fl.total - fl.leased} flat${fl.total - fl.leased === 1 ? "" : "s"}`, { warn: occ < 0.85 }],
        ["Rent paid now", `${psf2(fl.roll)}/sf a year`, { title: "What the let flats pay." }],
        ["Your ask", `${psf2(fl.mark)}/sf a year · ${usd(markMo)}/mo`, { title: fl.pricing === "office"
          ? "What a new household signs at here, and what a sitting one is offered at renewal: your leasing office's read of the households that visited, with your ask on top."
          : "What a new household signs at here, and what a sitting one is offered at renewal: the market rent for this block, with your ask on top." }],
        d?.office != null && ["Leasing office reads", `${psf2(d.office)}/sf a year`, { title: "The ask that would earn most over a year's lease, judged from the households that toured here lately. Other landlords price the same way." }],
        d && fl.total > fl.leased && ["A flat waits", d.waitM >= 11.95 ? "nobody at your ask lately" : d.waitM < 0.95 ? "less than a month at your ask" : `about ${d.waitM.toFixed(1)} months at your ask`, { warn: d.waitM >= 3 }],
        ["Market rent", `${psf2(mkt)}/sf a year`],
        ["Rent a year", usd(rentYr), { strong: true, title: "The leases in place, each at the rent it was signed at." }],
      ]} />
      {fl.leases && (
        <>
          <div className="pf-sub-h pf-flat-h">Leases ending, next twelve months</div>
          <div className="pf-flat-exp" title="Flats whose year's lease ends each month: each household then renews at your offer or leaves.">
            {fl.expiries.map((n, k) => (
              <div key={k} className="pf-flat-exp-col" title={`${monthLabel(game.month + k + 1)}: ${n} flat${n === 1 ? "" : "s"}`}>
                <div className="pf-flat-exp-bar" style={{ height: `${Math.round(100 * n / top)}%` }} />
                <span>{n || ""}</span>
              </div>
            ))}
          </div>
          <div className="pf-sub-h pf-flat-h">The rent roll</div>
          <div className="pf-flat-roll">
            {fl.leases.map((x, k) => (
              <div key={k} className="pf-kv-row">
                <span className="pf-kv-k">{x.flats} flat{x.flats === 1 ? "" : "s"} · ends {monthLabel(x.endM)}</span>
                <span className={"pf-kv-v" + (markMo > 0 && x.rentMo < markMo * 0.95 ? " pf-dim" : "")}>{usd(x.rentMo)}/mo</span>
              </div>
            ))}
          </div>
        </>
      )}
      {!fl.leases && <div className="pf-dim pf-tipline">Households sign here from next month; each lease will show here.</div>}
      <div className="pf-flat-pricing" role="radiogroup" aria-label="How the flats are priced">
        <button type="button" role="radio" aria-checked={fl.pricing === "set"} className={"btn btn-sm" + (fl.pricing === "set" ? " pf-on" : "")}
          title="Ask the market rent for this block whatever comes to the door. Your ask moves it."
          onClick={() => useStore.getState().flatsPricing(f.bbl, "set")}>Hold the market rent</button>
        <button type="button" role="radio" aria-checked={fl.pricing === "office"} className={"btn btn-sm" + (fl.pricing === "office" ? " pf-on" : "")}
          title="Ask what the households who visit would pay, as other landlords here do. It fills faster when they pay less than the market, and can wait too long for a few rich ones."
          onClick={() => useStore.getState().flatsPricing(f.bbl, "office")}>Price from visitors</button>
      </div>
      <FlatsTerms f={f} fl={fl} markMo={markMo} />
      <div className="pf-desks">
        <button type="button" className="btn btn-sm btn-buy" onClick={() => onBench("full", "ask")}>Set the ask</button>
      </div>
    </div>
  );
}

/** The weeks free a block can post on a new lease (the owner's option set, 2026-12-14: 0-12 weeks). */
const FREE_WEEK_STEPS = [0, 2, 4, 6, 8, 12];

/**
 * THE POSTED TERMS (FLATS_SEARCH_PLAN.md step 6). A household takes them or
 * walks: there is no letter and no counter. Weeks free lower only a new
 * lease's first year; the face rent is what renewals and the appraisal read.
 */
function FlatsTerms({ f, fl, markMo }: { f: FileRead; fl: NonNullable<FileRead["flats"]>; markMo: number }) {
  const t = fl.terms;
  const office = fl.pricing === "office" && t.own === null;
  // with weeks of the owner's own the ask is the face; on the office's rule the ask is the first year's rent
  const faceMo = t.own !== null ? markMo : markMo / (1 - t.freeW / 52);
  const firstYrMo = faceMo * (1 - t.freeW / 52);
  const set = (freeW: number | null) => useStore.getState().flatsTerms(f.bbl, { freeW });
  return (
    <>
      <div className="pf-sub-h pf-flat-h">Posted terms</div>
      <div className="pf-dim pf-tipline">Households take these or look elsewhere: no letters for flats.</div>
      <KV rows={[
        ["Weeks free, new lease", t.freeW > 0 ? `${t.freeW} week${t.freeW === 1 ? "" : "s"}${office ? " · the leasing office's" : ""}` : "none",
          { title: "Free rent at the start of a new year's lease. It lowers what the first year pays, not the rent on the lease (the face rent), which renewals and the appraisal go by." }],
        t.freeW > 0 && ["First year pays", `${usd(firstYrMo)}/mo, on a face rent of ${usd(faceMo)}/mo`, { title: "A household judges a flat by what its first year costs. At the first renewal it is offered the full face rent, and may leave over the jump." }],
        t.freedMo > 0 && ["Let off this month", usd(t.freedMo), { title: "Rent your households' free weeks let them off this month, off the flats' income." }],
      ]} />
      <div className="pf-flat-pricing" role="radiogroup" aria-label="Weeks free on a new lease">
        {fl.pricing === "office" && (
          <button type="button" role="radio" aria-checked={t.own === null} className={"btn btn-sm" + (t.own === null ? " pf-on" : "")}
            title="The leasing office offers free weeks when its ask falls under what the tenants here pay, and keeps the face rent up, as other landlords do."
            onClick={() => set(null)}>Office</button>
        )}
        {FREE_WEEK_STEPS.map((w) => {
          const on = t.own === w || (t.own === null && !office && w === 0);
          return (
            <button key={w} type="button" role="radio" aria-checked={on} className={"btn btn-sm" + (on ? " pf-on" : "")}
              title={w === 0 ? "No free rent: the first year pays the full rent." : `${w} weeks free on each new lease: the first year pays ${Math.round(100 * (1 - w / 52))}% of the full rent.`}
              onClick={() => set(w === 0 && fl.pricing !== "office" ? null : w)}>{w === 0 ? "None" : `${w} wk`}</button>
          );
        })}
      </div>
      <div className="pf-flat-pricing" role="radiogroup" aria-label="The renewal offered">
        <button type="button" role="radio" aria-checked={t.renew === "turn"} className={"btn btn-sm" + (t.renew === "turn" ? " pf-on" : "")}
          title="Offer the household living there the face rent less what it would cost you if it left (a month of work and the months the flat waits): it stays more often."
          onClick={() => useStore.getState().flatsTerms(f.bbl, { renew: "turn" })}>Renew under the ask</button>
        <button type="button" role="radio" aria-checked={t.renew === "ask"} className={"btn btn-sm" + (t.renew === "ask" ? " pf-on" : "")}
          title="Offer the household living there the full face rent: more rent from those who stay, and more who leave."
          onClick={() => useStore.getState().flatsTerms(f.bbl, { renew: "ask" })}>Renew at the ask</button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- the three ledgers

function IncomeCardRaw({ f, game, parcels }: { f: FileRead; game: GameState; parcels: ParcelTable }) {
  useNativeReads();
  const { rec, h, memo: m, debt } = f;
  if (!m) {
    const gl = game.groundLeases?.[f.bbl];
    const noi = ownedHoldingNoiYr(game, parcels, h);
    // the same statement holdingNOIYr books for the lot every month
    const site = siteAtWork(game, f.bbl);
    const lot = f.leasedFee ? null : lotStatementYr(rec, game.econ, site);
    return (
      <div className="pf-card">
        <div className="pf-h">The money<span className="pf-h-note">a year</span></div>
        <KV rows={[
          f.leasedFee && gl && ["Ground rent", usd(gl.rentYr), { strong: true }],
          f.leasedFee && gl && ["Leased to", `${gl.tenant} · to ${monthLabel(gl.endM)}`],
          lot && !site && ["Car park takings", usd(lot.park), { title: "What drivers pay to park here, less paving and upkeep. Office workers nearby are most of the demand." }],
          lot && ["Tax and insurance", usd(-lot.carry)],
          debt.dsYr > 0 && ["Loan payments", usd(-debt.dsYr)],
          ["Cash flow", usd(noi - debt.dsYr), { strong: true, bad: noi - debt.dsYr < 0 }],
        ]} />
        {lot && <div className="pf-dim pf-tipline">{site ? "The car park closed when the ground broke. The tax and the insurance on the land stay yours until the building opens." : lot.park > 0 ? "The lot runs as a pay car park until you build on it or lease the land out." : "Parking earns nothing here today: too few drivers for a lot this size. The tax and insurance still run."}</div>}
      </div>
    );
  }
  const income = propertyIncome(game, rec, h);
  if (!income) return (
    <div className="pf-card">
      <div className="pf-h">The money</div>
      <div className="pf-dim" role="status">Income statement unavailable.</div>
    </div>
  );
  const { os, cash, inGut } = income;
  const rec_ = os.recoveredOpex + os.recoveredTax;
  const scale = Math.max(1, os.egi);
  type L = { k: string; v: number; from: number; to: number; cls: string; strong?: boolean; title?: string };
  const lines: L[] = [];
  lines.push({ k: "Rent", v: os.baseRent, from: 0, to: os.baseRent, cls: "in", title: os.vacantSf > 0 ? `The leases in place. ${sf(os.vacantSf)} stands empty.` : "The leases in place." });
  if (rec_ > 0) lines.push({ k: "Tenants pay back", v: rec_, from: os.baseRent, to: os.baseRent + rec_, cls: "in", title: "Running costs and property tax the leases make tenants pay (recoveries)." });
  let run = os.egi;
  const out = (k: string, v: number, title?: string) => { if (v > 0) { lines.push({ k, v: -v, from: run - v, to: run, cls: "out", title }); run -= v; } };
  out(inGut ? "Costs while closed" : "Operating costs", os.opex);
  out("Property tax", os.tax);
  out("Management", os.mgmt);
  out("Reserve", os.reserve ?? 0, "Set aside each year for repairs and replacements.");
  out("Ground rent", os.groundRent ?? 0);
  lines.push({ k: "NOI", v: os.noi, from: 0, to: os.noi, cls: "net", strong: true, title: "Net operating income: what the building earns before loan payments." });
  if (debt.dsYr > 0) lines.push({ k: "Loan payments", v: -debt.dsYr, from: os.noi - debt.dsYr, to: os.noi, cls: "out" });
  const cf = os.noi - debt.dsYr;
  lines.push({ k: "Cash flow", v: cf, from: 0, to: cf, cls: cf < 0 ? "neg" : "net", strong: true, title: "NOI less a year of loan payments." });
  const x = (v: number) => Math.max(0, Math.min(100, (v / scale) * 100));
  // per foot of the building: the same rentable feet the value per foot above is struck on
  const feet = Math.max(1, m.rentable);
  const perFt = (v: number) => `${v / feet <= -0.005 ? "−" : ""}$${Math.abs(v / feet).toFixed(2)}`;
  const costs = os.opex + os.tax + os.mgmt + (os.reserve ?? 0);
  // what the tenants do not bill back: the same share the statement calls leakage, in dollars
  const unrecovered = Math.max(0, os.opex + os.tax - rec_);
  return (
    <div className="pf-card">
      <div className="pf-h">The money<span className="pf-h-note">a year · {inGut ? "under renovation" : "contract rents"}</span></div>
      <div className="pf-fall">
        <div className="pf-fall-row pf-fall-head" title={`Per rentable square foot of the building (${sf(Math.round(feet))}), a year.`}>
          <span /><span /><span className="pf-fall-v">a year</span><span className="pf-fall-v">$/sf</span>
        </div>
        {lines.map((l) => {
          const a = x(Math.min(l.from, l.to)), b = x(Math.max(l.from, l.to));
          return (
            <div key={l.k} className={"pf-fall-row" + (l.strong ? " pf-fall-strong" : "")} title={l.title}>
              <span className="pf-fall-k">{l.k}</span>
              <span className="pf-fall-track"><i className={`pf-fall-bar pf-fall-${l.cls}`} style={{ left: `${a.toFixed(1)}%`, width: `${Math.max(0.8, b - a).toFixed(1)}%` }} /></span>
              <span className={"pf-fall-v" + (l.v < 0 && l.strong ? " pf-warn" : "")}>{usd(l.v)}</span>
              <span className={"pf-fall-v pf-fall-psf" + (l.v < 0 && l.strong ? " pf-warn" : "")}>{perFt(l.v)}</span>
            </div>
          );
        })}
      </div>
      {/* the same columns as the statement above: what it is, the dollars, and per rentable foot */}
      <div className="pf-fall pf-fall-notes">
        {([
          { k: "Costs take", note: os.egi > 0 ? pc0(costs / os.egi) + " of income" : "no income", v: -costs, title: "Operating costs, tax, management and the reserve, as a share of all the income above." },
          { k: "You pay", note: pc0(os.leakage) + " of costs", v: unrecovered >= 1.5 ? -unrecovered : 0, warn: os.leakage > 0.45, title: "The part of the operating costs and property tax that the leases do not make tenants pay back." },
          cash.freeRent > 0 && { k: "Free rent this year", v: -cash.freeRent, title: `NOI in cash while it runs: ${usd(cash.noi)} a year.` },
          f.abatement > 0 && { k: "Free rent still owed", note: "in all", v: -f.abatement, title: "Granted and not yet used up, over the leases' remaining free months. A buyer takes it off the price." },
        ] as ({ k: string; note?: string; v: number; warn?: boolean; title: string } | false)[]).filter((r): r is { k: string; note?: string; v: number; warn?: boolean; title: string } => !!r).map((r) => (
          <div key={r.k} className="pf-fall-row" title={r.title}>
            <span className="pf-fall-k">{r.k}</span>
            <span className={"pf-fall-note" + (r.warn ? " pf-warn" : "")}>{r.note ?? ""}</span>
            <span className={"pf-fall-v" + (r.warn ? " pf-warn" : "")}>{usd(r.v)}</span>
            <span className={"pf-fall-v pf-fall-psf" + (r.warn ? " pf-warn" : "")}>{perFt(r.v)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function DebtCardRaw({ f, game, parcels, onBench }: { f: FileRead; game: GameState; parcels: ParcelTable; onBench: OpenBench }) {
  useNativeReads();
  const { h, debt, memo: m, rec, bbl } = f;
  const loan = h.loan;
  const value = m ? m.value : marketAppraisal(game, rec, bbl, h.condition, parcels);
  // one walk of the book's ledgers, when this deed changes
  const ret = useMemo(() => returnsSoFar(game, parcels).find((x) => x.bbl === bbl), [nativeReadsVersion(), game, parcels, bbl]);
  const jv = h.jv?.share ?? 0;
  const job = game.developments[bbl];
  const inJob = moneyInJob(game, bbl);
  const equity = (value + inJob - debt.balance - debt.mezz - debt.facility) * (1 - jv);
  // what the last twelve months hide: income has fallen since, and the loan's test will see it
  const nowCover = m && debt.dsYr > 0 ? m.noi / debt.dsYr : null;
  const fallen = nowCover !== null && debt.minDscr !== null && debt.dscr !== null && debt.dscr >= debt.minDscr && nowCover < debt.minDscr;
  const life = loan ? Math.max(1, loan.maturityM - loan.originM) : 1;
  const done = loan ? Math.max(0, Math.min(1, (game.month - loan.originM) / life)) : 0;
  return (
    <div className="pf-card">
      <div className="pf-h">The debt<span className="pf-h-note">{loan ? loanLender(loan) : job && job.commitment > 0 ? job.lender ?? "construction loan" : debt.facility > 0 ? game.facility?.lender : "none"}</span></div>
      {!loan && job ? (
        <>
          <div className="pf-free">{job.commitment > 0 ? "Construction loan" : "No loan on the job"}</div>
          <KV rows={[
            job.commitment > 0 && ["Drawn", `${usd(job.loanBalance)} of ${usd(job.commitment)} · ${job.ratePct.toFixed(2)}%`, { strong: true, title: "Your money goes in first; the lender then pays for the work as it is done." }],
            job.commitment > 0 && ["Interest reserve", `${usd(Math.max(0, job.interestReserve - job.reserveUsed))} left of ${usd(job.interestReserve)}`, { warn: job.interestReserve > 0 && job.reserveUsed >= job.interestReserve, title: "Interest on what is drawn is paid from this reserve inside the loan until it runs out." }],
            ["Your money in", `${usd(job.equitySpent)} of ${usd(Math.max(job.equitySpent, job.equityBudget))}`, { strong: true }],
            ["Land", usd(job.landBasis ?? h.costBasis)],
          ]} />
        </>
      ) : loan ? (
        <>
          <div className="pf-gauges">
            {debt.dscr !== null && debt.minDscr !== null && (
              <div className="pf-gauge" title={`The last 12 months' NOI over a year of loan payments, tested ${loan.testM ? "each December" : "at each quarter end"}.`}>
                <div className="pf-gauge-top"><span>Coverage (DSCR), last 12 months</span><b className={debt.dscr < debt.minDscr ? "pf-bad" : ""}>{cover(debt.dscr)}</b></div>
                <Meter v={debt.dscr} mark={debt.minDscr} max={Math.max(2.5, debt.dscr * 1.1)} bad={debt.dscr < debt.minDscr} />
                <div className="pf-gauge-sub">{fallen ? `the last 12 months pass the ${debt.minDscr.toFixed(2)}× the loan requires` : debt.dscr >= debt.minDscr
                  ? `income could be ${pc0(1 - debt.minDscr / debt.dscr)} lower and still pass the ${debt.minDscr.toFixed(2)}× the loan requires`
                  : `below the ${debt.minDscr.toFixed(2)}× the loan requires`}</div>
                {fallen && <div className="pf-gauge-sub pf-warn">On today's income {cover(nowCover!)}, below the {debt.minDscr.toFixed(2)}× the loan requires</div>}
              </div>
            )}
            {debt.ltv !== null && (
              <div className="pf-gauge" title="The loan over the lender's own appraisal, done at closing and again once a year. It moves more slowly than prices do, and the Value tile can differ.">
                <div className="pf-gauge-top"><span>Loan to value, on the lender's {usd(debt.lenderV ?? 0)} appraisal</span><b className={debt.ltvTested && debt.maxLtv !== null && debt.ltv > debt.maxLtv ? "pf-bad" : ""}>{pc0(debt.ltv)}</b></div>
                <Meter v={debt.ltv} mark={debt.ltvTested ? debt.maxLtv : null} max={1} bad={debt.ltvTested && debt.maxLtv !== null && debt.ltv > debt.maxLtv} />
                <div className="pf-gauge-sub">{debt.ltvTested && debt.maxLtv !== null
                  ? (debt.ltv <= debt.maxLtv ? `value can fall ${pc0(1 - debt.ltv / debt.maxLtv)} before the ${pc0(debt.maxLtv)} limit` : `over the ${pc0(debt.maxLtv)} limit`)
                  : "this loan has no loan-to-value test"}</div>
              </div>
            )}
            <div className="pf-gauge" title={`Borrowed ${monthLabel(loan.originM)}, due ${monthLabel(loan.maturityM)}.`}>
              <div className="pf-gauge-top"><span>Term</span><b className={(debt.monthsToMaturity ?? 99) <= 12 ? "pf-warn" : ""}>{(debt.monthsToMaturity ?? 0) > 0 ? `${yrs(debt.monthsToMaturity!)} left` : "due now"}</b></div>
              <Meter v={done} max={1} bad={(debt.monthsToMaturity ?? 99) <= 12}
                mark={game.month < loan.ioUntilM && loan.ioUntilM < loan.maturityM ? (loan.ioUntilM - loan.originM) / life : null} />
              <div className="pf-gauge-sub">{usd(loan.balance)} falls due {monthLabel(loan.maturityM)}{game.month < loan.ioUntilM ? ` · interest-only to ${monthLabel(loan.ioUntilM)}` : ""}</div>
            </div>
          </div>
          <KV rows={[
            ["Balance", `${usd(loan.balance)} · ${loan.ratePct.toFixed(2)}% ${(loan.floating ?? loan.product === "float") ? "floating" : "fixed"}`, { strong: true }],
            h.mezz && h.mezz.balance > 0 && ["Mezzanine", `${usd(h.mezz.balance)} at ${h.mezz.ratePct.toFixed(2)}% · due ${monthLabel(h.mezz.maturityM)}`],
            ["Loan payments", `${usd(debt.dsYr)} a year`],
            [jv > 0 ? `Equity · yours ${Math.round((1 - jv) * 100)}%` : "Equity", usd(equity), { strong: true }],
            ret && ["Return so far", `${ret.multiple.toFixed(2)}×${ret.irr !== null ? ` · ${signed(ret.irr, 1)} a year` : ""}`, { bad: ret.multiple < 1 && ret.years >= 1, title: `${ret.years < 1 ? "In the first year the closing costs are not earned back yet, so under 1.00× is expected. " : ""}Before tax, over ${ret.years.toFixed(1)} years: ${usd(ret.cashBack)} paid out to you plus ${usd(ret.equityNow)} of equity today, against ${usd(ret.equityIn)} put in.` }],
          ]} />
          <div className="pf-desks"><button type="button" className="btn btn-sm" onClick={() => onBench("debt")}>Refinance · pay down</button></div>
        </>
      ) : (
        <>
          <div className="pf-free">{debt.facility > 0 ? "In the portfolio facility" : "No loan on it"}</div>
          <KV rows={[
            debt.facility > 0 && ["Its share of the loan", usd(debt.facility), { strong: true, title: "One loan covers several buildings; its balance is shared out by what each is worth." }],
            debt.facility > 0 && ["Its share of the payments", `${usd(debt.dsYr)} a year`],
            [jv > 0 ? `Equity · yours ${Math.round((1 - jv) * 100)}%` : "Equity", usd(equity), { strong: true }],
            ["Cost", usd(h.costBasis)],
            ret && ["Return so far", `${ret.multiple.toFixed(2)}×${ret.irr !== null ? ` · ${signed(ret.irr, 1)} a year` : ""}`, { bad: ret.multiple < 1 && ret.years >= 1, title: `${ret.years < 1 ? "In the first year the closing costs are not earned back yet, so under 1.00× is expected. " : ""}Before tax, over ${ret.years.toFixed(1)} years: ${usd(ret.cashBack)} paid out to you plus ${usd(ret.equityNow)} of equity today, against ${usd(ret.equityIn)} put in.` }],
          ]} />
          {!f.leasedFee && !game.developments[bbl] && <div className="pf-desks"><button type="button" className="btn btn-sm" onClick={() => onBench("debt", debt.facility > 0 ? "loan" : "refi")}>{debt.facility > 0 ? "Release from the facility" : "Borrow against it"}</button></div>}
        </>
      )}
    </div>
  );
}

function PlaceCardRaw({ f, game, parcels }: { f: FileRead; game: GameState; parcels: ParcelTable }) {
  useNativeReads();
  const { rec, h } = f;
  const district = rec.district;
  // the district's stock, class by class: one walk of its parcels a month (space.ts submarkets, the Markets page's reader)
  const sub = useMemo(() => {
    const bbls = Object.keys(parcels).filter((b) => parcels[b]?.district === district);
    return submarkets(game, parcels, bbls)[0] ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeReadsVersion(), parcels, district, game.month]);
  const br = blockReport(game, parcels, rec.block);
  const sp = scoreParts(rec, game.econ, undefined, h.condIdx);
  const b = f.built ? (sp.building ?? buildingScore(rec, { condIdx: h.condIdx }, game)) : null;
  const legs = f.built ? usesOf(rec) : [];
  const card = scoreCard(rec, game.econ, undefined, h.condIdx);
  const tags: string[] = [];
  if (rec.corner) tags.push("corner");
  if ((rec.shoreM ?? 9999) < 300) tags.push("waterfront");
  if ((rec.corridorM ?? 9999) < 90) tags.push("shopping street");
  const n = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));
  const demand = demandNow(game, rec);
  const plate = plateOf(rec);
  const Bar = ({ k, v, of }: { k: string; v: number; of: number }) => (
    <div className="pf-part" title={`${k}: ${Math.round(v)} of ${of}`}>
      <span>{k}</span><div className="pf-meter"><div className="pf-meter-fill pf-meter-ink" style={{ width: `${Math.max(0, Math.min(100, (v / of) * 100)).toFixed(0)}%` }} /></div><b>{Math.round(v)}<em>/{of}</em></b>
    </div>
  );
  return (
    <div className="pf-card">
      <div className="pf-h">{f.built ? "Building and place" : "The place"}<span className="pf-h-note">{[districtLabel(rec), ...tags].filter(Boolean).join(" · ")}</span></div>
      <div className="pf-parts">
        {b && card.building && <>
          <Bar k="Structure" v={card.building.bones} of={100} />
          <Bar k="Condition" v={card.building.condition} of={100} />
          <Bar k="Newness" v={card.building.newness} of={100} />
        </>}
        <Bar k="Location" v={sp.location} of={100} />
        <Bar k="Demand now" v={demand} of={100} />
      </div>
      {br && (
        <KV rows={[
          [`Demand since ${START_YEAR}`, Math.abs(br.drift) >= 0.5 ? points(br.drift) : "no change", { warn: br.drift < -0.5, strong: br.drift > 0.5 }],
          ["Hiring nearby", Math.abs(br.hiring) < 0.5 ? "in line with the city" : `${br.hiring > 0 ? "ahead of" : "behind"} the city, demand ${points(br.hiring)}`, { warn: br.hiring < -0.5 }],
          ["Five minutes' walk", `${n(br.jobs)} jobs · ${n(br.residents)} residents · ${sf(br.amenitySf)} of shops`, { title: legs.includes("retail") ? "A shop's trade walks in from here." : undefined }],
          br.line && ["Transit", `${br.line.name}${br.line.monthsOut > 0 ? `, opens in ${longFor(br.line.monthsOut)}` : ", open"} · demand up ${br.line.pts}`, { strong: true }],
          f.built && legs.includes("industrial") && [rec.bldgClass === "F9" ? "Workshop and yard" : "Shed and yard", `${sf(Math.round(plate))} a floor on a ${sf(rec.lotArea)} lot · ${sf(Math.max(0, Math.round(rec.lotArea - plate)))} of yard`],
          f.built && ["Each floor", `${sf(Math.round(plate))} · ${pc0(rec.net ?? rentableRatio(plate, rec.floors))} of it can be let`],
        ]} />
      )}
      {legs.length > 0 && (
        <table className="pf-mkt">
          <thead><tr><th>Market</th><th>Rent here</th><th>District</th><th title="The share of this kind of space standing empty.">District empty</th><th>City empty</th></tr></thead>
          <tbody>
            {legs.map((u) => {
              const here = useRentPsfYr(rec, game.econ, h.condition, u as BuiltClass, h.condIdx);
              const leg = sub?.legs[u as "office"];
              const dv = leg && leg.sf > 0 ? legVacancy(leg) : null;
              const cv = availability(game.econ, u as BuiltClass);
              return (
                <tr key={u}>
                  <td>{CLASS_LABEL[u] ?? u}</td>
                  <td>{psf2(here)}</td>
                  <td>{leg && leg.sf > 0 ? psf2(legRent(leg)) : "—"}</td>
                  <td className={dv !== null && dv > cv + 0.03 ? "pf-warn" : ""}>{dv !== null ? `${(dv * 100).toFixed(1)}%` : "—"}</td>
                  <td title="Empty space plus space offered to sublet, across the city.">{(cv * 100).toFixed(1)}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the desks, in a drawer

/**
 * WHAT THE FILE'S OWN PAGES DO NOT CARRY, one click away: the site's facts, its
 * position and its tax, and for a lot leased out, its statement. Leasing, debt,
 * sale, build and history are the pages beside the building.
 */
function DeskDrawer({ tab, onClose, onTab, f, onEmpty }: { tab: DeskTab; onClose: () => void; onTab: (t: DeskTab) => void; f: FileRead; onEmpty: () => void }) {
  useNativeReads();
  const tabs: DeskTab[] = f.leasedFee ? ["summary", "money"] : ["summary"];
  return createPortal(
    <div className="pf-drawer-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="pf-drawer" role="dialog" aria-label={DESK_TITLE[tab]}>
        <div className="pf-drawer-head">
          <div className="pf-drawer-tabs">
            {tabs.map((t) => (
              <button key={t} type="button" className={"pf-drawer-tab" + (t === tab ? " on" : "")} onClick={() => onTab(t)}>{DESK_TITLE[t]}</button>
            ))}
          </div>
          <button type="button" className="panel-close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="pf-drawer-body">
          <div className="prop-page"><div className="prop-cols"><ParcelPanel embedded tab={tab} onEmpty={onEmpty} /></div></div>
        </div>
      </aside>
    </div>,
    // inside the app's own root, so the classic desks keep their styles
    document.querySelector(".app") ?? document.body,
  );
}

// THE STILL PARTS. Switching the lens, picking a block or dragging the calendar
// re-renders the file; these read only the deed's month and so sit that out.
/**
 * THE CARDS OF A DEED BOUGHT A MOMENT AGO: a bar where each figure goes until the engine has answered, not zeros. Only
 * the first time: a figure asked anew each month leaves its card as it is, and one never answered does not hold it.
 */
const figures = <P extends { f: FileRead }>(Card: (p: P) => ReactElement<{ className: string }>) => memo(function Figures(p: P) {
  const { bbl, unread } = p.f;
  const known = useRef("");
  const [late, setLate] = useState("");
  const { value: card, placeholder } = withReadStatus(() => Card(p));
  if (!unread && !placeholder) known.current = bbl;
  const waits = known.current !== bbl && late !== bbl;
  useEffect(() => {
    if (!waits) return;
    const t = setTimeout(() => setLate(bbl), 8000);
    return () => clearTimeout(t);
  }, [waits, bbl]);
  return waits ? cloneElement(card, { className: `${card.props.className} pf-waits` }) : card;
});

const IdentityM = memo(IdentityRaw);
const VitalsM = figures(VitalsRaw);
const IncomeCardM = figures(IncomeCardRaw);
const DebtCardM = figures(DebtCardRaw);
const PlaceCardM = figures(PlaceCardRaw);
