import { marketAppraisal } from "@/iface/gen/value";
import { demandNow } from "@/iface/gen/demand";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { GameState, Holding } from "@/shared/engineTypes";
import { walt } from "@/iface/gen/leasing";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { coldOwner, derive, ownerName } from "@/ui/derive";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { marketRentPsfYr, resolveRec, landPsfNow, inPlace, landRead, scoreParts, flatsRollPsf, useRentableSf } from "@/iface/gen/value";
import type { ScoreParts } from "@/shared/types/engine/value";
import { buyBoxSet, inBuyBox, landPencils } from "@/iface/gen/buybox";
import type { BuyBox } from "@/shared/types/engine/buybox";
import { spendable } from "@/iface/gen/credit";
import { streetBookStats } from "@/iface/gen/portfoliosale";
import { LineChart } from "@/ui/Chart";
import { marketAppetite, gradeOf } from "@/iface/gen/rivals";
import { houseBrokerName, brokerScore } from "@/iface/gen/broker";
import { EARLY_FEES, EARLY_WINDOW_M } from "@/shared/broker";
import { usd, sf, pct } from "@/ui/format";
import { BrokerCalls, liveBrokerCalls } from "@/ui/panels/broker";
import { useLabel, Row } from "@/ui/panels/shared";
import { cashToClose } from "@/ui/afford";
import { readMemo } from "@/ui/panels/PropertyOverview";
import { buyQuote } from "@/iface/gen/actions";
import { SiteFinder } from "@/ui/panels/SiteFinder";
import "@/ui/cleanup-market.css";
import { useNativeReads } from "@/state/nativeReads";
import { withReadStatus } from "@/iface/runtime";
import { nativeReadsVersion } from "@/iface/runtime";

type DbBase = { bbl: string; addr: string; cls: string; sf: number; fl: number; yr: number; dmd: number };
type DbFull = { occ: number; known: boolean; rent: number; noi: number; val: number; psf: number };
type DbRow = DbBase & DbFull & { owner: string };
/** The columns that need an appraisal; sorting on one of them appraises every row. */
const DB_COSTLY = new Set(["occ", "rent", "noi", "val", "psf"]);

/** Every standing building's cheap columns, once per game state. */
function dbBase(game: GameState, parcels: ParcelTable): DbBase[] {
  return derive(game, "buildings.base", () => {
    const out: DbBase[] = [];
    for (const bbl in parcels) {
      const rec = resolveRec(parcels, game, bbl);
      if (!rec || rec.class === "land" || !rec.bldgArea) continue;
      out.push({
        bbl, addr: rec.address, cls: rec.class, sf: rec.bldgArea, fl: rec.floors,
        yr: rec.yearBuilt,
        // resolveRec has already applied the block's drift
        dmd: Math.round(rec.demandScore),
      });
    }
    return out;
  }, [parcels]);
}

// NOBODY IS CALLED "PRIVATE". Rival firms have names and so does every
// private holder in the register — which is the whole point of it: a
// list of the fifty biggest buildings in town used to be fifty rows of
// the same word. The fallback is gone rather than merely unlikely:
// `ownerAt` answers for every deed in the city, so a row that cannot
// name an owner is a bug to be seen and not a word to be printed.
// Asked for the rows drawn, and for the town only to sort by owner or search one.
const dbOwner = (game: GameState, parcels: ParcelTable, bbl: string): string => game.holdings[bbl] ? "You" : (ownerName(game, parcels, bbl) ?? "—");

/**
 * One building's appraised columns, once per game state and only when a row
 * needs them. Pages unmount on every desk switch, so the table used to
 * appraise every deed in town (1.2 s on a 2012 save) on every visit. Now a
 * sort on size or address appraises the fifty rows on screen, and a sort on
 * value appraises the town once a month rather than once a visit. Same
 * appraiser, same numbers — only how often they are worked out has changed.
 */
function dbFull(game: GameState, parcels: ParcelTable, bbl: string): DbFull {
  const memo = derive(game, "buildings.full", () => new Map<string, DbFull>(), [parcels]);
  let f = memo.get(bbl);
  if (f) return f;
  const rec = resolveRec(parcels, game, bbl)!;
  const h = game.holdings[bbl];
  // Your own buildings price on the condition you have actually let them
  // drift to; everyone else's on the street's grade, as before.
  const cond = h?.condition ?? gradeOf(game, rec);
  // the same appraiser the desk and the lender read: the disclosed roll where there is one
  const val = marketAppraisal(game, rec, bbl, cond, parcels);
  // In-place rent where a roll exists — your own commercial leases,
  // weighted by the square feet each one covers — and the market's
  // estimate for the rest of town, which is the same model the engine
  // signs leases at. A mixed-use roll reads its commercial paper only;
  // the flats have no individual leases to read.
  const rollSf = h ? h.tenants.reduce((a, t) => a + t.sf, 0) : 0;
  const rent = h && rollSf > 0
    ? h.tenants.reduce((a, t) => a + t.rentPsf * t.sf, 0) / rollSf
    : marketRentPsfYr(rec, game.econ, cond);
  // NOI from the actual roll wherever there is one — yours, or the one the
  // seller has disclosed on a building that is for sale. For the rest of
  // the town's stock, which nobody has shown you and you cannot buy, it is
  // the market model net of the tax a buyer would carry at this value.
  const ip = inPlace(rec, game, bbl, val);
  f = { occ: ip.occ, known: ip.disclosed, rent, noi: ip.noi, val, psf: val / Math.max(1, rec.bldgArea) };
  memo.set(bbl, f);
  return f;
}

export function BuildingDatabase() {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const game = useStore((s) => s.game)!;
  const focus = useStore((s) => s.focus);
  const setPage = useStore((s) => s.setPage);
  const open = (bbl: string) => { focus(bbl); setPage("property"); };
  const [sortK, setSortK] = useState<string>("sf");
  const [dir, setDir] = useState<-1 | 1>(-1);
  const [cls, setCls] = useState<string>("all");
  const [q, setQ] = useState("");
  const [pg, setPg] = useState(0);
  const rows = dbBase(game, parcels);
  const shown = useMemo(() => {
    let r = rows;
    if (cls !== "all") r = r.filter((x) => x.cls === cls);
    if (q.trim()) { const t = q.trim().toLowerCase(); r = r.filter((x) => x.addr.toLowerCase().includes(t) || dbOwner(game, parcels, x.bbl).toLowerCase().includes(t)); }
    // An appraised column sorts on the appraisal, which then has to be
    // worked out for every row the filter left in.
    if (DB_COSTLY.has(sortK)) {
      const k = sortK as keyof DbFull;
      return r.map((x) => ({ x, v: dbFull(game, parcels, x.bbl)[k] as number }))
        .sort((a, b) => (a.v - b.v) * dir).map((e) => e.x);
    }
    if (sortK === "owner") {
      return r.map((x) => ({ x, v: dbOwner(game, parcels, x.bbl) })).sort((a, b) => a.v.localeCompare(b.v) * dir).map((e) => e.x);
    }
    const k = sortK as keyof DbBase;
    return [...r].sort((a, b) => {
      const av = a[k], bv = b[k];
      return (typeof av === "string" ? (av as string).localeCompare(bv as string) : (av as number) - (bv as number)) * dir;
    });
  }, [nativeReadsVersion(), rows, sortK, dir, cls, q, game, parcels]);
  const H = ({ k, label, num, title }: { k: string; label: string; num?: boolean; title?: string }) => (
    <th className={num ? "num" : undefined} style={{ cursor: "pointer", whiteSpace: "nowrap" }} title={title}
        onClick={() => { if (sortK === k) setDir((d) => (d === 1 ? -1 : 1)); else { setSortK(k); setDir(-1); } setPg(0); }}>
      {label}{sortK === k ? (dir === -1 ? " ▾" : " ▴") : ""}
    </th>
  );
  // PAGED, NOT CAPPED. The table used to print the first 250 rows of a
  // sort — a page ten thousand pixels tall that still could not show the
  // 251st building. Fifty a page, and the sort and filters run over all of it.
  const PER = 50;
  const pages = Math.max(1, Math.ceil(shown.length / PER));
  const at = Math.min(pg, pages - 1);
  const pager = pages > 1 && (
    <div className="btn-row pager" style={{ margin: "8px 0", alignItems: "baseline" }}>
      <button className="btn" disabled={at === 0} onClick={() => setPg(at - 1)}>← Prev</button>
      <span className="hint" style={{ margin: 0 }}>
        {(at * PER + 1).toLocaleString()}–{Math.min(shown.length, (at + 1) * PER).toLocaleString()} of {shown.length.toLocaleString()}
      </span>
      <button className="btn" disabled={at >= pages - 1} onClick={() => setPg(at + 1)}>Next →</button>
    </div>
  );
  return (
    <div>
      <div className="btn-row" style={{ marginBottom: 6 }}>
        {["all", "office", "retail", "multifamily", "industrial"].map((c) => (
          <button key={c} className={"btn" + (cls === c ? " btn-on" : "")} onClick={() => { setCls(c); setPg(0); }}>
            {c === "all" ? `All · ${rows.length}` : c}
          </button>
        ))}
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setPg(0); }}
          placeholder="address or owner…"
          style={{ flex: 1, minWidth: 120, background: "transparent", border: "1px solid rgba(120,100,70,0.35)",
                   borderRadius: 4, padding: "4px 8px", font: "inherit", color: "inherit" }}
        />
      </div>
      <table className="tbl">
        <thead>
          <tr>
            <H k="addr" label="Address" />
            <H k="cls" label="Class" />
            <H k="sf" label="SF" num />
            <H k="fl" label="Fl" num />
            <H k="yr" label="Built" num />
            <H k="occ" label="Occ" num title="From the rent roll where known · ~ = class average (no rent roll)" />
            <H k="rent" label="Rent $/sf" num />
            <H k="noi" label="NOI / yr" num />
            <H k="dmd" label="Demand" num title="Block demand score, 0-100" />
            <H k="val" label="Value" num />
            <H k="psf" label="$/sf" num />
            <H k="owner" label="Owner" />
          </tr>
        </thead>
        <tbody>
          {shown.slice(at * PER, (at + 1) * PER).map((b): DbRow => ({ ...b, ...dbFull(game, parcels, b.bbl), owner: dbOwner(game, parcels, b.bbl) })).map((r) => (
            <tr key={r.bbl} onClick={() => open(r.bbl)} onKeyDown={(e) => { if (e.key === "Enter") open(r.bbl); }}
              tabIndex={0} title={`Open the property file for ${r.addr}`} style={{ cursor: "pointer" }}>
              <td>{r.addr} <span className="dim row-open">· Open →</span></td>
              <td className="dim">{r.cls}</td>
              <td className="num">{Math.round(r.sf).toLocaleString()}</td>
              <td className="num">{r.fl}</td>
              <td className="num">{r.yr || "—"}</td>
              {/* A tilde and a dimmed cell where the number is the class
                  model's read rather than a roll somebody showed you. The two
                  used to look identical in this column, which is how an
                  estimate gets mistaken for a measurement. */}
              <td className={"num" + (r.known ? "" : " dim")}
                  title={r.known ? "From the rent roll" : "Class average · no rent roll"}>
                {r.known ? "" : "~"}{(r.occ * 100).toFixed(0)}%
              </td>
              <td className="num">${r.rent.toFixed(0)}</td>
              <td className={"num" + (r.noi < 0 ? " neg" : "")}>{usd(r.noi)}</td>
              <td className="num">{r.dmd}</td>
              <td className="num">{usd(r.val)}</td>
              <td className="num">${r.psf.toFixed(0)}</td>
              <td className={r.owner === "You" ? undefined : "dim"}>{r.owner}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {pager}
    </div>
  );
}


export function NewsText({ text }: { text: string }) {
  const parcels = useStore((s) => s.parcels);
  const focus = useStore((s) => s.focus);
  const index = useMemo(() => {
    const m = new Map<string, string>();
    for (const [bbl, rec] of Object.entries(parcels ?? {})) {
      if (rec?.address) m.set(rec.address, bbl);
    }
    return m;
  }, [nativeReadsVersion(), parcels]);

  const out: React.ReactNode[] = [];
  // A house number, then one to four words — the shape every address in this
  // generator takes ("30 Salem Row", "36 W 12th St").
  const re = /\d[\w'’.-]*(?:\s+[A-Za-z][\w'’.-]*){1,4}/g;
  let last = 0;
  for (let mt = re.exec(text); mt; mt = re.exec(text)) {
    const words = mt[0].split(/\s+/);
    let hit: string | null = null;
    for (let n = words.length; n >= 2; n--) {
      const s = words.slice(0, n).join(" ");
      if (index.has(s)) { hit = s; break; }
    }
    if (!hit) continue;
    if (mt.index > last) out.push(text.slice(last, mt.index));
    const bbl = index.get(hit)!;
    const label = hit;
    out.push(
      <button
        key={`${mt.index}-${bbl}`}
        className="news-link"
        title="Go to it"
        onClick={(ev) => { ev.stopPropagation(); focus(bbl, true); }}
      >{label}</button>,
    );
    last = mt.index + hit.length;
    re.lastIndex = last;
  }
  out.push(text.slice(last));
  return <>{out}</>;
}

/**
 * THE TAPE'S COLUMNS, IN ONE PLACE so the header and the comparator cannot
 * disagree about what a column is. `desc` is the direction a column opens on
 * when you first click it — the one a buyer wants first. Nobody sorts ascending
 * by cap rate to find the best yield.
 */
export const MARKET_COLS: { key: string; label: string; num?: boolean; desc?: boolean }[] = [
  { key: "addr", label: "Property" },
  { key: "cls", label: "Class" },
  // Vintage is half of what a class label means — a 1912 loft and a 1994 box
  // are not the same building at the same $/sf. Sortable because age is a
  // filter a buyer actually runs; dirt sorts to the bottom with no year.
  { key: "yr", label: "Built", num: true, desc: true },
  { key: "area", label: "Building", num: true, desc: true },
  { key: "ask", label: "Ask", num: true, desc: true },
  { key: "psf", label: "$/sf", num: true },
  { key: "noi", label: "NOI / yr", num: true, desc: true },
  // the in-place NOI over the ASK, not over any offer (playtest 2026-12-07)
  { key: "cap", label: "Cap at ask", num: true, desc: true },
  { key: "occ", label: "Occupancy", num: true, desc: true },
  // What the tenants in place pay, and how long their leases have to run:
  // the two lines of a rent roll a buyer reads first (owner, 2026-11-13).
  { key: "rent", label: "Rent $/sf", num: true, desc: true },
  { key: "walt", label: "WALT", num: true, desc: true },
  { key: "dmd", label: "Demand", num: true, desc: true },
  { key: "score", label: "Score", num: true, desc: true },
];
/** The listing's one score and its parts, on the grade the deed conveys (the listing's stamped condition, or your own building's). */
function listingScore(game: GameState, rec: ParcelRecord, li: { bbl: string; condIdx?: number }): ScoreParts {
  const own = game.holdings[li.bbl];
  return scoreParts(rec, game.econ, undefined, own?.condIdx ?? li.condIdx);
}
/** The hover: what the score is made of, in the order it is weighed. */
function scoreTitle(sp: ScoreParts): string {
  const b = sp.building;
  if (!b) return `Score ${sp.score}/100 · location ${sp.location}/100`;
  return `Score ${sp.score}/100 — what a tenant shops on\n`
    + `Location ${sp.location}/100 (${Math.round(sp.locWeight * 100)}% of the score)\n`
    + `Building ${b.score}/100, Class ${b.grade} (${Math.round((1 - sp.locWeight) * 100)}%):\n`
    + `  build quality ${b.structure}/40 · condition ${b.condition}/35 · newness ${b.competitiveness}/25`;
}

/** A listing's disclosed roll in two numbers: the average contract rent, $/sf a year by feet let, and the weighted average lease term left, years (leasing.ts `walt`). Null where there is no roll of named leases to read (dirt, flats, an undisclosed building). */
// THE FLATS COUNT TOO (owner, 2026-11-30): an apartment building has no
// lease-by-lease roll, only its occupancy and the rent the flats are paying
// (value.ts flatsRollPsf, the figure the operating statement bills), so its
// leased feet enter the average at that rent beside any commercial leases.
// WALT is the commercial roll's alone; the flats sign annual leases.
function rollRead(ip: { h: Holding | null; disclosed: boolean } | null, month: number, rec?: ParcelRecord | null, econ?: import("@/shared/types/engine/types").Econ): { rent: number; walt: number | null } | null {
  const t = ip?.disclosed ? ip.h?.tenants ?? [] : [];
  const comSf = t.reduce((a, x) => a + x.sf, 0);
  let sf = comSf, rent = t.reduce((a, x) => a + x.rentPsf * x.sf, 0);
  if (ip?.disclosed && ip.h && rec && econ) {
    const resSf = useRentableSf(rec, "multifamily") * (ip.h.occ ?? 0);
    if (resSf > 0) { sf += resSf; rent += resSf * flatsRollPsf(rec, econ, ip.h); }
  }
  if (!ip?.h || !(sf > 0)) return null;
  return { rent: rent / sf, walt: comSf > 0 ? walt(ip.h, month) : null };
}

export function MarketPage() {
  useNativeReads();
  const phoneLive = useStore((s) => (s.game ? liveBrokerCalls(s.game).length > 0 : false));
  const parcels = useStore((s) => s.parcels)!;
  const game = useStore((s) => s.game)!;
  const lens = useStore((s) => s.lens);
  const setLens = useStore((s) => s.setLens);
  const focus = useStore((s) => s.focus);
  const setPage = useStore((s) => s.setPage);
  const go = (bbl: string) => { focus(bbl); setPage("property"); };
  // null = follow the docket (open when one is live), true/false = you decided.
  const [distressOpen, setDistressOpen] = useState<boolean | null>(null);
  const [expandedBook, setExpandedBook] = useState<string | null>(null);
  const [bookOffers, setBookOffers] = useState<Record<string, number>>({});
  // YOUR OWN SIGN IN THE WINDOW. A building you have listed is for sale in the
  // same town, on the same tape, and leaving it off meant the one screen that
  // answers "what is on the market" was answering it incompletely — and you
  // could not see your own ask sitting next to the competition's.
  const mine = useMemo(() => Object.values(game.holdings)
    .filter((h) => h.sale)
    .map((h) => ({ bbl: h.bbl, ask: h.sale!.ask, mine: true as const, distress: false, reason: undefined, sale: h.sale! })), [nativeReadsVersion(), game.holdings]);
  const live = game.listings.length + mine.length;
  const distress = game.listings.filter((l) => l.distress).length;
  const frames = game.listings.filter((l) => l.halfBuilt).length;
  // Street / REO packages — not the player's own portfolioSale. These are the
  // books banks put out after a seizure; they used to raise an alert with no desk.
  const streetBooks = (game.portfolios ?? []).filter((p) => !p.player);
  const bankFcls = game.bankFcls ?? [];
  // BANK-OWNED, FOR SALE NOW (owner, Oct 2026: "when players lose their
  // properties to the bank I can't see them getting sold"). They are on the
  // tape, but a building a bank took back is usually half empty and sorted
  // to the bottom of a yield-ordered table; the distress section said
  // "nothing is on the steps" while a dozen sat there. Deepest discount first.
  const reo = game.listings
    .filter((l) => l.reason === "receiver" && !game.holdings[l.bbl])
    .map((l) => ({ l, off: l.mark && l.mark > 0 ? 1 - l.ask / l.mark : 0 }))
    .sort((a, b) => b.off - a.off);
  const { buyStreetBook, offerStreetBook, acceptStreetBook } = useStore.getState();
  // THE DISTRESS PIPELINE, counted once for the line and the panel under it.
  const cityLoans = Object.values(game.cityLoans ?? {});
  const inWorkout = cityLoans.filter((l) => l.status === "workout");
  const onWatch = cityLoans.filter((l) => l.status === "watch");
  // COLLAPSIBLE, AND OPEN WHEN IT MATTERS. Opens when banks have noticed
  // sales, or when a receiver book is upstairs —
  // otherwise eleven months of watchlist stays tucked away.
  const distressShown = distressOpen ?? !!(bankFcls.length || streetBooks.length || reo.length);
  const distressLabel = ["Distress", reo.length ? `${reo.length} REO` : "", bankFcls.length ? `${bankFcls.length} noticed` : "",
    inWorkout.length ? `${inWorkout.length} workout` : "", onWatch.length ? `${onWatch.length} watch` : ""].filter(Boolean).join(" · ");
  return (
    <div>
      {/* ONE LINE, NOT A STRIP OF TILES (cleanup plan §3). Five tiles, a
          "Books for sale · 0" line and a collapsed Distress card took ~200px
          to say mostly that nothing was there. Zero counts drop out; the
          distress pipeline is the toggle at the end of the line. */}
      <div className="mkt-line">
        <span className="mkt-fig"><b className="mono">{live}</b> on the market</span>
        {distress > 0 && <span className="mkt-fig neg" title="Motivated sellers · ask under appraisal"><b className="mono">{distress}</b> motivated</span>}
        {streetBooks.length > 0 && <span className="mkt-fig neg" title="Receiver packages and fund wind-downs · one price"><b className="mono">{streetBooks.length}</b> book{streetBooks.length === 1 ? "" : "s"} for sale</span>}
        {frames > 0 && <span className="mkt-fig" title="Half-built frames on the tape"><b className="mono">{frames}</b> half-built</span>}
        <span className="mkt-fig" title="How many funded buyers the tape has this month">buyers <b>{
          marketAppetite(game) < 0.6 ? "none" : marketAppetite(game) < 0.9 ? "thin"
            : marketAppetite(game) > 1.15 ? "strong" : "normal"}</b></span>
        <button type="button" className={"mkt-toggle" + (distressShown ? " mkt-toggle-on" : "")}
          aria-expanded={distressShown}
          title={distressShown ? "Collapse" : "Foreclosure pipeline · REO, noticed sales, workouts, watchlist"}
          onClick={() => setDistressOpen(!distressShown)}>
          {distressShown ? "▾ " : "▸ "}{distressLabel}
        </button>
        <span className="mkt-line-tools">
          <button
            className={"btn btn-sm" + (lens === "listings" ? " btn-on" : "")}
            title="Highlight listings on the map"
            onClick={() => setLens(lens === "listings" ? "none" : "listings")}
          >
            {lens === "listings" ? "Map highlight on" : "Highlight on map"}
          </button>
          <button
            className="btn btn-sm"
            title={`Brokers ${game.brokersOff ? "off" : "on"} · change in Settings`}
            onClick={() => useStore.getState().setPage("settings")}
          >
            {game.brokersOff ? "Brokers off" : "Brokers on"} →
          </button>
        </span>
      </div>

      {/* BOOKS FOR SALE — the desk the seizure alert always pointed at and never reached.
          Packages live on game.portfolios (REO / fund wind-down). They are pulled off the
          single-asset tape on purpose; the close is one cash cheque. A receiver will talk. */}
      {/* AN EMPTY DESK IS ONE LINE. A playtest screenshot had the four live
          listings — the only thing a new player can act on — below three
          empty sections and two paragraphs explaining what would be in them.
          The explanation is still here, on hover; the space is not. */}
      {streetBooks.length > 0 && (
        <>
          <div className="page-section" style={{ marginTop: 10 }}
            title="Lender packages from failed firms (4+ deeds) · price cut quarterly · all cash, no financing · rivals bid too">
            Books for sale · {streetBooks.length}
          </div>
        <div style={{ marginBottom: 12 }}>
          {streetBooks.map((p) => {
            const disc = p.gross > 0 ? (1 - p.ask / p.gross) * 100 : 0;
            const closing = Math.round(p.ask * 0.02);
            const need = p.ask + closing;
            // cash and the undrawn line — the engine's own purse (buyPortfolio)
            const purse = spendable(game, parcels).total;
            const short = Math.max(0, need - purse);
            const open = expandedBook === p.id;
            const seller = p.sellerLender
              ?? (p.sellerId ? (game.rivals?.find((r) => r.id === p.sellerId)?.name ?? "A fund") : "A seller");
            // Income, occupancy, yield — the numbers a buyer underwrites before
            // the discount means anything. See streetBookStats.
            const st = streetBookStats(game, parcels, p);
            const mix = st.byClass
              .filter((c) => c.cls !== "land")
              .slice(0, 4)
              .map((c) => `${c.n} ${c.cls === "multifamily" ? "apt" : c.cls.slice(0, 3)}`)
              .join(" · ");
            const basisHint = st.basis === "receiver"
              ? "NOI and occupancy: receiver basis (borrower's occupancy)"
              : st.basis === "disclosed"
                ? "NOI and occupancy: disclosed rent rolls"
                : st.basis === "mixed"
                  ? "NOI and occupancy: mix of rent rolls and estimates"
                  : "NOI and occupancy: market estimate, no rent rolls";
            const monthsOut = Math.max(0, game.month - p.listedM);
            return (
              <div key={p.id} className="deal" style={{ marginBottom: 8 }}>
                <div className="deal-head" style={{ cursor: "pointer" }} title={p.reason}
                  onClick={() => setExpandedBook(open ? null : p.id)}>
                  <span className="dim" style={{ marginRight: 6 }}>{open ? "▾" : "▸"}</span>
                  {p.reo ? "REO · " : ""}{p.bbls.length} buildings
                  {p.reoBorrower ? ` off ${p.reoBorrower}` : ""} · {seller}
                  {st.occ !== null && (
                    <span className={"mono" + (st.occ < 0.7 ? " neg" : "")} style={{ marginLeft: 10 }}>
                      {(st.occ * 100).toFixed(0)}% occ
                    </span>
                  )}
                  {st.yieldOnAsk !== null && (
                    <span className="mono dim" style={{ marginLeft: 8 }}>
                      {pct(st.yieldOnAsk * 100)} on ask
                    </span>
                  )}
                </div>
                <div className="grid">
                  <Row k="Ask" v={usd(p.ask)} strong />
                  <Row k="Sum of appraisals" v={usd(p.gross)} />
                  <Row k="Discount" v={`${disc.toFixed(0)}%`} bad={disc > 8} />
                  <Row
                    k="Occupancy"
                    v={st.occ !== null ? `${(st.occ * 100).toFixed(0)}% · ${sf(st.leasedSf)} of ${sf(st.totSf)}` : "—"}
                    warn={st.occ !== null && st.occ < 0.7}
                  />
                  <Row
                    k="NOI / yr"
                    v={usd(st.noi)}
                    bad={st.noi <= 0}
                    title={basisHint}
                  />
                  <Row
                    k="Going-in on ask"
                    v={st.yieldOnAsk !== null ? pct(st.yieldOnAsk * 100) : "—"}
                    strong={st.yieldOnAsk !== null && st.yieldOnAsk > 0.08}
                    title="In-place NOI ÷ ask"
                  />
                  <Row
                    k="Cap on appraisal"
                    v={st.yieldOnGross !== null ? pct(st.yieldOnGross * 100) : "—"}
                    title="In-place NOI ÷ sum of appraisals"
                  />
                  <Row k="Building area" v={st.totSf ? sf(st.totSf) : "sites only"} />
                  {st.askPsf !== null && <Row k="Ask / sf" v={`$${st.askPsf.toFixed(0)}`} />}
                  {mix && <Row k="Mix" v={mix} />}
                  <Row
                    k="On the market"
                    v={monthsOut === 0 ? monthLabel(p.listedM) : `${monthsOut} mo · since ${monthLabel(p.listedM)}`}
                  />
                  {p.cuts > 0 && <Row k="Price cuts" v={`${p.cuts} · quarterly`} bad />}
                </div>
                {open && (
                  <table className="tbl" style={{ marginTop: 8 }}>
                    <thead>
                      <tr>
                        <th>Property</th>
                        <th>Class</th>
                        <th className="num">Area</th>
                        <th className="num">Occ</th>
                        <th className="num">NOI / yr</th>
                        <th className="num">Appraised value</th>
                        <th className="num">Share of ask</th>
                        <th className="num">Cap on share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {st.assets.map((a) => {
                        const shareCap = a.askShare > 0 && !a.land ? (a.noi / a.askShare) * 100 : null;
                        return (
                          <tr key={a.bbl} style={{ cursor: "pointer" }} onClick={() => go(a.bbl)}>
                            <td>{a.address}</td>
                            <td className="dim">{a.land ? "land" : a.cls}{a.floors ? ` · ${a.floors}fl` : ""}</td>
                            <td className="num">{a.land ? "—" : sf(a.sf)}</td>
                            <td className={"num" + (!a.land && a.occ < 0.7 ? " neg" : "")}>
                              {a.land ? "—" : `${(a.occ * 100).toFixed(0)}%`}
                            </td>
                            <td className={"num" + (a.noi <= 0 && !a.land ? " neg" : "")}>
                              {a.land ? "—" : usd(a.noi)}
                            </td>
                            <td className="num">{usd(a.val)}</td>
                            <td className="num">{usd(a.askShare)}</td>
                            <td className="num">{shareCap !== null ? pct(shareCap) : "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {p.talks && (
                  <div className="hint" style={{ marginTop: 6 }}>
                    Seller counter: {usd(p.talks.theirPrice)}
                    {p.talks.final ? " · final" : ""}
                  </div>
                )}
                <div className="btn-row" style={{ marginTop: 8, flexWrap: "wrap", gap: 8 }}>
                  <label className="dim" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    Offer
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      value={bookOffers[p.id] ?? Math.round(p.ask)}
                      onChange={(e) => setBookOffers((m) => ({ ...m, [p.id]: Number(e.target.value) }))}
                      style={{ width: 140 }}
                    />
                  </label>
                  <button
                    className="btn"
                    onClick={() => offerStreetBook(p.id, bookOffers[p.id] ?? Math.round(p.ask))}
                  >
                    Offer {usd(bookOffers[p.id] ?? Math.round(p.ask))}
                  </button>
                  {p.talks && (
                    <button
                      className="btn btn-buy"
                      disabled={purse < p.talks.theirPrice + Math.round(p.talks.theirPrice * 0.02)}
                      title={purse < p.talks.theirPrice + Math.round(p.talks.theirPrice * 0.02) ? `Need ${usd(p.talks.theirPrice + Math.round(p.talks.theirPrice * 0.02))} incl. 2% closing · have ${usd(purse)} cash + line` : undefined}
                      onClick={() => acceptStreetBook(p.id)}
                    >
                      Take {usd(p.talks.theirPrice)}
                    </button>
                  )}
                  <button
                    className="btn btn-buy"
                    disabled={short > 0}
                    title={short > 0
                      ? `Need ${usd(need)} incl. 2% closing · short ${usd(short)}`
                      : `${usd(p.ask)} + ~${usd(closing)} closing${need > game.cash ? ` · ${usd(need - Math.max(0, game.cash))} from the line` : ""}`
                        + (st.yieldOnAsk !== null ? ` · ${pct(st.yieldOnAsk * 100)} going-in` : "")}
                    onClick={() => buyStreetBook(p.id)}
                  >
                    Pay ask · {usd(p.ask)}
                    {st.yieldOnAsk !== null ? ` · ${pct(st.yieldOnAsk * 100)}` : ""}
                  </button>
                  <button className="btn" onClick={() => setExpandedBook(open ? null : p.id)}>
                    {open ? "Hide buildings" : "Show buildings"}
                  </button>
                  {short > 0 && (
                    <span className="dim">Short {usd(short)}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        </>
      )}
      {/* THE DOCKET, WHEREVER THE CARD SETTING STANDS. Foreclosure lots are the
          one thing on the tape nobody chose to sell, and they are gone in a
          month — so they live at the TOP of the page while they are live, and
          the button opens the same bidding sheet the card shows. */}
      {/* FORECLOSURES NEED A PLACE THAT IS ALWAYS THERE.
          The docket is published in July and the hammer falls the month after,
          so this block existed for ONE MONTH IN TWELVE and was invisible the
          other eleven — which is why the answer to "where do I buy a
          foreclosure" was that there was nowhere to look. Distress is not an
          annual event, it is a pipeline: loans go on watch, then into workout,
          then to the steps, and a buyer who wants the steps wants to have been
          watching the pipeline. So the section is permanent. It shows the
          docket when there is one and what is heading toward it when there is
          not, and it always says when the next one is called. */}
      {(() => {
        const open = distressShown;
        if (!open) return null;
        const reoList = reo.length > 0 && (
          <>
            <div className="page-section" style={{ marginTop: 4 }}>Bank-owned (REO) · {reo.length}</div>
            <div className="hint" style={{ marginTop: 0 }}>Ask set off the loan balance</div>
            <div className="mini-list">
              {reo.slice(0, 15).map(({ l, off }) => {
                const rec = resolveRec(parcels, game, l.bbl);
                return (
                  <button key={`${l.bbl}:${l.listedM}`} className="neighbor" onClick={() => go(l.bbl)}>
                    <span className="neighbor-addr">{rec?.address ?? l.bbl}</span>
                    <span className="neighbor-meta mono">
                      {l.receiverFor ?? "a receiver"} · ask {usd(l.ask)}{off >= 0.03 ? ` · ${Math.round(off * 100)}% under mark` : ""} · until {monthLabel(l.expiresM)}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        );
        return (
          <div className="deal" style={{ marginBottom: 10 }}>
            {(
              <>
                {reoList}
                <div className="hint">A noticed sale settles the August after its July: the lender takes the deed on its credit bid and sells it from REO</div>
                {bankFcls.length > 0 && (
                  <>
                    <div className="page-section" style={{ marginTop: 8 }}>Noticed for sale · {bankFcls.length}</div>
                    <div className="mini-list">
                      {bankFcls.slice(0, 12).map((f) => {
                        const rec = resolveRec(parcels, game, f.bbl);
                        return (
                          <button key={`${f.bbl}:${f.noticedM}`} className="neighbor" onClick={() => go(f.bbl)}>
                            <span className="neighbor-addr">{rec?.address ?? f.bbl}</span>
                            <span className="neighbor-meta mono">
                              {f.lender} · {f.firm} · {usd(f.debt)} debt · sale {monthLabel(f.saleM)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
                {inWorkout.length > 0 && (
                  <>
                    <div className="page-section" style={{ marginTop: 8 }}>In workout · {inWorkout.length}</div>
                    <div className="mini-list">
                      {inWorkout.slice(0, 8).map((l) => {
                        const rec = resolveRec(parcels, game, l.bbl);
                        return (
                          <button key={l.bbl} className="neighbor" onClick={() => go(l.bbl)}>
                            <span className="neighbor-addr">{rec?.address ?? l.bbl}</span>
                            <span className="neighbor-meta mono">
                              {l.lender} · {usd(l.balance)} debt · {usd(l.origValue)} value at origination
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
                {bankFcls.length === 0 && inWorkout.length === 0 && onWatch.length === 0 && (
                  <div className="hint dim">No loans on watch.</div>
                )}
              </>
            )}
          </div>
        );
      })()}
      {/* THE PHONE, ABOVE THE TAPE. An off-market file is the one thing on this
          page that nobody else can bid on and the one thing that disappears on
          a schedule; the listings will still be there next month.
          AND THE TAPE ABOVE AN EMPTY PHONE. With no call live, this put a
          section reading "Brokers on the phone · 0", the buy-box form and the
          site list between the player and the listings they came for — the
          tape started a screen and a half down. */}
      {/* THE PHONE IS ITS OWN TAB NOW (Brokers); a live call still says so here, since it lapses */}
      {phoneLive && <button type="button" className="mkt-callout" onClick={() => useStore.getState().setPage("brokers")}>
        {liveBrokerCalls(game).length} off-market call{liveBrokerCalls(game).length === 1 ? "" : "s"} on the phone · open Brokers →
      </button>}
      <div className="deals-grid">
        <section style={{ gridColumn: "1 / -1" }}>
          <div className="page-section" style={{ marginTop: 14 }}>On the market · {live}{mine.length ? ` · ${mine.length} of them yours` : ""}</div>
          <ForSale game={game} parcels={parcels} mine={mine} live={live} go={go} />
        </section>
      </div>
    </div>
  );
}

/** The three house brokerages and their ledger on you (broker.ts brokerScore). */
function BrokerShops() {
  useNativeReads();
  const game = useStore((s) => s.game)!;

        const shops = ["b0", "b1", "b2"].map((id, i) => {
          const rel = game.brokerRel?.[id];
          const score = brokerScore(game, id);
          const raw = rel ? rel.fees - rel.ignores : 0;
          // The score halves once you have been quiet long enough to be a
          // story about the past. Read the fade off the engine's own
          // arithmetic — score disagreeing with the raw ledger — rather than
          // keeping a second copy of its window.
          const faded = !!rel && raw !== 0 && score !== raw;
          return { id, name: rel?.name ?? houseBrokerName(game, i), rel, score, faded };
        });
        const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
        return (
          <div className="deal" style={{ marginTop: 14 }}>
            <div className="deal-head" title={`${EARLY_FEES} fees with one broker: ~half its listings reach you ${EARLY_WINDOW_M} months early · lapsed looks lower the score`}>Brokers</div>
            <div className="grid">
              {shops.map((sh) => (
                <Row
                  key={sh.id}
                  k={sh.name}
                  v={(() => {
                    if (!sh.rel || (sh.rel.fees === 0 && sh.rel.ignores === 0)) {
                      return `0 fees · ${EARLY_FEES} for early access`;
                    }
                    const bits = [`${sh.rel.fees} fee${sh.rel.fees === 1 ? "" : "s"}`];
                    if (sh.rel.ignores > 0) bits.push(`${sh.rel.ignores} lapsed look${sh.rel.ignores === 1 ? "" : "s"}`);
                    bits.push(sh.score >= EARLY_FEES
                      ? "early access"
                      : `${fmt(Math.max(0, sh.score))} of ${EARLY_FEES} to early access`);
                    if (sh.faded) bits.push("score halved (inactive)");
                    return bits.join(" · ");
                  })()}
                  strong={sh.score >= EARLY_FEES}
                  bad={!!sh.rel && sh.rel.ignores > sh.rel.fees}
                />
              ))}
            </div>
          </div>
        );
      }

/**
 * LAND (owner, Nov 2026: land "its own tab"). The site finder — vacant lots on
 * the tape and the off-market dirt that pencils — over the land index.
 */
export function LandPage() {
  return <div><SiteFinder /><div style={{ marginTop: 14 }}><LandValueChart /></div></div>;
}

/**
 * BROKERS (owner, Nov 2026: brokers "its own tab"). The off-market calls that
 * lapse, the buy box that steers them, and each brokerage's ledger on you.
 */
export function BrokersPage() {
  return (
    <div>
      <BrokerCalls />
      <BuyBoxEditor />
      <BrokerShops />
    </div>
  );
}

/**
 * WHAT THE DIRT HAS DONE, and what the city underneath it has done.
 *
 * Land is the only asset in this game you can hold without operating, and it
 * was the one thing with no chart: the index moved every month, it drove every
 * appraisal and every development pro forma, and the only way to read it was
 * to click a lot and squint at a number. A land cycle is slower and larger
 * than a rent cycle — it is the one that makes and unmakes fortunes — and it
 * deserves the same graph the sectors get.
 *
 * Beneath it, the economy the property market sits on. Rents are downstream of
 * jobs and jobs are downstream of whether anybody wants to live here, and none
 * of that was visible either.
 */
export function LandValueChart() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const h = game.econ.history ?? [];
  if (h.length < 4) return <div className="hint">Not enough history.</div>;
  const e = game.econ;

  // Today's land price per foot across the city, and at the best ground in it —
  // the spread between them is what "location" is worth in dollars.
  const psf = Object.keys(parcels).map((b) => {
    const rec = resolveRec(parcels, game, b);
    return rec && rec.lotArea > 0 ? { psf: landPsfNow(rec, e), d: rec.demandScore } : null;
  }).filter(Boolean) as { psf: number; d: number }[];
  psf.sort((a, b) => a.psf - b.psf);
  const q = (f: number) => psf.length ? psf[Math.min(psf.length - 1, Math.floor(psf.length * f))].psf : 0;
  const prime = psf.filter((x) => x.d >= 80);
  const primeAvg = prime.length ? prime.reduce((a, x) => a + x.psf, 0) / prime.length : 0;
  const fringe = psf.filter((x) => x.d <= 25);
  const fringeAvg = fringe.length ? fringe.reduce((a, x) => a + x.psf, 0) / fringe.length : 0;

  // A horizon longer than the history has no figure (playtest M11): it printed +0.0%.
  const yrs = (n: number): number | null => h.length > n ? h[h.length - 1].landIdx / h[h.length - 1 - n].landIdx - 1 : null;
  const yrsRow = (k: string, n: number) => { const v = yrs(n); return <Row k={k} v={v === null ? "—" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`} bad={v !== null && v < 0} />; };

  return (
    <>
      <div className="page-section">Land</div>
      {/* NOMINAL AND REAL, ON THE SAME AXES, because the gap between them IS
          the question a land owner is actually asking. A nominal index that
          triples over fifty years of inflation has not made anybody richer,
          and land is the one asset here bought to be held for decades — the
          holding period over which the price level stops being a detail and
          becomes most of the answer. `cpi` has always been on the history
          record; nothing needed to be measured to draw this, it just was not
          being drawn. */}
      <LineChart
        height={150}
        series={[
          { label: "Land index (nominal)", color: "#b08d3f", pts: h.map((p) => p.landIdx) },
          { label: "Real (inflation-adj.)", color: "#6d8fa8",
            pts: h.map((p) => p.landIdx / Math.max(0.01, (p.cpi ?? 1) / (h[h.length - 1].cpi ?? 1))) },
        ]}
        // the axis on the index's own scale, as the Land index row prints it (playtest M11)
        yFmt={(v) => (v * 100).toFixed(0)}
        xLabels={[monthLabel(h[0].q), monthLabel(h[h.length - 1].q)]}
        xAt={(i) => monthLabel(h[i]?.q ?? 0)}
      />
      {(() => {
        // The one number that says whether holding dirt was worth doing.
        const first = h[0], last = h[h.length - 1];
        const yrsAll = Math.max(1, (last.q - first.q) / 12);
        const realNow = last.landIdx, realThen = first.landIdx * ((last.cpi ?? 1) / (first.cpi ?? 1));
        const realCagr = Math.pow(realNow / Math.max(0.01, realThen), 1 / yrsAll) - 1;
        return (
          <div className="hint">
            Since {monthLabel(first.q)}: {((last.landIdx / first.landIdx - 1) * 100).toFixed(0)}% nominal ·{" "}
            {/* a rate a year compounds noise over a short history: under three
                years, the real change in all, not a %/yr (it read +106.85%/yr
                fifteen months in) */}
            {(last.q - first.q) >= 36
              ? <>{realCagr >= 0 ? "+" : "−"}{Math.abs(realCagr * 100).toFixed(2)}%/yr real</>
              : <>{realNow / Math.max(0.01, realThen) - 1 >= 0 ? "+" : "−"}{Math.abs((realNow / Math.max(0.01, realThen) - 1) * 100).toFixed(0)}% real</>}
          </div>
        );
      })()}
      <div className="grid">
        <Row k="Land index" v={(e.landIdx * 100).toFixed(0)} strong />
        {yrsRow("1 yr", 12)}
        {yrsRow("5 yr", 60)}
        {yrsRow("20 yr", 240)}
        <Row k="25th percentile" v={`$${q(0.25).toFixed(0)} /sf of lot`} />
        <Row k="Median lot" v={`$${q(0.5).toFixed(0)} /sf of lot`} strong />
        <Row k="90th percentile" v={`$${q(0.9).toFixed(0)} /sf of lot`} />
        <Row
          k="Prime vs fringe"
          v={fringeAvg > 0 ? `${(primeAvg / fringeAvg).toFixed(1)}x · $${primeAvg.toFixed(0)} vs $${fringeAvg.toFixed(0)}` : "—"}
        />
      </div>

      {/* THE CITY'S OWN SERIES USED TO BE PRINTED HERE TOO — population, jobs,
          unemployment, the real wage — because on Research this was the only
          place they appeared. Two copies of one series on one page is how a
          reader comes to take a level off one chart and a date off the other,
          so the CHARTS are gone from here and live on the "The city" card one
          click away, which draws all six with their deflation done and their
          notes attached, on the same window switch as everything else.
          The eight ROWS under those charts went with them and should not have:
          a line says which way and how fast and cannot say how many people are
          in the town this month. They are restored on that same card as
          `CityFigures` — the correct destination, since the deltas are struck
          off the history the charts there draw — and not duplicated here. */}
    </>
  );
}

/**
 * THE BUY BOX, EDITED WHERE THE TAPE IS READ. Standing criteria the brokers
 * are told: product, a floor on going-in yield, a ceiling on the ticket. A
 * first look outside it no longer stops the clock; listings inside it wear a
 * chip. Empty means "anything" — the old behaviour.
 */

function BuyBoxEditor() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const box: BuyBox = game.buyBox ?? {};
  const set = (b: BuyBox) => useStore.getState().setBuyBox(buyBoxSet(b) ? b : undefined);
  const USES = [["office", "Office"], ["retail", "Retail"], ["multifamily", "Multifamily"], ["industrial", "Industrial"]] as const;
  const on = buyBoxSet(box);
  return (
    <div className="buybox">
      <span className="buybox-label" title={on ? "Only matching first looks stop the clock." : "Empty · every affordable first look stops the clock."}>Buy box</span>
      {USES.map(([u, label]) => {
        const sel = box.uses?.includes(u) ?? false;
        return (
          <button key={u} type="button" className={"lens-btn" + (sel ? " lens-on" : "")} aria-pressed={sel}
            onClick={() => set({ ...box, uses: sel ? (box.uses ?? []).filter((x) => x !== u) : [...(box.uses ?? []), u] })}>
            {label}
          </button>
        );
      })}
      <button type="button" className={"lens-btn" + (box.land ? " lens-on" : "")} aria-pressed={!!box.land}
        title="Ask + closing ≤ residual land value"
        onClick={() => set({ ...box, land: !box.land || undefined })}>
        Feasible land
      </button>
      <label className="buybox-field">yield ≥
        <input type="number" step="0.25" min="0" max="20" value={box.minCap ?? ""} placeholder="any"
          onChange={(e) => set({ ...box, minCap: e.target.value === "" ? undefined : Number(e.target.value) })} />%
      </label>
      <label className="buybox-field">ticket ≤ $
        <input type="number" step="0.5" min="0" value={box.maxAsk ? box.maxAsk / 1e6 : ""} placeholder="any"
          onChange={(e) => set({ ...box, maxAsk: e.target.value === "" ? undefined : Math.round(Number(e.target.value) * 1e6) })} />M
      </label>
      {on && <button type="button" className="btn btn-sm" onClick={() => set({})}>Clear</button>}
    </div>
  );
}

/** Sales nobody chose to make: the only reasons that earn a chip on the tape. */
const FORCED_REASONS = new Set(["deleverage", "receiver", "fund-life", "maturity"]);
function reasonText(r: string): string {
  return r === "merchant" ? "Merchant builder selling on completion"
    : r === "fund-life" ? "Closed-end fund at end of life · must sell"
      : r === "estate" ? "Estate sale"
        : r === "non-core" ? "Large firm selling a non-core asset"
          : r === "deleverage" ? "Firm over its loan covenant · must sell"
            : r === "receiver" ? "Lender-owned · receiver sale"
              : r === "maturity" ? "Loan maturing that the firm cannot refinance or pay · must sell"
                : "Voluntary sale";
}

// ---------------------------------------------------------------- the tape, as a search

type Mine = { bbl: string; ask: number; mine: true; distress: boolean; reason: undefined; sale: NonNullable<Holding["sale"]> };
type Li = GameState["listings"][number] | Mine;
type Reach = "any" | "loan" | "bridge" | "cash";
interface Filters { watched: boolean; only: string; reach: Reach; lo: number | null; hi: number | null; cap: number; hood: string; sfMin: number; forced: boolean }
const NO_FILTERS: Filters = { watched: false, only: "all", reach: "any", lo: null, hi: null, cap: 0, hood: "", sfMin: 0, forced: false };
const FILTER_KEY = "bw.market.filters";
const ROW_H = 30;
// KEPT ACROSS SESSIONS (owner's decision, UI_IMPROVEMENTS_PLAN): a per-player
// convenience in this browser only; a blocked store reads as no filters.
function loadFilters(): Filters {
  try { const x = JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null"); return x ? { ...NO_FILTERS, ...x } : NO_FILTERS; } catch { return NO_FILTERS; }
}
function saveFilters(f: Filters) { try { localStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch { /* private mode */ } }
/** "2.5M", "750k", "$1,200,000" → dollars; blank → null. */
function parseMoney(t: string): number | null {
  const m = t.trim().replace(/[$,\s]/g, "").match(/^([0-9]*\.?[0-9]+)([kmb])?$/i);
  if (!m) return null;
  const k = (m[2] ?? "").toLowerCase();
  return parseFloat(m[1]) * (k === "b" ? 1e9 : k === "m" ? 1e6 : k === "k" ? 1e3 : 1);
}
const short = (v: number) => (v >= 1e6 ? `${+(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : `${v}`);

function MoneyBox({ v, set, place, label }: { v: number | null; set: (n: number | null) => void; place: string; label: string }) {
  const [t, setT] = useState(v === null ? "" : short(v));
  return (
    <input className="mkt-money mono" aria-label={label} placeholder={place} value={t}
      onChange={(e) => setT(e.target.value)}
      onBlur={() => { const n = parseMoney(t); set(n); setT(n === null ? "" : short(n)); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

/** Worked out the first time it is asked for, then kept. */
function once<T>(f: () => T): () => T { let got = false, v: T; return () => { if (!got) { v = f(); got = true; } return v; }; }

/**
 * THE TAPE'S ROWS. The record and the roll in place are read for every listing (the tape is ordered by the income on
 * the ask); the rest of a row only when it is drawn, sorted by or filtered on, because each is a question to the
 * engine: read for all of them at once, a big town's 630 listings asked 7,300 to draw thirty rows.
 */
function readTape(game: GameState, parcels: ParcelTable, mine: Mine[]) {
  let waiting = false;
  const rows = [...game.listings, ...mine as Li[]].map((li) => {
    const { value: rec, placeholder: noRec } = withReadStatus(() => resolveRec(parcels, game, li.bbl));
    if (!rec) { waiting ||= noRec; return null; }
    const built = rec.class !== "land" && rec.bldgArea > 0;
    // (each keeps whether the engine had answered: a figure still on its way is drawn as "…", not as a zero)
    const { value: ip, placeholder: noRoll } = withReadStatus(() => (built ? inPlace(rec, game, li.bbl, li.ask) : null));
    const noi = ip?.noi ?? 0;
    const goingIn = built && li.ask > 0 ? (noi / li.ask) * 100 : 0;
    const cap = built && li.ask > 0 ? noi / li.ask : -1;
    const psf = li.ask / Math.max(1, built ? rec.bldgArea : rec.lotArea);
    const yours = "mine" in li;
    const rr = once(() => withReadStatus(() => (built ? rollRead(ip, game.month, rec, game.econ) : null)));
    const dmd = once(() => withReadStatus(() => demandNow(game, rec)));
    const sp = once(() => withReadStatus(() => (built ? listingScore(game, rec, li) : null)));
    const cold = once(() => (yours ? null : coldOwner(game, parcels, li.bbl)));
    const land = once(() => (!built && !yours && rec.lotArea > 0 ? { lr: landRead(rec, game.econ), ...landPencils(rec, game.econ, li.ask) } : null));
    const boxed = once(() => !yours && buyBoxSet(game.buyBox) && inBuyBox(game, parcels, li.bbl, li.ask));
    /** the row's value under a column's key, for the sort */
    const v = (key: string): number | string => {
      switch (key) {
        case "addr": return rec.address;
        case "cls": return useLabel(rec);
        case "yr": return built ? rec.yearBuilt : 0;
        case "area": return built ? rec.bldgArea : rec.lotArea;
        case "ask": return li.ask;
        case "psf": return psf;
        case "noi": return built ? noi : -1;
        case "cap": return built ? cap * 100 : -1;
        case "occ": return built ? (ip?.occ ?? 0) : -1;
        case "rent": return rr().value?.rent ?? -1;
        case "walt": return rr().value?.walt ?? -1;
        case "dmd": return dmd().value;
        default: return sp().value?.score ?? -1;
      }
    };
    return {
      li, rec, built, ip, noi, goingIn, cap, psf, yours, v,
      get rr() { return rr().value; }, get dmd() { return dmd().value; }, get sp() { return sp().value; },
      noRoll, get noRent() { return noRoll || rr().placeholder; }, get noDmd() { return dmd().placeholder; }, get noScore() { return sp().placeholder; },
      get cold() { return cold(); }, get land() { return land(); }, get boxed() { return boxed(); },
      hood: rec.districtName ?? rec.district,
    };
  }).filter((x): x is NonNullable<typeof x> => !!x);
  return { rows, waiting };
}
/** Everything a drawn row shows, asked for now. */
function askRow(r: TapeRead): void { void r.rr; void r.dmd; void r.sp; void r.cold; void r.land; void r.boxed; }

/**
 * MARKET › FOR SALE AS A SEARCH (UI_IMPROVEMENTS_PLAN §1). The tape was one
 * table 7.6 screens long with one filter. Now: a filter row (type, what you
 * can close with, price, cap, neighbourhood, size, forced sales), the table
 * in its own scroll with the header pinned, and every row read ONCE per
 * month — the old body re-ran the in-place roll five times a row on every
 * render, and twice more to sort.
 */
function ForSale({ game, parcels, mine, live, go }: { game: GameState; parcels: ParcelTable; mine: Mine[]; live: number; go: (bbl: string) => void }) {
  useNativeReads();
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [F, setF0] = useState<Filters>(loadFilters);
  const setF = (patch: Partial<Filters>) => setF0((f) => { const n = { ...f, ...patch }; saveFilters(n); return n; });
  const { rows, waiting } = useMemo(() => readTape(game, parcels, mine), [nativeReadsVersion(), game, parcels, mine]);
  // ONLY THE ROWS IN VIEW ARE DRAWN (rule 8): every row is ROW_H tall, so the
  // scroll offset says which ones show; padding rows keep the scrollbar honest.
  const [top, setTop] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [cmp, setCmp] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [viewH, setViewH] = useState(700);
  // The scroll box is measured by a ResizeObserver, not in a ref callback: an
  // inline ref re-ran on every render and read clientHeight in the middle of
  // the commit, which forced a full page layout on every filter click.
  useEffect(() => {
    const el = scrollRef.current; if (!el) return;
    const ro = new ResizeObserver(() => { if (el.clientHeight) setViewH(el.clientHeight); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // WHAT YOU CAN CLOSE WITH: the lenders' own quotes (ui/afford.ts), read only while the filter is on
  const reach = useMemo(() => {
    if (F.reach === "any") return null;
    const purse = spendable(game, parcels).total;
    const m = new Map<string, boolean>();
    for (const r of rows) {
      if (r.yours) continue;
      // all cash first: a building you can buy outright is in reach either way,
      // and the lenders are only asked about the rest
      const cash = buyQuote(game, parcels, r.li.bbl, r.li.ask, "cash").equity;
      if (cash <= purse || F.reach === "cash") { m.set(r.li.bbl, cash <= purse); continue; }
      // "With a loan" is the cheque the buy file's close button asks for (the
      // cheapest money); "Bridge too" lets the least any desk takes count (playtest M1)
      const c = cashToClose(game, parcels, r.li.bbl, r.li.ask);
      m.set(r.li.bbl, ((F.reach === "bridge" ? c.loan : c.usual ?? c.loan) ?? Infinity) <= purse);
    }
    return { m, purse };
  }, [nativeReadsVersion(), F.reach, rows, game, parcels]);
  const hoods = useMemo(() => [...new Set(rows.map((r) => r.hood))].sort(), [nativeReadsVersion(), rows]);
  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.rec.class] = (counts[r.rec.class] ?? 0) + 1;
  const shown = rows.filter((r) =>
    (!F.watched || !!game.watch?.includes(r.li.bbl))
    && (F.only === "all" || r.rec.class === F.only)
    && (!reach || reach.m.get(r.li.bbl) === true)
    && (F.lo === null || r.li.ask >= F.lo) && (F.hi === null || r.li.ask <= F.hi)
    && (F.cap <= 0 || (r.built && r.cap * 100 >= F.cap))
    && (!F.hood || r.hood === F.hood)
    && (F.sfMin <= 0 || (r.built ? r.rec.bldgArea : 0) >= F.sfMin)
    && (!F.forced || r.li.distress || (!!r.li.reason && FORCED_REASONS.has(r.li.reason))),
  ).sort((a, b) => {
    if (sort) {
      const x = a.v(sort.key), y = b.v(sort.key);
      const c = typeof x === "string" || typeof y === "string" ? String(x).localeCompare(String(y)) : (x as number) - (y as number);
      if (c !== 0) return c * sort.dir;
    }
    // THE DEFAULT IS STILL THE WAY A BUYER READS A TAPE: income first, best
    // going-in yield at the top, then the dirt by price per foot.
    return a.built === b.built ? (a.built ? b.cap - a.cap : a.psf - b.psf) : (a.built ? -1 : 1);
  });
  const from = Math.max(0, Math.floor(top / ROW_H) - 4);
  const to = Math.min(shown.length, from + Math.ceil(viewH / ROW_H) + 8);
  // the rows about to scroll in are asked for ahead of time, once the ones in view are drawn
  // (in the page's spare moments: with the page's own engine each question is answered on the spot, on this thread)
  useEffect(() => {
    const near = shown.slice(Math.max(0, from - 30), to + 30);
    let i = 0, id = 0;
    const some = (d: IdleDeadline) => {
      while (i < near.length && d.timeRemaining() > 4) askRow(near[i++]);
      if (i < near.length) id = requestIdleCallback(some);
    };
    id = requestIdleCallback(some);
    return () => cancelIdleCallback(id);
  });
  const pad = from * ROW_H, padEnd = (shown.length - to) * ROW_H;
  const watchedOn = rows.filter((r) => !r.yours && game.watch?.includes(r.li.bbl));
  // CLICK A DOT, FIND ITS ROW: scroll the tape to it and light it
  const pick = (bbl: string) => {
    const i = shown.findIndex((r) => r.li.bbl === bbl);
    if (i >= 0 && scrollRef.current) scrollRef.current.scrollTop = Math.max(0, i * ROW_H - 3 * ROW_H);
    setHover(bbl);
  };
  const filtered = F.watched || F.only !== "all" || F.reach !== "any" || F.lo !== null || F.hi !== null || F.cap > 0 || !!F.hood || F.sfMin > 0 || F.forced;
  const opts: [string, string][] = [["all", "All"], ["office", "Office"], ["retail", "Retail"], ["multifamily", "Multifamily"], ["industrial", "Industrial"], ["mixed", "Mixed-Use"], ["land", "Vacant Land"]];
  return (
    <>
      <div className="mkt-head">
      <div className="mkt-filters">
        <div className="mkt-chips" role="group" aria-label="Shortlist">
          <button type="button" className={"mkt-chip" + (F.watched ? " on" : "")} aria-pressed={F.watched} onClick={() => setF({ watched: !F.watched })}
            title="Only the buildings you have starred">★ Shortlist <span className="mono">{watchedOn.length}</span></button>
          {watchedOn.length >= 2 && (
            <button type="button" className={"mkt-chip mkt-cmp-btn" + (cmp ? " on" : "")} aria-pressed={cmp} onClick={() => setCmp(!cmp)}
              title="Lay the starred buildings side by side">Compare {Math.min(3, watchedOn.length)}</button>
          )}
        </div>
        <div className="mkt-chips" role="group" aria-label="Type">
          {opts.filter(([k]) => k === "all" || counts[k] || F.only === k).map(([k, label]) => (
            <button key={k} type="button" className={"mkt-chip" + (F.only === k ? " on" : "")} aria-pressed={F.only === k} onClick={() => setF({ only: k })}>
              {label} <span className="mono">{k === "all" ? live : counts[k]}</span>
            </button>
          ))}
        </div>
        <div className="mkt-chips" role="group" aria-label="Within reach"
          title="What you can close with: cash plus your undrawn line, against the cheque the buy file's close asks for with the cheapest loan. Bridge too counts the least any lender takes (short, floating money with a balloon).">
          <span className="mkt-flabel">Within reach</span>
          {([["any", "Any"], ["loan", "With a loan"], ["bridge", "Bridge too"], ["cash", "All cash"]] as [Reach, string][]).map(([k, label]) => (
            <button key={k} type="button" className={"mkt-chip" + (F.reach === k ? " on" : "")} aria-pressed={F.reach === k} onClick={() => setF({ reach: k })}>{label}</button>
          ))}
        </div>
        <label className="mkt-field"><span className="mkt-flabel">Price</span>
          <MoneyBox v={F.lo} set={(n) => setF({ lo: n })} place="min" label="Lowest ask" />
          <span className="dim">–</span>
          <MoneyBox v={F.hi} set={(n) => setF({ hi: n })} place="max" label="Highest ask" />
        </label>
        <label className="mkt-field"><span className="mkt-flabel">Cap at least</span>
          <select value={F.cap} onChange={(e) => setF({ cap: +e.target.value })}>
            {[0, 5, 6, 7, 8, 9, 10].map((c) => <option key={c} value={c}>{c ? `${c}%` : "any"}</option>)}
          </select>
        </label>
        <label className="mkt-field"><span className="mkt-flabel">Neighbourhood</span>
          <select value={F.hood} onChange={(e) => setF({ hood: e.target.value })}>
            <option value="">any</option>
            {hoods.map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
        </label>
        <label className="mkt-field"><span className="mkt-flabel">Building at least</span>
          <select value={F.sfMin} onChange={(e) => setF({ sfMin: +e.target.value })}>
            {[0, 5000, 10000, 25000, 50000, 100000].map((v) => <option key={v} value={v}>{v ? sf(v) : "any"}</option>)}
          </select>
        </label>
        <button type="button" className={"mkt-chip" + (F.forced ? " on" : "")} aria-pressed={F.forced} onClick={() => setF({ forced: !F.forced })}
          title="Motivated sellers and sales nobody chose: bank-owned, over covenant, balloon due, fund clock">Hot &amp; forced only</button>
        <span className="mkt-fcount">
          {filtered ? <><b className="mono">{shown.length}</b> of {waiting ? "…" : rows.length}</> : <><b className="mono">{waiting ? "…" : rows.length}</b> listed</>}
          {reach && <span className="dim"> · you can close {usd(reach.purse)}</span>}
          {filtered && <button type="button" className="pf-link mkt-clear" onClick={() => { setF0(NO_FILTERS); saveFilters(NO_FILTERS); }}>Clear</button>}
        </span>
      </div>
      <MiniMap parcels={parcels} shown={shown} hover={hover} onHover={setHover} onPick={pick} />
      </div>
      {cmp && watchedOn.length >= 2 && <Compare game={game} parcels={parcels} rows={watchedOn.slice(0, 3)} go={go} close={() => setCmp(false)} />}
      <div className="mkt-scroll" ref={scrollRef}
        onScroll={(e) => setTop((e.target as HTMLElement).scrollTop)}>
        <table className="tbl mkt-tape">
          <thead>
            <tr>
              {MARKET_COLS.map((c) => {
                const on = sort?.key === c.key;
                return (
                  <th key={c.key} className={(c.num ? "num" : "") + " th-sort" + (on ? " th-sort-on" : "")} title={`Sort by ${c.label}`}
                    onClick={() => setSort(on ? { key: c.key, dir: sort!.dir === 1 ? -1 : 1 } : { key: c.key, dir: c.desc ? -1 : 1 })}>
                    {c.label}{on ? (sort!.dir === 1 ? " ▲" : " ▼") : ""}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pad > 0 && <tr className="mkt-pad" aria-hidden style={{ height: pad }} />}
            {shown.slice(from, to).map((r) => <TapeRow key={r.li.bbl} r={r} game={game} go={go} onHover={setHover} lit={hover === r.li.bbl} />)}
            {padEnd > 0 && <tr className="mkt-pad" aria-hidden style={{ height: padEnd }} />}
            {shown.length === 0 && <tr><td colSpan={MARKET_COLS.length} className="dim mkt-none">{waiting ? "…" : "None match"}{filtered ? " · " : ""}{filtered && <button type="button" className="pf-link" onClick={() => { setF0(NO_FILTERS); saveFilters(NO_FILTERS); }}>clear the filters</button>}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}


type TapeRead = ReturnType<typeof readTape>["rows"][number];
/** One line of the tape. Memoised on its read and the month, so a filter that
 *  keeps a row on screen does not draw it again. */
const TapeRow = memo(function TapeRow({ r, game, go, onHover, lit }: { r: TapeRead; game: GameState; go: (bbl: string) => void; onHover: (bbl: string | null) => void; lit: boolean }) {
        useNativeReads();
        const { li, rec, built, ip, noi, goingIn, yours } = r;
        const h = yours ? game.holdings[li.bbl] : null;
        const cold = r.cold;   // the owner who will not sell to you, by name
        const notToYou = !!cold;
        return (
          <tr key={li.bbl} onClick={() => go(li.bbl)} data-bbl={li.bbl}
              onMouseEnter={() => onHover(li.bbl)} onMouseLeave={() => onHover(null)}
              onKeyDown={(e) => { if (e.key === "Enter") go(li.bbl); }}
              tabIndex={0}
              title={notToYou
                ? `${rec.address} · ${cold} will not sell to you`
                : `${rec.address}${li.reason && !FORCED_REASONS.has(li.reason) ? ` · ${reasonText(li.reason)}` : ""} · open the property file`}
              className={(yours ? "row-mine" : notToYou ? "row-cold" : "") + (lit ? " mkt-lit" : "") || undefined}>
              <td>
                {!yours && (() => {
                  const on = !!game.watch?.includes(li.bbl);
                  return (
                    <button type="button" className={"mkt-star" + (on ? " on" : "")} aria-pressed={on}
                      title={on ? "On your shortlist · click to drop" : "Add to your shortlist (watch)"}
                      onClick={(e) => { e.stopPropagation(); useStore.getState().toggleWatch(li.bbl); }}
                      onKeyDown={(e) => e.stopPropagation()}>{on ? "★" : "☆"}</button>
                  );
                })()}
                {"earlyUntilM" in li && li.earlyUntilM !== undefined && game.month < li.earlyUntilM && (
                  <span className="chip chip-distress" style={{ marginRight: 6 }}
                    title={`Off-market from ${li.quietFrom ?? game.brokerRel?.[li.via ?? ""]?.name ?? "a house broker"} · exclusive ${li.earlyUntilM - game.month} more month${li.earlyUntilM - game.month === 1 ? "" : "s"}`}>
                    FIRST LOOK
                  </span>
                )}
                {li.distress && <span className="chip chip-distress" style={{ marginRight: 6 }} title="Motivated seller · ask under appraisal">HOT</span>}
                {/* WHY IT IS FOR SALE — a chip only when the sale is not
                    ordinary (cleanup plan §3: "VOLUNTARY" sat on 50 of 55
                    rows). An ordinary reason rides in the row's tooltip. */}
                {li.reason && FORCED_REASONS.has(li.reason) && (
                  <span className="chip" style={{ marginRight: 6 }}
                    title={li.reason === "merchant" ? "Merchant builder selling on completion"
                      : li.reason === "fund-life" ? "Closed-end fund at end of life · must sell"
                        : li.reason === "estate" ? "Estate sale"
                          : li.reason === "non-core" ? "Large firm selling a non-core asset"
                          : li.reason === "deleverage" ? "Firm over its loan covenant · must sell"
                          : li.reason === "receiver" ? "Lender-owned · receiver sale"
                          : li.reason === "maturity" ? "Loan maturing that the firm cannot refinance or pay · must sell"
                            : "Voluntary sale"}>
                    {li.reason === "merchant" ? "MERCHANT EXIT"
                      : li.reason === "fund-life" ? "FUND CLOCK"
                        : li.reason === "estate" ? "ESTATE"
                          : li.reason === "non-core" ? "NON-CORE"
                          : li.reason === "deleverage" ? "OVER COVENANT"
                          : li.reason === "receiver" ? "BANK-OWNED"
                          : li.reason === "maturity" ? "BALLOON DUE" : "VOLUNTARY"}
                  </span>
                )}
                {yours && <span className="chip" style={{ marginRight: 6 }}>YOURS</span>}
                
                {r.boxed && (
                  <span className="chip chip-pencils" style={{ marginRight: 6 }} title="Matches your buy box">IN YOUR BOX</span>
                )}
                {notToYou && (
                  <span className="chip chip-cold" style={{ marginRight: 6 }} title={cold}>
                    NOT TO YOU
                  </span>
                )}
                {/* DOES THE DIRT PENCIL — the trade's own residual (landRead: what a
                    builder can pay for this lot after cost and margin at today's rents),
                    set against the ask. Most lots have no builder bid at all, and
                    saying so here saves opening forty lots to find the two that work. */}
                {r.land && (() => {
                  const { lr } = r.land;
                  // ...AND SAY SO WHEN THERE IS NONE. On three small lots
                  // in four the ask is the street's comparable-sales floor
                  // or a holder's option, not anything a building can pay
                  // (tools/smalllot.mjs); a row with no chip read as "not
                  // yet looked at" rather than "nothing covers its cost".
                  if (lr.builder <= 0) {
                    return (
                      <span className="chip" style={{ marginRight: 6, opacity: 0.7 }}
                        title={`No feasible scheme at current rents · ask $${(li.ask / Math.max(1, rec.lotArea)).toFixed(0)}/sf set by ${lr.winner === "holder" ? "holder" : "land comps"}`}>
                        NO BUILDER BID
                      </span>
                    );
                  }
                  // The buyer pays the ask plus 2% closing, which lands in
                  // the basis; the same test the buy box applies.
                  const { pencils: works, askPsf } = r.land;
                  return (
                    <span className={"chip" + (works ? " chip-pencils" : "")} style={{ marginRight: 6 }}
                      title={`Residual land value $${lr.builder.toFixed(0)}/sf (${lr.scheme ? `${lr.scheme.floors} fl ${lr.scheme.use}` : "best scheme"}) · ask $${askPsf.toFixed(0)}/sf, $${(askPsf * 1.02).toFixed(0)} with closing`}>
                      {works ? "FEASIBLE" : `BUILDER $${lr.builder.toFixed(0)}/SF`}
                    </span>
                  );
                })()}
                {/* a landmark is flagged on the listing, not first found at the demolish button (owner, 2026-12-12) */}
                {game.landmarks?.[li.bbl] !== undefined && <span className="chip chip-landmark" style={{ marginRight: 6 }} title="Landmarked: it can never be torn down or enlarged">LANDMARK</span>}
                {game.landmarks?.[li.bbl] === undefined && game.landmarkCalendar?.[li.bbl] && <span className="chip chip-landmark" style={{ marginRight: 6 }} title="The landmarks commission votes on it soon; designated, it can never be torn down">UP FOR LANDMARKING</span>}
                {rec.address}
                {"earlyUntilM" in li && li.earlyUntilM !== undefined && game.month < li.earlyUntilM && (
                  <span className="dim">
                    {" "}· {li.quietFrom ?? game.brokerRel?.[li.via ?? ""]?.name ?? "house"} · exclusive {li.earlyUntilM - game.month} more mo
                  </span>
                )}
                <span className="dim row-open"> · Open →</span>
                {yours && h?.sale?.bids && h.sale.bids.length > 0 && (
                  <span className="dim mono"> · {h.sale.bids.length} bid{h.sale.bids.length === 1 ? "" : "s"} · best {usd(h.sale.bids[0].price)}</span>
                )}
                {yours && h?.sale?.offer && !(h.sale.bids && h.sale.bids.length) && (
                  <span className="dim mono"> · {usd(h.sale.offer.price)} offered</span>
                )}
                {yours && h?.sale && !h.sale.offer && !(h.sale.bids && h.sale.bids.length) && (
                  <span className="dim">
                    {h.sale.callM !== undefined ? " · OM out" : " · no offers"}
                  </span>
                )}
              </td>
              <td>{useLabel(rec)}</td>
              {/* Same dash as the city register: a lot with nothing on
                  it has no year, and neither has one that was razed —
                  `built` is read off the resolved record, which carries
                  the delivery year of anything finished since. */}
              <td className="num">{built && rec.yearBuilt ? rec.yearBuilt : "—"}</td>
              <td className="num">{built ? sf(rec.bldgArea) : sf(rec.lotArea) + " lot"}</td>
              <td className="num">{usd(li.ask)}</td>
              <td className="num">{built ? "$" + Math.round(li.ask / Math.max(1, rec.bldgArea)) : "$" + Math.round(li.ask / Math.max(1, rec.lotArea))}</td>
              <td className="num">{r.noRoll ? "…" : built ? usd(noi) : "—"}</td>
              {/* A YIELD NEEDS INCOME. An empty building with a tax bill
                  printed "-14.80%" on the tape, which is not a cap rate
                  anybody quotes: there is nothing to capitalise. */}
              <td className="num" title={built && !r.noRoll && noi <= 0 ? "NOI ≤ 0 · no cap rate" : undefined}>
                {r.noRoll ? "…" : built ? (noi > 0 ? goingIn.toFixed(2) + "%" : "— vacant") : "—"}
              </td>
              {/* THE BUILDING'S OCCUPANCY, AND IT IS A FACT.
                  This column used to be the CITY'S — occupancy(rec, econ),
                  the class model — because "you have not seen inside a
                  building you do not own". That was true of the old
                  engine and it was never true of the business: a building
                  on the market comes with a rent roll, it is the first
                  page of the offering memorandum, and a buyer who is not
                  given one walks. The roll is written the day the
                  building is listed and it is the roll the deed conveys
                  (Listing.roll), so the honest number was sitting on the
                  listing object this cell was ignoring. Measured, the
                  model read 89% where the rolls ran 69%. */}
              <td className={"num" + (ip?.disclosed ? "" : " dim")}
                  title={ip?.disclosed ? "From the disclosed rent roll"
                    : "Class average · no rent roll"}>
                {r.noRoll ? "…" : built ? (ip?.disclosed ? "" : "~") + ((ip?.occ ?? 0) * 100).toFixed(0) + "%" : "—"}
              </td>
              {/* DEMAND, WHERE "vs appraisal" USED TO BE. The appraisal
                  gap was a derived opinion about price sitting on a page
                  whose whole job is prices — and the number a buyer
                  actually cannot get anywhere else on this row is what
                  the neighbourhood is doing. `demandNow` is the engine's
                  own reader, the same one the parcel card and the
                  building database use, so the three cannot drift.
                  The SCORE follows it: the land's demand on its own is
                  worth reading separately (owner, 2026-11-18). */}
              {(() => {
                const rr = r.rr;
                if (r.noRent) return <><td className="num">…</td><td className="num">…</td></>;
                return (<>
                  <td className="num" title={rr ? "Average contract rent of the leases in place (flats at the rent they pay), $/sf a year" : "No leases on the roll"}>{rr ? "$" + rr.rent.toFixed(2) : "—"}</td>
                  <td className="num" title={rr?.walt != null ? "Weighted average lease term remaining, years" : rr ? "Apartment leases run a year at a time" : "No leases on the roll"}>{rr?.walt != null ? rr.walt.toFixed(1) + " y" : "—"}</td>
                </>);
              })()}
              <td className="num" title="Block demand score, 0-100">
                {r.noDmd ? "…" : Math.round(r.dmd)}
              </td>
              {(() => {
                // THE ONE NUMBER (owner, 2026-11-18): what a tenant
                // shops on — the address and the building blended
                // (value.ts overallScore) — with the building's letter
                // beside it and the parts on hover.
                if (!built) return <td className="num dim" title="A lot has no building to score · its location is the Demand column">—</td>;
                const sp = r.sp;
                if (!sp || r.noScore) return <td className="num">…</td>;
                return (
                  <td className="num" title={scoreTitle(sp)}>
                    {sp.score}{sp.building && <span className="dim" style={{ marginLeft: 4 }}>{sp.building.grade}</span>}
                  </td>
                );
              })()}
            </tr>
        );
}, (a, b) => a.r === b.r && a.game === b.game && a.lit === b.lit);

/**
 * WHERE THE TAPE IS (UI_IMPROVEMENTS_PLAN §1c). Every parcel as a faint dot,
 * the listings the filters keep in teal, the row under the cursor in gold.
 * Hover only lights; a click on a dot scrolls the tape to its row (rule 5).
 */
const MAP_W = 220, MAP_H = 124;
function MiniMap({ parcels, shown, hover, onHover, onPick }: {
  parcels: ParcelTable; shown: TapeRead[]; hover: string | null; onHover: (b: string | null) => void; onPick: (b: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  // the town's extent and its faint ground, once per parcel table
  const base = useMemo(() => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const all = Object.values(parcels);
    for (const r of all) { const [x, y] = r.centroid; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const pad = 6, k = Math.min((MAP_W - 2 * pad) / Math.max(1e-9, x1 - x0), (MAP_H - 2 * pad) / Math.max(1e-9, y1 - y0));
    const ox = (MAP_W - k * (x1 - x0)) / 2, oy = (MAP_H - k * (y1 - y0)) / 2;
    // north up: screen y runs the other way to latitude
    const at = (c: [number, number]): [number, number] => [ox + (c[0] - x0) * k, MAP_H - (oy + (c[1] - y0) * k)];
    return { at, pts: all.map((r) => at(r.centroid)) };
  }, [nativeReadsVersion(), parcels]);
  // the colours are read once per theme (getComputedStyle forced a style
  // recalc on every filter click), and the faint ground of every parcel is
  // drawn once per theme into its own canvas and stamped, not redrawn
  const theme = document.documentElement.getAttribute("data-theme") ?? "";
  const ground = useRef<{ key: unknown; theme: string; dpr: number; c: HTMLCanvasElement; ink: { teal: string; gold: string; ring: string } } | null>(null);
  const dots = useMemo(() => shown.map((r) => ({ bbl: r.li.bbl, p: base.at(r.rec.centroid) })), [nativeReadsVersion(), shown, base]);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    let gr = ground.current;
    if (!gr || gr.key !== base || gr.theme !== theme || gr.dpr !== dpr) {
      const css = getComputedStyle(c);
      const bg = document.createElement("canvas");
      bg.width = MAP_W * dpr; bg.height = MAP_H * dpr;
      const b = bg.getContext("2d");
      if (b) {
        b.setTransform(dpr, 0, 0, dpr, 0, 0);
        b.globalAlpha = 0.22; b.fillStyle = css.getPropertyValue("--ink-dim").trim() || "#888";
        for (const [x, y] of base.pts) b.fillRect(x - 0.5, y - 0.5, 1, 1);
      }
      gr = ground.current = {
        key: base, theme, dpr, c: bg,
        ink: { teal: css.getPropertyValue("--teal").trim() || "#2f7a72", gold: css.getPropertyValue("--gold").trim() || "#b8892c", ring: css.getPropertyValue("--surface-1").trim() || "#fff" },
      };
    }
    if (c.width !== MAP_W * dpr) { c.width = MAP_W * dpr; c.height = MAP_H * dpr; }
    const g = c.getContext("2d"); if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(gr.c, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { teal, gold } = gr.ink;
    g.globalAlpha = 0.9; g.fillStyle = teal;
    for (const d of dots) { g.beginPath(); g.arc(d.p[0], d.p[1], 2, 0, Math.PI * 2); g.fill(); }
    const h = hover ? dots.find((d) => d.bbl === hover) : null;
    if (h) {
      g.globalAlpha = 1; g.fillStyle = gold; g.strokeStyle = gr.ink.ring; g.lineWidth = 2;
      g.beginPath(); g.arc(h.p[0], h.p[1], 5, 0, Math.PI * 2); g.fill(); g.stroke();
    }
  }, [base, dots, hover, theme]);
  const near = (e: React.MouseEvent) => {
    const b = (e.target as HTMLElement).getBoundingClientRect();
    const x = e.clientX - b.left, y = e.clientY - b.top;
    let best: string | null = null, bd = 64;
    for (const d of dots) { const q = (d.p[0] - x) ** 2 + (d.p[1] - y) ** 2; if (q < bd) { bd = q; best = d.bbl; } }
    return best;
  };
  return (
    <canvas ref={ref} className="mkt-map" style={{ width: MAP_W, height: MAP_H }} role="img"
      aria-label={`Map of the ${shown.length} listings shown`}
      title="Where they are · click a dot to find its row"
      onMouseMove={(e) => onHover(near(e))} onMouseLeave={() => onHover(null)}
      onClick={(e) => { const b = near(e); if (b) onPick(b); }} />
  );
}

/**
 * SIDE BY SIDE (§1c). Two or three starred buildings in columns, the better
 * figure in each row marked. Every number is the memo's own (readMemo) or the
 * lenders' (cashToClose), the same ones the buy file shows.
 */
function Compare({ game, parcels, rows, go, close }: { game: GameState; parcels: ParcelTable; rows: TapeRead[]; go: (b: string) => void; close: () => void }) {
  useNativeReads();
  const cols = useMemo(() => rows.map((r) => {
    const m = readMemo(game, parcels, r.rec, r.li.bbl);
    const c = cashToClose(game, parcels, r.li.bbl, r.li.ask);
    return { r, m, c };
  }), [nativeReadsVersion(), rows, game, parcels]);
  type Line = { k: string; v: (x: typeof cols[number]) => number | null; f: (n: number) => string; best: 1 | -1 | 0; title?: string };
  const lines: Line[] = [
    { k: "Ask", v: (x) => x.r.li.ask, f: usd, best: -1 },
    { k: "Cap at ask", v: (x) => (x.r.built && x.r.li.ask > 0 ? x.m.noi / x.r.li.ask : null), f: (n) => `${(n * 100).toFixed(2)}%`, best: 1, title: "In-place NOI over the ask" },
    { k: "NOI / yr", v: (x) => (x.r.built ? x.m.noi : null), f: usd, best: 1 },
    { k: "Occupancy", v: (x) => (x.r.built ? x.m.occ : null), f: (n) => `${Math.round(n * 100)}%`, best: 1 },
    { k: "WALT", v: (x) => x.m.waltYrs, f: (n) => `${n.toFixed(1)} y`, best: 1, title: "Weighted average lease term left" },
    { k: "Rent vs market", v: (x) => (x.m.inPlaceRent !== null && x.m.marketOnLet ? x.m.inPlaceRent / x.m.marketOnLet - 1 : null), f: (n) => `${n >= 0 ? "+" : "−"}${Math.abs(Math.round(n * 100))}%`, best: 0, title: "In-place rent against the market on the same feet: below market is room to grow, above is rent at risk" },
    { k: "Cash to close", v: (x) => x.c.usual ?? x.c.loan ?? x.c.cash, f: usd, best: -1, title: "The equity with the cheapest loan, the one the buy file's close opens on; all cash when no lender quotes" },
    { k: "Location", v: (x) => (x.r.sp ? x.r.sp.score : null), f: (n) => `${Math.round(n)}`, best: 1, title: "The location score on the tape" },
  ];
  return (
    <section className="mkt-cmp" aria-label="Compare the shortlist">
      <div className="mkt-cmp-grid" style={{ gridTemplateColumns: `140px repeat(${cols.length}, minmax(0, 1fr))` }}>
        <div className="mkt-cmp-corner"><button type="button" className="pf-link" onClick={close}>Close</button></div>
        {cols.map((x) => (
          <div key={x.r.li.bbl} className="mkt-cmp-h">
            <b title={x.r.rec.address}>{x.r.rec.address}</b>
            <span className="dim">{useLabel(x.r.rec)} · {x.r.hood}</span>
          </div>
        ))}
        {lines.map((l) => {
          const vals = cols.map(l.v);
          const ok = vals.filter((v): v is number => v !== null);
          // the better figure is marked only where the buildings differ
          const b0 = l.best && ok.length > 1 ? (l.best > 0 ? Math.max(...ok) : Math.min(...ok)) : null;
          const best = b0 !== null && ok.some((v) => l.f(v) !== l.f(b0)) && ok.filter((v) => l.f(v) === l.f(b0)).length === 1 ? b0 : null;
          return [
            <div key={l.k} className="mkt-cmp-k" title={l.title}>{l.k}</div>,
            ...vals.map((v, i) => (
              <div key={l.k + i} className={"mkt-cmp-v mono" + (best !== null && v === best ? " best" : "")}>{v === null ? "—" : l.f(v)}</div>
            )),
          ];
        })}
        <div />
        {cols.map((x) => (
          <div key={"go" + x.r.li.bbl} className="mkt-cmp-go"><button type="button" className="btn btn-sm" onClick={() => go(x.r.li.bbl)}>Make an offer →</button></div>
        ))}
      </div>
    </section>
  );
}
