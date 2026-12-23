import { fundPart } from "@/ui/kit/Owner";
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStore, type Page } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { currentCity, currentSeed } from "@/state/city";
import { locAvailable, locLimit, locRate } from "@/iface/gen/credit";
import { availability } from "@/iface/gen/space";
import { derive, nwOf, standingOf } from "@/ui/derive";
import { ordinal } from "@/iface/gen/standing";
import type { Standing } from "@/shared/types/engine/standing";
import { openViewOn } from "@/ui/panels/shared";
import { firmBookStress, firmOverheadMonthly, portfolioMonthlyCF } from "@/iface/gen/sim";
import { portfolioOccupancy } from "@/iface/gen/leasing";
import { usd, pct } from "./format";
import { nextDue } from "./nextDue";
import { DESKS, tabCounts, tabLabel, deskOf, deskCount, deskLanding, visibleTabs } from "./desks";
import DeltaChip from "@/ui/vitals/DeltaChip";
import Waterfall, { usablePrev } from "@/ui/vitals/Waterfall";
import ClockProgress, { useClockRunning } from "@/ui/ClockProgress";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion, withReadStatus } from "@/iface/runtime";

/** What to call each room in the Back button. Built from the nav itself so a
 *  renamed desk cannot drift out of sync with the label on the way back. */
const PAGE_LABEL: Partial<Record<Page, string>> = {
  ...Object.fromEntries(DESKS.flatMap((d) => d.tabs.map((t) => [t.page, tabLabel(t.page) ?? t.label]))),
  none: "Map",
  property: "Property",
  saves: "Saves",
  settings: "Settings",
  primer: "Primer",
};

/**
 * THE WAY BACK.
 *
 * You are reading a deal, you need cash, so you go to Debt and draw on the
 * line — and now you are in the Debt desk with no way to the thing you were
 * about to sign except to find it on the map again. Every desk knows how to
 * take you somewhere; none of them knew where you came from.
 *
 * The store keeps the trail (room + deed, together — restoring one without the
 * other lands you in the right desk looking at the wrong building), and this is
 * the handle. It is in the top-left corner at all times while playing, so the
 * player never has to look for it, and it names its destination so the click is
 * a decision rather than a guess.
 */
function BackButton() {
  const depth = useStore((s) => s.navBack.length);
  const prev = useStore((s) => s.navBack[s.navBack.length - 1] ?? null);
  const goBack = useStore((s) => s.goBack);
  // Alt+Left is the muscle memory every browser trained; the map owns the bare
  // arrow keys, so it stays modified.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" || !e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      useStore.getState().goBack();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  // NAME THE PLACE, NOT THE ROUTE. A parcel desk is not a Page — it is the map
  // with a deed selected — so the honest label for that entry is the building,
  // and "Map" is only right when nothing was selected. Reading "← Map" on the
  // way back from a property is how a Back button teaches people not to trust
  // it.
  const parcels = useStore((s) => s.parcels);
  // once the game is over the map lies under the closing page (RightPanel)
  const over = useStore((s) => !!s.game?.gameOver);
  const where = !prev
    ? null
    : prev.page === "none" || prev.page === "property"
      ? (over && prev.page === "none" ? "Game over" : prev.bbl ? (parcels?.[prev.bbl]?.address ?? "Property") : "Map")
      : (PAGE_LABEL[prev.page] ?? "Back");
  const deed = prev?.bbl && prev.page !== "none" && prev.page !== "property"
    ? `, ${parcels?.[prev.bbl]?.address ?? "the building"}` : "";
  return (
    <button
      type="button"
      className="nav-back"
      onClick={goBack}
      disabled={depth === 0}
      title={where ? `Back to ${where}${deed} (Alt+←)` : "Back"}
      aria-label={where ? `Back to ${where}` : "Back"}
    >
      <span className="nav-back-arrow" aria-hidden="true">←</span>
      <span className="nav-back-label">{where ?? "Back"}</span>
    </button>
  );
}

/**
 * An element's size as a CSS variable, kept current. Outside TopBar on purpose: an observer made inside it holds that
 * render's whole scope, and with it the game state of the month it was made in, for the rest of the campaign (28 MB
 * on a Great City).
 */
function publishSize(el: HTMLElement | null, name: string, side: "height" | "width", gone?: string): (() => void) | undefined {
  const root = document.documentElement;
  if (!el) { if (gone !== undefined) root.style.setProperty(name, gone); return; }
  const apply = () => root.style.setProperty(name, `${Math.round(el.getBoundingClientRect()[side])}px`);
  apply();
  const ro = new ResizeObserver(apply);
  ro.observe(el);
  return () => { ro.disconnect(); if (gone !== undefined) root.style.setProperty(name, gone); };
}

function fitVitals(box: HTMLElement | null): void {
  const row = box?.querySelector<HTMLElement>(".topbar-vital");
  if (!box || !row) return;
  const tiles = Array.from(row.querySelectorAll<HTMLElement>("[data-drop]"));
  tiles.forEach((t) => t.classList.remove("tstat-shed"));
  row.classList.remove("tstat-tight");
  for (const rank of ["1", "2", "3"]) {
    if (row.scrollWidth <= box.clientWidth) break;
    tiles.filter((t) => t.dataset.drop === rank).forEach((t) => t.classList.add("tstat-shed"));
  }
  // Every tile left is one the bar keeps. Before one is clipped (Book read
  // "thin ca" at 1100px once Line left joined), the small deltas beside the
  // labels go — the numbers stay, the month-on-month chips wait for width.
  if (row.scrollWidth > box.clientWidth) row.classList.add("tstat-tight");
  // Last resort, below ~1050px: Book. It is a warning the Cash and Next due
  // tiles are already giving in their own numbers.
  if (row.scrollWidth > box.clientWidth) tiles.filter((t) => t.dataset.drop === "4").forEach((t) => t.classList.add("tstat-shed"));
}
/** Outside TopBar for the same reason as publishSize. */
function refitVitals(box: HTMLElement | null): (() => void) | undefined {
  if (!box) return;
  const ro = new ResizeObserver(() => fitVitals(box));
  ro.observe(box);
  return () => ro.disconnect();
}

export default function TopBar() {
  useNativeReads();
  // the "End this game?" card, and whether its button takes a press yet
  const [askEnd, setAskEnd] = useState<"no" | "wait" | "yes">("no");
  // Icons-only rail. Until the player chooses, it follows the window: labels
  // from 1360px up, icons below (at 1280 the labelled rail took a sixth of
  // the window and squeezed the status bar onto two rows). A choice is
  // remembered per viewer.
  const [railPref, setRailPref] = useState<"auto" | "compact" | "full">(() => {
    try {
      const v = localStorage.getItem("bw:rail");
      if (v === "compact" || v === "full") return v;
    } catch { /* storage blocked */ }
    return "auto";
  });
  // Labels unless the player asks for icons: a rail of bare symbols at
  // laptop widths left people guessing what each one opened. Narrow windows
  // get a slimmer labelled rail instead (shell.css).
  const railCompact = railPref === "compact";
  const setRailCompact = (v: boolean) => {
    const next = v ? "compact" : "full";
    setRailPref(next);
    try { localStorage.setItem("bw:rail", next); } catch { /* storage blocked */ }
  };
  const fpsOn = useStore((s) => s.fpsOn);
  // When the meter is off, this selector is a constant 0 — so the once-a-second
  // MapView fps write cannot re-render the whole bar (and re-walk the book).
  const fps = useStore((s) => (s.fpsOn ? s.fps : 0));
  const manifest = useStore((s) => s.manifest);
  const game = useStore((s) => s.game);
  const autosave = useStore((s) => s.autosave);
  // Cash/date stay on the live game; portfolio walks (NW/CF/line) lag one
  // paint so a counter click is not blocked on walking the whole book.
  const deferredGame = useDeferredValue(game);
  // The pre-advance snapshot, deferred in step with the game it belongs to —
  // both are written by the same set(), so they settle on the same paint.
  const prevGame = useStore((s) => s.prevForDigest);
  const deferredPrev = useDeferredValue(prevGame);
  const mapOnly = useStore((s) => s.mapOnly);
  const setMapOnly = useStore((s) => s.setMapOnly);
  const advance = useStore((s) => s.advance);
  const advanceYear = useStore((s) => s.advanceYear);
  const advanceUntil = useStore((s) => s.advanceUntil);
  const advancing = useStore((s) => s.advancing);
  const page = useStore((s) => s.page);
  const fileFrom = useStore((s) => s.fileFrom);
  const clockOut = useClockRunning();
  const setPage = useStore((s) => s.setPage);
  // Portfolio walks (net worth, CF, line) only when `game` changes — not on
  // every Portfolio/Books/News click, which used to recompute them for free.
  const lastStanding = useRef<Standing | null>(null);
  const vitals = useMemo(() => {
    if (!deferredGame) {
      return {
        nw: 0, cf: 0, occ: null as number | null, vacDpp: null as number | null,
        line: 0, counts: {} as ReturnType<typeof tabCounts>,
        dNw: null as number | null, nwSpark: [] as number[],
        dCf: null as number | null, dCfSince: null as number | null,
        dRateBp: null as number | null,
        standing: null as Standing | null,
        dRank: 0,
        due: null as ReturnType<typeof nextDue>,
        lineLeft: 0, linePrev: null as number | null, monthOut: 0, overhead: 0,
      };
    }
    const parcels = useStore.getState().parcels;
    const nw = parcels ? nwOf(deferredGame, parcels) : 0;
    // THE FIRM'S CASH FLOW INCLUDES THE FIRM. This was deeds less debt, and
    // the office — ~$66K a year on a one-building book — came out of the
    // account every month without ever appearing here, so an $81K readout sat
    // over a firm clearing ~$30K. Same function the tick charges.
    // Once per state: next month's ΔCF reads this month's back from the cache.
    const firmCf = (g: typeof deferredGame) =>
      derive(g, "topbar.firmCf", () => portfolioMonthlyCF(g, parcels!) - firmOverheadMonthly(g, parcels!), [parcels]);
    const cf = parcels ? firmCf(deferredGame) : 0;
    const line = parcels ? locLimit(deferredGame, parcels) : 0;
    // WHAT MOVED THE LINE, AND WHEN IT IS SHORT (playtest M4). The limit on
    // last month's snapshot and one month of what the firm must pay (overhead
    // plus every mortgage, mezz and facility payment): the tile is red only
    // when what is left would not cover that month. Which of the bank's tests
    // sets the limit is on the Debt page (CreditLineDesk).
    const linePrevOk = usablePrev(deferredGame, deferredPrev);
    const lineWas = parcels && linePrevOk ? withReadStatus(() => locLimit(linePrevOk, parcels)) : null;
    const linePrev = lineWas && !lineWas.pending && !lineWas.placeholder ? lineWas.value : null;
    const lineLeft = parcels ? locAvailable(deferredGame, parcels) : 0;
    const overhead = parcels ? firmOverheadMonthly(deferredGame, parcels) : 0;
    let monthOut = overhead + (deferredGame.facility?.monthlyPmt ?? 0);
    // what the fund pays on its buildings is no bill of yours
    for (const h of Object.values(deferredGame.holdings)) monthOut += (1 - fundPart(deferredGame, h)) * ((h.loan?.monthlyPmt ?? 0) + (h.mezz && h.mezz.balance > 0 ? h.mezz.monthlyPmt : 0));
    // Office availability vs twelve months ago — the tell that predicts real
    // rent falls (~93% in century windows). Direct cityVac sits on its
    // frictional floor for years in a shortage and would print 0.0 forever.
    const hist = deferredGame.econ.history ?? [];
    let vacDpp: number | null = null;
    if (hist.length > 12) {
      const now = availability(deferredGame.econ, "office");
      const then = hist[hist.length - 13]?.avail?.office
        ?? hist[hist.length - 13]?.vac?.office
        ?? now;
      vacDpp = (now - then) * 100;
    }
    // THE ENGINE'S NUMBER, NOT A SECOND OPINION. This used to sum rentable
    // tenant feet over GROSS building area — its own haircut, which value.ts
    // explicitly forbids — so a fully-let building could never print 100%
    // here while Leasing called it full. One function now, shared with the
    // Leasing total: leased over lettable, operated deeds only.
    const occ = parcels ? (portfolioOccupancy(deferredGame, parcels)?.occ ?? null) : null;
    // What the leased feet pay on average — same deeds as occupancy.
    // Badges: one counter shared with the desk tabs, so the rail and the
    // tab inside the desk cannot disagree about what is waiting.
    const counts = tabCounts(deferredGame);
    // WHICH WAY, AND SINCE WHEN. ΔNW is the last two entries of the same tape
    // the Books chart draws; ΔCF walks the pre-advance snapshot with the same
    // portfolioMonthlyCF the readout uses — one quantity, one function, so the
    // chip cannot disagree with the number it sits beside. Δbp reads the rate
    // twelve months back off the tape. All of it lives in this one memo so an
    // advance still costs exactly one walk of each book.
    const nh = deferredGame.nwHistory ?? [];
    const dNw = nh.length >= 2 ? nh[nh.length - 1] - nh[nh.length - 2] : null;
    const nwSpark = nh.length >= 2 ? nh.slice(-24) : [];
    const prevOk = usablePrev(deferredGame, deferredPrev);
    const dCf = prevOk && parcels ? cf - firmCf(prevOk) : null;
    const dCfSince = prevOk ? prevOk.month : null;
    // the ten-year against a year ago
    const rateThen = hist.length > 12 ? hist[hist.length - 13]?.indexRate : undefined;
    const rateNow = deferredGame.econ.indexRate;
    const dRateBp = rateThen === undefined || rateNow === undefined ? null
      : Math.round((rateNow - rateThen) * 100);
    // YOUR PLACE ON THE STREET, always in sight. It was two tabs deep on
    // Research, which is to say the one number that says who is winning was
    // the one the player never saw. Same ranking the league table prints.
    // (a ranking not answered yet is of no firms: the last one stays on screen, never "0th / 0")
    const ranked = parcels && (deferredGame.rivals?.length ?? 0) > 0 ? standingOf(deferredGame, parcels) : null;
    const standing = ranked && !(ranked.of > 0) ? lastStanding.current : lastStanding.current = ranked;
    // Places gained or lost since the last advance — the same ranking on the
    // pre-advance snapshot the other deltas already read. That snapshot was
    // the state on screen last month, so its rank is kept, not re-ranked.
    const standPrev = standing && prevOk && parcels ? standingOf(prevOk, parcels) : null;
    const dRank = standing && standPrev ? standPrev.rank - standing.rank : 0;
    const due = nextDue(deferredGame, parcels);
    return {
      standing, dRank, due,
      nw, cf, occ, vacDpp, line, lineLeft, counts, linePrev, monthOut, overhead,
      noDeeds: Object.keys(deferredGame.holdings ?? {}).length === 0 && Object.keys(deferredGame.developments ?? {}).length === 0,
      dNw, nwSpark, dCf, dCfSince, dRateBp,
    };
  }, [nativeReadsVersion(), deferredGame, deferredPrev]);
  const {
    nw, cf, occ, vacDpp, line, lineLeft, counts, linePrev, monthOut, overhead, noDeeds, dNw, dCf, dCfSince, dRateBp, standing, dRank, due,
  } = vitals;

  // WHICH TOWN IS NOT ASKED HERE ANY MORE. The island, the size and the
  // build-out used to hang off the New-city button as a three-section
  // dropdown, which measured 973px tall at 1280x720 with its confirm button
  // 353px below the bottom of the window — fourteen options and no way to
  // reach the end of them. They live on the start screen now, which has a
  // scroller and a footer that cannot scroll away. See ui/StartMenu.tsx.
  const newRunRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLElement>(null);

  /* THE BAR PUBLISHES ITS OWN HEIGHT.
     Everything that hangs below it — the parcel panel, the page overlays, the
     deed stamp — was positioned from a constant of 60px, and the bar has not
     been 60px tall since the firm's name went under the title: it measures 91
     at 1600px and taller still when the controls wrap to a second row at
     narrow widths. While the bar faded to transparent the overlap was
     invisible; now that it is an opaque plate, it clips the panel's address
     off the top of the card.
     Fixed by measuring rather than by choosing a bigger constant, because the
     wrap means there is no constant that is right at every width. */
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => publishSize(barRef.current, "--topbar-h", "height"), []);
  // ENDING THE GAME IS A QUESTION WITH ITS OWN BUTTON. The rail button used to
  // turn into "Erase?" under the cursor, so a double click ended the game. The
  // card's button takes no press for its first second, and a click anywhere
  // else or Escape puts the card away.
  useEffect(() => {
    if (askEnd === "no") return;
    const t = window.setTimeout(() => setAskEnd((v) => (v === "wait" ? "yes" : v)), 1000);
    const close = (e: MouseEvent) => {
      if (newRunRef.current && !newRunRef.current.contains(e.target as Node)) setAskEnd("no");
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setAskEnd("no");
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", key, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", key, true);
    };
  }, [askEnd === "no"]);
  /* The rail publishes its width the way the bar publishes its height, so
     the page rooms and the map cards can sit beside it. */
  useEffect(() => publishSize(railRef.current, "--rail-w", "width", "0px"), [!!game]);

  /* SHED BY MEASUREMENT, NOT BY GUESS. Readouts were dropped by media and
     container queries — thresholds chosen by eye, and wrong as soon as a value
     got wider, the firm took a line, or the Book tile appeared: at 1440 the
     Market readout ran under the Play button. Now every render measures: if
     the row is wider than its box, the lowest-ranked readouts go first
     (data-drop 1, then 2, then 3) until it fits. Cheap — a handful of tiles. */
  const gameBoxRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => fitVitals(gameBoxRef.current));
  useEffect(() => refitVitals(gameBoxRef.current), [!!game]);

  // THE NET-WORTH POPOVER. Plain local state, same dismissal contract as the
  // job menus plus Escape — a glance card, not a mode. The card itself is
  // position:fixed (the stats box clips its children), so its left edge is
  // measured from the readout at open time and clamped to the window.
  const [nwOpen, setNwOpen] = useState(false);
  const [nwPopLeft, setNwPopLeft] = useState(12);
  const nwRef = useRef<HTMLDivElement>(null);
  const toggleNwPop = () => {
    if (nwOpen) { setNwOpen(false); return; }
    const r = nwRef.current?.getBoundingClientRect();
    const w = Math.min(420, window.innerWidth - 24);
    setNwPopLeft(Math.max(12, Math.min(r?.left ?? 12, window.innerWidth - w - 12)));
    setNwOpen(true);
  };
  useEffect(() => {
    if (!nwOpen) return;
    const down = (e: MouseEvent) => {
      if (nwRef.current && !nwRef.current.contains(e.target as Node)) setNwOpen(false);
    };
    // Capture + stopImmediatePropagation: the Escape that dismisses this card
    // must not ALSO reach GamePanels' handler, which would close the open desk
    // (or toast about a modal) in the same keypress.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setNwOpen(false);
    };
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("mousedown", down);
      window.removeEventListener("keydown", key, true);
    };
  }, [nwOpen]);
  // A tick with the card open would walk the book twice per paint — close it
  // when the clock starts; the player is watching months, not a glance card.
  useEffect(() => { if (advancing) setNwOpen(false); }, [advancing]);

  return (
    <>
    <div className="topbar" ref={barRef}>
      <div className="topbar-lead">
        {game && <BackButton />}
      </div>
      {game && (
        <div className="topbar-game" ref={gameBoxRef}>
          {/* THE READOUTS ARE THE ONLY THING ALLOWED TO SHRINK.
              This row was one flat nowrap flex line — eight readouts, six nav
              buttons, three lenses and three advance buttons — inside a bar
              laid out with space-between. Once the contents exceeded the
              window the row simply overflowed its box and the advance buttons
              came to rest ON TOP of Saves, Settings and New city. The media
              queries hid readouts one at a time to buy room, which is a guess
              about how much room is needed rather than a guarantee.
              Boxing the numbers separately makes it structural: the numbers
              can shrink and clip because every one of them is also on a page,
              and the CONTROLS cannot, because a button you cannot reach is not
              a control. */}
          {/* Vital money/time — outside the clip box. A full nav used to push
              Line into overflow:hidden and show "$5.." for a multi-million limit. */}
          <div className="topbar-summary">
          <div className="topbar-vital">
            {/* THE LAST AUTOSAVE rides in the date tile's label row: what month
                the campaign would reopen at. Quiet grey, and it goes with the
                other small labels when the bar is tight; a FAILED write is red
                and stays at any width (hud.css), with the reason on hover. */}
            <Stat
              label={monthLabel(game.month)}
              value={`Yr ${Math.floor(game.month / 12) + 1}`}
              n={game.month}
              wide
              w={92}
              keep
              delta={autosave.err
                ? <span className="tstat-of tstat-save neg">not saved</span>
                : autosave.month !== null
                  ? <span className="tstat-of tstat-save">Saved · {monthLabel(autosave.month)}</span>
                  : null}
              title={autosave.err
                ? `The last autosave failed: ${autosave.err}. The game would reopen at ${autosave.month !== null ? monthLabel(autosave.month) : "its start"}. Save it under a name on the Saves page, or free some space on this computer.`
                : autosave.month !== null
                  ? `Saved by itself at ${monthLabel(autosave.month)}. Continue on the start menu reopens the game there.`
                  : undefined}
            />
            {/* CASH, THEN WHAT IS LEFT ON THE LINE. The line rode on the Cash
                tile as a small "+$1.3M line" / "line $829K drawn" label, and
                drawn it said what was OWED, not what was LEFT — the owner asked
                for the second, in plain sight. Two tiles, one question each:
                what do I have, and what more can I borrow tonight. */}
            <Stat label="Cash" value={usd(game.cash)} n={game.cash} bad={game.cash < 0} w={72} keep
              title={`${game.cash < 0
                ? `Your firm's own account is overdrawn: there is nothing to spend.${game.gameOver || game.setup?.sandbox ? "" : " After 6 months below zero, creditors start taking your buildings."}`
                : "Cash in your firm's own account: what you can spend today on a deposit, a purchase or the month's bills."}${game.fund && !game.fund.settled ? " Your fund's cash is separate (Fund cash): it is your investors' money, for the fund's deals." : ""}`} />
            {(line > 0 || (game.loc?.balance ?? 0) > 0) && (() => {
              const drawn = game.loc?.balance ?? 0;
              const left = lineLeft;
              // Red means act now: what is left would not carry one month of
              // overhead and loan payments. A line half drawn with a year of
              // outgoings still in it is not an alarm.
              const tight = left < monthOut;
              const over = drawn - line;
              const dLine = linePrev !== null ? line - linePrev : 0;
              // Drawn, the line costs money every month: show what it charges.
              const rate = locRate(game);
              return (
                // drop 4, with Firm: the last tile to go, and only where the bar cannot
                // hold date, cash and net worth otherwise (a phone: at 390 px it pushed
                // Net worth off the screen). The Capital desk has it a tap away.
                <Stat label="Line left" value={usd(left)} n={left} bad={tight} w={72} keep drop={4}
                  // "LINE LEFT $167 drawn · 9.14% $71K" read as $71K drawn (playtest
                  // 2026-12-07): the chip now says what it is before its number.
                  delta={drawn > 0 ? <span className={"tstat-of tstat-used" + (tight ? " neg" : "")}>· used {usd(drawn)} at {rate.toFixed(2)}%</span> : null}
                  onClick={() => setPage("debt", "Line of credit")}
                  title={[
                    over > 0
                      ? `You owe ${usd(drawn)} on your line of credit at ${rate.toFixed(2)}% a year. That is ${usd(over)} over the bank's limit: pay it down.`
                      : `You can still borrow ${usd(left)} on your line of credit.${drawn > 0 ? ` You owe ${usd(drawn)} on it at ${rate.toFixed(2)}% a year.` : ""}`,
                    `The bank sets the limit${drawn > 0 ? `, now ${usd(line)}` : ""}${Math.abs(dLine) >= 1000 ? `, ${dLine > 0 ? "up" : "down"} ${usd(Math.abs(dLine))} since last month` : ""}.`,
                    left > 0 ? "If cash runs out, it is drawn automatically." : "",
                    tight ? `One month of overhead and loan payments is ${usd(monthOut)}, more than is left.` : "",
                  ].filter(Boolean).join(" ")} />
              );
            })()}
            {game.fund && !game.fund.settled && (
              <Stat
                // "VEHICLE" read as nothing to a player (playtest I6): it is the fund's own cash
                label="Fund cash"
                value={usd(game.fund.cash)}
                w={88}
                keep
                title={`Cash in your fund: your investors' money, held apart from the firm's and spent only on the fund's deals. Investors have paid in ${usd(game.fund.called)} so far; ${usd(game.fund.uncalled)} more is committed and can be called.`}
              />
            )}
            {/* THE NUMBER THAT ANSWERS A CLICK. Net worth moves every month for
                reasons spread across four pages; the chip says which way, the
                spark says which way it has BEEN going, and the click opens the
                waterfall — the same ledger buckets and the same appraisal the
                Books page reads, so the popover cannot disagree with the desk.
                It sat in the clip box behind a 1680px gate, which ranked the
                firm's headline number BELOW occupancy and the base rate: at
                1440 and 1600 it did not render at all, and at 1680 it rendered
                cut in half by the clip. Measured across 1280/1440/1600/1920 —
                it is a vital, so it lives with the vitals and never drops. */}
            <div className="nw-pair" ref={nwRef}>
              <Stat
                label="Net worth"
                value={usd(nw)}
                n={nw}
                w={80}
                keep
                title={`What the firm is worth: cash, your buildings at their appraised value, buildings going up and loans you bought, less every loan you owe and the deposits you hold for tenants. ${usd(nw)} in all. Click to see what moved it.`}
                onClick={toggleNwPop}
                expanded={nwOpen}
                delta={dNw !== null ? (
                  <DeltaChip
                    value={dNw}
                    fmt={usd}
                    epsilon={10_000}
                    title="Change vs last month"
                  />
                ) : null}
              />
              {nwOpen && (
                <div
                  className="nw-pop"
                  role="dialog"
                  aria-label="What changed net worth"
                  style={{ left: nwPopLeft }}
                >
                  <button type="button" className="nw-pop-close" aria-label="Close" onClick={() => setNwOpen(false)}>
                    ✕
                  </button>
                  <Waterfall compact />
                </div>
              )}
            </div>
            {/* CF + Occupancy live in the vital strip (not droppable stats).
                They used to sit in .topbar-stats with drop 2 and vanished below
                1680px — and the whole stats box hides under 760px — so the
                occupancy readout the player asked for never appeared on a
                normal screen. Vitals stay up. */}
            {standing && (
              <Stat
                label="Size rank"
                value={`${ordinal(standing.rank)} / ${standing.of}`}
                delta={dRank !== 0 ? <span className={"tstat-rank " + (dRank > 0 ? "up" : "down")}>{dRank > 0 ? `▲${dRank}` : `▼${-dRank}`}</span> : null}
                drop={3}
                w={72}
                bad={dRank < 0}
                title={`${ordinal(standing.rank)} of ${standing.of} property firms by net worth, yours included.${standing.above
                  ? ` Next above you: ${standing.above.name}, ${usd(standing.above.eq)}, which is ${usd(standing.above.eq - standing.equity)} more than you.${standing.rank > 2 ? ` The largest: ${standing.leader.name}, ${usd(standing.leader.eq)}.` : ""}`
                  : ""}`}
                onClick={() => { openViewOn("players", "street"); useStore.getState().setPage("players"); }}
              />
            )}
            <span className="vital-pair">
              <Stat
                label="Cash flow"
                // A FIRM WITH NO BUILDINGS (playtest I6) pays its overhead and nothing
                // else; red there said "act" with nothing to act on. The number still
                // shows, and turns red once the line of credit is charging interest too.
                value={`${usd(cf * 12)}/yr`}
                bad={cf < 0 && (!noDeeds || (game.loc?.balance ?? 0) > 0)}
                keep
                w={72}
                delta={dCf !== null ? (
                  <DeltaChip
                    value={dCf * 12}
                    fmt={usd}
                    epsilon={12_000}
                    title={`Change vs ${dCfSince !== null ? monthLabel(dCfSince) : "last month"}`}
                  />
                ) : null}
                title={noDeeds
                  ? `You own no buildings, so nothing comes in. ${(game.loc?.balance ?? 0) > 0
                    ? `Overhead (G&A) costs ${usd(overhead)} a month and interest on the line of credit ${usd(-cf - overhead)} a month.`
                    : `Overhead (G&A), the cost of running the firm, is ${usd(overhead)} a month.`}`
                  : `Rent after running costs, less loan payments and overhead (G&A): ${usd(cf)} this month, times 12. Leaves out interest on cash, leasing costs, repairs and tax.`}
              />
            </span>
            {/* THE NEXT CLOCK — see ui/nextDue.ts. Never shed: in a game of
                deadlines it is the readout most likely to cost money. */}
            {due && (
              <Stat
                label="Next due"
                value={`${due.what} · ${due.m - game.month <= 0 ? "now" : `${due.m - game.month} mo`}`}
                bad={due.m - game.month <= 1}
                keep
                w={96}
                title={due.title}
                onClick={() => {
                  const st = useStore.getState();
                  if (due.key) st.openAttention(due.key);
                  else if (due.what === "Loan") setPage("debt", "Loan by loan");
                  else if (due.bbl) st.openProperty(due.bbl, "money");
                }}
              />
            )}
            {/* Occupancy once there is a building to occupy; "—" was the first
                thing a new player read. */}
            {occ !== null && (
            <Stat
              label="Occupancy"
              value={(100 * occ).toFixed(1) + "%"}
              bad={occ !== null && occ < 0.8}
              drop={2}
              w={64}
              title="The share of the space in your buildings that is let. Space too small to let and land you lease to a builder are not counted."
            />
            )}
            {/* ONE READOUT FOR THE STREET. Base rate, vacancy change, the phase
                and the era used to be four separate readouts across the bar and
                the rail. They are one question — what is money and space doing
                — so they are one readout: the phase and the rate, with the
                vacancy tell turning it red when the market is softening. The
                full picture is a click away on City → Markets (the owner asked for Markets
                to open, not Pulse). */}
            <span className="vital-pair">
              <Stat
                label="Market"
                // THE TEN-YEAR (owner, Oct 2026: one rate on the bar). The yield
                // fixed loans, mezzanine and prepayment price off, and the one
                // cap rates spread over. Floating loans and the line reset on the
                // short index (SOFR) instead; it and the Fed are on hover.
                value={`Base rate ${pct(game.econ.indexRate)} · ${game.econ.phase}`}
                bad={vacDpp !== null && vacDpp >= 2}
                drop={1}
                w={150}
                onClick={() => setPage("economy")}
                delta={dRateBp !== null ? (
                  <DeltaChip
                    value={dRateBp}
                    fmt={(n) => `${(n / 100).toFixed(2)} pts`}
                    epsilon={4}
                    goodWhenUp={false}
                    title="The base rate against a year ago, in percentage points"
                  />
                ) : null}
                title={[
                  `Base rate (10-year Treasury) ${pct(game.econ.indexRate)}: fixed loans and cap rates follow it. SOFR ${pct(game.econ.shortIndex ?? game.econ.indexRate)}: floating loans follow it. Fed ${pct(game.econ.nat?.policy ?? game.econ.indexRate)}. The market is ${game.econ.phase === "peak" ? "at its peak" : `in ${game.econ.phase}`}.`,
                  vacDpp === null
                    ? ""
                    : Math.abs(vacDpp) < 0.05
                      ? "Office space on offer is about the same as a year ago."
                      : `Office space on offer is ${vacDpp > 0 ? "up" : "down"} ${Math.abs(vacDpp).toFixed(1)} points in a year.${vacDpp >= 2 ? " Rents usually fall after that." : ""}`,
                ].filter(Boolean).join(" ")}
              />
            </span>
            {/* The firm's own trouble, only when there is some. */}
            {(() => {
              const book = firmBookStress(game);
              return book.bad && !game.gameOver ? <Stat label="Firm" value={book.label} bad drop={4} w={64} title={book.title} onClick={() => setPage("debt")} /> : null;
            })()}
          </div>
          </div>
        </div>
      )}
      {game && (
        <div className="nav-cluster nav-cluster-time" role="group" aria-label="Time controls">
          {game.gameOver && page !== "none" && (
            <button className="advance-btn" onClick={() => setPage("none")} title="Back to how the game ended">Game over</button>
          )}
          <PlayButton />
          <ClockProgress />
          <button className={"advance-btn advance-main" + (advancing ? " advance-pulse" : "")} onClick={() => advance()} disabled={!!game.gameOver || advancing} title={game.gameOver ? OVER_TIP : "Move the clock on one month"}>
            {/* while the worker closes the month the button says so (playtest F2; the bar under it is ClockProgress) */}
            {advancing || clockOut ? "Working…" : <>Advance <span className="advance-unit">1 mo</span></>}
          </button>
          <button className={"advance-btn advance-fast" + (advancing ? " advance-pulse" : "")} onClick={advanceYear} disabled={!!game.gameOver || advancing} title={game.gameOver ? OVER_TIP : "Run up to a year, stopping when something needs you (Y)"}>
            {advancing ? "…" : "1 yr ▸▸"}
          </button>
          <button className={"advance-btn advance-fast" + (advancing ? " advance-pulse" : "")} onClick={advanceUntil} disabled={!!game.gameOver || advancing} title={game.gameOver ? OVER_TIP : "Run to the next decision, up to 3 years (N)"} aria-label="Skip to next decision">
            {advancing ? "…" : "⏭"}
          </button>
        </div>
      )}
    </div>

    {/* THE SIDE RAIL. Every room in the firm, one click away, grouped by job.
        The job menus were a click to open and a click to choose, and their
        contents were invisible until you guessed which verb owned the room;
        here they are all on the page, with their counts on the room that holds
        the work. The map lenses and the campaign controls live at the foot. */}
    {game && (
      <nav className={"siderail" + (railCompact ? " siderail-compact" : "")} aria-label="Firm desks" ref={railRef}>
        <div className="brand rail-brand">
          <span className="brand-mark" aria-hidden="true">B&amp;W</span>
          <div className="rail-brand-text">
            <span className="brand-name">Broadway &amp; Wall</span>
            {/* WHO THE CITY THINKS YOU ARE. Every rival firm has a name and a
                characterisation; the player was the string "You". This is the
                headline epithet — the most quotable true thing about the firm,
                recomputed every quarter from state the player could have looked
                up themselves. It costs nothing to read and nothing to maintain. */}
            {game?.firm && (
              <span className="firm-id" title={(game.firm.epithets ?? []).map((e) => e.text).join(" · ") || undefined}>
                <span className="firm-name">{game.firm.name}</span>
              </span>
            )}
            {/* YOU DO NOT GET TO CHANGE TOWNS MID-CAMPAIGN.
                The picker used to be live for the whole run, and every island kept
                its own autosave, so a bad decade in one town was two clicks away
                from a fresh start in another and the town you were "playing" was
                never a commitment. A city you are stuck with is the premise of the
                game: the submarket you misread is the submarket you have to trade
                your way out of.
                The choice does not disappear, it moves to where it belongs — the
                start screen, which is where a run begins now. The New game button
                still asks before ending anything and then goes back there. */}
            {game ? (
              <span
                className="brand-sub city-locked"
                title={`${manifest?.city ?? currentCity()} · seed ${game.citySeed ?? currentSeed()}. To play in another city, start a new game.`}
              >
                {manifest?.city ?? currentCity()}
              </span>
            ) : (
              <span className="brand-sub">
                {manifest?.city ?? (manifest?.district === "MN" ? "Manhattan" : "Lower Manhattan · CD 1")}
              </span>
            )}
            {game?.setup?.sandbox && (
              <span className="badge badge-warn" title="Sandbox: all the money you want, and the firm cannot fail. Your record is not kept.">
                SANDBOX
              </span>
            )}
            {manifest?.source === "synthetic" && (
              <span className="badge badge-warn" title="Synthetic data. Run `pnpm pipeline` for real PLUTO data.">
                SYNTHETIC DEV DATA
              </span>
            )}
          </div>
        </div>
        <div className="siderail-scroll">
          {/* ONE LINE PER DESK (desks.ts DESKS); the rooms are tabs inside it.
              Fifteen room lines became six desks (UI clean-up, 2026-11): the
              badge is the desk's total and the tab inside says which room. */}
          {DESKS.map((d) => {
            // a property file lights the desk it was opened from (a buy file from Market lights Market)
            const on = (page === "property" && fileFrom ? deskOf(fileFrom) ?? deskOf(page) : deskOf(page))?.id === d.id;
            const n = deskCount(d, counts);
            const warn = d.id === "capital" ? counts.debtWarn : null;
            const debtBal = counts.debtBal ?? 0, debtWall = counts.debtWall ?? 0;
            const tabs = visibleTabs(d, game, page);
            const title = [
              // a desk with one page says what it is for; its page only repeats its name
              `${d.label} (${d.key}): ${tabs.length > 1 ? tabs.map((t) => t.label).join(", ") : d.note}.`,
              d.id === "market" && (counts.brokers ?? 0) > 0 && counts.bcallSoon !== undefined
                ? `${counts.brokers} off-market offer${counts.brokers === 1 ? "" : "s"} from brokers; the next one lapses in ${counts.bcallSoon} month${counts.bcallSoon === 1 ? "" : "s"}.` : "",
              warn === "now" ? "Your loans or cash need you: open Debt." : "",
              d.id === "capital" && debtBal > 0
                ? `${usd(debtBal)} of loans on buildings${warn === "wall" && debtWall > 0 ? `, ${((debtWall / debtBal) * 100).toFixed(0)}% due within 3 years` : ""}.` : "",
            ].filter(Boolean).join(" ");
            const owed = n;
            return (
              <button
                key={d.id}
                type="button"
                className={"rail-item" + (on ? " on" : "")}
                aria-current={on ? "page" : undefined}
                title={title}
                onClick={() => setPage(on && page !== "property" ? "none" : deskLanding(d, counts, game))}
              >
                <span className="rail-ico" aria-hidden="true">{d.icon}</span>
                <span className="rail-label">{d.label}</span>
                {owed > 0 ? <span className="rail-badge" aria-label={`${owed} waiting`}>{owed}</span>
                  : warn ? <span className="rail-badge rail-badge-warn" aria-label={warn === "now" ? "a loan or your cash needs you" : "loans due soon"}>{warn === "now" ? "⚠" : "!"}</span>
                  : null}
              </button>
            );
          })}
        </div>
        {/* THE TOOLS, ONE ROW. Saves, the primer, settings and the view modes
            are things you reach for, not places you work — icons with their
            names in the tooltip. The map lenses moved onto the map itself. */}
        <div className="rail-foot">
          <button
            type="button"
            className={"rail-item" + (page === "saves" ? " on" : "")}
            title="Saved games. The game in play saves itself every month."
            onClick={() => setPage(page === "saves" ? "none" : "saves")}
          >
            <span className="rail-ico" aria-hidden="true">⛁</span><span className="rail-label">Saves</span>
          </button>
          <button
            type="button"
            className={"rail-item" + (page === "primer" ? " on" : "")}
            title="Primer: how a building earns and what it is worth, in plain words"
            onClick={() => setPage(page === "primer" ? "none" : "primer")}
          >
            <span className="rail-ico" aria-hidden="true">?</span><span className="rail-label">Primer</span>
          </button>
          <button
            type="button"
            className={"rail-item" + (page === "settings" ? " on" : "")}
            title="Settings"
            onClick={() => setPage(page === "settings" ? "none" : "settings")}
          >
            <span className="rail-ico" aria-hidden="true">⚙</span><span className="rail-label">Settings</span>
          </button>
          <button
            type="button"
            className={"rail-item" + (mapOnly ? " on" : "")}
            aria-pressed={mapOnly}
            title="Close the page and show the map (M)"
            onClick={() => setMapOnly(!mapOnly)}
          >
            <span className="rail-ico" aria-hidden="true">◈</span><span className="rail-label">Map</span><kbd className="rail-key" aria-hidden="true">M</kbd>
          </button>
          <button
            type="button"
            className="rail-item"
            title="Photo mode: only the city, nothing on top of it (P)"
            onClick={() => useStore.getState().setPhotoFrame(true)}
          >
            <span className="rail-ico" aria-hidden="true">◻</span><span className="rail-label">Photo</span><kbd className="rail-key" aria-hidden="true">P</kbd>
          </button>
          {/* No window.confirm: the question is a small card over the button. It
              ends this game and goes back to the start screen, where the next
              town is chosen. */}
          <div className="city-pick" ref={newRunRef}>
            <button
              type="button"
              className={"rail-item rail-danger" + (askEnd !== "no" ? " on" : "")}
              title="End this game and go back to the start screen. Named saves stay."
              aria-expanded={askEnd !== "no"}
              onClick={() => setAskEnd(askEnd === "no" ? "wait" : "no")}
            >
              <span className="rail-ico" aria-hidden="true">↺</span><span className="rail-label">New game</span>
            </button>
            {askEnd !== "no" && (
              <div className="end-game" role="alertdialog" aria-labelledby="end-game-t">
                <strong id="end-game-t">End this game?</strong>
                <p>To keep it, save it under a name first. Named saves stay.</p>
                <div className="btn-row">
                  <button type="button" className="btn btn-sm" onClick={() => { setAskEnd("no"); setPage("saves"); }}>Save it first</button>
                  <button type="button" className="btn btn-sm btn-danger" disabled={askEnd === "wait"}
                    onClick={() => { setAskEnd("no"); useStore.getState().newRun(); }}>End it</button>
                  <button type="button" className="btn btn-sm" onClick={() => setAskEnd("no")}>Cancel</button>
                </div>
              </div>
            )}
          </div>
          {fpsOn && (
            <span className={"stat mono rail-fps " + (fps >= 55 ? "fps-good" : fps >= 30 ? "fps-ok" : "fps-bad")}>
              {fps} fps
            </span>
          )}
          <button
            type="button"
            className="rail-item rail-collapse"
            aria-pressed={railCompact}
            title={railCompact ? "Show labels" : "Icons only"}
            onClick={() => setRailCompact(!railCompact)}
          >
            <span className="rail-ico" aria-hidden="true">{railCompact ? "»" : "«"}</span><span className="rail-label">Collapse</span>
          </button>
        </div>
      </nav>
    )}
    </>
  );
}

/** On the grey time buttons once the game has ended. */
const OVER_TIP = "The game is over. Load a save or start a new one.";

// `drop` ranks a readout's expendability when the bar runs out of width: 3
// goes first, then 2, and anything unranked never goes. Every one of these
// numbers is also on a page — Books, the Economy — so losing one costs a
// glance, not information. The controls are not rankable: they stay.

/**
 * A READOUT THAT KEEPS ITS PLACE.
 *
 * Every stat in this bar was a content-sized flex box, so the whole row moved
 * whenever any value changed WIDTH — and the values change width constantly:
 * `$2.5M` becomes `$12.4M`, `May 2000` becomes `September 2043`, `peak` becomes
 * `recession`. Press Advance a few times and the nav buttons walk left and
 * right under the cursor, which is the reported bug and is worst for exactly
 * the player who presses Advance the most.
 *
 * The digits were already tabular so the glyphs lined up; what moved was the
 * CHARACTER COUNT, which no font setting fixes. So each readout reserves the
 * room its widest plausible value needs and grows inside its own box. `w` is
 * that reservation in pixels — wide enough for the longest month name, the
 * longest phase word, and a negative nine-figure number with a suffix.
 */
function Stat({ label, value, bad, wide, title, drop, w, keep, onClick, expanded, n, delta }: {
  label: string; value: string; bad?: boolean; wide?: boolean; title?: string; drop?: 1 | 2 | 3 | 4; w?: number; keep?: boolean;
  /** Which way it moved, set in the label row. It used to be a chip BESIDE the
   *  tile, which made every pair twice as wide and wrapped the bar onto a
   *  second, ragged row at 1600px. In the label row it costs no width. */
  delta?: React.ReactNode;
  /** The raw figure behind `value`: when it moves, the readout ticks green or red once. */
  n?: number;
  /** With onClick the readout renders as a real button — the number is the control. */
  onClick?: () => void; expanded?: boolean;
}) {
  const className = "tstat" + (wide ? " tstat-wide" : "") + (drop ? ` tstat-d${drop}` : "") + (keep ? " tstat-keep" : "");
  // The reservation travels as a custom property: shell.css pins every tile's
  // min-width to 0 with !important, which silently cancelled an inline
  // min-width and let the labels run into each other. hud.css reads this.
  const style = w ? ({ "--tw": `${w}px` } as React.CSSProperties) : undefined;
  // A MOVE YOU CAN SEE. The figure changed in place and the eye had to notice
  // the digits; one short tint says which way it went. Remounting the span
  // (keyed on the tick) replays the animation on every move.
  const prevN = useRef(n);
  const [tick, setTick] = useState<{ k: number; dir: "up" | "down" | "turn" } | null>(null);
  useEffect(() => {
    const p = prevN.current;
    prevN.current = n;
    if (n === undefined || p === undefined || Math.abs(n - p) < 1) return;
    // The clock is not a gain or a loss: the date tile flashes neutral.
    setTick((t) => ({ k: (t?.k ?? 0) + 1, dir: wide ? "turn" : n > p ? "up" : "down" }));
  }, [n]);
  const body = (
    <>
      <span key={wide ? `l${tick?.k ?? 0}` : undefined} className={"tstat-label" + (wide && tick ? " tstat-tick-turn" : "")}>{label}{delta ? <span className="tstat-delta">{delta}</span> : null}</span>
      {value && <span key={tick?.k ?? 0} className={"tstat-value mono" + (bad ? " neg" : "") + (tick ? ` tstat-tick-${tick.dir}` : "")}>{value}</span>}
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        className={className + " tstat-btn"}
        title={title}
        style={style}
        data-drop={drop}
        onClick={onClick}
        aria-expanded={expanded}
        aria-haspopup="dialog"
      >
        {body}
      </button>
    );
  }
  return (
    <div className={className} title={title} style={style} data-drop={drop}>
      {body}
    </div>
  );
}

/**
 * PLAY. Month, year and skip are all instant, so the skyline the map spends
 * most of its effort on was never seen growing. This runs the clock a month at
 * a time with the map drawing between ticks, and pauses itself on exactly what
 * Yr ▸▸ stops on (stopRule), on any card that wants an answer, and on game over.
 * One speed, a month a second: click (or Space, or G) to play, again to pause.
 */
function PlayButton() {
  const autoplay = useStore((s) => s.autoplay);
  const over = useStore((s) => !!s.game?.gameOver);
  return (
    <button
      className={"advance-btn advance-play" + (autoplay ? " advance-play-on" : "")}
      onClick={() => useStore.getState().setAutoplay(autoplay ? 0 : 1)}
      disabled={over}
      aria-pressed={autoplay > 0}
      title={over ? OVER_TIP
        : autoplay === 0 ? "Play: a month a second, pausing when something needs you (Space)"
        : "Pause (Space)"}
    >
      {autoplay === 0 ? "▶ Play" : "❚❚ Pause"}
    </button>
  );
}
