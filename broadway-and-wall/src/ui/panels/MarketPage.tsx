import { marketAppraisal } from "@/iface/gen/value";
import { demandNow } from "@/iface/gen/demand";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { GameState, Holding } from "@/shared/engineTypes";
import { walt } from "@/iface/gen/leasing";
import { CLASS_LABEL, type ParcelRecord, type ParcelTable } from "@/data/types";
import { coldOwner, derive, ownerName } from "@/ui/derive";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { marketRentPsfYr, resolveRec, landPsfNow, inPlace, landRead, scoreParts, flatsRollPsf, useRentableSf, marketValueBridge } from "@/iface/gen/value";
import type { ScoreParts, ValueBridge } from "@/shared/types/engine/value";
import { buyBoxSet, inBuyBox, landPencils } from "@/iface/gen/buybox";
import type { BuyBox } from "@/shared/types/engine/buybox";
import { spendable } from "@/iface/gen/credit";
import { streetBookStats } from "@/iface/gen/portfoliosale";
import { LineChart } from "@/ui/Chart";
import { marketAppetite, gradeOf } from "@/iface/gen/rivals";
import { houseBrokerName, brokerScore } from "@/iface/gen/broker";
import { EARLY_FEES, EARLY_WINDOW_M } from "@/shared/broker";
import { usd, sf, pct } from "@/ui/format";
import { appraisedAt, BrokerCalls, BrokerSwitch, liveBrokerCalls } from "@/ui/panels/broker";
import { bankSale, useLabel, purseText, Row } from "@/ui/panels/shared";
import { cashToClose } from "@/ui/afford";
import { lateTitle, useReadInTurns } from "@/ui/readInTurns";
import { readMemo } from "@/ui/panels/PropertyOverview";
import { buyQuote } from "@/iface/gen/actions";
import { SiteFinder } from "@/ui/panels/SiteFinder";
import "@/ui/cleanup-market.css";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion, withReadStatus } from "@/iface/runtime";

/** The type a row prints, and the one its filter counts. Only a building of several uses needs the engine to name it;
 *  until it answers, the use it is filed under stands in. */
function typeName(rec: ParcelRecord): string {
  if (!rec.mix) return CLASS_LABEL[rec.class];
  const { value, placeholder } = withReadStatus(() => useLabel(rec));
  return placeholder ? CLASS_LABEL[rec.class] : value;
}
/** The types a building can print, in the order the filters show them. */
const TYPES: string[] = [CLASS_LABEL.office, CLASS_LABEL.retail, CLASS_LABEL.multifamily, CLASS_LABEL.industrial, "Mixed-Use"];

type DbBase = { bbl: string; addr: string; cls: string; sf: number; fl: number; yr: number };
type DbFull = { dmd: number; occ: number; known: boolean; rent: number; rentKnown: boolean; noi: number; val: number; psf: number };
type DbRow = DbBase & DbFull & { owner: string };
/** The columns that ask the engine about the building; sorting on one of them asks for every row. */
const DB_COSTLY = new Set(["dmd", "occ", "rent", "noi", "val", "psf"]);

/** Every standing building's cheap columns, once per game state. */
function dbBase(game: GameState, parcels: ParcelTable): DbBase[] {
  return derive(game, "buildings.base", () => {
    const out: DbBase[] = [];
    for (const bbl in parcels) {
      const rec = resolveRec(parcels, game, bbl);
      if (!rec || rec.class === "land" || !rec.bldgArea) continue;
      out.push({
        bbl, addr: rec.address, cls: typeName(rec), sf: rec.bldgArea, fl: rec.floors,
        yr: rec.yearBuilt,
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
  // the value the building's own page shows
  const val = h ? marketAppraisal(game, rec, bbl, cond, parcels) : appraisedAt(game, parcels, bbl);
  // NOI from the actual roll wherever there is one — yours, or the one the
  // seller has disclosed on a building that is for sale. For the rest of
  // the town's stock, which nobody has shown you and you cannot buy, it is
  // the market model net of the tax a buyer would carry at this value; at
  // the ask where there is one, as For sale and its own page work it out.
  const asks = derive(game, "buildings.asks", () => new Map(game.listings.map((l) => [l.bbl, l.ask] as const)));
  const ip = inPlace(rec, game, bbl, asks.get(bbl) ?? game.approaches[bbl]?.ask ?? val);
  // The rent the tenants pay, read as For sale reads it, wherever the leases
  // are known; the market's estimate for the rest of town.
  const roll = rollRead(ip, game.month, rec, game.econ);
  f = {
    // For sale's own read: the record's score alone is several points off it
    dmd: Math.round(demandNow(game, rec)),
    occ: ip.occ, known: ip.disclosed, rent: roll?.rent ?? marketRentPsfYr(rec, game.econ, cond), rentKnown: !!roll,
    noi: ip.noi, val, psf: val / Math.max(1, rec.bldgArea),
  };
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
  const clear = () => { setCls("all"); setQ(""); setPg(0); };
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
        onClick={() => { if (sortK === k) setDir((d) => (d === 1 ? -1 : 1)); else { setSortK(k); setDir(num ? -1 : 1); } setPg(0); }}>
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
        {(at * PER + 1).toLocaleString()} to {Math.min(shown.length, (at + 1) * PER).toLocaleString()} of {shown.length.toLocaleString()}
      </span>
      <button className="btn" disabled={at >= pages - 1} onClick={() => setPg(at + 1)}>Next →</button>
    </div>
  );
  const byType: Record<string, number> = {};
  for (const r of rows) byType[r.cls] = (byType[r.cls] ?? 0) + 1;
  return (
    <div>
      <div className="btn-row" style={{ marginBottom: 6, alignItems: "center" }}>
        {["all", ...TYPES.filter((c) => byType[c] || cls === c)].map((c) => (
          <button key={c} className={"btn" + (cls === c ? " btn-on" : "")} onClick={() => { setCls(c); setPg(0); }}>
            {c === "all" ? `All · ${rows.length}` : `${c} · ${byType[c] ?? 0}`}
          </button>
        ))}
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setPg(0); }}
          placeholder="Address or owner"
          style={{ flex: 1, minWidth: 120, background: "transparent", border: "1px solid rgba(120,100,70,0.35)",
                   borderRadius: 4, padding: "4px 8px", font: "inherit", color: "inherit" }}
        />
        {q.trim() !== "" && <span className="mkt-fcount"><b className="mono">{shown.length}</b> match</span>}
      </div>
      <table className="tbl mkt-all">
        <thead>
          <tr>
            <H k="addr" label="Address" />
            <H k="cls" label="Type" />
            <H k="sf" label="Size sf" num title="Floor area of the building, square feet" />
            <H k="fl" label="Floors" num />
            <H k="yr" label="Built" num />
            <H k="occ" label="Occupancy" num title="Share of the space that is rented. ~ marks an estimate, where nobody has shown you the leases." />
            <H k="rent" label="Rent $/sf" num title="Rent the tenants pay, $ per square foot a year. ~ marks a market estimate." />
            <H k="noi" label="NOI / yr" num title={`${TIP.noi}. ~ marks an estimate, where nobody has shown you the leases.`} />
            <H k="dmd" label="Demand" num title={TIP.dmd} />
            <H k="val" label="Value" num title="Appraised value" />
            <H k="psf" label="$/sf" num title="Appraised value per square foot" />
            <H k="owner" label="Owner" />
          </tr>
        </thead>
        <tbody>
          {shown.slice(at * PER, (at + 1) * PER).map((b): DbRow => ({ ...b, ...dbFull(game, parcels, b.bbl), owner: dbOwner(game, parcels, b.bbl) })).map((r) => (
            <tr key={r.bbl} onClick={() => open(r.bbl)} onKeyDown={(e) => { if (e.key === "Enter") open(r.bbl); }}
              tabIndex={0} title={`Open building: ${r.addr}`} style={{ cursor: "pointer" }}>
              <td>{r.addr}</td>
              <td className="dim">{r.cls}</td>
              <td className="num">{Math.round(r.sf).toLocaleString()}</td>
              <td className="num">{r.fl}</td>
              <td className="num">{r.yr || "—"}</td>
              {/* A tilde and a dimmed cell where the number is the class
                  model's read rather than a roll somebody showed you. The two
                  used to look identical in this column, which is how an
                  estimate gets mistaken for a measurement. */}
              <td className={"num" + (r.known ? "" : " dim")}
                  title={r.known ? "From its leases" : "Estimate: typical for this type of building"}>
                {r.known ? "" : "~"}{(r.occ * 100).toFixed(0)}%
              </td>
              <td className={"num" + (r.rentKnown ? "" : " dim")} title={r.rentKnown ? "From its leases" : "Market estimate"}>
                {r.rentKnown ? "" : "~"}${r.rent.toFixed(2)}
              </td>
              <td className={"num" + (r.noi < 0 ? " neg" : r.known ? "" : " dim")} title={r.known ? "From its leases" : "Estimate: typical for this type of building"}>
                {r.known ? "" : "~"}{usd(r.noi)}
              </td>
              <td className="num">{r.dmd}</td>
              <td className="num">{usd(r.val)}</td>
              <td className="num">${r.psf.toFixed(0)}</td>
              <td className={r.owner === "You" ? undefined : "dim"}>{r.owner}</td>
            </tr>
          ))}
          {shown.length === 0 && (
            <tr><td colSpan={12} className="dim mkt-none">None match. <button type="button" className="pf-link" onClick={clear}>Clear the search</button></td></tr>
          )}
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
        title="Show on map"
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
const TIP = {
  noi: "Net operating income: rent collected less running costs and property tax, a year, before any loan payment",
  dmd: "How much tenants want this area, 0 to 100",
};
export const MARKET_COLS: { key: string; label: string; tip: string; num?: boolean; desc?: boolean }[] = [
  { key: "addr", label: "Property", tip: "The address, then anything unusual about the sale" },
  { key: "cls", label: "Type", tip: "What the building is used for" },
  // Vintage is half of what a class label means — a 1912 loft and a 1994 box
  // are not the same building at the same $/sf. Sortable because age is a
  // filter a buyer actually runs; dirt sorts to the bottom with no year.
  { key: "yr", label: "Built", tip: "The year it was built", num: true, desc: true },
  { key: "area", label: "Size", tip: "Floor area of the building, or the size of the lot for vacant land", num: true, desc: true },
  { key: "ask", label: "Ask", tip: "The price the seller wants", num: true, desc: true },
  { key: "psf", label: "$/sf", tip: "Ask per square foot of building, or of lot for vacant land", num: true },
  { key: "noi", label: "NOI / yr", tip: TIP.noi, num: true, desc: true },
  // the in-place NOI over the ASK, not over any offer (playtest 2026-12-07)
  { key: "cap", label: "Cap at ask", tip: "Cap rate: this year's income (NOI) divided by the ask, before repairs. A * marks one that repairs or ending leases will bring down: point at it for the reason", num: true, desc: true },
  { key: "occ", label: "Occupancy", tip: "Share of the space that is rented today", num: true, desc: true },
  // What the tenants in place pay, and how long their leases have to run:
  // the two lines of a rent roll a buyer reads first (owner, 2026-11-13).
  { key: "rent", label: "Rent $/sf", tip: "Average rent the tenants pay, $ per square foot a year", num: true, desc: true },
  { key: "walt", label: "Lease years", tip: "Years left on the leases, on average (WALT). Short means rents can change soon", num: true, desc: true },
  { key: "dmd", label: "Demand", tip: TIP.dmd, num: true, desc: true },
  { key: "score", label: "Score", tip: "Area and building together, 0 to 100. The letter is the building's class, A the best", num: true, desc: true },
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
  return `Score ${sp.score}/100: how a tenant ranks it\n`
    + `Location ${sp.location}/100 (${Math.round(sp.locWeight * 100)}% of the score)\n`
    + `Building ${b.score}/100, Class ${b.grade} (${Math.round((1 - sp.locWeight) * 100)}%):\n`
    + `  build quality ${b.structure}/40 · condition ${b.condition}/35 · newness ${b.competitiveness}/25`;
}

/** Lease years as a row prints them: "0.0" read as no leases at all. */
const leaseYears = (y: number) => (y < 0.05 ? "under 0.1" : y.toFixed(1));

/** Why today's cap rate will not last: the repairs the building needs, and the income above market that ends with its
 *  leases, when together they pass a fifth of the ask. The amounts are the steps of the appraisal its own page shows. */
function capNote(br: ValueBridge | null, ask: number): string | undefined {
  if (!br) return undefined;
  const cost = (k: string) => Math.max(0, -(br.steps.find((s) => s.key === k)?.v ?? 0));
  const repairs = cost("catchUp"), leases = br.info.leases > 0 ? cost("leaseRoll") : 0;
  if (repairs + leases <= 0.2 * ask) return undefined;
  return [repairs > 0.02 * ask && `Before ${usd(repairs)} of repairs.`, leases > 0.02 * ask && "Income falls when leases end."].filter(Boolean).join(" ");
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

/** One of the trouble-loan lists: five rows, the rest behind a button. */
function TroubleList<T>({ title, tip, items, row }: { title: string; tip?: string; items: T[]; row: (x: T) => { key: string; bbl: string; meta: string; until?: number } }) {
  const parcels = useStore((s) => s.parcels)!;
  const game = useStore((s) => s.game)!;
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  return (
    <div>
      <div className="page-section" style={{ marginTop: 4 }} title={tip}>{title} · {items.length}</div>
      <div className="mini-list">
        {(all ? items : items.slice(0, 5)).map((x) => {
          const r = row(x);
          return (
            <button key={r.key} className="neighbor" title={r.until ? `Open building. For sale until ${monthLabel(r.until)}` : "Open building"} onClick={() => { useStore.getState().focus(r.bbl); useStore.getState().setPage("property"); }}>
              <span className="neighbor-addr">{resolveRec(parcels, game, r.bbl)?.address ?? r.bbl}</span>
              <span className="neighbor-meta mono">{r.meta}</span>
            </button>
          );
        })}
      </div>
      {items.length > 5 && (
        <button type="button" className="btn btn-sm" style={{ marginTop: 4 }} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </div>
  );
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
  const pressed = game.listings.filter(underPressure).length;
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
    // (against today's appraisal, the one its own page shows: `mark` is the day it was listed, often years ago)
    .map((l) => { const v = distressOpen === false ? 0 : appraisedAt(game, parcels, l.bbl); return { l, off: v > 0 ? 1 - l.ask / v : 0 }; })
    .sort((a, b) => b.off - a.off);
  const banked = reo.filter((x) => bankSale(x.l) === "taken"), unpaid = reo.filter((x) => bankSale(x.l) !== "taken");
  const saleRow = ({ l, off }: (typeof reo)[number]) => ({
    key: `${l.bbl}:${l.listedM}`, bbl: l.bbl, until: l.expiresM,
    meta: `${l.receiverFor ?? "a bank"}${bankSale(l) === "failed" ? ", failed" : ""} · ask ${usd(l.ask)}${off >= 0.03 ? ` · ${Math.round(off * 100)}% below appraisal` : ""}`,
  });
  const { buyStreetBook, offerStreetBook, acceptStreetBook } = useStore.getState();
  // THE DISTRESS PIPELINE, counted once for the line and the panel under it.
  const cityLoans = Object.values(game.cityLoans ?? {});
  const inWorkout = cityLoans.filter((l) => l.status === "workout");
  const onWatch = cityLoans.filter((l) => l.status === "watch");
  const loanRow = (l: (typeof cityLoans)[number]) => ({ key: l.bbl, bbl: l.bbl, meta: `owes ${l.lender} ${usd(l.balance)} · worth ${usd(l.origValue)} when lent` });
  // COLLAPSIBLE, AND OPEN WHEN IT MATTERS. Opens when banks have noticed
  // sales, or when a receiver book is upstairs —
  // otherwise eleven months of watchlist stays tucked away.
  const distressShown = distressOpen ?? !!(bankFcls.length || streetBooks.length || reo.length);
  const distressLabel = ["Trouble loans", banked.length ? `${banked.length} bank-owned` : "", unpaid.length ? `${unpaid.length} lender sale${unpaid.length === 1 ? "" : "s"}` : "", bankFcls.length ? `${bankFcls.length} foreclosure sale${bankFcls.length === 1 ? "" : "s"}` : "",
    inWorkout.length ? `${inWorkout.length} in default` : "", onWatch.length ? `${onWatch.length} at risk` : "",
    reo.length + bankFcls.length + inWorkout.length + onWatch.length ? "" : "none"].filter(Boolean).join(" · ");
  return (
    <div>
      {/* ONE LINE, NOT A STRIP OF TILES (cleanup plan §3). Five tiles, a
          "Books for sale · 0" line and a collapsed Distress card took ~200px
          to say mostly that nothing was there. Zero counts drop out; the
          distress pipeline is the toggle at the end of the line. */}
      <div className="mkt-line">
        <span className="mkt-fig"><b className="mono">{live}</b> on the market</span>
        {pressed > 0 && <span className="mkt-fig" title="These owners are under pressure to sell. Some still ask more than the appraisal."><b className="mono">{pressed}</b> motivated or forced</span>}
        {streetBooks.length > 0 && <span className="mkt-fig" title="Buildings sold together at one price"><b className="mono">{streetBooks.length}</b> package{streetBooks.length === 1 ? "" : "s"} for sale</span>}
        {frames > 0 && <span className="mkt-fig" title="Buildings whose builder failed before finishing"><b className="mono">{frames}</b> half-built</span>}
        <span className="mkt-fig" title="How much cash competitors have to buy with this month, against their usual. Fewer buyers means less competition for you, and lower prices when you sell">buyers: <b>{
          marketAppetite(game) < 0.6 ? "almost none" : marketAppetite(game) < 0.9 ? "few"
            : marketAppetite(game) > 1.15 ? "many" : "normal"}</b></span>
        <button type="button" className={"mkt-toggle" + (distressShown ? " mkt-toggle-on" : "")}
          aria-expanded={distressShown}
          title={distressShown ? "Hide the lists" : "Show buildings that banks took back, and loans that may end the same way"}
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
          <BrokerSwitch />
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
            title="Buildings sold together at one price, by a bank or a closing fund. Cash only, no loan. The price is cut each quarter until someone buys, and competitors can buy too.">
            Packages for sale · {streetBooks.length}
          </div>
        <div style={{ marginBottom: 12 }}>
          {streetBooks.map((p) => {
            const disc = p.gross > 0 ? (1 - p.ask / p.gross) * 100 : 0;
            const withClosing = (px: number) => px + Math.round(px * 0.02);
            const need = withClosing(p.ask);
            // cash and the undrawn line — the engine's own purse (buyPortfolio)
            const purse = spendable(game, parcels).total;
            const offer = bookOffers[p.id] ?? Math.round(p.ask);
            const open = expandedBook === p.id;
            const seller = p.sellerLender
              ?? (p.sellerId ? (game.rivals?.find((r) => r.id === p.sellerId)?.name ?? "a fund") : "one seller");
            // Income, occupancy, yield — the numbers a buyer underwrites before
            // the discount means anything. See streetBookStats.
            const st = streetBookStats(game, parcels, p);
            const mix = st.byClass
              .filter((c) => c.cls !== "land")
              .slice(0, 4)
              .map((c) => `${c.n} ${CLASS_LABEL[c.cls as keyof typeof CLASS_LABEL].toLowerCase()}`)
              .join(", ");
            const basisHint = "Income and occupancy: " + (st.basis === "receiver"
              ? "estimated from how full the last owner kept these buildings"
              : st.basis === "disclosed"
                ? "from the leases in place"
                : st.basis === "mixed"
                  ? "from the leases where they are shown, estimated for the rest"
                  : "a market estimate, no leases shown");
            const monthsOut = Math.max(0, game.month - p.listedM);
            return (
              <div key={p.id} className="deal" style={{ marginBottom: 8 }}>
                <div className="deal-head" style={{ cursor: "pointer" }} title={p.reason}
                  onClick={() => setExpandedBook(open ? null : p.id)}>
                  <span className="dim" style={{ marginRight: 6 }}>{open ? "▾" : "▸"}</span>
                  {p.bbls.length} buildings from {seller}{p.reoBorrower ? `, taken back from ${p.reoBorrower}` : p.reo ? ", bank-owned" : ""}
                </div>
                <div className="grid">
                  <Row k="Ask" v={usd(p.ask)} strong />
                  <Row k="Appraised value" v={usd(p.gross)} title="Each building's appraisal, added up" />
                  <div className="k">{disc >= 0 ? "Below appraisal" : "Above appraisal"}</div>
                  <div className="v mono" style={{ color: disc >= 1 ? "var(--pos)" : disc <= -1 ? "var(--neg)" : undefined }}>{Math.abs(disc).toFixed(0)}%</div>
                  <Row
                    k="Occupancy"
                    v={st.occ !== null ? `${(st.occ * 100).toFixed(0)}% · ${sf(st.leasedSf)} of ${sf(st.totSf)}` : "—"}
                    title={basisHint}
                    warn={st.occ !== null && st.occ < 0.7}
                  />
                  <Row
                    k="NOI / yr"
                    v={usd(st.noi)}
                    bad={st.noi <= 0}
                    title={basisHint}
                  />
                  <Row
                    k="Cap at ask"
                    v={st.yieldOnAsk !== null ? pct(st.yieldOnAsk * 100) : "—"}
                    strong={st.yieldOnAsk !== null && st.yieldOnAsk > 0.08}
                    title="Cap rate: this year's income (NOI) divided by the ask"
                  />
                  <Row
                    k="Cap at appraisal"
                    v={st.yieldOnGross !== null ? pct(st.yieldOnGross * 100) : "—"}
                    title="Cap rate: this year's income (NOI) divided by the appraised value"
                  />
                  <Row k="Building area" v={st.totSf ? sf(st.totSf) : "vacant land only"} />
                  {st.askPsf !== null && <Row k="Ask per sf" v={`$${st.askPsf.toFixed(0)}`} />}
                  {mix && <Row k="Types" v={mix} />}
                  <Row
                    k="On the market"
                    v={monthsOut === 0 ? monthLabel(p.listedM) : `${monthsOut} month${monthsOut === 1 ? "" : "s"}, since ${monthLabel(p.listedM)}`}
                  />
                  {p.cuts > 0 && <Row k="Price cuts" v={`${p.cuts}, one each quarter`} />}
                </div>
                {open && (
                  <table className="tbl" style={{ marginTop: 8 }}>
                    <thead>
                      <tr>
                        <th>Property</th>
                        <th>Type</th>
                        <th className="num">Size</th>
                        <th className="num">Occupancy</th>
                        <th className="num" title={TIP.noi}>NOI / yr</th>
                        <th className="num">Appraised value</th>
                        <th className="num" title="Its part of the package price, split by appraised value">Part of ask</th>
                        <th className="num" title="Its income divided by its part of the ask">Cap at ask</th>
                      </tr>
                    </thead>
                    <tbody>
                      {st.assets.map((a) => {
                        const shareCap = a.askShare > 0 && !a.land ? (a.noi / a.askShare) * 100 : null;
                        return (
                          <tr key={a.bbl} style={{ cursor: "pointer" }} onClick={() => go(a.bbl)}>
                            <td>{a.address}</td>
                            <td className="dim">{a.land ? CLASS_LABEL.land : CLASS_LABEL[a.cls as keyof typeof CLASS_LABEL] ?? a.cls}{a.floors ? `, ${a.floors} floor${a.floors === 1 ? "" : "s"}` : ""}</td>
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
                    The seller wants {usd(p.talks.theirPrice)}{p.talks.final ? ". That is their last price." : "."}
                  </div>
                )}
                <div className="btn-row" style={{ marginTop: 8, flexWrap: "wrap", gap: 8 }}>
                  <label className="dim" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    Offer
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      value={offer}
                      onChange={(e) => setBookOffers((m) => ({ ...m, [p.id]: Number(e.target.value) }))}
                      style={{ width: 140 }}
                    />
                  </label>
                  <button
                    className="btn"
                    disabled={!(offer > 0) || purse < withClosing(offer)}
                    onClick={() => offerStreetBook(p.id, offer)}
                  >
                    Offer {usd(offer)} · {usd(withClosing(offer))} with closing costs
                  </button>
                  {p.talks && (
                    <button
                      className="btn btn-buy"
                      disabled={purse < withClosing(p.talks.theirPrice)}
                      onClick={() => acceptStreetBook(p.id)}
                    >
                      Accept {usd(p.talks.theirPrice)} · {usd(withClosing(p.talks.theirPrice))} with closing costs
                    </button>
                  )}
                  <button className="btn btn-buy" disabled={purse < need} onClick={() => buyStreetBook(p.id)}>
                    Pay ask · {usd(need)} with closing costs
                  </button>
                  <button className="btn" onClick={() => setExpandedBook(open ? null : p.id)}>
                    {open ? "Hide buildings" : "Show buildings"}
                  </button>
                </div>
                <div className="hint" style={{ marginTop: 6 }}>
                  Cash only. If the seller takes your offer you pay at once and own all {p.bbls.length} buildings. {purseText(game.cash, purse).replace(/^y/, "Y")}{purse < need ? `, ${usd(need - purse + Math.max(0, -game.cash))} short of the ask with closing costs.` : "."}
                </div>
              </div>
            );
          })}
        </div>
        </>
      )}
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
      {distressShown && (
        <div className="deal mkt-trouble" style={{ marginBottom: 10 }}>
          <TroubleList title="Bank-owned (REO)" tip="A bank took these back when a loan was not paid, and is selling them" items={banked} row={saleRow} />
          <TroubleList title="Lender sales" tip="The owner fell behind on its loan or failed, and the building is being sold to pay the lender" items={unpaid} row={saleRow} />
          <TroubleList title="Foreclosure sales" items={bankFcls} row={(f) => ({
            key: `${f.bbl}:${f.noticedM}`, bbl: f.bbl, meta: `owes ${f.lender} ${usd(f.debt)} · sale ${monthLabel(f.saleM)}`,
          })} />
          <TroubleList title="Loans in default" items={inWorkout} row={loanRow} />
          <TroubleList title="Loans at risk" items={onWatch} row={loanRow} />
          {bankFcls.length > 0 && (
            <div className="hint mkt-wide">Foreclosure sales are announced in July and close in August. If nobody outbids the bank, it takes the building and lists it here.</div>
          )}
          {bankFcls.length === 0 && inWorkout.length === 0 && onWatch.length === 0 && (
            <div className="hint dim mkt-wide">No {reo.length ? "other " : ""}loans in trouble.</div>
          )}
        </div>
      )}
      {/* THE PHONE, ABOVE THE TAPE. An off-market file is the one thing on this
          page that nobody else can bid on and the one thing that disappears on
          a schedule; the listings will still be there next month.
          AND THE TAPE ABOVE AN EMPTY PHONE. With no call live, this put a
          section reading "Brokers on the phone · 0", the buy-box form and the
          site list between the player and the listings they came for — the
          tape started a screen and a half down. */}
      {/* THE PHONE IS ITS OWN TAB NOW (Brokers); a live call still says so here, since it lapses */}
      {phoneLive && <button type="button" className="mkt-callout" onClick={() => useStore.getState().setPage("brokers")}>
        {liveBrokerCalls(game).length === 1 ? "A broker is offering you a building" : `Brokers are offering you ${liveBrokerCalls(game).length} buildings`} not listed here. Open Brokers →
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
        return (
          <div className="deal" style={{ marginTop: 14 }}>
            <div className="deal-head">Your standing with brokers</div>
            <div className="hint" style={{ marginTop: 0 }}>
              Each deal you close through a broker adds one, and each early listing you pass up takes one away. At {EARLY_FEES}, it shows you about half its listings {EARLY_WINDOW_M} months
              before anyone else. A long time without a deal halves the count.
            </div>
            <div className="grid" style={{ gridTemplateColumns: "max-content 1fr" }}>
              {shops.map((sh) => {
                const deals = sh.rel?.fees ?? 0, ignored = sh.rel?.ignores ?? 0;
                // one deal ends the fade, so the count still to go is on the full score
                const more = Math.max(1, EARLY_FEES - (deals - ignored));
                return (
                  <Row
                    key={sh.id}
                    k={sh.name}
                    v={[`${deals} deal${deals === 1 ? "" : "s"}, ${ignored} early listing${ignored === 1 ? "" : "s"} passed up`,
                      sh.score >= EARLY_FEES ? "shows you listings early" : `${more} more deal${more === 1 ? "" : "s"} to see listings early`,
                      ...(sh.faded ? ["halved, no recent deals"] : [])].join(" · ")}
                    strong={sh.score >= EARLY_FEES}
                  />
                );
              })}
            </div>
          </div>
        );
      }

/**
 * LAND (owner, Nov 2026: land "its own tab"). The site finder — vacant lots on
 * the tape and the off-market dirt that pencils — over the land index.
 */
export function LandPage() {
  // the lots with nothing worth building are on For sale: open it on vacant land
  const allLots = () => { saveFilters({ ...NO_FILTERS, only: CLASS_LABEL.land }); useStore.getState().setPage("market"); };
  return <div><SiteFinder allLots={allLots} /><div style={{ marginTop: 14 }}><LandValueChart /></div></div>;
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
interface LandPrices { quarter: number; middle: number; dearest: number; best: number | null; outskirts: number | null }
/** Today's land price per foot across the city, and at the best ground in it: the spread between them is what "location"
 *  is worth in dollars. */
function* readLandPrices(game: GameState, parcels: ParcelTable): Generator<void, LandPrices> {
  const psf: { psf: number; d: number }[] = [];
  for (const b of Object.keys(parcels)) {
    yield;
    const rec = resolveRec(parcels, game, b);
    if (rec && rec.lotArea > 0) psf.push({ psf: landPsfNow(rec, game.econ), d: rec.demandScore });
  }
  psf.sort((a, b) => a.psf - b.psf);
  const q = (f: number) => psf.length ? psf[Math.min(psf.length - 1, Math.floor(psf.length * f))].psf : 0;
  const mean = (of: typeof psf) => of.length ? of.reduce((a, x) => a + x.psf, 0) / of.length : null;
  return { quarter: q(0.25), middle: q(0.5), dearest: q(0.9), best: mean(psf.filter((x) => x.d >= 80)), outskirts: mean(psf.filter((x) => x.d <= 25)) };
}
export function LandValueChart() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const h = game.econ.history ?? [];
  const e = game.econ;

  const land = useReadInTurns("landPrices", game, () => readLandPrices(game, parcels), [game, parcels]);
  const perSf = (v: number) => `${v < 1 ? "under $1" : `$${v.toFixed(0)}`} per sf of lot`;
  const late = lateTitle(land, "land prices");
  const psfRow = (k: string, v: (l: LandPrices) => string, more?: { strong?: boolean; title?: string }) =>
    <Row k={k} v={land.got ? v(land.got) : "…"} {...more} late={land.late} title={late ?? more?.title} />;

  // both charts of land (here and City, Land) start at 100 on the first month
  const from = h[0]?.landIdx || e.landIdx || 1;

  // A horizon longer than the history has no figure (playtest M11): it printed +0.0%.
  const yrs = (n: number): number | null => h.length > n ? h[h.length - 1].landIdx / h[h.length - 1 - n].landIdx - 1 : null;
  const yrsRow = (k: string, n: number) => { const v = yrs(n); return <Row k={k} v={v === null ? "—" : `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}%`} bad={v !== null && v < 0} />; };

  return (
    <>
      <div className="page-section">Land prices</div>
      {/* NOMINAL AND REAL, ON THE SAME AXES, because the gap between them IS
          the question a land owner is actually asking. A nominal index that
          triples over fifty years of inflation has not made anybody richer,
          and land is the one asset here bought to be held for decades — the
          holding period over which the price level stops being a detail and
          becomes most of the answer. `cpi` has always been on the history
          record; nothing needed to be measured to draw this, it just was not
          being drawn. */}
      {h.length < 4 && <div className="hint">The chart starts after 4 months.</div>}
      {h.length >= 4 && <LineChart
        height={150}
        series={[
          { label: "Land index", color: "#b08d3f", pts: h.map((p) => p.landIdx / from) },
          { label: "After inflation", color: "#6d8fa8",
            pts: h.map((p) => p.landIdx / from / Math.max(0.01, (p.cpi ?? 1) / (h[0].cpi || 1))) },
        ]}
        // the axis on the index's own scale, as the Land index row prints it (playtest M11)
        yFmt={(v) => (v * 100).toFixed(0)}
        xLabels={[monthLabel(h[0].q), monthLabel(h[h.length - 1].q)]}
        xAt={(i) => monthLabel(h[i]?.q ?? 0)}
      />}
      {h.length >= 4 && (() => {
        // The one number that says whether holding dirt was worth doing.
        const first = h[0], last = h[h.length - 1];
        const all = last.landIdx / Math.max(0.01, first.landIdx) - 1;
        const real = (1 + all) / ((last.cpi ?? 1) / (first.cpi ?? 1)) - 1;
        const chg = (v: number) => `${v < 0 ? "down" : "up"} ${Math.abs(v * 100).toFixed(0)}%`;
        // both are totals: a total beside a yearly rate read as two answers to one question
        return (
          <div className="hint">
            Since {monthLabel(first.q)}: {chg(all)}, {all < 0 === real < 0 ? `or ${Math.abs(real * 100).toFixed(0)}%` : `but ${chg(real)}`} after inflation.
          </div>
        );
      })()}
      <div className="grid">
        <Row k="Land index" v={`${(e.landIdx / from * 100).toFixed(0)} · start = 100`} strong title="Land prices across the city, before inflation is taken out" />
        {yrsRow("Past year", 12)}
        {yrsRow("Past 5 years", 60)}
        {yrsRow("Past 20 years", 240)}
        {psfRow("Cheapest quarter", (l) => `up to ${perSf(l.quarter)}`)}
        {psfRow("Middle lot", (l) => perSf(l.middle), { strong: true })}
        {psfRow("Dearest tenth", (l) => `from ${perSf(l.dearest)}`)}
        {psfRow("Best areas", (l) => l.best !== null ? perSf(l.best) : "—", { title: "Average where demand is 80 or more out of 100" })}
        {psfRow("Outskirts", (l) => l.outskirts !== null ? perSf(l.outskirts) : "—", { title: "Average where demand is 25 or less out of 100" })}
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
  const USES = ["office", "retail", "multifamily", "industrial"] as const;
  const on = buyBoxSet(box);
  return (
    <div className="buybox">
      <span className="buybox-label">What you want</span>
      {USES.map((u) => {
        const sel = box.uses?.includes(u) ?? false;
        return (
          <button key={u} type="button" className={"lens-btn" + (sel ? " lens-on" : "")} aria-pressed={sel}
            onClick={() => set({ ...box, uses: sel ? (box.uses ?? []).filter((x) => x !== u) : [...(box.uses ?? []), u] })}>
            {CLASS_LABEL[u]}
          </button>
        );
      })}
      <button type="button" className={"lens-btn" + (box.land ? " lens-on" : "")} aria-pressed={!!box.land}
        title="Lots where a builder could pay the ask and closing costs and still make money"
        onClick={() => set({ ...box, land: !box.land || undefined })}>
        Land worth building
      </button>
      <label className="buybox-field">Cap rate at least
        <input type="number" step="0.25" min="0" max="20" value={box.minCap ?? ""} placeholder="any"
          onChange={(e) => set({ ...box, minCap: e.target.value === "" ? undefined : Number(e.target.value) })} />%
      </label>
      <label className="buybox-field">Price up to $
        <input type="number" step="0.5" min="0" value={box.maxAsk ? box.maxAsk / 1e6 : ""} placeholder="any"
          onChange={(e) => set({ ...box, maxAsk: e.target.value === "" ? undefined : Math.round(Number(e.target.value) * 1e6) })} />M
      </label>
      {on && <button type="button" className="btn btn-sm" onClick={() => set({})}>Clear</button>}
      <span className="mkt-boxnote">
        {on ? "Offers and early listings that match, and that you can afford, stop the clock before they end. Matching buildings are tagged A MATCH on For sale."
          : "Offers and early listings you can afford stop the clock before they end. Pick what you want, and only the ones that match do."}
      </span>
    </div>
  );
}

/** Sales nobody chose to make: the only reasons that earn a chip on the tape. */
const FORCED_REASONS = new Set(["deleverage", "receiver", "fund-life", "maturity"]);
const underPressure = (l: { distress?: boolean; reason?: string }) => !!l.distress || (!!l.reason && FORCED_REASONS.has(l.reason));
function reasonText(r: string): string {
  return r === "merchant" ? "A builder selling what it just finished"
    : r === "fund-life" ? "A fund that must close and sell its buildings"
      : r === "estate" ? "Sale by an estate"
        : r === "non-core" ? "A large firm selling a building it does not need"
          : r === "deleverage" ? "The owner broke a loan's terms and must sell"
            : r === "receiver" ? "A bank took it back and is selling it"
              : r === "maturity" ? "The loan is due and the owner cannot repay it, so it must sell"
                : "The owner chose to sell";
}
/** The tag of a sale nobody chose to make. */
const REASON_TAG: Record<string, string> = { deleverage: "LOAN IN BREACH", receiver: "BANK-OWNED", "fund-life": "FUND CLOSING", maturity: "LOAN DUE" };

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
  try {
    const x = JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null");
    if (!x) return NO_FILTERS;
    const f: Filters = { ...NO_FILTERS, ...x };
    // a type saved under an older name would show an empty list
    return f.only === "all" || TYPES.includes(f.only) || f.only === CLASS_LABEL.land ? f : { ...f, only: "all" };
  } catch { return NO_FILTERS; }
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
    const cls = typeName(rec);
    const rr = once(() => withReadStatus(() => (built ? rollRead(ip, game.month, rec, game.econ) : null)));
    const dmd = once(() => withReadStatus(() => demandNow(game, rec)));
    const sp = once(() => withReadStatus(() => (built ? listingScore(game, rec, li) : null)));
    const cold = once(() => (yours ? null : coldOwner(game, parcels, li.bbl)));
    const land = once(() => (!built && !yours && rec.lotArea > 0 ? { lr: landRead(rec, game.econ), ...landPencils(rec, game.econ, li.ask) } : null));
    const boxed = once(() => !yours && buyBoxSet(game.buyBox) && inBuyBox(game, parcels, li.bbl, li.ask));
    /** why today's cap rate will not last, if it will not (the appraisal's own steps) */
    const why = once(() => (built && noi > 0 && !yours ? capNote(marketValueBridge(game, rec, li.bbl, gradeOf(game, rec), parcels), li.ask) : undefined));
    /** the row's value under a column's key, for the sort */
    const v = (key: string): number | string => {
      switch (key) {
        case "addr": return rec.address;
        case "cls": return cls;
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
      li, rec, cls, built, ip, noi, goingIn, cap, psf, yours, v,
      get rr() { return rr().value; }, get dmd() { return dmd().value; }, get sp() { return sp().value; },
      noRoll, get noRent() { return noRoll || rr().placeholder; }, get noDmd() { return dmd().placeholder; }, get noScore() { return sp().placeholder; },
      get cold() { return cold(); }, get land() { return land(); }, get boxed() { return boxed(); }, get why() { return why(); },
      hood: rec.districtName ?? rec.district,
    };
  }).filter((x): x is NonNullable<typeof x> => !!x);
  return { rows, waiting };
}
/** Everything a drawn row shows, asked for now. */
function askRow(r: TapeRead): void { void r.rr; void r.dmd; void r.sp; void r.cold; void r.land; void r.boxed; void r.why; }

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
      // cheapest money); "With any loan" lets the least any desk takes count (playtest M1)
      const c = cashToClose(game, parcels, r.li.bbl, r.li.ask);
      m.set(r.li.bbl, ((F.reach === "bridge" ? c.loan : c.usual ?? c.loan) ?? Infinity) <= purse);
    }
    return { m, purse };
  }, [nativeReadsVersion(), F.reach, rows, game, parcels]);
  const hoods = useMemo(() => [...new Set(rows.map((r) => r.hood))].sort(), [nativeReadsVersion(), rows]);
  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.cls] = (counts[r.cls] ?? 0) + 1;
  const shown = rows.filter((r) =>
    (!F.watched || !!game.watch?.includes(r.li.bbl))
    && (F.only === "all" || r.cls === F.only)
    && (!reach || reach.m.get(r.li.bbl) === true)
    && (F.lo === null || r.li.ask >= F.lo) && (F.hi === null || r.li.ask <= F.hi)
    && (F.cap <= 0 || (r.built && r.cap * 100 >= F.cap))
    && (!F.hood || r.hood === F.hood)
    && (F.sfMin <= 0 || (r.built ? r.rec.bldgArea : 0) >= F.sfMin)
    && (!F.forced || underPressure(r.li)),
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
  // side by side in the order they were starred, three at most
  const compared = useMemo(() => (game.watch ?? []).map((b) => rows.find((r) => !r.yours && r.li.bbl === b)).filter((r) => !!r).slice(0, 3), [rows, game.watch]);
  // CLICK A DOT, FIND ITS ROW: scroll the tape to it and light it
  const pick = (bbl: string) => {
    const i = shown.findIndex((r) => r.li.bbl === bbl);
    if (i >= 0 && scrollRef.current) scrollRef.current.scrollTop = Math.max(0, i * ROW_H - 3 * ROW_H);
    setHover(bbl);
  };
  const filtered = F.watched || F.only !== "all" || F.reach !== "any" || F.lo !== null || F.hi !== null || F.cap > 0 || !!F.hood || F.sfMin > 0 || F.forced;
  const opts = ["all", ...TYPES, CLASS_LABEL.land];
  return (
    <>
      <div className="mkt-head">
      <div className="mkt-filters">
        <div className="mkt-chips" role="group" aria-label="Shortlist">
          <button type="button" className={"mkt-chip" + (F.watched ? " on" : "")} aria-pressed={F.watched} onClick={() => setF({ watched: !F.watched })}
            title="Only the buildings you have starred">★ Shortlist <span className="mono">{watchedOn.length}</span></button>
          {watchedOn.length >= 2 && (
            <button type="button" className={"mkt-chip mkt-cmp-btn" + (cmp ? " on" : "")} aria-pressed={cmp} onClick={() => setCmp(!cmp)}
              title={watchedOn.length > 3 ? "Put the first 3 you starred side by side. Drop a star to compare another" : "Lay the starred buildings side by side"}>
              Compare {compared.length}{watchedOn.length > 3 ? ` of ${watchedOn.length}` : ""}</button>
          )}
        </div>
        <div className="mkt-chips" role="group" aria-label="Type">
          {opts.filter((k) => k === "all" || counts[k] || F.only === k).map((k) => (
            <button key={k} type="button" className={"mkt-chip" + (F.only === k ? " on" : "")} aria-pressed={F.only === k} onClick={() => setF({ only: k })}>
              {k === "all" ? "All" : k} <span className="mono">{k === "all" ? live : counts[k] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="mkt-chips" role="group" aria-label="Within reach"
          title="What you can afford: your cash plus your line of credit, against the cash each purchase needs from you">
          <span className="mkt-flabel">Within reach</span>
          {([["any", "Any", "Every building, whatever it costs"], ["loan", "With a loan", "You can pay what the cheapest loan does not cover"],
            ["bridge", "With any loan", "Counts short loans at higher rates too"], ["cash", "All cash", "You can pay the whole price and the closing costs"]] as [Reach, string, string][]).map(([k, label, tip]) => (
            <button key={k} type="button" title={tip} className={"mkt-chip" + (F.reach === k ? " on" : "")} aria-pressed={F.reach === k} onClick={() => setF({ reach: k })}>{label}</button>
          ))}
        </div>
        <label className="mkt-field"><span className="mkt-flabel">Price</span>
          <MoneyBox v={F.lo} set={(n) => setF({ lo: n })} place="min" label="Lowest ask" />
          <span className="dim">to</span>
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
          title="Owners under pressure to sell: a loan due or in breach, a fund closing, or a bank selling what it took back">Motivated or forced</button>
        {F.only !== CLASS_LABEL.land && <span className="dim mkt-legend" title="The building needs repairs, or its leases are about to end, so the cap rate shown will drop. Point at the star for the reason"><span className="mkt-note">*</span> cap will not last</span>}
        <span className="mkt-fcount">
          {filtered ? <><b className="mono">{shown.length}</b> of {waiting ? "…" : rows.length}</> : <><b className="mono">{waiting ? "…" : rows.length}</b> listed</>}
          {reach && <span className="dim"> · with {usd(reach.purse)} of cash and line of credit</span>}
          {filtered && <button type="button" className="pf-link mkt-clear" onClick={() => { setF0(NO_FILTERS); saveFilters(NO_FILTERS); }}>Clear</button>}
        </span>
      </div>
      <MiniMap parcels={parcels} shown={shown} hover={hover} onHover={setHover} onPick={pick} />
      </div>
      {cmp && watchedOn.length >= 2 && <Compare game={game} parcels={parcels} rows={compared} go={go} close={() => setCmp(false)} />}
      <div className="mkt-scroll" ref={scrollRef}
        onScroll={(e) => setTop((e.target as HTMLElement).scrollTop)}>
        <table className={"tbl mkt-tape" + (F.only === CLASS_LABEL.land ? " mkt-lots" : "")}>
          <thead>
            <tr>
              {MARKET_COLS.map((c) => {
                const on = sort?.key === c.key;
                return (
                  <th key={c.key} className={(c.num ? "num" : "") + " th-sort" + (on ? " th-sort-on" : "")} title={`${c.tip}. Click to sort.`}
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
        const listing = "mine" in li ? undefined : li;
        const sale = listing?.reason === "receiver" ? bankSale(listing) : null;
        const reason = sale === "failed" ? `${listing?.receiverFor ?? "The owner"} failed, and its buildings are being sold`
          : sale === "behind" ? "The owner fell behind on its loan, and the lender is selling it" : li.reason && reasonText(li.reason);
        const early = listing?.earlyUntilM !== undefined ? Math.max(0, listing.earlyUntilM - game.month) : 0;
        const half = listing?.halfBuilt;
        const why = r.why;
        return (
          <tr key={li.bbl} onClick={() => go(li.bbl)} data-bbl={li.bbl}
              onMouseEnter={() => onHover(li.bbl)} onMouseLeave={() => onHover(null)}
              onKeyDown={(e) => { if (e.key === "Enter") go(li.bbl); }}
              tabIndex={0}
              title={notToYou
                ? `${rec.address} · ${cold} will not sell to you`
                : `${rec.address}${reason ? ` · ${reason}` : li.distress ? " · The owner is under pressure to sell" : ""}${r.land && r.land.lr.builder <= 0 ? " · Not worth building at today's rents" : ""} · Open building`}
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
                {rec.address}
                {/* THE ADDRESS, THEN THE TAGS: ahead of it, one tag alone pushed it out of the cell */}
                {yours && <span className="chip">YOURS</span>}
                {early > 0 && (
                  <span className="chip chip-distress"
                    title={`Shown to you first by ${listing?.quietFrom ?? game.brokerRel?.[listing?.via ?? ""]?.name ?? "a broker"}. Nobody else can buy it for ${early} more month${early === 1 ? "" : "s"}.`}>
                    FIRST LOOK
                  </span>
                )}
                {notToYou && <span className="chip chip-cold" title={`${cold} is refusing to deal with you`}>WON'T SELL TO YOU</span>}
                {half && <span className="chip" title={`A building left unfinished, ${Math.round(half.progress * 100)}% done. Finishing it costs ${usd(half.costToComplete)}.`}>HALF-BUILT</span>}
                {/* IS IT WORTH BUILDING ON — the trade's own residual (landRead: what a
                    builder can pay for this lot after cost and margin at today's rents),
                    set against the ask. Most lots have no builder bid at all, and
                    saying so here saves opening forty lots to find the two that work. */}
                {r.land && !half && (() => {
                  const { lr } = r.land;
                  const ask$ = `$${(li.ask / Math.max(1, rec.lotArea)).toFixed(0)}`;
                  // ...AND SAY SO WHEN THERE IS NONE. On three small lots
                  // in four the ask is the street's comparable-sales floor
                  // or a holder's option, not anything a building can pay
                  // (tools/smalllot.mjs); a row with no chip read as "not
                  // yet looked at" rather than "nothing covers its cost".
                  if (lr.builder <= 0) {
                    return (
                      <span className="chip" style={{ opacity: 0.7 }}
                        title={`No new building here would make money at today's rents. The ask, ${ask$} per sf of lot, comes from ${lr.winner === "holder" ? "what the owner is holding out for" : "sales of land nearby"}.`}>
                        NOT WORTH BUILDING
                      </span>
                    );
                  }
                  // The buyer pays the ask plus 2% closing, which lands in
                  // the basis; the same test the buy box applies.
                  const { pencils: works, askPsf } = r.land;
                  // to the cent on cheap land, where whole dollars read as the same price
                  const per = (v: number) => `$${v.toFixed(lr.builder < 100 ? 2 : 0)}`;
                  return (
                    <span className={"chip" + (works ? " chip-pencils" : "")}
                      title={`A builder could pay ${per(lr.builder)} per sf of lot${lr.scheme ? ` for ${lr.scheme.floors} floor${lr.scheme.floors === 1 ? "" : "s"} of ${CLASS_LABEL[lr.scheme.use as keyof typeof CLASS_LABEL]?.toLowerCase() ?? lr.scheme.use}` : ""} and still make its profit. The ask is ${per(askPsf)}, or ${per(askPsf * 1.02)} with closing costs.`}>
                      {works ? "WORTH BUILDING" : `BUILDER PAYS $${lr.builder.toFixed(0)}/SF`}
                    </span>
                  );
                })()}
                {/* WHY IT IS FOR SALE — a tag only when the sale is not
                    ordinary (cleanup plan §3: "VOLUNTARY" sat on 50 of 55
                    rows). An ordinary reason rides in the row's tooltip. */}
                {li.reason && FORCED_REASONS.has(li.reason) ? <span className="chip" title={reason}>{sale === "failed" ? "OWNER FAILED" : sale === "behind" ? "LENDER SALE" : REASON_TAG[li.reason]}</span>
                  : li.distress && <span className="chip chip-distress" title="This owner is under pressure to sell">MOTIVATED</span>}
                {/* a landmark is flagged on the listing, not first found at the demolish button (owner, 2026-12-12) */}
                {game.landmarks?.[li.bbl] !== undefined && <span className="chip chip-landmark" title="Landmarked: it can never be torn down or enlarged">LANDMARK</span>}
                {game.landmarks?.[li.bbl] === undefined && game.landmarkCalendar?.[li.bbl] && <span className="chip chip-landmark" title="The landmarks commission votes on it soon. If it says yes, the building can never be torn down">UP FOR LANDMARKING</span>}
                {r.boxed && <span className="chip chip-pencils" title="Fits what you told brokers you want, on the Brokers tab">A MATCH</span>}
                {yours && h?.sale?.bids && h.sale.bids.length > 0 && (
                  <span className="dim"> {h.sale.bids.length} bid{h.sale.bids.length === 1 ? "" : "s"}, best {usd(h.sale.bids[0].price)}</span>
                )}
                {yours && h?.sale?.offer && !(h.sale.bids && h.sale.bids.length) && (
                  <span className="dim"> {usd(h.sale.offer.price)} offered</span>
                )}
                {yours && h?.sale && !h.sale.offer && !(h.sale.bids && h.sale.bids.length) && (
                  <span className="dim">
                    {h.sale.callM !== undefined ? ` Offers due ${monthLabel(h.sale.callM)}` : " No offers yet"}
                  </span>
                )}
              </td>
              <td>{r.cls}</td>
              {/* Same dash as the city register: a lot with nothing on
                  it has no year, and neither has one that was razed —
                  `built` is read off the resolved record, which carries
                  the delivery year of anything finished since. */}
              <td className="num">{built && rec.yearBuilt ? rec.yearBuilt : "—"}</td>
              <td className="num">{sf(built ? rec.bldgArea : rec.lotArea)}</td>
              <td className="num">{usd(li.ask)}</td>
              <td className="num">{built ? "$" + Math.round(li.ask / Math.max(1, rec.bldgArea)) : "$" + Math.round(li.ask / Math.max(1, rec.lotArea))}</td>
              <td className="num">{r.noRoll ? "…" : built ? usd(noi) : "—"}</td>
              {/* A YIELD NEEDS INCOME. An empty building with a tax bill
                  printed "-14.80%" on the tape, which is not a cap rate
                  anybody quotes: there is nothing to capitalise. */}
              <td className="num" title={built && !r.noRoll && noi <= 0 ? "Running costs and tax take all the rent, so there is no cap rate" : why}>
                {r.noRoll ? "…" : built ? (noi > 0 ? goingIn.toFixed(2) + "%" : "no income") : "—"}{why && <span className="mkt-note">*</span>}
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
                  title={ip?.disclosed ? "From its leases" : "Estimate: typical for this type of building"}>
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
                  <td className="num" title={rr ? "Average rent the tenants pay, $ per square foot a year" : "No leases"}>{rr ? "$" + rr.rent.toFixed(2) : "—"}</td>
                  <td className="num" title={rr?.walt != null ? (rec.class === "multifamily" || (rec.mix?.multifamily ?? 0) > 0 ? "Years left on the leases of its shops and offices, on average. The apartments are let a year at a time" : "Years left on the leases, on average") : rr ? "Apartments are let a year at a time" : "No leases"}>{rr?.walt != null ? <span className={rr.walt < 0.05 ? "mkt-under" : undefined}>{leaseYears(rr.walt)}</span> : "—"}</td>
                </>);
              })()}
              <td className="num" title={TIP.dmd}>
                {r.noDmd ? "…" : Math.round(r.dmd)}
              </td>
              {(() => {
                // THE ONE NUMBER (owner, 2026-11-18): what a tenant
                // shops on — the address and the building blended
                // (value.ts overallScore) — with the building's letter
                // beside it and the parts on hover.
                if (!built) return <td className="num dim" title="No building to score. The Demand column rates the area">—</td>;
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
      title="Where they are. Click a dot to find its row"
      onMouseMove={(e) => onHover(near(e))} onMouseLeave={() => onHover(null)}
      onClick={(e) => { const b = near(e); if (b) onPick(b); }} />
  );
}

/**
 * SIDE BY SIDE (§1c). Two or three starred buildings in columns, the better
 * figure in each row marked. Income, cap, occupancy and lease years are the
 * list's own read of the row, so the two cannot disagree; the rent against the
 * market is the memo's (readMemo) and the cash to close the lenders'
 * (cashToClose), as the buy file shows them.
 */
function Compare({ game, parcels, rows, go, close }: { game: GameState; parcels: ParcelTable; rows: TapeRead[]; go: (b: string) => void; close: () => void }) {
  useNativeReads();
  const cols = useMemo(() => rows.map((r) => {
    const m = readMemo(game, parcels, r.rec, r.li.bbl);
    const c = cashToClose(game, parcels, r.li.bbl, r.li.ask);
    const note = r.built ? capNote(marketValueBridge(game, r.rec, r.li.bbl, gradeOf(game, r.rec), parcels), r.li.ask) : undefined;
    return { r, m, c, note };
  }), [nativeReadsVersion(), rows, game, parcels]);
  type Line = { k: string; v: (x: typeof cols[number]) => number | null; f: (n: number) => string; best: 1 | -1 | 0; title?: string; note?: (x: typeof cols[number]) => string | undefined };
  const lines: Line[] = [
    { k: "Ask", v: (x) => x.r.li.ask, f: usd, best: -1, title: "The price the seller wants" },
    { k: "Cap at ask", v: (x) => (x.r.built && x.r.noi > 0 ? x.r.goingIn : null), f: (n) => `${n.toFixed(2)}%`, best: 1, note: (x) => x.note,
      title: "Cap rate: this year's income (NOI) divided by the ask, before repairs" },
    { k: "NOI / yr", v: (x) => (x.r.built ? x.r.noi : null), f: usd, best: 1, title: TIP.noi },
    { k: "Occupancy", v: (x) => (x.r.built && x.r.ip ? x.r.ip.occ : null), f: (n) => `${Math.round(n * 100)}%`, best: 1, title: "Share of the space that is rented today" },
    { k: "Lease years", v: (x) => x.r.rr?.walt ?? null, f: leaseYears, best: 1, title: "Years left on the leases, on average (WALT). Apartments are let a year at a time and do not count" },
    { k: "Rent vs market", v: (x) => (x.m.inPlaceRent !== null && x.m.marketOnLet ? x.m.inPlaceRent / x.m.marketOnLet - 1 : null), f: (n) => `${n >= 0 ? "+" : "−"}${Math.abs(Math.round(n * 100))}%`, best: 0, title: "What the tenants pay against today's market rent. Below market, rents can rise when leases end; above it, they are likely to fall" },
    { k: "Cash to close", v: (x) => x.c.usual ?? x.c.loan ?? x.c.cash, f: usd, best: -1, title: "The cash you need to buy it with the cheapest loan, or the whole price when no lender offers one" },
    { k: "Score", v: (x) => (x.r.sp ? x.r.sp.score : null), f: (n) => `${Math.round(n)}`, best: 1, title: "Area and building together, 0 to 100" },
    { k: "Location", v: (x) => (x.r.sp ? x.r.sp.location : null), f: (n) => `${Math.round(n)}`, best: 1, title: "The area alone, 0 to 100" },
  ];
  return (
    <section className="mkt-cmp" aria-label="Compare the shortlist">
      <div className="mkt-cmp-grid" style={{ gridTemplateColumns: `140px repeat(${cols.length}, minmax(0, 1fr))` }}>
        <div className="mkt-cmp-corner"><button type="button" className="pf-link" onClick={close}>Close</button></div>
        {cols.map((x) => (
          <div key={x.r.li.bbl} className="mkt-cmp-h">
            <b title={x.r.rec.address}>{x.r.rec.address}</b>
            <span className="dim">{x.r.cls} · {x.r.hood}</span>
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
            ...vals.map((v, i) => {
              const note = v === null ? undefined : l.note?.(cols[i]);
              return <div key={l.k + i} title={note} className={"mkt-cmp-v mono" + (best !== null && v === best ? " best" : "")}>{v === null ? "—" : l.f(v)}{note && <span className="mkt-note">*</span>}</div>;
            }),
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
