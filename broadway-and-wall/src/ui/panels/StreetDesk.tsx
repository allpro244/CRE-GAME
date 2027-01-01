import { useEffect, useRef, useState } from "react";
import { derive, nwOf } from "@/ui/derive";
import { jobBuilt } from "@/shared/cityJobs";
import { endWord } from "@/shared/firmStory";
import { markedFirms } from "@/ui/panels/streetRank";
import { useStore } from "@/state/store";
import type { GameState, Rival } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import { DataTable, type Col } from "@/ui/kit/DataTable";
import { distressTally } from "@/iface/gen/history";
import { resolveRec } from "@/iface/gen/value";
import { buildBalanceSheet } from "@/iface/gen/books";
import { ownSheet } from "@/ui/deedMarks";
import { marketAppetite, markRival, rivalCondition, firmEntryPitch } from "@/iface/gen/rivals";
import { ownerById } from "@/iface/gen/ownership";
import { OwnerStatement } from "@/ui/panels/OwnersDesk";
import { firmName } from "@/iface/gen/firm";
import { capFirst, usd, sf } from "@/ui/format";
import { SECTOR_LABEL } from "@/shared/market";
import { bankSale, CONDITION_WORD } from "@/ui/panels/shared";
import { takePrivateQuote } from "@/iface/gen/takeprivate";
import { TakePrivateDesk, TakenPrivateRecord } from "@/ui/panels/TakePrivateDesk";
import { HeadlinerStrip, RaceChart, FirmPage, StreetTicker } from "@/ui/panels/CompetitorCards";
import { labelOf } from "@/iface/gen/storyline";
import { mindOf } from "@/iface/gen/firmMind";
import type { CapitalSource } from "@/shared/types/engine/firmMind";
import Fold from "@/ui/Fold";
import { Facts } from "@/ui/Facts";
import { KeyFigures } from "@/ui/kit/KeyFigures";

// THE STREET. Who else is buying, what they own, and how much rope they have
// left. This is not decoration: the appetite number at the top is the same one
// that decides whether your lowball gets refused, and a firm sliding toward
// its covenants is a firm whose buildings are about to be cheap.
/**
 * WHAT A RIVAL IS WORTH, once — gross assets marked the way `markRival` marks
 * them, less the debt against them, plus what is in the bank. It is the same
 * arithmetic the player's own Books page calls net worth, which is the point:
 * a league table is only a league table if both sides are measured the same
 * way. Written down here because three places on this page print it and one
 * quantity does not get three expressions.
 */
export { rivalEquity } from "@/iface/gen/standing";
import { rivalEquity } from "@/iface/gen/standing";
import { targetCapital } from "@/iface/gen/lenders";
import { NOTICE_M, FORECLOSE_M } from "@/shared/workout";
import { useNativeReads } from "@/state/nativeReads";
import { WholeReads } from "@/ui/WholeReads";
import { Mark } from "@/ui/kit/Mark";

/** `q` filters the table by firm or principal name (City → Players' search
 *  box); the league-table summary above it always counts everyone. */
export function TheStreet({ q = "", scrollToYou = 0 }: { q?: string; scrollToYou?: number } = {}) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const focus = useStore((s) => s.focus);
  // Coming back from "show on the map", their row is open again.
  const [open, setOpen] = useState<string | null>(() => useStore.getState().firmFocus ?? (useStore.getState().mapFilter === "firm" ? useStore.getState().mapFirm ?? null : null));
  // A FIRM'S NAME CLICKED ELSEWHERE (a deed's owner, the map's firm chip) opens its row here, in view
  const firmFocus = useStore((s) => s.firmFocus);
  useEffect(() => {
    if (!firmFocus) return;
    setOpen(firmFocus);
    const t = window.setTimeout(() => document.querySelector(`[data-firm="${firmFocus}"]`)?.scrollIntoView({ block: "start" }), 80);
    return () => window.clearTimeout(t);
  }, [firmFocus]);
  // YOU ARE THE ROW YOU CAME FOR. The top bar's Street readout opens this
  // table, and in most of a career your row is twenty-odd firms down — below
  // the fold, under the leaders. Bring it into view when a link brought you
  // here (`scrollToYou` counts those) — not when you opened City → Players
  // from its tab, where the filter strip and search box are what you came for.
  const youRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!(scrollToYou > 0) || useStore.getState().firmFocus) return;
    setOpen(null);   // a firm's card left open would hide the row the link is for
    const t = window.setTimeout(() => youRef.current?.querySelector("tr.on")?.scrollIntoView({ block: "center" }), 80);
    return () => window.clearTimeout(t);
  }, [scrollToYou]);
  // A card opened from the table lands at its top.
  // The page is kept mounted between visits: opened again from the rail (no
  // firm asked for, not back from "show on the map"), it opens on the table.
  const page = useStore((s) => s.page);
  useEffect(() => {
    if (page !== "players") return;
    const st = useStore.getState();
    if (!st.firmFocus && !(st.mapFilter === "firm" && st.mapFirm)) setOpen(null);
  }, [page]);
  const cardRef = useRef<HTMLDivElement>(null);
  const opened = useRef(open);
  useEffect(() => {
    if (open && open !== opened.current) cardRef.current?.scrollIntoView({ block: "start" });
    opened.current = open;
  }, [open]);
  const rivals = game.rivals ?? [];
  // Marked once per month, not once per click: opening a firm's card used to
  // re-mark every rival's whole book and the player's own.
  // Same number as TopBar / Books — a street rank that re-derives equity is
  // one quantity with two answers (facility, loc, deposits, CIP, notes).
  // Once per state for every screen that prints it (ui/derive), so a revisit
  // in the same month marks nothing.
  const playerEquity = nwOf(game, parcels);
  // YOUR FIRM ON THE BOARD: your part of the assets and the loans, off the
  // balance sheet Books shows. Worked out backwards from net worth, the debt
  // took in the tenants' deposits, a job's unspent budget and the fund's loans.
  const mine = derive(game, "street.mine", () => {
    const { assets: gav, debt } = ownSheet(game, parcels, buildBalanceSheet(game, parcels));
    const cash = game.cash;
    const buildings = Object.keys(game.holdings).filter((b) => !game.merged?.[b]).length;
    return { gav, cash, debt, buildings, ltv: gav > 0 ? debt / gav : 0 };
  }, [parcels]);
  // by net equity, the league table's own measure, so your row stands
  // exactly at your rank; the firms that are gone at the foot
  const marked = markedFirms(game, parcels);
  if (!rivals.length) return null;
  const needle = q.trim().toLowerCase();
  // Firms only (ECONOMY.md "Firms only"): the search reads firm names.
  const hit = (name: string) => !needle || name.toLowerCase().includes(needle);
  const noHit = !!needle && !hit(firmName(game)) && !marked.some(({ r }) => hit(r.name));
  const appetite = marketAppetite(game);
  const approach = game.takePrivate?.offer && game.month <= game.takePrivate.offer.expiresM ? game.takePrivate.offer : null;
  // the offer goes at today's asking price, not the one the banker rang with (offerTakePrivate reads the quote afresh)
  const approachAsk = approach ? takePrivateQuote(game, parcels, approach.firmId)?.ask ?? approach.ask : 0;
  const openRival = open ? rivals.find((r) => r.id === open) : undefined;

  // ONE FIRM'S CARD, in place of the table (a click on a row opens it; "All
  // firms" goes back).
  if (openRival) return (
    <div ref={cardRef} data-firm={openRival.id} style={{ scrollMarginTop: 72 }}>
      <WholeReads about={openRival.id}><FirmCard r={openRival} onBack={() => { setOpen(null); useStore.getState().openFirm(null); }} /></WholeReads>
    </div>
  );

  // THE FIRM TABLE FIRST (CLEANUP_PLAN §3): every firm on one line, every
  // column sorts, a click opens the firm's card. Deals are the buys and sales
  // the street log (engine/firmLog) holds for the last twelve months.
  const deals = new Map<string, number>();
  for (const x of game.firmLog ?? []) {
    if (x.m > game.month - 12 && (x.kind === "buy" || x.kind === "sell")) deals.set(x.firmId, (deals.get(x.firmId) ?? 0) + 1);
  }
  // Your own row counts the same thing from your deeds: buys still held, plus
  // every buy and every sale on the exits record, inside the twelve months.
  // (month 0 is the family book handed over at the start, not a trade)
  const since = Math.max(0, game.month - 12);
  const yours = Object.values(game.holdings).filter((h) => h.boughtM > since).length
    + (game.exits ?? []).reduce((n, e) => n + (e.soldM > since ? 1 : 0) + (e.boughtM > since ? 1 : 0), 0);
  const live = marked.filter(({ r }) => r.failedM === undefined);
  const rank = live.filter(({ r, m }) => rivalEquity(m, r) > playerEquity).length + 1;
  const rows: FirmRow[] = [
    {
      id: YOU, name: firmName(game), you: true, dead: false, capital: "Yours", bldgs: mine.buildings, gav: mine.gav,
      debt: mine.debt, eq: playerEquity, ltv: mine.gav > 0 ? mine.ltv : null, cash: mine.cash, deals: yours,
      status: `${rank} of ${live.length + 1} by net worth`, from: "",
    },
    ...marked.map(({ r, m }): FirmRow => {
      const dead = r.failedM !== undefined;
      return {
        id: r.id, name: r.name, you: false, dead, capital: dead ? statusOf(game, r, m) : labelOf(game, r), kind: mindOf(game, r).capital,
        bldgs: r.bbls.length, gav: dead ? null : m.aum, debt: dead ? null : r.debt, eq: dead ? null : rivalEquity(m, r),
        ltv: dead || m.aum <= 0 ? null : m.ltv, cash: dead ? null : r.cash, deals: deals.get(r.id) ?? 0,
        status: statusOf(game, r, m), from: r.spawnedFrom?.firmName ?? "",
      };
    }),
  ].filter((row) => hit(row.name));
  const ep = firmEntryPitch(game);
  const streetOpen = ep.leverage > 0 && ep.product > 0 && ep.pitch > 0;
  const entryWhy = !streetOpen
    ? ep.leverage <= 0 ? "Cap rates are below loan rates" : "No deals in 12 mo"
    : `${ep.traded} deal${ep.traded === 1 ? "" : "s"} by ${ep.firms} firm${ep.firms === 1 ? "" : "s"} in 12 mo`;
  const bids = game.founderBids ?? [];
  const board = [{ name: firmName(game), eq: playerEquity }, ...live.map((x) => ({ name: x.r.name, eq: rivalEquity(x.m, x.r) }))]
    .sort((a, b) => b.eq - a.eq);
  return (
    <>
      {/* A BOARD THAT HAS COME TO YOU — the inbox item lands here. */}
      {approach && (
        <div className="btn-row" style={{ alignItems: "center", margin: "0 0 12px" }}>
          <span><b>{approach.name}</b> offers you the whole firm for {usd(approachAsk)}. Expires {monthLabel(approach.expiresM)}.</span>
          <button type="button" className="btn" onClick={() => setOpen(approach.firmId)}>Review</button>
        </div>
      )}
      <KeyFigures items={[
        { label: "Your rank, net worth", value: `${rank} of ${live.length + 1}` },
        { label: "Largest firm", value: usd(board[0].eq), note: board[0].name },
        { label: "Buyer demand", value: appetite < 0.6 ? "Very low" : appetite < 0.9 ? "Low" : appetite > 1.15 ? "High" : "Normal" },
        // THE DOOR TO THE STREET: firmEntryPitch is the engine's own raise gate, pure, the same call `pnpm firms` audits.
        { label: "New firms can raise", value: streetOpen ? "Yes" : "No", note: `${entryWhy}${streetOpen && ep.thin > 1.15 ? ", few bidders" : ""}` },
      ]} />
      <div ref={youRef}>
        <DataTable id="street-firms" cols={FIRM_COLS} rows={rows} rowKey={(r) => r.id} selected={YOU}
          initialSort={{ col: "eq", dir: -1 }} empty={noHit ? "No firm by that name" : "No firms"}
          onRow={(r) => { if (r.you) useStore.getState().setPage("books"); else setOpen(r.id); }} />
      </div>
      <TakenPrivateRecord />
      <StreetTicker onOpen={(id) => setOpen(id)} />
      {/* THE DISTRESS BOARD (2026-10-14). Where the next forced sale comes
          from, before it is on the tape. */}
      {(() => {
        const stressed = rivals.filter((r) => r.failedM === undefined && (r.stressMs ?? 0) > 0)
          .sort((a, b) => (b.stressMs ?? 0) - (a.stressMs ?? 0));
        const weakDesks = (game.lenders ?? []).filter((l) => l.failedM === undefined && l.kind !== "conduit"
          && l.book > 0 && l.capital / l.book < targetCapital(l.name) * 0.8);
        const receiverSales = (game.listings ?? []).filter((l) => l.reason === "receiver" || l.receiverFor);
        const yr = distressTally(game, 12);
        const n = stressed.length + weakDesks.length + receiverSales.length + yr.defaults + yr.firms + yr.banks;
        return (
          <Fold id="competitors:distress" title="Distress" summary={n ? `${stressed.length} firm${stressed.length === 1 ? "" : "s"} in default, ${weakDesks.length} weak lender${weakDesks.length === 1 ? "" : "s"}, ${receiverSales.length} forced sale${receiverSales.length === 1 ? "" : "s"}` : "None"}>
            <div className="tb-group">
              <table className="tb">
                <thead><tr><th>Last 12 months</th><th className="n">Count</th></tr></thead>
                <tbody>
                  <tr><td>Foreclosures</td><td className="n">{yr.defaults}</td></tr>
                  <tr><td>Firms failed</td><td className="n">{yr.firms}</td></tr>
                  <tr><td>Banks closed</td><td className="n">{yr.banks}</td></tr>
                </tbody>
              </table>
              {stressed.length > 0 && (
                <table className="tb">
                  <thead><tr><th>Firm in default</th><th className="n">Months behind</th><th className="n">Buildings</th><th>Lenders</th></tr></thead>
                  <tbody>
                    {stressed.map((r) => (
                      <tr key={r.id}>
                        <td><button type="button" className="tb-link" onClick={() => setOpen(r.id)}><Mark kind="firm" name={r.name} />{r.name}</button></td>
                        <td className="n">{r.stressMs}</td><td className="n">{r.bbls.length}</td>
                        <td className="neg">{(r.stressMs ?? 0) < NOTICE_M ? `File to foreclose in ${NOTICE_M - (r.stressMs ?? 0)} mo`
                          : `Foreclosing on one building every 3 mo, the rest within ${Math.max(0, NOTICE_M + FORECLOSE_M - (r.stressMs ?? 0) + 1)} mo`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {weakDesks.length > 0 && (
                <table className="tb">
                  <thead><tr><th>Lender selling loans and buildings</th><th className="n">Capital / loans</th><th className="n">Target</th></tr></thead>
                  <tbody>
                    {weakDesks.map((l) => (
                      <tr key={l.id}><td>{l.name}</td><td className="n neg">{(100 * l.capital / l.book).toFixed(1)}%</td><td className="n">{(100 * targetCapital(l.name)).toFixed(1)}%</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
              {receiverSales.length > 0 && (
                <table className="tb">
                  <thead><tr><th>Forced sale</th><th>Reason</th><th className="n">Asking</th><th className="n">Expires</th></tr></thead>
                  <tbody>
                    {receiverSales.slice(0, 8).map((l) => (
                      <tr key={l.bbl}>
                        <td><button type="button" className="tb-link" onClick={() => focus(l.bbl, true)}>{resolveRec(parcels, game, l.bbl)?.address ?? l.bbl}</button></td>
                        <td>{{ taken: `Repossessed by ${l.receiverFor ?? "its lender"}`, failed: `${l.receiverFor ?? "Owner"} failed`, behind: `Owner in default${l.receiverFor ? ` to ${l.receiverFor}` : ""}`, "wound up": capFirst(l.receiverFor ?? "Liquidation") }[bankSale(l)]}</td>
                        <td className="n">{usd(l.ask)}</td><td className="n">{monthLabel(l.expiresM)}</td>
                      </tr>
                    ))}
                    {receiverSales.length > 8 && <tr><td colSpan={4}>{receiverSales.length - 8} more</td></tr>}
                  </tbody>
                </table>
              )}
            </div>
          </Fold>
        );
      })()}
      {/* THE CAST (COMPETITORS_PLAN.md §6): who matters right now and what is
          about to happen to them — one click away, under the table. */}
      <Fold id="competitors:watch" title="Firms to watch">
        <HeadlinerStrip onOpen={(id) => setOpen(id)} />
      </Fold>
      {bids.length > 0 && <Fold id="competitors:new" title={`New firms raising, ${bids.length}`}>
        <Facts rows={bids.map((b) => [b.person?.name ? `${b.person.name}, ex ${b.fromFirmName}` : `Team from ${b.fromFirmName}`,
          b.readyM > game.month ? `From ${monthLabel(b.readyM)}` : `${Math.max(0, FOUNDER_WINDOW_M - (b.openMs ?? 0))} mo left`])} />
      </Fold>}
      <RaceChart />
    </>
  );
}

const YOU = "__you";

interface FirmRow {
  id: string; name: string; you: boolean; dead: boolean; capital: string; kind?: CapitalSource; bldgs: number; gav: number | null;
  debt: number | null; eq: number | null; ltv: number | null; cash: number | null; deals: number | null;
  status: string; from: string;
}

/** What each kind of firm is, on hover: whose money it is, and what it does with a building (the engine's CAPITAL_ tables). */
const KIND_NOTE: Record<CapitalSource, string> = {
  pension_sma: "Separate account for one pension fund or insurer. Core buildings, low leverage.",
  core_open_end: "Open-end core fund. Investors can join or redeem. Low leverage.",
  reit_listed: "Real estate investment trust, publicly traded.",
  reit_nontraded: "Real estate investment trust, sold to individuals, not exchange traded.",
  value_add_fund: "Closed-end fund. Buys buildings to lease up or renovate, then sells.",
  opportunity_fund: "Closed-end fund. Heavy renovation, development and distressed debt.",
  family_office: "One family's capital. No required sale date.",
  syndicator: "Raises equity deal by deal. High leverage.",
  private_operator: "Owner-operator with its own equity. High leverage.",
  owner_user: "Buys space for its own business.",
  merchant_builder: "Builds, leases up and sells.",
  developer_owner: "Builds and holds.",
  land_fund: "Buys land to resell to developers.",
  cross_border: "Foreign capital. Holds for income.",
};

const FIRM_COLS: Col<FirmRow>[] = [
  {
    id: "name", label: "Firm", get: (r) => r.name,
    cell: (r) => (
      <span className={r.you ? "nx-strong-cell" : r.dead ? "nx-dim" : undefined}>
        <Mark kind={r.you ? "you" : "firm"} name={r.name} />{r.name}{r.you ? " (you)" : ""}
      </span>
    ),
  },
  { id: "style", label: "Type", get: (r) => r.capital, cell: (r) => <span title={r.kind && KIND_NOTE[r.kind]}>{r.capital}</span> },
  { id: "gav", label: "Assets", get: (r) => r.gav, fmt: "usd" },
  { id: "debt", label: "Debt", get: (r) => r.debt, fmt: "usd", hidden: true },
  // Playtest 2026-12-07: Assets − Debt ≠ Net worth on every row, because
  // equity carries cash (standing.ts rivalEquity: assets − debt + cash) and
  // the Cash column was hidden. Debt and Cash are both put away now: a player who
  // picks one has the other beside it in the menu.
  { id: "cash", label: "Cash", get: (r) => r.cash, fmt: "usd", hidden: true, tone: (r) => ((r.cash ?? 0) < 0 ? "neg" : undefined) },
  { id: "eq", label: "Net worth", get: (r) => r.eq, fmt: "usd", tone: (r) => ((r.eq ?? 0) < 0 ? "neg" : undefined) },
  { id: "ltv", label: "LTV", get: (r) => r.ltv, fmt: "pct", tone: (r) => ((r.ltv ?? 0) > 0.8 ? "neg" : undefined) },
  { id: "deals", label: "Deals, 12 mo", get: (r) => r.deals, fmt: "n" },
  { id: "bldgs", label: "Buildings", get: (r) => r.bldgs, fmt: "n", hidden: true },
  { id: "status", label: "Status", get: (r) => r.status, hidden: true },
];

/** The status word the street table has always printed for a firm. */
function statusOf(game: GameState, r: Rival, m: { aum: number; ltv: number }): string {
  if (r.failedM !== undefined) return `${endWord(game, r)}, ${monthLabel(r.failedM)}${r.bbls.length ? ", liquidating" : ""}`;
  return m.aum <= 0 && r.debt > 0 ? "No assets, debt outstanding"
    : (r.stressMs ?? 0) > 0 ? "In default"
    : m.ltv > 0.75 ? "High leverage"
    : r.cash > m.aum * 0.06 ? "Cash to invest"
    : "Low cash";
}

// Open-market months a ready founder keeps pitching before the street closes
// on them — mirrored from FOUNDER_WINDOW_M inside maybeNewFirm in
// engine/rivals.ts, which is not exported. The window counts months the
// street would actually take a raise, not calendar months queued through a
// credit crunch; if the engine's window moves, this must move with it.
const FOUNDER_WINDOW_M = 18;

// The three label tables that used to live here moved to shared.tsx when the
// register and the street table started rendering the same drawer: StreetDesk
// imports OwnerStatement from OwnersDesk, so OwnersDesk cannot import labels
// back from here without a cycle. Re-exported because DebtPage re-exports them
// from this file and half a dozen call sites read them through that door.
export { CONDITION_WORD } from "@/ui/panels/shared";

/** One firm's own page: the drawer the table used to expand into, OwnerStatement, the firm page and the take-private desk. */
function FirmCard({ r, onBack }: { r: Rival; onBack: () => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const focus = useStore((s) => s.focus);
  const m = markedFirms(game, parcels).find((x) => x.r.id === r.id)?.m ?? markRival(game, parcels, r);
  const dead = r.failedM !== undefined;
  const view = ownerById(game, parcels, r.id);
  return (
    <>
      <div className="btn-row" style={{ alignItems: "baseline", marginBottom: 8 }}>
        <button type="button" className="btn btn-sm" onClick={onBack}>All firms</button>
        <div className="page-section" style={{ margin: 0 }}><Mark big kind="firm" name={r.name} />{r.name}</div>
        <span className="dim">{statusOf(game, r, m)}{dead && r.distributed ? `, paid investors ${usd(r.distributed)}` : ""}</span>
      </div>
      {view && (
        <OwnerStatement
          o={view}
          onFocus={(b) => focus(b, true)}
          extra={<FirmPage r={r} />}
          extraLate={
            <>
              {/* BUY THE WHOLE FIRM. The entity desk — see engine/takeprivate.ts. */}
              {!dead && <TakePrivateDesk firmId={r.id} />}
              {/* WHAT A FIRM HAS THAT A HOLDER DOES NOT: a covenant it is
                  running against, a book that fills and empties, a capital
                  plan it can be short of the cash for, and partners it has
                  already paid. */}
              <table className="tb">
                <tbody>
                  {/* a firm that is gone owns nothing: no space or condition to show */}
                  {!dead && r.occ !== undefined && <tr><td>Leased</td><td className={"n" + (r.occ < 0.8 ? " warn" : "")}>{(r.occ * 100).toFixed(0)}%</td></tr>}
                  {!dead && r.occ !== undefined && <tr><td>Building condition</td><td className={"n" + ((r.condIdx ?? 1) < 0.55 ? " warn" : "")}>{CONDITION_WORD[rivalCondition(r)]}</td></tr>}
                  {!dead && <tr><td>Capex, this year</td><td className="n">{usd(r.capexYr ?? 0)}</td></tr>}
                  {!dead && <tr><td>Distributions to date</td><td className="n">{usd(r.distributed ?? 0)}</td></tr>}
                  {r.spawnedFrom && <tr><td>Founders came from</td><td className="n">{r.spawnedFrom.firmName}</td></tr>}
                </tbody>
              </table>
              {/* WHAT THEY HAVE IN THE GROUND: money spent, debt drawn,
                  nothing earning — and the space coming for your tenants. */}
              {(() => {
                const jobs = (game.cityJobs ?? []).filter((j) => j.firmId === r.id);
                if (!jobs.length) return null;
                return (
                  <div className="tb-scroll"><table className="tb">
                    <thead><tr><th>Under construction</th><th>Type</th><th className="n">Area</th><th className="n">Floors</th><th className="n">Built</th><th className="n">Opens</th><th className="n">Debt</th></tr></thead>
                    <tbody>
                      {jobs.map((j) => {
                        const rec = resolveRec(parcels, game, j.bbl);
                        const pct = jobBuilt(j, game.month) * 100;
                        return (
                          <tr key={j.bbl}>
                            <td><button type="button" className="tb-link" onClick={(ev) => { ev.stopPropagation(); focus(j.bbl, true); }}>{rec?.address ?? j.bbl}</button></td>
                            <td>{SECTOR_LABEL[j.use as keyof typeof SECTOR_LABEL] ?? "Mixed use"}</td>
                            <td className="n">{sf(j.sf)}</td>
                            <td className="n">{j.floors}</td>
                            <td className="n">{pct.toFixed(0)}%</td>
                            <td className={"n" + (j.orphaned ? " neg" : "")}>{j.orphaned ? "Stopped, builder gone" : monthLabel(j.deliverM)}</td>
                            <td className="n">{j.debt ? usd(j.debt) : ""}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table></div>
                );
              })()}
            </>
          }
        />
      )}
    </>
  );
}
