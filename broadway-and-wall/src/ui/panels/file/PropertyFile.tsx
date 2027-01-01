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
import { HistoricBanner, HistoricChip } from "@/ui/kit/Historic";
import { byStep } from "@/ui/listOrder";
import { Beside } from "./Beside";
import { inPlaceCover } from "@/ui/loanCharges";
import { landRead } from "@/iface/gen/value";
import { schemeLabel } from "@/ui/panels/SiteFinder";
import { buildNow } from "@/ui/kit/scheme";
import { costPaid } from "@/shared/value";
import { ownedFigure } from "@/ui/kit/Owner";
import { demandNow } from "@/iface/gen/demand";
import { nativeReadsVersion, withReadStatus } from "@/iface/runtime";
import { cloneElement, memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as RKeyboardEvent, type MouseEvent as RMouseEvent, type ReactElement, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { overPage } from "@/ui/kit/overPage";
import { useStore, type DesignPreview } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import type { GameState, BuiltClass, Holding, LOI } from "@/shared/engineTypes";
import { jobSite } from "@/shared/cityJobs";
import { monthLabel } from "@/shared/types";
import { renewalAhead } from "@/ui/renewalAhead";
import { CREDIT_LABEL, START_YEAR } from "@/shared/types";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { CLASS_LABEL } from "@/data/types";
import { resolveRec, cityAppraisal, scoreParts, scoreCard, buildingScore, useRentPsfYr, ownedHoldingNoiYr, rentableRatio, plateOf, lotStatementYr, siteAtWork } from "@/iface/gen/value";
import { recoveryOf } from "@/shared/value";
import { maxBuildable } from "@/iface/gen/dev";
import { loanLender } from "@/iface/gen/debt";
import { blockReport } from "@/iface/gen/demand";
import { renewalIntent, bumpOf, useVacantSf, minLettableSf, suiteFit, noExtension } from "@/iface/gen/leasing";
import { supportableOcc } from "@/iface/gen/absorption";
import { submarkets, legVacancy, legRent, availability } from "@/iface/gen/space";
import { uses as usesOf, isMixedUse, mixName, districtLabel, useSf } from "@/iface/gen/mix";
import { usd, usdExact, sf, cover } from "@/ui/format";
import { fundableNow } from "@/iface/gen/credit";
import { jobMoney, returnsSoFar } from "@/ui/deedMarks";
import { covenantLive, dscrNowLabel, lenderTest, uncovered } from "@/ui/dscrNow";
import { Gloss } from "@/ui/Glossary";
import { letterRead } from "@/ui/panels/LoiNegotiate";
import { BizLink } from "@/ui/BizSheet";
import { ParcelPanel } from "@/ui/panels/ParcelDesk";
import { WorkoutDesk, WORKOUT_ID } from "@/ui/panels/PropertyDesks";
import { band, useLabel, occRead } from "@/ui/panels/shared";
import { readFile, samePick, outlookWhy, askGap, askGapWord, ASK_GAP_WARN, ASK_GAP_BAD, atMarketAsk, billWords, extendRead, longFor, whyNoSale, type FileRead, type Lens, type Move, type Pick, type BenchMode, type LeverKey } from "./read";
import { Bench, Short } from "./Bench";
import { StudioCtx, useStudio, useStudioCtx, BuildStage, BuildBench, previewOf } from "./Build";
import { HistCtx, useHistSel, HistoryStage, HistoryBench } from "./History";
import { SaidDidStrip } from "./SaidDid";
import { WhyButton } from "@/ui/WhyChain";
import { ShareBar } from "@/ui/panels/markets/MarketBars";
import "@/ui/panels/markets/today.css";
import { builtRecordOf } from "./said";
import { SiteCtx, useSiteSel, SiteStage, SiteBench, SiteLensCtl } from "./Site";
import { NoiSince } from "./NoiSince";
import { useNewLook } from "@/ui/look";
import { GODOT, siteWatch } from "@/godot/bridge";
import { walkTo } from "@/ui/WalkDrop";
import { useRows } from "./rows";
import { Menu } from "@/ui/kit/Menu";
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
import { OwnAppraisal } from "@/ui/panels/PropertyOverview";
import { propertyIncome } from "@/ui/panels/propertyIncome";
import { useNativeReads } from "@/state/nativeReads";
import { tenantTrade } from "@/ui/econView";
import { Mark, tenantMark } from "@/ui/kit/Mark";

const pc0 = (x: number) => `${Math.round(x * 100)}%`;
const psf2 = (x: number) => `$${x.toFixed(2)}`;
const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const overUnder = (x: number) => `${Math.abs(x * 100).toFixed(0)}% ${x >= 0 ? "above" : "below"}`;
const signed = (x: number, digits = 0) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(digits)}%`;
const yrs = (months: number) => months >= 24 ? `${(months / 12).toFixed(1)} yr` : `${Math.max(0, months)} mo`;
const points = (d: number) => { const n = Math.round(Math.abs(d)); return `${d > 0 ? "+" : "−"}${n} pt${n === 1 ? "" : "s"}`; };

type DeskTab = "summary" | "money";
/** Open a bench, and a lever on it. */
type OpenBench = (mode: BenchMode, lever?: LeverKey) => void;
const DESK_TITLE: Record<DeskTab, string> = { summary: "Facts", money: "Income" };


// HOW THE BUILDING IS SHOWN. The real building with its leases laid on the
// walls, the building alone, or the drawn diagram. The choice is kept.
type Show = "leases" | "skin" | "diagram";
const SHOWS: { key: Show; label: string }[] = [
  { key: "leases", label: "Leases" },
  { key: "skin", label: "Building" },
  { key: "diagram", label: "Diagram" },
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
  const late = useNewLook();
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
  const can3d = useCityUp();
  // a different building is a different file
  // (a building site opens on its job: the job is what there is to read there, and To do is one step back)
  useEffect(() => { setPick(null); setAsOf(null); setDesk(null); if (!byStep(bbl)) { setBench(siteJob(useStore.getState().game, bbl) ? "build" : "todo"); setLever(null); } siteSel.setPick(null); siteSel.setJoins([]); }, [bbl]); // eslint-disable-line react-hooks/exhaustive-deps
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
    else if (asked === "works") openBench("building", "works");
    else if (asked === "money") { if (f?.leasedFee) setDesk("money"); else openBench("debt", f?.debt.facility ? "loan" : "refi"); }
    else if (asked === "paydown") openBench("debt", "paydown");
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
      if (useStore.getState().bizFocus !== null || document.querySelector(".modal-backdrop, .row-menu-list")) return;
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

  const { root, tip, hotSink, setHot, onMove, onClick } = usePointer(f, setPick);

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
  if (!rec || !f) return <div className="hint">{game.holdings[bbl] ? "Loading" : "Nothing to show for this lot."}</div>;
  const doMove = (m: Move) => {
    const a = m.act;
    const st = useStore.getState();
    if (a.kind === "workout") document.getElementById(WORKOUT_ID)?.scrollIntoView({ block: "start", behavior: "smooth" });
    else if (a.kind === "bench") openBench(a.mode, a.lever);
    else if (a.kind === "pick") setPick(a.pick);
    else if (a.kind === "lens") { setLens(a.lens); setPick(null); }
    else if (a.kind === "extend") st.extendLease(bbl, a.idx);
    else if (a.kind === "appeal") st.appealTax(bbl);
    else if (a.kind === "letAgain") st.holdLeasing(bbl, false);
    else if (a.kind === "loi") { st.setLoiFocus(a.id); st.setPage("deals"); }
  };
  const dev = game.developments[bbl];
  const builtRec = builtRecordOf(game, bbl);
  const gl = game.groundLeases?.[bbl];
  const lesseeBuilt = f.leasedFee && gl ? (game.built?.[bbl]?.bldgArea ?? gl.sf ?? 0) : 0;
  const room = !!studio && bench === "build" && !pick;
  // THE NEW LOOK'S FIRST SIGHT OF A BUILDING: its figures as a list with the value over them, what to do under it, and the
  // building beside it with who rents it. A desk or a tenant opens in the list's place, and the building stays where it is.
  const front = late && f.built && !!f.memo && bench === "todo" && !pick;
  const beside = late && f.built;     // (its rent roll under it, whatever is open)
  const roll = <Roster f={f} lens={lens} pick={pick} onClick={onClick} />;
  const roster = f.tenants.length > 0 && !(ROLL_SHUT.has(bench) && pick === null) && roll;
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
      <IdentityM f={f} game={game} bench={bench} onBench={openBench} />
      <HistoricBanner game={game} parcels={parcels} bbl={bbl} />
      <WorkoutDesk bbl={bbl} />
      {!front && !(late && pick) && <VitalsM f={f} game={game} parcels={parcels} onDesk={openDesk} onBench={openBench} bench={pick ? "todo" : bench} />}

      <div className={"pf-main" + (dev && !f.built && !staged ? " pf-main-studio" : beside ? " pf-main-front" : "")}>
        <div className={"pf-stage" + (staged ? " pf-stage-benched" : "")} onClick={onClick}>
          {/* A STAGED BENCH DRAWS IN THE SLOT, and the building stays mounted
              under it, hidden: coming back to it shows the last frame at once
              instead of "Raising the building…" while three.js rebuilds it
              (UI_IMPROVEMENTS_PLAN §6). */}
          {staged && <div className="pf-stage-slot" ref={setSlot} />}
          {staged && !f.built ? null : bench === "site" ? (
            <>
              <div className="pf-stage-bar"><span className="pf-stage-t">Block</span><SiteLensCtl /></div>
              <SiteStage bbl={f.bbl} game={game} parcels={parcels} />
            </>
          ) : bench === "history" ? (
            <>
              <div className="pf-stage-bar"><span className="pf-stage-t">History</span></div>
              <HistoryStage f={f} game={game} />
            </>
          ) : f.built ? (
            <BuildingStage f={f} rec={rec!} lens={lens} setLens={setLens} asOf={asOf} pick={pick} hotSink={hotSink} hid={staged} />
          ) : dev ? (
            <>
              <div className="pf-stage-bar"><span className="pf-stage-t">Building</span></div>
              <JobStage dev={dev} rec={rec} done={jobRead(game, parcels, dev).done}
                model={GODOT || can3d ? <SchemeViewer height="100%" scheme={jobScheme(dev, rec)} /> : undefined} />
            </>
          ) : (
            <LotView f={f} lessee={lesseeBuilt > 0 && gl ? { floors: gl.floors ?? game.built?.[bbl]?.floors ?? 1, sf: lesseeBuilt } : null} />
          )}
        </div>
        <div className="pf-side-col">
          {front && <SumsM f={f} game={game} parcels={parcels} onDesk={openDesk} onBench={openBench} />}
          {!(front && f.moves.length === 0) && <Inspector f={f} game={game} parcels={parcels} pick={pick} setPick={setPick} doMove={doMove} onBench={openBench}
            bench={f.built || bench === "debt" || bench === "sale" || bench === "build" || bench === "history" || bench === "site" ? bench : "todo"} onDesk={openDesk} lever={lever} setLever={setLever} setLens={setLens} roll={f.tenants.length > 0 && roll} />}
          {!beside && roster}
          {front && <NoiSince f={f} game={game} onOpen={() => openBench("history")} />}
        </div>
        {beside && roster}
      </div>

      {dev && !f.built ? <JobCalendar j={jobRead(game, parcels, dev)} month={game.month} />
        // (not under Income: its own chart is the rent expiring by year)
        : bench !== "earn" && (f.built || f.pins.length > 0) && (
          // a lease's row picks it, as its block of the building does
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

/** The map's city comes up a moment after a game starts: watch for it. */
function useCityUp(): boolean {
  const [up, setUp] = useState(canShowBuilding);
  useEffect(() => {
    if (up) return;
    const id = window.setInterval(() => { if (canShowBuilding()) setUp(true); }, 700);
    return () => window.clearInterval(id);
  }, [up]);
  return up && canShowBuilding();
}

/** THE POINTER OVER A BUILDING, its calendar and its roll: what it is on is lit in all three, with a line on who is there, and a click picks it. */
function usePointer(f: FileRead | null, setPick: (to: (was: Pick | null) => Pick | null) => void) {
  const root = useRef<HTMLDivElement | null>(null);
  const tip = useRef<HTMLDivElement | null>(null);
  const hot = useRef<string | null>(null);
  const hotSink = useRef<((k: string | null) => void) | null>(null);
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
  return { root, tip, hotSink, setHot, onMove, onClick };
}

/** THE BUILDING ON ITS PAGE, colored by who holds what: the city's own model, or a drawing of it. */
function BuildingStage({ f, rec, lens, setLens, asOf, pick, hotSink, hid }: { f: FileRead; rec: ParcelRecord; lens: Lens; setLens: (l: Lens) => void; asOf: number | null; pick: Pick | null;
  hotSink: RefObject<((k: string | null) => void) | null>; /** a desk's own picture stands in front of it */ hid?: boolean }) {
  const bbl = f.bbl, uses = usesOf(rec);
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
    if (!asCity || !f.built) return null;
    const was = lastLaid.current;
    if (f.unread) return was?.bbl === bbl && was.skin.n === Math.max(1, f.floors.length) ? was.skin : { n: f.floors.length, segs: [], keys: [] };
    const skin = leaseSkin(f, lens, asOf);
    lastLaid.current = { bbl, skin };
    return skin;
  }, [nativeReadsVersion(), asCity, f, bbl, lens, asOf]);
  const can3d = useCityUp() && no3d !== bbl;
  return (
    <div className={"pf-stage-keep" + (hid ? " pf-stage-hid" : "")} aria-hidden={hid || undefined}>
      <div className="pf-stage-bar">
        <div className="pf-seg-ctl" role="tablist" aria-label="Color by">
          {LENSES.map((l) => (
            <button key={l.key} type="button" role="tab" aria-selected={lens === l.key && !bare}
              className={"pf-seg-btn" + (lens === l.key && !bare ? " on" : "")}
              onClick={(e) => { e.stopPropagation(); setLens(l.key); if (bare) setShow("leases"); }}>{l.label}</button>
          ))}
        </div>
        {asOf !== null && <span className="pf-asof">as of {monthLabel(asOf)}</span>}
        {can3d && <Menu label={`View: ${SHOWS.find((v) => v.key === show)!.label}`} items={SHOWS.map((v) => ({ label: v.label, on: show === v.key, tick: true, act: () => setShow(v.key) }))} />}
      </div>
      {can3d && laid
        ? <div className="pf-3d"><NativeSchemeViewer height="100%" says={`${Math.round(f.floors.length * 3.55 * 3.281)} ft tall`} onFailure={() => setNoCity(bbl)}
            scheme={{ bbl, use: rec.class as DesignPreview["use"], floors: f.floors.length, cov: 0.78, design: {}, year: rec.yearBuilt, stands: true }}
            leases={{ ...laid, all: !bare, pick: pickKey(pick), hotSink }} /></div>
        : can3d && show !== "diagram"
        ? <BuildingViewer f={f} lens={lens} asOf={asOf} pick={pick} leases={show === "leases"} hotSink={hotSink} onFail={() => setNo3d(bbl)} />
        : <Cutaway f={f} lens={lens} asOf={asOf} pick={pick} />}
      {!(can3d && bare) && <div className="pf-legend">
        {legendFor(lens, uses).map((l) => <span key={l.label}><i style={{ background: l.color }} />{l.label}</span>)}
        {f.vac.some((v) => v.vacant > 0.5) && <span><i className="pf-lg-vacant" />vacant</span>}
        {f.vac.some((v) => v.turning > 0.5) && <span><i className="pf-lg-turning" />make-ready</span>}
        {f.vac.some((v) => v.dead > 0.5) && <span><i className="pf-lg-dead" />unleasable remnant</span>}
        {f.flats && f.flats.leased < f.flats.total && <span><i className="pf-lg-flat" />vacant unit</span>}
        {asOf !== null && <span><i className="pf-lg-gone" />expired</span>}
      </div>}
    </div>
  );
}

/**
 * A BUILDING FOR SALE, READ AS IF IT WERE YOURS (owner, 2026-12-31: "for listed properties only, you should be able to see the full
 * details like you own it"). A listed seller hands every buyer the rent roll, the expenses and the building's condition; an owner you
 * write to has not. Under the offer stand the same building, calendar, income and place as on a page of your own. `h` is the deed as it
 * would come to you at the price on the page, so the income is the NOI beside that price. What is the seller's stays out: its loan, and
 * the least it would take.
 */
export function ListedBuilding({ rec, h, game, parcels, children }: { rec: ParcelRecord; h: Holding; game: GameState; parcels: ParcelTable; /** its score, at the bottom right */ children: ReactNode }) {
  useNativeReads();
  const bbl = rec.bbl;
  const f = useMemo(() => {
    const { value, placeholder } = withReadStatus(() => readFile(game, parcels, rec, bbl, h));
    return value && placeholder ? { ...value, unread: true } : value;
  }, [nativeReadsVersion(), game, parcels, rec, bbl, h]);
  const [lens, setLens] = useState<Lens>("use");
  const [pick, setPick] = useState<Pick | null>(null);
  const [asOf, setAsOf] = useState<number | null>(null);
  const { root, tip, hotSink, setHot, onMove, onClick } = usePointer(f, setPick);
  if (!f) return null;
  const who = pick?.kind === "tenant" && f.tenants[pick.idx] ? pick.idx : null;
  return (
    <div className="pf-listed" ref={root} onMouseMove={onMove} onMouseLeave={() => setHot(null)}>
      <div className={"pf-main" + (f.tenants.length ? "" : " pf-main-one")}>
        <div className="pf-stage" onClick={onClick}><BuildingStage f={f} rec={rec} lens={lens} setLens={setLens} asOf={asOf} pick={pick} hotSink={hotSink} /></div>
        {f.tenants.length > 0 && <div className="pf-side-col">
          {who !== null && <TenantCard f={f} game={game} parcels={parcels} idx={who} back={<button type="button" className="pf-link" onClick={() => setPick(null)}>Back to rent roll</button>} />}
          {who === null && <Roster f={f} lens={lens} pick={pick} onClick={onClick} />}
        </div>}
      </div>
      <div onClick={(e) => { if ((e.target as Element).closest?.(".pf-cal-row[data-k]")) onClick(e); }}>
        <Calendar f={f} lens={lens} asOf={asOf} setAsOf={setAsOf} pick={pick} ghosts={null} />
      </div>
      <div className="pf-ledgers pf-ledgers-two" onClick={onClick}>
        <div className="pf-listed-col">
          <IncomeCardM f={f} game={game} parcels={parcels} theirs />
          <PlaceCardM f={f} game={game} parcels={parcels} theirs />
        </div>
        {children}
      </div>
      <div className="pf-tip" ref={tip}><b /><span /><em /></div>
    </div>
  );
}

/** Three short lines for the block under the pointer. */
function tipFor(f: FileRead | null, k: string): [string, string, string] | null {
  if (!f) return null;
  if (k === "flats" && f.flats) {
    return [`Apartments, ${f.flats.leased} of ${f.flats.total} leased`, `Average ${usd(f.flats.roll * f.flats.unitSf / 12)}/mo`, ""];
  }
  if (k.startsWith("v:")) {
    const v = f.vac.find((x) => x.use === k.slice(2));
    if (!v) return null;
    return [`Vacant ${v.use}, ${sf(Math.round(v.vacant))}`, `Asking ${psf2(v.ask)}, market ${psf2(v.mkt)}`,
      v.onMarketM !== null && v.onMarketM > 0 ? `${v.onMarketM} mo on market` : ""];
  }
  const x = f.tenants[Number(k.slice(1))];
  if (!x) return null;
  return [
    `${x.t.name}, ${CREDIT_LABEL[x.t.credit]} credit`,
    `${sf(Math.round(x.t.sf))} at ${psf2(x.t.rentPsf)}, ${Math.abs(x.vs) < 0.005 ? "at market" : `${overUnder(x.vs)} market`}`,
    `Expires ${monthLabel(x.t.endM)}, ${yrs(x.monthsLeft)}`,
  ];
}

// ---------------------------------------------------------------- the header

/** The deed in a few words. */
function factsOf(f: FileRead, game: GameState): string[] {
  const { rec, h, bbl } = f;
  const facts: string[] = [];
  if (f.built) {
    const what = isMixedUse(rec) ? mixName(rec) : useLabel(rec);
    facts.push(what.charAt(0).toUpperCase() + what.slice(1));
    facts.push(`${rec.floors} floor${rec.floors === 1 ? "" : "s"}`, `${Math.round(rec.bldgArea).toLocaleString()} GSF`, `Built ${rec.yearBuilt}${rec.effYear ? `, effective ${Math.round(rec.effYear)}` : ""}`);
  } else {
    // a lot with a job on it is a building site, not vacant land (BUILD_DESK_PLAN 0.2)
    facts.push(f.leasedFee ? "Ground leased" : jobSite(game, bbl) ?? "Vacant land", `${sf(rec.lotArea)} lot`);
  }
  facts.push(districtLabel(rec), `Acquired ${monthLabel(h.boughtM)}`);
  return facts.filter(Boolean);
}

/** WHAT IS NEW WITH IT, under its name: two things at most, the worst first, each only where it is plainly so. */
function newsOf(f: FileRead): string {
  const m = f.memo;
  if (!f.built || !m) return "";
  const due = f.debt.monthsToMaturity;
  const empty = f.vac.reduce((a, v) => a + Math.max(0, v.vacant - v.dead), 0);
  const gap = m.inPlaceRent !== null && m.marketOnLet ? m.inPlaceRent / m.marketOnLet - 1 : 0;
  const ends = f.tenants.reduce((a, x) => a + (x.monthsLeft <= 12 ? x.rentShare : 0), 0);
  const flats = f.flats ? f.flats.total - f.flats.leased : 0;
  return [
    f.debt.sweep && "Its loan is in a cash sweep",
    due !== null && due <= 2 && (due > 0 ? `Its loan is due in ${due} month${due === 1 ? "" : "s"}` : "Its loan is due now"),
    Math.abs(gap) >= 0.05 && `Rents run ${overUnder(gap)} market`,
    flats > 0 && `${flats} of ${f.flats!.total} apartments ${flats === 1 ? "is" : "are"} empty`,
    empty >= 500 && `${sf(Math.round(empty))} is empty`,
    ends >= 0.25 && !f.flats && `${pc0(ends)} of its rent ends within a year`,
  ].filter((x) => !!x).slice(0, 2).map((x) => `${x}.`).join(" ");
}

/** THE BUILD DESK'S BAR, in the page's own head: back to the lot, what the lot is, and what undoes the last change. */
/** What the player has just set going, or how far along it is. */
function BrokeGround({ dev, month }: { dev: Development; month: number }) {
  const left = dev.deliverM - month;
  return (
    <div className="pf-broke">
      <b>{month === dev.startM ? "Ground broken" : left > 0 ? `${left} mo to opening` : "Opening"}</b>
      <span>{devUseLabel(dev.use, dev.mix, dev.floors)}, {dev.floors} {dev.floors === 1 ? "floor" : "floors"}, opens {monthLabel(dev.deliverM)}</span>
      <button type="button" className="btn btn-buy" onClick={() => { useStore.getState().focus(dev.bbl, true); if (GODOT && dev.shell === undefined) siteWatch.start(dev.bbl); }}>{GODOT && dev.shell === undefined ? "Watch site" : "View on map"}</button>
    </div>
  );
}

function RoomBar({ f, game, onBench }: { f: FileRead; game: GameState; onBench: OpenBench }) {
  useNativeReads();
  const st = useStudioCtx();
  const urgent = f.moves.filter((m) => m.tone === "urgent").length;
  const step = (which: "undo" | "redo") => {
    const s = st?.[which], name = which === "undo" ? "Undo" : "Redo";
    return <button type="button" className="btn btn-sm" disabled={!s} aria-label={s ? `${name}: ${s[0]}` : name} title={s ? undefined : `Nothing to ${which}`} onClick={() => s?.[1]()}>{name}</button>;
  };
  return (
    <>
      <button type="button" className={"btn btn-sm" + (urgent > 0 ? " pf-todo-urgent" : "")} onClick={() => onBench("todo")}>
        Back to lot{urgent > 0 && <span className="pf-count">{urgent} to do now</span>}</button>
      <span className="pf-room-facts"><HistoricChip game={game} bbl={f.bbl} /> {factsOf(f, game).join(", ")}</span>
      <span className="pf-room-acts">
        {st && <>{step("undo")}{step("redo")}</>}
        <Menu label="More" items={[
          { label: "Nearby lots", act: () => onBench("site") },
          { label: "Map", act: () => useStore.getState().focus(f.bbl, true) },
          ...(GODOT ? [{ label: "Street view", act: () => walkTo(f.bbl) }] : []),
        ]} />
      </span>
    </>
  );
}

function IdentityRaw({ f, game, bench, onBench }: { f: FileRead; game: GameState; bench: BenchMode; onBench: OpenBench }) {
  useNativeReads();
  const { h, bbl } = f;
  const facts = factsOf(f, game);
  const says = useNewLook() ? newsOf(f) : "";
  return (
    <div className="pf-id">
      {says && <p className="pf-says">{says}</p>}
      <div className="pf-id-facts">
        {h.sale && <span className="pf-chip pf-chip-sale">Listed {usd(h.sale.ask)}</span>}
        {h.renovatingUntilM !== undefined && game.month < h.renovatingUntilM && <span className="pf-chip pf-chip-work">Renovating to {monthLabel(h.renovatingUntilM)}</span>}
        {game.developments[bbl] && <span className="pf-chip pf-chip-work">Under construction</span>}
        {h.loan?.sweep && <span className="pf-chip pf-chip-bad">Cash sweep</span>}
        {facts.map((x, i) => <span key={i} className="pf-fact">{x}</span>)}
      </div>
      <div className="pf-id-btns">
        <Beside game={game} bbl={bbl} />
        <button type="button" className="btn btn-sm" onClick={() => useStore.getState().focus(bbl, true)}>Map</button>
        <Menu label="More" items={[
          ...(["build", "site", "history"] as const).map((m) => ({
            label: m === "build" ? (f.built ? "Convert or rebuild" : "Build") : BENCH_Q[m], on: bench === m, act: () => onBench(bench === m ? "todo" : m),
          })),
          ...(GODOT ? [{ label: "Street view", act: () => walkTo(bbl) }] : []),
        ]} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- six answers

/** A value against a line it is tested against. `lo` true: under the line is the bad side. */
function Meter({ v, mark, max, bad }: { v: number; mark?: number | null; max: number; bad?: boolean }) {
  const w = (x: number) => `${(Math.max(0, Math.min(1, x / max)) * 100).toFixed(1)}%`;
  return (
    <div className="pf-meter">
      <div className={"pf-meter-fill" + (bad ? " pf-meter-bad" : "")} style={{ width: w(v) }} />
      {mark !== undefined && mark !== null && <div className="pf-meter-mark" style={{ left: w(mark) }} />}
    </div>
  );
}

/** The last few years of a recorded series, as a line. */

type KvRow = [ReactNode, ReactNode, { bad?: boolean; warn?: boolean; strong?: boolean }?] | null | false | undefined | 0 | "";
/** One card: one figure and one line (ui-revamp/DECLUTTER.md). `more` is the rest of what it stood for: the top of the desk it opens. */
interface Answer {
  q: string; v: ReactNode; exact?: string; line?: ReactNode;
  /** red: money being lost, or a limit broken; amber: close to it */
  bad?: boolean; lineTone?: "bad" | "warn";
  /** `lever`: what the card opens on its desk, where its link names one */
  mode?: BenchMode; lever?: LeverKey; door?: string; more?: KvRow[];
}

/** A figure that is a button. */
const pressable = (onClick: (() => void) | undefined, on: boolean) => (onClick ? {
  onClick, role: "button", tabIndex: 0, "aria-pressed": on,
  // a defined word in the middle of it (DSCR, on Debt) took the click and opened the glossary page; its hover is enough here
  onClickCapture: (e: RMouseEvent) => { if ((e.target as Element).closest(".gloss")) { e.stopPropagation(); onClick(); } },
  onKeyDown: (e: RKeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } },
} : {});

export function Vital({ q, v, line, bad, lineTone, exact, onClick, door, on }: Omit<Answer, "mode" | "lever" | "more"> & {
  onClick?: () => void;
  /** it is open, beside the building */
  on?: boolean;
}) {
  return (
    <div className={"pf-vital" + (onClick ? " pf-vital-btn" : "") + (on ? " on" : "")} data-answer={q} {...pressable(onClick, !!on)}>
      <div className="pf-vital-q"><span>{q}</span>{door && <em className="pf-vital-door">{door}</em>}</div>
      <div className={"pf-vital-v" + (bad ? " pf-bad" : "")} title={exact}>{v}</div>
      {line && <div className={"pf-vital-k" + (lineTone === "bad" ? " pf-bad" : lineTone === "warn" ? " pf-warn" : "")}>{line}</div>}
    </div>
  );
}

function answersOf(f: FileRead, game: GameState, parcels: ParcelTable): Answer[] {
  const { rec, h, bbl, memo: m, debt } = f;
  const best = maxBuildable(rec), scheme = buildNow(landRead(rec, game.econ));
  const value = m ? m.value : cityAppraisal(game, bbl).v;
  const br = blockReport(game, parcels, rec.block);
  const drift = br?.drift ?? 0;
  const sp = scoreParts(rec, game.econ, undefined, h.condIdx);
  const b = f.built ? (sp.building ?? buildingScore(rec, { condIdx: h.condIdx }, game)) : null;
  // a lot's NOI is the one the ledger books every month (holdingNOIYr): the car park's takings less the tax and insurance;
  // a lot with ground broken on it takes nothing (value.ts siteAtWork)
  const onSite = !m && !f.leasedFee && siteAtWork(game, bbl);
  const noi = m ? m.noi : ownedHoldingNoiYr(game, parcels, h);
  const cf = noi - debt.dsYr;
  // FREE RENT ON ITS OWN: the NOI is on contract rents; while a tenant pays none, the building brings in less
  const freeTo = m ? Math.max(0, ...f.tenants.filter((x) => x.free).map((x) => x.t.freeUntilM!)) : 0;
  const cfFree = freeTo > 0 ? ownedHoldingNoiYr(game, parcels, h) - debt.dsYr : cf;
  const debtAll = debt.balance + debt.mezz + debt.facility, test = lenderTest(rec, game, h);
  const job = game.developments[bbl];
  const { spent: inJob, loan: jobLoan } = jobMoney(game, bbl);
  const equity = (value + inJob - jobLoan - debtAll) * (1 - (h.jv?.share ?? 0));
  const r = m?.roll ? occRead(rec, m.roll) : null;
  const mtm = m && m.inPlaceRent !== null && m.marketOnLet ? m.inPlaceRent / m.marketOnLet - 1 : null;
  const gapAsk = askGap(f);
  const cost = costPaid(h) + inJob;
  const gain = costPaid(h) > 0 ? (value + inJob) / cost - 1 : null;
  // WHICH NUMBER NET WORTH CARRIES (playtest O8, 2026-12-10: a lot read "Value
  // $2.03M" beside "Land value $1.16M" with nothing saying which counts). Value
  // is the appraisal of record (value.ts ownedHoldingValueFromRec): struck each
  // January and held all year, a deed bought since carried at what it cost
  // until its first January. Land value is the city's January appraisal of the
  // ground alone (cityAppraisal `land`).
  const atCost = h.yrApprY === undefined && costPaid(h) > 0;
  // (a building is also appraised the month it opens, and a deed the month a ground lease or a demolition changes it)
  const sold = h.sale?.offer?.contract ? h.sale.offer.price : null;
  const basis = atCost ? "at cost until Jan" : `${monthLabel(h.yrApprM ?? 0).slice(0, 3)} appraisal`;
  const equityLine = ownedFigure(game, h, "Equity", equity, usd);
  const land = cityAppraisal(game, bbl), landNow = land.land * rec.lotArea;
  const noSale = whyNoSale(game, bbl, h);
  // (what a card says is not said again on the desk beside it)
  const saysCost = gain !== null && !(sold !== null && sold < value) && !(noSale && !h.sale);
  const seller: Answer = {
    q: "Value", mode: "sale", door: h.sale ? "Sale" : noSale ? "Details" : "Sell", v: usd(value + inJob), exact: usdExact(value + inJob),
    // why it cannot be sold is said here; else what it made
    line: sold !== null && sold < value ? `Net worth counts the ${usd(sold)} contract` : noSale && !h.sale ? noSale : saysCost ? `Cost ${usd(cost)}, ${signed(gain!)}` : equityLine,
    more: [
      inJob > 0 ? [m ? "Building" : "Land", `${usd(value)}, job cost ${usd(inJob)}`] : m && ["Per sf", `$${Math.round(value / Math.max(1, rec.bldgArea)).toLocaleString()}, ${m.noi > 0 ? (m.noi < value ? `${((m.noi / value) * 100).toFixed(1)}% cap` : "less than a year of its NOI") : "no income"}`],
      ["Basis", cap1(basis)],
      gain !== null && !saysCost && ["Cost", `${usd(cost)}, ${signed(gain)}`],
      ["Equity", equityLine.replace(/^Equity /, "")],
      noSale && !h.sale && !atCost && !job && value > 0 && ["Range", band(bbl, value)],
    ],
  };
  const earns: Answer = {
    q: "NOI", mode: m ? "earn" : undefined, door: m ? "Income" : undefined, v: usd(noi), exact: `${usdExact(noi)}/yr`, bad: noi < 0,
    line: cfFree < cf - 1 ? `Cash flow ${usd(cfFree)}/yr until free rent ends` : debt.dsYr > 0 ? `Cash flow ${usd(cf)}/yr` : m ? "Per year, in place" : f.leasedFee ? "Ground rent, per year" : onSite ? "Per year, building site" : "Per year, parking lot",
    lineTone: (cfFree < cf - 1 || debt.dsYr > 0) && cfFree < 0 ? "bad" : undefined,
    more: [
      cfFree < cf - 1 && [`Cash flow from ${monthLabel(freeTo)}, free rent over`, `${usd(cf)}/yr`, { bad: cf < 0 }],
    ],
  };
  const full: Answer = m ? {
    q: "Occupancy", mode: "full", door: "Leasing", v: r?.fullyLet ? "100%" : pc0(m.occ),
    line: m.waltYrs !== null ? <><Gloss term="WALT">WALT</Gloss> {m.waltYrs.toFixed(1)} yr</> : f.flats ? "1 yr leases" : "No leases",
    more: [
      ["Leased", r?.fullyLet ? `All leasable space. ${sf(r.remainderSf)} too small to lease` : `${Math.round(m.rentable * (r?.occ ?? m.occ)).toLocaleString()} of ${sf(m.rentable)}`],
    ],
  } : {
    q: "Best size", mode: f.leasedFee ? undefined : "build", door: f.leasedFee ? undefined : "Build", v: best.gsf > 0 ? `${Math.round(best.gsf).toLocaleString()} GSF` : "None",
    line: best.gsf > 0 ? `${scheme?.floors === best.floors ? schemeLabel(scheme.use, best.floors) : `${best.floors} floor${best.floors === 1 ? "" : "s"}`}` : "At today's rents and costs",
  };
  const askFar = !!gapAsk && Math.abs(gapAsk.gap) > ASK_GAP_WARN && !(gapAsk.gap > 0 && atMarketAsk(h, gapAsk.use));
  const saysAsk = askFar && Math.abs(gapAsk!.gap) > ASK_GAP_BAD;
  const rent: Answer = m ? {
    q: "Rent vs market", mode: "rent", door: "Rents",
    v: mtm === null ? "No leases" : Math.abs(mtm) < 0.005 ? "At market" : overUnder(mtm),
    // an asking rent far off the market empties a building while nobody looks: it comes before the rent in place
    line: saysAsk ? `Asking ${askGapWord(gapAsk!.gap)}` : mtm === null ? <><Gloss term="market rent">Market</Gloss> {psf2(m.marketRent)}/sf</> : `${psf2(m.inPlaceRent!)}/sf, market ${psf2(m.marketOnLet ?? m.marketRent)}`,
    lineTone: saysAsk ? "warn" : undefined,
    more: [
      saysAsk && mtm !== null && ["In place", `${psf2(m.inPlaceRent!)}/sf`],
      saysAsk && [<Gloss key="m" term="market rent">Market</Gloss>, `${psf2(m.marketOnLet ?? m.marketRent)}/sf`],
      askFar && !saysAsk && ["Asking", askGapWord(gapAsk!.gap), { warn: true }],
    ],
  } : { q: "Land value", mode: "site", door: "Site", v: usd(landNow), exact: usdExact(landNow), line: `$${Math.round(landNow / Math.max(1, rec.lotArea)).toLocaleString()}/sf of lot, ${monthLabel(land.landM)} appraisal` };
  const dscrLine = debt.now === null ? null : <><Gloss term="DSCR" /> {cover(debt.now, "x")}{dscrNowLabel(h).slice(5)}</>;
  const due = debt.monthsToMaturity, dueWords = due === null ? null : due > 0 ? `Due in ${yrs(due)}` : "Due now";
  // THE WORST FIRST, then how many more (DECLUTTER.md rule 4); all of it is on the Debt desk.
  const ltvOver = !!h.loan && debt.ltvTested && debt.ltv !== null && debt.maxLtv !== null && debt.ltv > debt.maxLtv;
  const live = covenantLive(h.loan, game.month);
  const wrong: [ReactNode, "bad" | "warn"][] = !h.loan ? [] : ([
    due !== null && due <= 2 && [dueWords, "bad"],
    test?.failing && [`${test.label}: ${test.words}`, "bad"],
    ltvOver && [<><Gloss term="LTV" /> {pc0(debt.ltv!)}, max {pc0(debt.maxLtv!)}</>, live ? "bad" : "warn"],
    debt.sweep && ["Cash sweep", "bad"],
    uncovered(debt.now) && [dscrLine, "bad"],
    due !== null && due > 2 && due <= 12 && [dueWords, "warn"],
    test?.close && !test.failing && [`${test.label}: ${test.words}`, "warn"],
  ] as ([ReactNode, "bad" | "warn"] | false | undefined)[]).filter((x) => !!x);
  const debtLine: ReactNode = !h.loan
    ? debt.facility > 0 && game.facility ? `In the portfolio facility, due ${monthLabel(game.facility.maturityM)}` : null
    : wrong.length ? <>{wrong[0][0]}{wrong.length > 1 && ` +${wrong.length - 1}`}</> : dscrLine ?? dueWords;
  const owes: Answer = job && !h.loan
    // THE JOB'S LOAN IS THE DEED'S DEBT while it builds: what the lender has funded of what it promised
    ? { q: "Debt", v: job.commitment > 0 ? usd(job.loanBalance) : "No loan", line: job.commitment > 0 ? `Drawn of ${usd(job.commitment)}, ${job.ratePct.toFixed(2)}% construction loan` : "Equity funded" }
    : { q: "Debt", mode: "debt", lever: debt.facility > 0 && !h.loan ? "loan" : "refi", door: h.loan ? "Refinance" : debt.facility > 0 ? "Manage" : "Borrow", v: debtAll > 0 ? usd(debtAll) : "No debt", exact: debtAll > 0 ? usdExact(debtAll) : undefined, bad: debt.sweep || !!test?.failing || (ltvOver && live), line: debtLine, lineTone: wrong[0]?.[1] };
  const demandSince = game.month < 12 ? null : `Demand ${Math.abs(drift) >= 0.5 ? points(drift) : "flat"} since ${START_YEAR}`;
  const place: Answer = {
    q: b ? "Score" : "Demand", mode: b ? "building" : undefined, door: b ? "Manage" : undefined, v: `${b ? sp.score : Math.round(demandNow(game, rec))}/100`,
    line: b ? `Class ${b.grade}, ${h.condition} condition` : demandSince && cap1(demandSince.slice(7)),
    more: [demandSince && ["Demand", cap1(demandSince.slice(7))]],
  };
  return [seller, earns, full, rent, owes, place];
}

function VitalsRaw({ f, game, parcels, onDesk, onBench, bench }: {
  f: FileRead; game: GameState; parcels: ParcelTable; onDesk: (t: DeskTab) => void; onBench: OpenBench; bench: BenchMode;
}) {
  useNativeReads();
  return (
    <div className="pf-vitals">
      {answersOf(f, game, parcels).map(({ mode, lever, more: _, ...a }) => (
        // a second click on the open answer puts the card back to the list of things to do
        <Vital key={a.q} {...a} on={!!mode && bench === mode}
          onClick={!mode ? undefined : mode === "debt" && f.leasedFee ? () => onDesk("money") : () => (bench === mode ? onBench("todo") : onBench(mode, lever))} />
      ))}
    </div>
  );
}

/** The same answers as a list, the value over them: each still opens its desk. */
function SumsRaw({ f, game, parcels, onDesk, onBench }: {
  f: FileRead; game: GameState; parcels: ParcelTable; onDesk: (t: DeskTab) => void; onBench: OpenBench;
}) {
  useNativeReads();
  const [value, ...rest] = answersOf(f, game, parcels);
  const press = (a: Answer) => pressable(a.mode && (a.mode === "debt" && f.leasedFee ? () => onDesk("money") : () => onBench(a.mode!, a.lever)), false);
  return (
    <div className="pf-sums">
      <div className="pf-sum pf-sum-lead" data-answer={value.q} {...press(value)}>
        <span className="pf-sum-v" title={value.exact}>{value.v}</span>
        <span className="pf-sum-k">{value.q}{value.line && <>. <span className={lineTone(value)}>{value.line}</span></>}</span>
        {value.door && <em className="pf-sum-door">{value.door}</em>}
      </div>
      {rest.map((a) => (
        <div key={a.q} className="pf-sum" data-answer={a.q} {...press(a)}>
          <span className="pf-sum-q">{a.q}{a.line && <i className={lineTone(a)}>{a.line}</i>}</span>
          <span className={"pf-sum-v" + (a.bad ? " pf-bad" : "")} title={a.exact}>{a.v}</span>
          <em className="pf-sum-door">{a.door}</em>
        </div>
      ))}
    </div>
  );
}
const lineTone = (a: Answer) => (a.lineTone === "bad" ? "pf-bad" : a.lineTone === "warn" ? "pf-warn" : undefined);

/** The building's space, let and empty; of the empty, what is still being made ready after a move-out. */
function SpaceBar({ f, occ }: { f: FileRead; occ: number }) {
  const m = f.memo!, all = Math.round(m.rentable), let_ = Math.round(m.rentable * occ), empty = Math.max(0, all - let_);
  const turning = Math.min(empty, Math.round(f.vac.reduce((a, v) => a + v.turning, 0)));
  return (
    <div style={{ "--mc": "var(--accent)" } as CSSProperties}>
      <ShareBar parts={[
        { label: "Leased", v: let_, text: `${let_.toLocaleString()} of ${sf(all)}`, fill: "solid" },
        ...(turning > 0 ? [{ label: "Empty, being made ready", v: turning, text: sf(turning), fill: "hatch" as const }] : []),
        { label: turning > 0 ? "Empty, ready to lease" : "Empty", v: empty - turning, text: sf(empty - turning), fill: "empty" },
      ]} />
    </div>
  );
}

/** What the card that opened this desk has no room for, first on the desk. */
function AnswerRest({ f, game, parcels, bench }: { f: FileRead; game: GameState; parcels: ParcelTable; bench: BenchMode }) {
  useNativeReads();
  const rows = answersOf(f, game, parcels).find((a) => a.mode === bench)?.more?.filter(Boolean);
  const r = f.memo?.roll ? occRead(f.rec, f.memo.roll) : null;
  if (bench === "full" && f.memo && !r?.fullyLet) return <SpaceBar f={f} occ={r?.occ ?? f.memo.occ} />;
  return rows?.length ? <KV rows={rows} /> : null;
}

// ---------------------------------------------------------------- the side column

function KV({ rows }: { rows: KvRow[] }) {
  return (
    <div className="pf-kv">
      {rows.filter(Boolean).map((r, i) => {
        const [k, v, o] = r as [ReactNode, ReactNode, { bad?: boolean; warn?: boolean; strong?: boolean }?];
        return (
          <div key={i} className="pf-kv-row">
            <span className="pf-kv-k">{k}</span>
            <span className={"pf-kv-v" + (o?.bad ? " pf-bad" : o?.warn ? " pf-warn" : "") + (o?.strong ? " pf-strong" : "")}>{v}</span>
          </div>
        );
      })}
    </div>
  );
}

/** THE RENT ROLL: the roll as a list, biggest rent first; the column heads sort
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
  const head = (k: RosterSort, label: string) => {
    const up = (k === "name" || k === "end") !== sort.flip; // name and expiry read up from the top by default
    return (
    <button type="button" className={"pf-roster-sort" + (sort.k === k ? " pf-on" : "")}
      onClick={(e) => { e.stopPropagation(); setSort((s) => s.k === k ? { k, flip: !s.flip } : { k, flip: false }); }}>
      {label}{sort.k === k ? (up ? " ▲" : " ▼") : ""}
    </button>
    );
  };
  return (
    <div className="pf-card pf-roster" onClick={onClick}>
      <div className="pf-h">Rent roll <span className="pf-dim">{rows.length} {rows.length === 1 ? "lease" : "leases"}</span>
        {sort.k !== "rent" && <button type="button" className="pf-link pf-roster-reset" onClick={(e) => { e.stopPropagation(); setSort({ k: "rent", flip: false }); }}>Sort by rent</button>}
      </div>
      <div className="pf-roster-row pf-roster-head">
        <i />
        {head("name", "Tenant")}
        {head("sf", "sf")}
        {head("psf", "$/sf")}
        {head("end", "Ends in")}
      </div>
      <div className="pf-roster-rows">
        {rows.map((x) => (
          <div key={x.idx} data-k={`t${x.idx}`} className={"pf-roster-row" + (pick?.kind === "tenant" && pick.idx === x.idx ? " pf-on" : "")}>
            <i style={{ background: tenantFill(lens, x) }} />
            <span>{x.t.name}{(x.t.nonRenewM !== undefined || x.t.leavingFor) && <span className="pf-warn">, leaving</span>}</span>
            <em>{Math.round(x.t.sf).toLocaleString()}</em>
            <em>${(x.rentYr / Math.max(1, x.t.sf)).toFixed(2)}</em>
            <em>{x.monthsLeft <= 0 ? "now" : x.monthsLeft < 24 ? `${x.monthsLeft} mo` : `${(x.monthsLeft / 12).toFixed(1)} yr`}</em>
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

/** The desks where who pays rent is not the question: the roll is their last row, shut. */
const ROLL_SHUT = new Set<BenchMode>(["sale", "earn", "debt", "building"]);
function RollRow({ bbl, n, roll }: { bbl: string; n: number; roll: ReactNode }) {
  const row = useRows(bbl);
  return <div className="pf-bench pf-roll-row">{row("roll", "Rent roll", `${n} lease${n === 1 ? "" : "s"}`, () => roll)}</div>;
}

function Inspector({ f, game, parcels, pick, setPick, doMove, onBench, bench, lever, setLever, setLens, onDesk, roll }: { roll: ReactNode;
  f: FileRead; game: GameState; parcels: ParcelTable; pick: Pick | null; setPick: (p: Pick | null) => void;
  doMove: (m: Move) => void; onBench: OpenBench; bench: BenchMode; lever: LeverKey | null; setLever: (k: LeverKey | null) => void; setLens: (l: Lens) => void; onDesk: (t: DeskTab) => void;
}) {
  const back = <button type="button" className="pf-link" onClick={() => setPick(null)}>Back to {BENCH_Q[bench]}</button>;
  if (pick?.kind === "tenant" && f.tenants[pick.idx]) return <TenantCard f={f} game={game} parcels={parcels} idx={pick.idx} back={back} onBench={onBench} />;
  if (pick?.kind === "vacant") {
    const v = f.vac.find((x) => x.use === pick.use);
    if (v) return <VacantCard f={f} game={game} parcels={parcels} v={v} back={back} onBench={onBench} />;
  }
  if (pick?.kind === "flats" && f.flats) return <FlatsCard f={f} game={game} back={back} onBench={onBench} />;
  const urgent = f.moves.filter((m) => m.tone === "urgent").length;
  const purse = fundableNow(game, parcels, { bbl: f.bbl }), own = fundableNow(game, parcels);
  const onJob = !!game.developments[f.bbl];
  // (the Sell desk opens on its own answer; a building that cannot be sold has only the card's own facts to show)
  const selling = bench === "sale" && (!!f.h.sale || !whyNoSale(game, f.bbl, f.h));
  // AN ANSWER IS OPEN: the levers that move it, in place of the list
  if (bench !== "todo") {
    return (
      <div className="pf-card pf-next pf-next-bench">
        <button type="button" className={"pf-link pf-todo-back" + (urgent > 0 ? " pf-todo-urgent" : "")} onClick={() => onBench("todo")}>
          To do{f.moves.length > 0 && <span className={"pf-count" + (urgent > 0 ? "" : " pf-count-calm")}>{f.moves.length}</span>}
        </button>
        {!selling && <div className="pf-h pf-bench-h">{bench === "build" && onJob ? "The job" : BENCH_Q[bench]}</div>}
        {!selling && <AnswerRest f={f} game={game} parcels={parcels} bench={bench} />}
        {bench === "history" ? <HistoryBench f={f} game={game} parcels={parcels} />
          : bench === "site" ? <SiteBench f={f} game={game} parcels={parcels} lever={lever} setLever={setLever} onDesk={() => onDesk("summary")} />
          : bench === "build"
          ? <BuildBench f={f} game={game} parcels={parcels} lever={lever} setLever={setLever} onDesk={() => onDesk("summary")} onSite={() => onBench("site", "assemble")} onBench={onBench} />
          : <Bench f={f} game={game} parcels={parcels} mode={bench} lever={lever} setLever={setLever} setLens={setLens} onBench={onBench} />}
        {roll && ROLL_SHUT.has(bench) && <RollRow bbl={f.bbl} n={f.tenants.length} roll={roll} />}
      </div>
    );
  }
  return (
    <div className="pf-card pf-next">
      <div className="pf-h">To do{urgent > 0 && <span className="pf-count">{urgent}</span>}</div>
      {f.moves.length === 0 && <div className="pf-dim pf-quiet">None</div>}
      <div className="pf-moves">
        {f.moves.map((m) => {
          // your own cash and credit pay for an appeal; a commission comes from what the building's owner has
          const has = m.act.kind === "appeal" ? own : purse;
          const cash = m.act.kind === "appeal" ? m.act.fee > has : m.act.kind === "extend" && m.act.cost > has;
          return (
            <div key={m.key} className={`pf-move pf-move-${m.tone}`}>
              <div className="pf-move-text">
                <div className="pf-move-verb">{m.verb}</div>
                <div className="pf-move-line">{m.line}</div>
                {m.why && <div className="pf-move-why">{m.why}</div>}
                {cash && <div className="pf-move-why pf-bad">Short. Cash and available credit {usd(has)}</div>}
              </div>
              <button type="button" className={"btn btn-sm" + (m.tone === "urgent" ? " btn-buy" : "")} disabled={cash}
                onClick={() => doMove(m)}>{m.act.label}</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Who pays a lease's OpEx and taxes (value.ts recoveryOf). */
const RECOVERY: Record<string, ReactNode> = {
  gross: <Gloss term="gross lease">Gross</Gloss>, base: <Gloss term="base-year stop">Base year</Gloss>, nnn: <Gloss term="NNN" />,
};

/** An LOI's net rent and cost at signing, the same read every screen prints (letterRead). */
function LetterLine({ game, parcels, l }: { game: GameState; parcels: ParcelTable; l: LOI }) {
  useNativeReads();
  const r = letterRead(game, parcels, l);
  return <><Gloss term="net effective">Net effective</Gloss> {psf2(r.ne)}, {Math.abs(r.vsMkt) < 0.005 ? "at market" : `${overUnder(r.vsMkt)} market`}. {cap1(billWords(r.bill))}.</>;
}

function TenantCard({ f, game, parcels, idx, back, onBench }: { f: FileRead; game: GameState; parcels: ParcelTable; idx: number; back: ReactNode; /** none on a building you do not own: its leases are not yours to change */ onBench?: OpenBench }) {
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
  const floors = x.floorLo !== null && x.floorHi !== null ? (x.floorLo === x.floorHi ? `floor ${x.floorLo}` : `floors ${x.floorLo} to ${x.floorHi}`) : null;
  return (
    <div className="pf-card">
      {back}
      <div className="pf-who">
        <div className="pf-who-name"><Mark kind={tenantMark(t.use ?? f.rec.class)} name={t.name} /><BizLink t={t} /></div>
        <span className={`pf-credit pf-credit-${t.credit}`}>Credit {CREDIT_LABEL[t.credit]}</span>
      </div>
      <div className="pf-who-sub">{tenantTrade(game, t)}, since {START_YEAR + Math.floor(t.startM / 12)}{floors ? `, ${floors}` : ""}</div>
      <div className="pf-trio">
        <div><b>{psf2(t.rentPsf)}</b><span>rent/sf</span></div>
        <div><b className={x.vs > 0.1 ? "pf-warn" : ""}>{Math.abs(x.vs) < 0.005 ? "At market" : overUnder(x.vs)}</b><span>market {psf2(x.mkt)}</span></div>
        <div><b className={x.monthsLeft <= 12 ? "pf-warn" : ""}>{yrs(x.monthsLeft)}</b><span>expires {monthLabel(t.endM)}</span></div>
      </div>
      <KV rows={[
        ["Space", `${sf(Math.round(t.sf))}, ${pc0(t.sf / Math.max(1, f.memo?.rentable ?? t.sf))} of building`],
        ["Annual rent", `${usd(x.rentYr)}, ${pc0(x.rentShare)} of ${f.flats ? "commercial rent" : "building"}`, { strong: true }],
        ["Escalations", `${bumpOf(t).toFixed(1)}%/yr`],
        ["Lease type", RECOVERY[rc] ?? RECOVERY.gross],
        ["Free rent", x.free ? `To ${monthLabel(t.freeUntilM!)}` : "None", { warn: x.free }],
        ["Last buildout", monthLabel(t.fitM ?? t.startM)],
        (t.deposit ?? 0) > 0 && ["Security deposit", usd(t.deposit!)],
        staff > 1.3 && ["Headcount", `${staff.toFixed(1)}x suite capacity${noRoom ? ", no space here to expand" : ", may expand or leave"}`, { warn: true }],
        staff < 0.78 && ["Headcount", `${staff.toFixed(1)}x suite capacity`, { warn: true }],
        t.strainedM !== undefined && month - t.strainedM < 24 && ["Relations", "Strained, request declined", { warn: true }],
        notice && ["Notice", `Not renewing: ${t.leavingFor ?? t.nonRenewWhy ?? "notice given"}`, { warn: true }],
        !!t.renewal && ["Renewed", renewalAhead(t)!, { strong: true }],
        !!t.next && ["Moving to", `${resolveRec(parcels, game, t.next.bbl)?.address ?? "Another building"}, ${sf(Math.round(t.next.lease.sf))} at ${psf2(t.next.lease.rentPsf)}/sf, signed`, { warn: true }],
        ri && ["Renewal odds", `${Math.round(ri.p * 100)}%${ri.why[0] ? `, ${ri.why[0]}` : ""}`, { warn: ri.p < 0.5, strong: true }],
      ]} />
      {loi && (
        <div className="pf-callout">
          <div><b>{cap1(loi.kind)} LOI</b> {psf2(loi.rentPsf)}/sf, {longFor(loi.termM)}. <LetterLine game={game} parcels={parcels} l={loi} /></div>
          <button type="button" className="btn btn-sm btn-buy" onClick={() => { const st = useStore.getState(); st.setLoiFocus(loi.id); st.setPage("deals"); }}>Open LOI</button>
        </div>
      )}
      {!onBench ? null : e ? (
        <div className="pf-callout">
          <div>
            <b>Early extension</b> {longFor(e.addM)}, to {monthLabel(e.newEndM)}, at {psf2(e.newRent)}/sf{Math.abs(e.newRent - e.current) < 0.005 ? ", unchanged" : `, now ${psf2(e.current)}`}. {extendRead(e)} <Gloss term="LC" /> {usd(e.cost)}, due at signing.
          </div>
          <Short need={e.cost} have={fundableNow(game, parcels, { bbl: f.bbl })} />
          <button type="button" className="btn btn-sm btn-buy" disabled={e.cost > fundableNow(game, parcels, { bbl: f.bbl })} onClick={() => useStore.getState().extendLease(f.bbl, idx)}>Extend lease</button>
        </div>
      ) : (
        <div className="pf-dim pf-tipline">{noExtension(game, f.rec, f.h, idx)}</div>
      )}
      {onBench && <div className="pf-desks">
        <button type="button" className="btn btn-sm" onClick={() => onBench("rent", e ? "renew" : undefined)}>Rents</button>
      </div>}
    </div>
  );
}

function VacantCard({ f, game, parcels, v, back, onBench }: { f: FileRead; game: GameState; parcels: ParcelTable; v: FileRead["vac"][number]; back: ReactNode; onBench: OpenBench }) {
  useNativeReads();
  // like with like: the market rent is what leases sign at after free rent and fit-out, so the ask is read the same way
  const over = v.mkt > 0 && v.askNet > 0 ? v.askNet / v.mkt - 1 : 0;
  const asOthers = atMarketAsk(f.h, v.use);
  return (
    <div className="pf-card">
      {back}
      <div className="pf-who"><div className="pf-who-name">Vacant {v.use}</div></div>
      <div className="pf-who-sub">{Math.round(v.vacant).toLocaleString()} of {sf(Math.round(v.rentable))}</div>
      <div className="pf-trio">
        <div><b>{psf2(v.ask)}</b><span>asking/sf</span></div>
        <div><b className={over > 0.04 && !asOthers ? "pf-warn" : ""}>{psf2(v.askNet)}</b><span><Gloss term="net effective">net effective</Gloss></span></div>
        <div><b className={(v.onMarketM ?? 0) >= 12 ? "pf-warn" : ""}>{v.onMarketM !== null ? `${v.onMarketM} mo` : "None"}</b><span>time on market</span></div>
      </div>
      <KV rows={[
        ["Market rent", `${psf2(v.mkt)}, net ask ${Math.abs(over) < 0.005 ? "at market" : overUnder(over)}`, { warn: over > 0.04 && !asOthers }],
        ["Available now", sf(Math.round(v.avail)), { strong: true }],
        v.turning > 0.5 && ["Make-ready", `${sf(Math.round(v.turning))}${v.turningUntilM ? `, ready ${monthLabel(v.turningUntilM)}` : ""}`],
        v.dead > 0.5 && ["Unleasable remnant", `${sf(Math.round(v.dead))}, adjacent tenant only`],
        ["Rent at ask", `${usd(Math.max(0, v.vacant - v.dead) * v.ask)}/yr`],
        ["Building tours, 12 mo", `${f.tours12}`, { warn: f.tours12 === 0 }],
        ["Tenants looking", `${v.looking.firms}, ${sf(Math.round(v.looking.sf))}`, { warn: v.looking.firms === 0 }],
        v.outlook && ["Fit this space", `${v.outlook.fit}. ${v.outlook.would >= 0.95 ? `~${Math.round(v.outlook.would)}` : v.outlook.would >= 0.05 ? "Under 1" : "None"} would pay your minimum`, { warn: v.outlook.would < 1 }],
        v.outlook && v.outlook.would < 1 && outlookWhy(v.outlook) && ["Shortfall", outlookWhy(v.outlook), { warn: true }],
        f.h.leasingHold && ["Leasing", "On hold", { warn: true }],
      ]} />
      {v.blocks.length > 0 && (
        <div className="pf-blocks">
          {v.blocks.slice(0, 6).map((b) => (
            <span key={b.id}>
              {b.floorLo === b.floorHi ? `Floor ${b.floorLo}` : `Floors ${b.floorLo} to ${b.floorHi}`}{b.kind === "remnant" ? " remnant" : b.kind === "floors" ? "" : " part"}, {sf(Math.round(b.sf))}
            </span>
          ))}
        </div>
      )}
      {v.lois.map((l) => (
        <div className="pf-callout" key={l.id}>
          <div><b>{l.name}</b> {sf(l.sf)} at {psf2(l.rentPsf)}/sf, {longFor(l.termM)}. <LetterLine game={game} parcels={parcels} l={l} /> Respond by {monthLabel(l.expiresM - 1)}.</div>
          <button type="button" className="btn btn-sm btn-buy" onClick={() => { const st = useStore.getState(); st.setLoiFocus(l.id); st.setPage("deals"); }}>Open LOI</button>
        </div>
      ))}
      {v.lois.length === 0 && <div className="pf-dim pf-tipline">{v.avail > 0.5 ? "No LOIs" : "None ready to show"}</div>}
      <div className="pf-desks">
        <button type="button" className="btn btn-sm btn-buy" onClick={() => onBench("full", "ask")}>Set asking rent</button>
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
      <div className="pf-who"><div className="pf-who-name">Apartments</div></div>
      <div className="pf-who-sub">{fl.total} units, average {sf(Math.round(fl.unitSf))}, 1 yr leases</div>
      <div className="pf-trio">
        <div><b className={occ < 0.85 ? "pf-warn" : ""}>{fl.leased} of {fl.total}</b><span>leased</span></div>
        <div><b>{usd(perMo)}</b><span>average/mo in place</span></div>
        <div><b>{Math.abs(vs) < 0.005 ? "At ask" : overUnder(vs)}</b><span>in place vs asking rent</span></div>
      </div>
      {d && (
        <>
          <div className="pf-sub-h pf-flat-h">This month</div>
          <div className="pf-flat-door">
            <div><b>{d.leads}</b><span>toured</span></div>
            <div><b>{d.yes}</b><span>would pay asking rent</span></div>
            <div><b className={d.signed > 0 ? "pf-good" : ""}>{d.signed}</b><span>signed</span></div>
            <div><b className={d.left > 0 ? "pf-warn" : ""}>{d.left}</b><span>moved out{d.left > 0 && whyId !== undefined ? <> <WhyButton id={whyId} /></> : null}</span></div>
          </div>
        </>
      )}
      <KV rows={[
        ["Vacant", `${fl.total - fl.leased} unit${fl.total - fl.leased === 1 ? "" : "s"}`, { warn: occ < 0.85 }],
        ["In-place rent", `${psf2(fl.roll)}/sf`],
        ["Asking rent", `${psf2(fl.mark)}/sf, ${usd(markMo)}/mo`],
        d?.office != null && ["Leasing office estimate", `${psf2(d.office)}/sf`],
        ["Market rent", `${psf2(mkt)}/sf`],
        d && fl.total > fl.leased && ["Time to lease at ask", d.waitM >= 11.95 ? "No recent takers" : d.waitM < 0.95 ? "Under 1 mo" : `${d.waitM.toFixed(1)} mo`, { warn: d.waitM >= 3 }],
        ["Annual rent", usd(rentYr), { strong: true }],
      ]} />
      {fl.leases && (
        <>
          <div className="pf-sub-h pf-flat-h">Lease expirations, next 12 mo</div>
          <div className="pf-flat-exp">
            {fl.expiries.map((n, k) => (
              <div key={k} className="pf-flat-exp-col">
                <div className="pf-flat-exp-bar" style={{ height: `${Math.round(100 * n / top)}%` }} />
                <span>{n || ""}</span>
              </div>
            ))}
          </div>
          <div className="pf-sub-h pf-flat-h">Rent roll</div>
          <div className="pf-flat-roll">
            {fl.leases.map((x, k) => (
              <div key={k} className="pf-kv-row">
                <span className="pf-kv-k">{x.flats} unit{x.flats === 1 ? "" : "s"}, to {monthLabel(x.endM)}</span>
                <span className={"pf-kv-v" + (markMo > 0 && x.rentMo < markMo * 0.95 ? " pf-dim" : "")}>{usd(x.rentMo)}/mo</span>
              </div>
            ))}
          </div>
        </>
      )}
      {!fl.leases && <div className="pf-dim pf-tipline">Leasing starts next month</div>}
      <div className="pf-sub-h pf-flat-h">Pricing</div>
      <div className="pf-flat-pricing" role="radiogroup" aria-label="Pricing">
        <button type="button" role="radio" aria-checked={fl.pricing === "set"} className={"btn btn-sm" + (fl.pricing === "set" ? " pf-on" : "")}
          onClick={() => useStore.getState().flatsPricing(f.bbl, "set")}>Market rent</button>
        <button type="button" role="radio" aria-checked={fl.pricing === "office"} className={"btn btn-sm" + (fl.pricing === "office" ? " pf-on" : "")}
          onClick={() => useStore.getState().flatsPricing(f.bbl, "office")}>Based on tours</button>
      </div>
      <FlatsTerms f={f} fl={fl} markMo={markMo} />
      <div className="pf-desks">
        <button type="button" className="btn btn-sm btn-buy" onClick={() => onBench("full", "ask")}>Set asking rent</button>
      </div>
    </div>
  );
}

/** The weeks free a block can post on a new lease (the owner's option set, 2026-12-14: 0-12 weeks). */
const FREE_WEEK_STEPS = [0, 2, 4, 6, 8, 12];

/**
 * THE POSTED TERMS (FLATS_SEARCH_PLAN.md step 6). A household takes them or
 * walks: there is no LOI and no counter. Weeks free lower only a new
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
      <div className="pf-sub-h pf-flat-h">Free rent, new leases</div>
      <KV rows={[
        ["Offered", t.freeW > 0 ? `${t.freeW} wk${office ? ", set by leasing office" : ""}` : "None"],
        t.freeW > 0 && ["First-year rent", <>{usd(firstYrMo)}/mo, <Gloss term="face rent">face</Gloss> {usd(faceMo)}/mo</>],
        t.freedMo > 0 && ["Free rent this month", usd(t.freedMo)],
      ]} />
      <div className="pf-flat-pricing" role="radiogroup" aria-label="Free rent, new leases">
        {fl.pricing === "office" && (
          <button type="button" role="radio" aria-checked={t.own === null} className={"btn btn-sm" + (t.own === null ? " pf-on" : "")}
            onClick={() => set(null)}>Leasing office</button>
        )}
        {FREE_WEEK_STEPS.map((w) => {
          const on = t.own === w || (t.own === null && !office && w === 0);
          return (
            <button key={w} type="button" role="radio" aria-checked={on} className={"btn btn-sm" + (on ? " pf-on" : "")}
              onClick={() => set(w === 0 && fl.pricing !== "office" ? null : w)}>{w === 0 ? "None" : `${w} wk`}</button>
          );
        })}
      </div>
      <div className="pf-sub-h pf-flat-h">Renewal offer</div>
      {t.renewPsf !== null && <KV rows={[["Offered", `${usd((t.renewPsf * fl.unitSf) / 12)}/mo`]]} />}
      <div className="pf-flat-pricing" role="radiogroup" aria-label="Renewal offer">
        <button type="button" role="radio" aria-checked={t.renew === "turn"} className={"btn btn-sm" + (t.renew === "turn" ? " pf-on" : "")}
          onClick={() => useStore.getState().flatsTerms(f.bbl, { renew: "turn" })}>Face rent less turnover cost</button>
        <button type="button" role="radio" aria-checked={t.renew === "ask"} className={"btn btn-sm" + (t.renew === "ask" ? " pf-on" : "")}
          onClick={() => useStore.getState().flatsTerms(f.bbl, { renew: "ask" })}>Full face rent</button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- the three ledgers

function IncomeCardRaw({ f, game, parcels, theirs }: { f: FileRead; game: GameState; parcels: ParcelTable; /** not yours: what is left after a loan is beside the loans */ theirs?: boolean }) {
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
        <div className="pf-h">Income<span className="pf-h-note">Per year</span></div>
        <KV rows={[
          f.leasedFee && gl && ["Ground rent", usd(gl.rentYr), { strong: true }],
          f.leasedFee && gl && ["Tenant", `${gl.tenant}, to ${monthLabel(gl.endM)}`],
          lot && !site && ["Parking income", usd(lot.park)],
          lot && ["Tax and insurance", usd(-lot.carry)],
          debt.dsYr > 0 && ["Debt service", usd(-debt.dsYr)],
          ["Cash flow", usd(noi - debt.dsYr), { strong: true, bad: noi - debt.dsYr < 0 }],
        ]} />
      </div>
    );
  }
  const income = propertyIncome(game, rec, h);
  if (!income) return (
    <div className="pf-card">
      <div className="pf-h">Income</div>
      <div className="pf-dim" role="status">Income statement unavailable</div>
    </div>
  );
  const { os, inGut } = income;
  const rec_ = os.recoveredOpex + os.recoveredTax;
  const scale = Math.max(1, os.egi);
  type L = { k: string; v: number; from: number; to: number; cls: string; strong?: boolean };
  const lines: L[] = [];
  lines.push({ k: "Rent", v: os.baseRent, from: 0, to: os.baseRent, cls: "in" });
  if (rec_ > 0) lines.push({ k: "Recoveries", v: rec_, from: os.baseRent, to: os.baseRent + rec_, cls: "in" });
  let run = os.egi;
  const out = (k: string, v: number) => { if (v > 0) { lines.push({ k, v: -v, from: run - v, to: run, cls: "out" }); run -= v; } };
  out(inGut ? "OpEx, closed" : "OpEx", os.opex);
  out("Real estate taxes", os.tax);
  out("Management", os.mgmt);
  out("Reserves", os.reserve ?? 0);
  out("Ground rent", os.groundRent ?? 0);
  lines.push({ k: "NOI", v: os.noi, from: 0, to: os.noi, cls: "net", strong: true });
  if (debt.dsYr > 0) lines.push({ k: "Debt service", v: -debt.dsYr, from: os.noi - debt.dsYr, to: os.noi, cls: "out" });
  const cf = os.noi - debt.dsYr;
  if (!theirs) lines.push({ k: "Cash flow", v: cf, from: 0, to: cf, cls: cf < 0 ? "neg" : "net", strong: true });
  const x = (v: number) => Math.max(0, Math.min(100, (v / scale) * 100));
  // per foot of the building: the same rentable feet the value per foot above is struck on
  const feet = Math.max(1, m.rentable);
  const perFt = (v: number) => `${v / feet <= -0.005 ? "−" : ""}$${Math.abs(v / feet).toFixed(2)}`;
  const costs = os.opex + os.tax + os.mgmt + (os.reserve ?? 0);
  // what the tenants do not bill back: the same share the statement calls leakage, in dollars
  const unrecovered = Math.max(0, os.opex + os.tax - rec_);
  return (
    <div className="pf-card">
      <div className="pf-h">Income<span className="pf-h-note">{inGut ? "Under renovation" : theirs ? "In-place rents, taxes at your price" : "In-place rents"}</span></div>
      <div className="pf-fall">
        <div className="pf-fall-row pf-fall-head">
          <span /><span /><span className="pf-fall-v">Per year</span><span className="pf-fall-v">$/RSF</span>
        </div>
        {lines.map((l) => {
          const a = x(Math.min(l.from, l.to)), b = x(Math.max(l.from, l.to));
          return (
            <div key={l.k} className={"pf-fall-row" + (l.strong ? " pf-fall-strong" : "")}>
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
          { k: "Total expenses", note: os.egi > 0 ? pc0(costs / os.egi) + " of revenue" : "no revenue", v: -costs },
          { k: "Unrecovered", note: pc0(os.leakage) + " of OpEx and taxes", v: unrecovered >= 1.5 ? -unrecovered : 0, warn: os.leakage > 0.45 },
          f.abatement > 0 && { k: "Free rent owed", note: "total, credited to a buyer", v: -f.abatement },
        ] as ({ k: string; note?: string; v: number; warn?: boolean } | false)[]).filter((r): r is { k: string; note?: string; v: number; warn?: boolean } => !!r).map((r) => (
          <div key={r.k} className="pf-fall-row">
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
  const { h, debt, memo: m, bbl } = f;
  const loan = h.loan, test = lenderTest(f.rec, game, h);
  // one walk of the book's ledgers, when this deed changes
  const ret = useMemo(() => returnsSoFar(game, parcels).find((x) => x.bbl === bbl), [nativeReadsVersion(), game, parcels, bbl]);
  const job = game.developments[bbl];
  // what the test's twelve months hide: NOI last month, or on the leases in place, is already under its minimum
  const nowCover = m ? inPlaceCover(loan, m.noi) : null;
  const low = (d: number | null | undefined) => !!test && !test.under && d !== null && d !== undefined && d < test.min;
  const fallen = low(debt.now) || low(nowCover);
  const life = loan ? Math.max(1, loan.maturityM - loan.originM) : 1;
  const done = loan ? Math.max(0, Math.min(1, (game.month - loan.originM) / life)) : 0;
  const returns: Parameters<typeof KV>[0]["rows"] = ret ? [
    ["Equity invested", usd(ret.equityIn)],
    ["Cash returned", usd(ret.cashBack)],
    [<Gloss key="em" term="equity multiple">Equity multiple</Gloss>, `${ret.multiple.toFixed(2)}x`, { bad: ret.multiple < 1 && ret.years >= 1 }],
    ret.irr !== null && [<Gloss key="irr" term="IRR" />, signed(ret.irr, 1)],
  ] : [];
  return (
    <div className="pf-card">
      <div className="pf-h">Debt<span className="pf-h-note">{loan ? loanLender(loan) : job && job.commitment > 0 ? job.lender : debt.facility > 0 ? game.facility?.lender : null}</span></div>
      {!loan && job ? (
        <>
          <div className="pf-free">{job.commitment > 0 ? "Construction loan" : "No loan"}</div>
          <KV rows={[
            job.commitment > 0 && ["Drawn", `${usd(job.loanBalance)} of ${usd(job.commitment)}, ${job.ratePct.toFixed(2)}%`, { strong: true }],
            job.commitment > 0 && ["Interest reserve", `${usd(Math.max(0, job.interestReserve - job.reserveUsed))} left of ${usd(job.interestReserve)}`, { warn: job.interestReserve > 0 && job.reserveUsed >= job.interestReserve }],
            ["Equity spent", `${usd(job.equitySpent)} of ${usd(Math.max(job.equitySpent, job.equityBudget))}`, { strong: true }],
            ["Land", usd(job.landBasis ?? costPaid(h))],
          ]} />
        </>
      ) : loan ? (
        <>
          <div className="pf-gauges">
            {debt.now !== null && (
              <div className="pf-gauge">
                <div className="pf-gauge-top"><span>{dscrNowLabel(h)}</span><b className={uncovered(debt.now) ? "pf-bad" : ""}>{cover(debt.now, "x")}</b></div>
                {test ? <>
                  <div className="pf-gauge-top"><span>{test.label}</span><b className={test.failing ? "pf-bad" : test.under ? "pf-warn" : ""}>{cover(test.at, "x")}</b></div>
                  <Meter v={test.at} mark={test.min} max={Math.max(2.5, test.at * 1.1)} bad={test.failing} />
                  <div className="pf-gauge-sub">{test.under ? "Below min" : "Min"} {test.min.toFixed(2)}x, {test.when}{!fallen && !test.under ? `. NOI cushion ${pc0(1 - test.min / test.at)}` : ""}</div>
                </> : <div className="pf-gauge-sub">No DSCR covenant</div>}
                {fallen && <div className="pf-gauge-sub pf-warn">{low(debt.now) ? "Last month below min" : `${cover(nowCover!, "x")} on in-place NOI, below min`}</div>}
              </div>
            )}
            {debt.ltv !== null && (
              <div className="pf-gauge">
                <div className="pf-gauge-top"><span>LTV, lender's figure {usd(debt.lenderV ?? 0)}</span><b className={debt.ltvTested && debt.maxLtv !== null && debt.ltv > debt.maxLtv ? "pf-bad" : ""}>{pc0(debt.ltv)}</b></div>
                <Meter v={debt.ltv} mark={debt.ltvTested ? debt.maxLtv : null} max={1} bad={debt.ltvTested && debt.maxLtv !== null && debt.ltv > debt.maxLtv} />
                <div className="pf-gauge-sub">{debt.ltvTested && debt.maxLtv !== null
                  ? (debt.ltv <= debt.maxLtv ? `Max ${pc0(debt.maxLtv)}. Value cushion ${pc0(1 - debt.ltv / debt.maxLtv)}` : `Over max ${pc0(debt.maxLtv)}`)
                  : "No LTV covenant"}</div>
                {!!m && !!debt.lenderV && Math.abs(debt.lenderV - m.value) > m.value * 0.01 && <div className="pf-gauge-sub">Moves part way to the {usd(m.value)} appraisal each year</div>}
              </div>
            )}
            <div className="pf-gauge">
              <div className="pf-gauge-top"><span>Term</span><b className={(debt.monthsToMaturity ?? 99) <= 12 ? "pf-warn" : ""}>{(debt.monthsToMaturity ?? 0) > 0 ? `${yrs(debt.monthsToMaturity!)} left` : "Due now"}</b></div>
              <Meter v={done} max={1} bad={(debt.monthsToMaturity ?? 99) <= 12}
                mark={game.month < loan.ioUntilM && loan.ioUntilM < loan.maturityM ? (loan.ioUntilM - loan.originM) / life : null} />
              <div className="pf-gauge-sub">{monthLabel(loan.originM)} to {monthLabel(loan.maturityM)}{game.month < loan.ioUntilM && <>. <Gloss term="IO" /> to {monthLabel(loan.ioUntilM)}</>}</div>
            </div>
          </div>
          <KV rows={[
            ["Balance", `${usd(loan.balance)}, ${loan.ratePct.toFixed(2)}% ${(loan.floating ?? loan.product === "float") ? "floating" : "fixed"}`, { strong: true }],
            h.mezz && h.mezz.balance > 0 && [<Gloss key="mezz" term="mezzanine">Mezzanine</Gloss>, `${usd(h.mezz.balance)} at ${h.mezz.ratePct.toFixed(2)}%, due ${monthLabel(h.mezz.maturityM)}`],
            ...returns,
          ]} />
          <div className="pf-desks"><button type="button" className="btn btn-sm" onClick={() => onBench("debt")}>Manage debt</button></div>
        </>
      ) : (
        <>
          <div className="pf-free">{debt.facility > 0 ? "Portfolio facility" : "No debt"}</div>
          <KV rows={[debt.facility > 0 && ["Share of loan, by value", usd(debt.facility), { strong: true }], ...returns]} />
          {!f.leasedFee && !game.developments[bbl] && <div className="pf-desks"><button type="button" className="btn btn-sm" onClick={() => onBench("debt", debt.facility > 0 ? "loan" : "refi")}>{debt.facility > 0 ? "Release from facility" : "Get loan quotes"}</button></div>}
        </>
      )}
    </div>
  );
}

function PlaceCardRaw({ f, game, parcels, theirs }: { f: FileRead; game: GameState; parcels: ParcelTable; /** not yours: its score has a card of its own (BuyScore) */ theirs?: boolean }) {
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
  if ((rec.corridorM ?? 9999) < 90) tags.push("retail corridor");
  const n = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));
  const plate = plateOf(rec);
  const Bar = ({ k, v, of }: { k: string; v: number; of: number }) => (
    <div className="pf-part">
      <span>{k}</span><div className="pf-meter"><div className="pf-meter-fill pf-meter-ink" style={{ width: `${Math.max(0, Math.min(100, (v / of) * 100)).toFixed(0)}%` }} /></div><b>{Math.round(v)}<em>/{of}</em></b>
    </div>
  );
  return (
    <div className="pf-card">
      <div className="pf-h">{f.built ? "Building and location" : "Location"}<span className="pf-h-note">{cap1([districtLabel(rec), ...tags].filter(Boolean).join(", "))}</span></div>
      <div className="pf-parts">
        {!theirs && b && <Bar k="Building" v={b.score} of={100} />}
        {!theirs && b && card.building && <>
          <Bar k="Structure" v={card.building.bones} of={100} />
          <Bar k="Condition" v={card.building.condition} of={100} />
          <Bar k="Newness" v={card.building.newness} of={100} />
        </>}
        {!theirs && <Bar k="Location" v={sp.location} of={100} />}
        {f.built && <Bar k="Demand" v={demandNow(game, rec)} of={100} />}
      </div>
      {br && (
        <KV rows={[
          ["Hiring nearby", Math.abs(br.hiring) < 0.5 ? "In line with city" : `${br.hiring > 0 ? "Above" : "Below"} city, demand ${points(br.hiring)}`, { warn: br.hiring < -0.5 }],
          ["5 min walk", `${n(br.jobs)} jobs, ${n(br.residents)} residents, ${sf(br.amenitySf)} retail`],
          br.line && ["Transit", `${br.line.name}${br.line.monthsOut > 0 ? `, opens in ${longFor(br.line.monthsOut)}` : ", open"}. Demand +${br.line.pts}`, { strong: true }],
          f.built && legs.includes("industrial") && [rec.bldgClass === "F9" ? "Workshop and yard" : "Shed and yard", `Lot ${sf(rec.lotArea)}, yard ${sf(Math.max(0, Math.round(rec.lotArea - plate)))}`],
          f.built && [<Gloss key="plate" term="floorplate">Floorplate</Gloss>, `${sf(Math.round(plate))}, ${pc0(rec.net ?? rentableRatio(plate, rec.floors))} rentable`],
        ]} />
      )}
      {legs.length > 0 && (
        <table className="pf-mkt">
          <thead><tr><th>Use</th><th>Market rent here</th><th>District rent</th><th>District vacancy</th><th>City availability</th></tr></thead>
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
                  <td>{leg && leg.sf > 0 ? psf2(legRent(leg)) : ""}</td>
                  <td className={dv !== null && dv > cv + 0.03 ? "pf-warn" : ""}>{dv !== null ? `${(dv * 100).toFixed(1)}%` : ""}</td>
                  <td>{(cv * 100).toFixed(1)}%</td>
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
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels);
  const tabs: DeskTab[] = f.leasedFee ? ["summary", "money"] : ["summary"];
  return overPage(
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
          {f.built && tab === "summary" && parcels && <OwnAppraisal game={game} parcels={parcels} rec={f.rec} h={f.h} />}
        </div>
      </aside>
    </div>,
  );
}

// THE STILL PARTS. Switching the lens, picking a block or dragging the calendar
// re-renders the file; these read only the deed's month and so sit that out.
/**
 * A CARD SHOWS NO FIGURE THE ENGINE HAS NOT GIVEN. While some of it is on its way the card stays as it last stood whole, of
 * this same building: after a month it read "0/100" and "$0" for half a second. A deed bought a moment ago has no such
 * card: a bar where each figure goes. One never answered holds neither for long.
 */
const figures = <P extends { f: FileRead }>(Card: (p: P) => ReactElement<{ className: string }>) => memo(function Figures(p: P) {
  const { bbl, unread, month } = p.f, now = `${bbl}:${month}`;
  const whole = useRef<{ bbl: string; card: ReactElement<{ className: string }> } | null>(null);
  const [late, setLate] = useState("");
  const { value: card, placeholder } = withReadStatus(() => Card(p));
  if (!unread && !placeholder) whole.current = { bbl, card };
  const kept = whole.current?.bbl === bbl ? whole.current.card : null, waits = kept !== card && late !== now;
  useEffect(() => {
    if (!waits) return;
    const t = setTimeout(() => setLate(now), kept ? 2000 : 8000);
    return () => clearTimeout(t);
  }, [waits, now, !kept]);    // eslint-disable-line react-hooks/exhaustive-deps
  return !waits ? card : kept ?? cloneElement(card, { className: `${card.props.className} pf-waits` });
});

const IdentityM = memo(IdentityRaw);
const VitalsM = figures(VitalsRaw);
const SumsM = figures(SumsRaw);
const IncomeCardM = figures(IncomeCardRaw);
const DebtCardM = figures(DebtCardRaw);
const PlaceCardM = figures(PlaceCardRaw);
