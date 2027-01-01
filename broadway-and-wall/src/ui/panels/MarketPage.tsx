import { BuildingPicture, usePictures } from "@/ui/kit/BuildingPicture";
import { useMedia } from "@/ui/useMedia";
import { HISTORIC, HISTORIC_STOPS } from "@/ui/kit/Historic";
import { SearchBox } from "@/ui/kit/Icon";
import { cityAppraisal } from "@/iface/gen/value";
import { demandNow } from "@/iface/gen/demand";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GameState, Holding } from "@/shared/engineTypes";
import { walt } from "@/iface/gen/leasing";
import { closingCosts } from "@/iface/gen/sim";
import { CLASS_LABEL, type ParcelRecord, type ParcelTable } from "@/data/types";
import { coldOwner, derive, figuresOwed, ownerName } from "@/ui/derive";
import { keepOrder } from "@/ui/listOrder";
import { lettersTo, useStore } from "@/state/store";
import { Star, WriteOwners } from "@/ui/kit/Star";
import { monthLabel } from "@/shared/types";
import { marketRentPsfYr, resolveRec, inPlace, landRead, scoreParts, flatsRollPsf, useRentableSf, marketValueBridge } from "@/iface/gen/value";
import { buyerNoiYr } from "@/ui/deedMarks";
import type { LandRead, ScoreParts, ValueBridge } from "@/shared/types/engine/value";
import { buyBoxSet, inBuyBox, landPencils } from "@/iface/gen/buybox";
import type { BuyBox } from "@/shared/types/engine/buybox";
import { spendable } from "@/iface/gen/credit";
import { streetBookStats } from "@/iface/gen/portfoliosale";
import { LineChart } from "@/ui/Chart";
import { gradeOf } from "@/iface/gen/rivals";
import { houseBrokerName, brokerLooks, brokerScore } from "@/iface/gen/broker";
import { EARLY_FEES, EARLY_WINDOW_M } from "@/shared/broker";
import { glossFor } from "@/ui/Glossary";
import { NO_RANGE, inRange, rangeOn, useHeadFilter, parseFigure as parseMoney, type HeadCol, type HeadRange } from "@/ui/kit/HeadFilter";
import { ColumnsMenu, useColumns, type Choice } from "@/ui/kit/Columns";
import { Menu, type MenuItem } from "@/ui/kit/Menu";
import { OneWarning, type Warn } from "@/ui/kit/OneWarning";
import { usd, usdSigned, sf, pct } from "@/ui/format";
import { appraisedAt, BrokerCalls, liveBrokerCalls } from "@/ui/panels/broker";
import { bankSale, useLabel, purseText, Row } from "@/ui/panels/shared";
import { cashToClose } from "@/ui/afford";
import { lateTitle, useReadInTurns } from "@/ui/readInTurns";
import { readMemo } from "@/ui/panels/PropertyOverview";
import { buyQuote } from "@/iface/gen/actions";
import { RebuildList } from "@/ui/panels/RebuildDesk";
import { SiteFinder } from "@/ui/panels/SiteFinder";
import "@/ui/cleanup-market.css";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion, withReadStatus } from "@/iface/runtime";
import { buildNow, payNow } from "@/ui/kit/scheme";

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
type DbFull = { /** The engine still owes part of it (a row just come on screen). */ owed: boolean; dmd: number; occ: number; known: boolean; rent: number; rentKnown: boolean; noi: number; val: number; psf: number };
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
const dbOwner = (game: GameState, parcels: ParcelTable, bbl: string): string => game.holdings[bbl] ? "You" : (ownerName(game, parcels, bbl) ?? "");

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
  const before = figuresOwed();
  const rec = resolveRec(parcels, game, bbl)!;
  const h = game.holdings[bbl];
  // Your own buildings price on the condition you have actually let them
  // drift to; everyone else's on the street's grade, as before.
  const cond = h?.condition ?? gradeOf(game, rec);
  // the value the building's own page shows
  const val = h ? cityAppraisal(game, bbl).v : appraisedAt(game, parcels, bbl);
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
    noi: ip.noi, val, psf: val / Math.max(1, rec.bldgArea), owed: false,
  };
  if (figuresOwed() !== before) return { ...f, owed: true };
  memo.set(bbl, f);
  return f;
}

/** The figure a heading's filter goes by: the one its cell prints. */
function dbFig(game: GameState, parcels: ParcelTable, b: DbBase, id: string): number | string | null {
  if (id === "addr") return b.addr;
  if (id === "owner") return dbOwner(game, parcels, b.bbl);
  if (id === "sf") return Math.round(b.sf);
  if (id === "fl") return b.fl;
  if (id === "yr") return b.yr || null;
  const f = dbFull(game, parcels, b.bbl);
  return id === "occ" ? Math.round(f.occ * 100) : id === "rent" ? Math.round(f.rent * 100) / 100 : id === "psf" ? Math.round(f.psf) : id === "noi" ? f.noi : id === "val" ? f.val : f.dmd;
}

/** Its columns: what a building is, how full, what it is worth and who to ask; the rest in the Columns menu. */
const DB_COLS: readonly Col[] = [
  { id: "cls", label: "Type" },
  { id: "sf", label: "Size sf", num: true },
  { id: "occ", label: "Occupancy", num: true, unit: "%", tip: "~ estimate, rent roll not disclosed" },
  { id: "val", label: "Value", num: true, unit: "$", tip: "Appraised each January. ~ estimate, rent roll not disclosed" },
  { id: "owner", label: "Owner" },
  { id: "fl", label: "Floors", num: true, off: true },
  { id: "yr", label: "Built", num: true, off: true, plain: true },
  { id: "rent", label: "Rent $/sf", num: true, unit: "$", tip: "In-place rent. ~ market estimate", off: true },
  { id: "noi", label: "NOI/yr", num: true, unit: "$", tip: "NOI: Net Operating Income. Income less operating expenses, before debt service. ~ estimate, rent roll not disclosed", off: true },
  { id: "psf", label: "$/sf", num: true, unit: "$", tip: "~ estimate, rent roll not disclosed", off: true },
  { id: "dmd", label: "Demand", num: true, tip: "Location demand, 0 to 100", off: true },
];

export function BuildingDatabase() {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const game = useStore((s) => s.game)!;
  const open = (bbl: string) => { keepOrder(game, shown.map((x) => x.bbl)); const st = useStore.getState(); st.focus(bbl); st.openProperty(bbl, "summary"); };
  const [sortK, setSortK] = useState<string>("sf");
  const [dir, setDir] = useState<-1 | 1>(-1);
  const [cls, setCls] = useState<string>("all");
  const [q, setQ] = useState("");
  const [heads, setHeads] = useState<Record<string, HeadRange>>({});
  const clear = () => { setCls("all"); setQ(""); setHeads({}); setPg(0); };
  const [pg, setPg] = useState(0);
  const cols = useColumns("buildings", DB_COLS), draws = DB_COLS.filter((c) => cols.has(c.id));
  const rows = dbBase(game, parcels);
  const shown = useMemo(() => {
    let r = rows;
    if (cls !== "all") r = r.filter((x) => x.cls === cls);
    if (q.trim()) { const t = q.trim().toLowerCase(); r = r.filter((x) => x.addr.toLowerCase().includes(t) || dbOwner(game, parcels, x.bbl).toLowerCase().includes(t)); }
    // A heading's filter, as its cell prints the figure. What the record holds goes first: an appraised column is worked out for
    // every row still in.
    const set = Object.entries(heads).filter(([, x]) => rangeOn(x)).sort(([a], [b]) => Number(DB_COSTLY.has(a)) - Number(DB_COSTLY.has(b)));
    for (const [id, x] of set) r = r.filter((b) => inRange(dbFig(game, parcels, b, id), x));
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
  }, [nativeReadsVersion(), rows, sortK, dir, cls, q, heads, game, parcels]);
  const H = ({ k, label, num, title, words }: { k: string; label: string; num?: boolean; title?: string; words?: boolean }) => (
    <th className={num ? "num" : words ? "mkt-words" : undefined} style={{ cursor: "pointer", whiteSpace: "nowrap" }} {...hf.th(k, title)}
        onClick={() => { if (sortK === k) setDir((d) => (d === 1 ? -1 : 1)); else { setSortK(k); setDir(num ? -1 : 1); } setPg(0); }}>
      {label}{sortK === k ? (dir === -1 ? " ▼" : " ▲") : ""}
    </th>
  );
  const byType: Record<string, number> = {};
  for (const r of rows) byType[r.cls] = (byType[r.cls] ?? 0) + 1;
  const hf = useHeadFilter([{ id: "addr", label: "Address", text: true }, ...DB_COLS.map((c): HeadCol => (c.id === "cls"
    ? { id: "cls", label: c.label, pick: { all: "All types", of: TYPES.filter((x) => byType[x]), now: cls === "all" ? null : cls, set: (v) => { setCls(v ?? "all"); setPg(0); } } }
    : { id: c.id, label: c.label, unit: c.unit, plain: c.plain, text: !c.num }))],
    (id) => heads[id] ?? NO_RANGE, (id, r) => { setHeads({ ...heads, [id]: r }); setPg(0); });
  // PAGED, NOT CAPPED. The table used to print the first 250 rows of a
  // sort — a page ten thousand pixels tall that still could not show the
  // 251st building. Fifty a page, and the sort and filters run over all of it.
  const PER = 50;
  const pages = Math.max(1, Math.ceil(shown.length / PER));
  const at = Math.min(pg, pages - 1);
  const pager = pages > 1 && (
    <div className="btn-row pager mkt-pager">
      <button className="btn" disabled={at === 0} onClick={() => setPg(at - 1)}>Previous</button>
      <span className="hint" style={{ margin: 0 }}>
        {(at * PER + 1).toLocaleString()} to {Math.min(shown.length, (at + 1) * PER).toLocaleString()} of {shown.length.toLocaleString()}
      </span>
      <button className="btn" disabled={at >= pages - 1} onClick={() => setPg(at + 1)}>Next</button>
    </div>
  );
  return (
    <div>
      <div className="mkt-bar">
        <SearchBox className="mkt-find"><input className="input" aria-label="Search buildings" value={q} placeholder="Address or owner"
          onChange={(e) => { setQ(e.target.value); setPg(0); }} /></SearchBox>
        <select aria-label="Type" className={cls !== "all" ? "mkt-set" : undefined} value={cls} onChange={(e) => { setCls(e.target.value); setPg(0); }}>
          {["all", ...TYPES.filter((c) => byType[c] || cls === c)].map((c) => (
            <option key={c} value={c}>{c === "all" ? `All types, ${rows.length.toLocaleString()}` : `${c}, ${(byType[c] ?? 0).toLocaleString()}`}</option>
          ))}
        </select>
        <span className="controls-end mkt-end">
          {(q.trim() !== "" || hf.n > 0) && <span className="mkt-fcount"><b className="mono">{shown.length.toLocaleString()}</b> match</span>}
          <ColumnsMenu of={cols} />
        </span>
      </div>
      {hf.tags}{hf.card}
      <table className="tbl mkt-all">
        <thead>
          <tr>
            <H k="addr" label="Address" />
            {draws.map((c) => <H key={c.id} k={c.id} label={c.label} num={c.num} title={c.tip} words={c.id === "owner"} />)}
          </tr>
        </thead>
        <tbody>
          {shown.slice(at * PER, (at + 1) * PER).map((b): DbRow => ({ ...b, ...dbFull(game, parcels, b.bbl), owner: dbOwner(game, parcels, b.bbl) })).map((r) => {
            // A tilde and a dimmed cell where the number is the class model's read rather than a roll somebody showed you:
            // the two used to look alike, which is how an estimate gets mistaken for a measurement.
            const read = (id: string, known: boolean, text: string, bad = false, tip = known ? "Rent roll" : "Estimate") => (
              <td key={id} className={"num" + (bad ? " neg" : known ? "" : " dim")} title={tip}>{r.owed ? "…" : `${known ? "" : "~"}${text}`}</td>);
            const cells: Record<string, () => React.ReactNode> = {
              cls: () => <td key="cls" className="dim">{r.cls}</td>,
              sf: () => <td key="sf" className="num">{Math.round(r.sf).toLocaleString()}</td>,
              fl: () => <td key="fl" className="num">{r.fl}</td>,
              yr: () => <td key="yr" className="num">{r.yr || ""}</td>,
              occ: () => read("occ", r.known, `${(r.occ * 100).toFixed(0)}%`),
              rent: () => read("rent", r.rentKnown, `$${r.rent.toFixed(2)}`, false, r.rentKnown ? "Rent roll" : "Market estimate"),
              noi: () => read("noi", r.known, usd(r.noi), r.noi < 0),
              val: () => read("val", r.known, usd(r.val)),
              psf: () => read("psf", r.known, `$${Math.round(r.psf).toLocaleString()}`),
              dmd: () => <td key="dmd" className="num">{r.owed ? "…" : r.dmd}</td>,
              owner: () => <td key="owner" className={"mkt-words" + (r.owner === "You" ? "" : " dim")}>{r.owner}</td>,
            };
            return (
              <tr key={r.bbl} onClick={() => open(r.bbl)} onKeyDown={(e) => { if (e.key === "Enter") open(r.bbl); }}
                tabIndex={0} title={`Open building: ${r.addr}`} style={{ cursor: "pointer" }}>
                <td>{r.owner !== "You" && <Star bbl={r.bbl} />}{r.addr}</td>
                {draws.map((c) => cells[c.id]?.())}
              </tr>
            );
          })}
          {shown.length === 0 && (
            <tr><td colSpan={draws.length + 1} className="dim mkt-none">None match. <button type="button" className="pf-link" onClick={clear}>Clear</button></td></tr>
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
 * when you first click it: the one a buyer wants first. Nobody sorts ascending
 * by cap rate to find the best yield. `off`: in the Columns menu until picked
 * (ui-revamp/DECLUTTER.md rule 2).
 */
const TIP = {
  noi: "NOI: Net Operating Income. Income less operating expenses, before debt service.",
  dmd: "Location demand, 0 to 100",
};
interface Col extends Choice { tip?: string; num?: boolean; desc?: boolean; /** what its filter's figures wear */ unit?: "$" | "%"; plain?: boolean }
const MARKET_COLS: readonly Col[] = [
  { id: "cls", label: "Type" },
  { id: "area", label: "Size sf", tip: "GSF, or lot area for land", num: true, desc: true },
  { id: "ask", label: "Asking", tip: "Asking price", num: true, desc: true, unit: "$" },
  { id: "vs", label: "vs appraisal", tip: "Asking price against January's appraised value", num: true, unit: "%" },
  // the in-place NOI over the ASK, not over any offer (playtest 2026-12-07)
  { id: "cap", label: "Cap rate", tip: "NOI / asking price. * repairs or lease expirations will lower it", num: true, desc: true, unit: "%" },
  // What the tenants in place pay, and how long their leases have to run:
  // the two lines of a rent roll a buyer reads first (owner, 2026-11-13).
  { id: "rent", label: "Rent $/sf", tip: "Average in-place rent, $/sf a year", num: true, desc: true, unit: "$" },
  { id: "walt", label: "WALT", tip: "Weighted Average Lease Term. Years left on the leases, weighted by area", num: true, desc: true },
  { id: "psf", label: "$/sf", tip: "Asking price per GSF, or per lot sf for land", num: true, off: true, unit: "$" },
  { id: "noi", label: "NOI/yr", tip: TIP.noi, num: true, desc: true, off: true, unit: "$" },
  { id: "occ", label: "Occupancy", tip: "Leased share of rentable area", num: true, desc: true, off: true, unit: "%" },
  { id: "yr", label: "Built", num: true, desc: true, off: true, plain: true },
  { id: "dmd", label: "Demand", tip: "Location demand, 0 to 100", num: true, desc: true, off: true },
  { id: "score", label: "Score", tip: "Location and building, 0 to 100. Location only for land. Letter is building class", num: true, desc: true, off: true },
];
/** A list of lots alone: no income to show, and what a builder could pay for the land beside what is asked. */
const LOT_COLS: readonly Col[] = [
  { id: "area", label: "Lot sf", num: true, desc: true },
  { id: "ask", label: "Asking", tip: "Asking price", num: true, desc: true, unit: "$" },
  { id: "psf", label: "Asking/sf", tip: "Asking price per lot sf", num: true, unit: "$" },
  { id: "gain", label: "Gain", tip: "Residual land value less asking price", num: true, desc: true, unit: "$" },
  { id: "vs", label: "vs appraisal", tip: "Asking price against January's appraised value", num: true, unit: "%" },
  { id: "dmd", label: "Demand", tip: "Location demand, 0 to 100", num: true, desc: true, off: true },
  { id: "score", label: "Score", tip: "Location, 0 to 100", num: true, desc: true, off: true },
];
/** The listing's one score and its parts, on the grade the deed conveys (the listing's stamped condition, or your own building's). */
function listingScore(game: GameState, rec: ParcelRecord, li: { bbl: string; condIdx?: number }): ScoreParts {
  const own = game.holdings[li.bbl];
  return scoreParts(rec, game.econ, undefined, own?.condIdx ?? li.condIdx);
}
/** The hover: what the score is made of, in the order it is weighed. */
function scoreTitle(sp: ScoreParts): string {
  const b = sp.building;
  if (!b) return `Score ${sp.score}/100, location ${sp.location}/100`;
  return `Score ${sp.score}/100\n`
    + `Location ${sp.location}/100 (${Math.round(sp.locWeight * 100)}% of the score)\n`
    + `Building ${b.score}/100, Class ${b.grade} (${Math.round((1 - sp.locWeight) * 100)}%):\n`
    + `  build quality ${b.structure}/40, condition ${b.condition}/35, newness ${b.competitiveness}/25`;
}

/** Lease years as a row prints them: "0.0" read as no leases at all. */
const leaseYears = (y: number) => (y < 0.05 ? "under 0.1" : y.toFixed(1));

/** Why today's cap rate will not last: the repairs the building needs, and the income above market that ends with its
 *  leases, when together they pass a fifth of the ask. The amounts are the steps of the appraisal its own page shows. */
function capNote(br: ValueBridge | null, ask: number): string | undefined {
  if (!br) return undefined;
  const cost = (k: string) => Math.max(0, -(br.steps.find((s) => s.key === k)?.v ?? 0));
  const repairs = br.info.repairs, leases = br.info.leases > 0 ? cost("leaseRoll") : 0;
  if (repairs + leases <= 0.2 * ask) return undefined;
  return [repairs > 0.02 * ask && `${usd(repairs)} of repairs due.`, leases > 0.02 * ask && "Income falls at lease expirations."].filter(Boolean).join(" ");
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
  const go = (bbl: string) => { const st = useStore.getState(); st.focus(bbl); st.openProperty(bbl, "summary"); };
  const [expandedBook, setExpandedBook] = useState<string | null>(null);
  const [bookOffers, setBookOffers] = useState<Record<string, number>>({});
  // YOUR OWN SIGN IN THE WINDOW. A building you have listed is for sale in the
  // same town, on the same tape, and leaving it off meant the one screen that
  // answers "what is on the market" was answering it incompletely — and you
  // could not see your own ask sitting next to the competition's.
  const mine = useMemo(() => Object.values(game.holdings)
    .filter((h) => h.sale)
    .map((h) => ({ bbl: h.bbl, ask: h.sale!.ask, mine: true as const, distress: false, reason: undefined, sale: h.sale! })), [nativeReadsVersion(), game.holdings]);
  // Street / REO packages — not the player's own portfolioSale. These are the
  // books banks put out after a seizure; they used to raise an alert with no desk.
  const streetBooks = (game.portfolios ?? []).filter((p) => !p.player);
  const { buyStreetBook, offerStreetBook, acceptStreetBook } = useStore.getState();
  return (
    <div>
      {/* BOOKS FOR SALE — the desk the seizure alert always pointed at and never reached.
          Packages live on game.portfolios (REO / fund wind-down). They are pulled off the
          single-asset tape on purpose; the close is one cash cheque. A receiver will talk. */}
      {/* One line each until opened: the sheet under them is what most visits are for. */}
      {streetBooks.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          {streetBooks.map((p) => {
            const gross = p.bbls.reduce((a, b) => a + appraisedAt(game, parcels, b), 0);
            const disc = gross > 0 ? (1 - p.ask / gross) * 100 : 0;
            const withClosing = (px: number) => px + closingCosts(game, px, p.bbls.length);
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
            const basisHint = st.basis === "receiver" ? "Estimated from the prior owner's occupancy" : st.basis === "disclosed" ? "From rent rolls" : st.basis === "mixed" ? "Rent rolls where disclosed, estimates elsewhere" : "Market estimate, rent rolls not disclosed";
            const monthsOut = Math.max(0, game.month - p.listedM);
            return (
              <div key={p.id} className="deal" style={{ marginBottom: 8 }}>
                <button type="button" className="mkt-pkg" aria-expanded={open}
                  title={`${p.reason ? `${p.reason}. ` : ""}Cash only. Price cut each quarter until sold`}
                  onClick={() => setExpandedBook(open ? null : p.id)}>
                  <span className="dim">{open ? "−" : "+"}</span>
                  <span className={"chip " + (p.reo ? "chip-distress" : "chip-pressed")}>Package</span>
                  <b>{p.bbls.length} buildings from {seller}{p.reoBorrower ? `, bank-owned, formerly ${p.reoBorrower}` : p.reo ? ", bank-owned" : ""}</b>
                  <span className="mono">{usd(p.ask)}</span>
                  {Math.abs(disc) >= 1 && <span className="dim">{Math.abs(disc).toFixed(0)}% {disc > 0 ? "below" : "above"} appraisal</span>}
                </button>
                {open && <>
                <div className="grid">
                  <Row k="Asking price" v={usd(p.ask)} strong />
                  <Row k="Appraised value, January" v={usd(gross)} />
                  <div className="k">{disc >= 0 ? "Below appraisal" : "Above appraisal"}</div>
                  <div className="v mono" style={{ color: disc >= 1 ? "var(--pos)" : disc <= -1 ? "var(--neg)" : undefined }}>{Math.abs(disc).toFixed(0)}%</div>
                  <Row
                    k="Occupancy"
                    v={st.occ !== null ? `${(st.occ * 100).toFixed(0)}%, ${sf(st.leasedSf)} of ${sf(st.totSf)}` : "None"}
                    title={basisHint}
                    warn={st.occ !== null && st.occ < 0.7}
                  />
                  <Row
                    k="NOI/yr"
                    v={usd(st.noi)}
                    bad={st.noi <= 0}
                    title={basisHint}
                  />
                  <Row
                    k="Cap rate, asking"
                    v={st.yieldOnAsk !== null ? pct(st.yieldOnAsk * 100) : "None"}
                    strong={st.yieldOnAsk !== null && st.yieldOnAsk > 0.08}
                  />
                  <Row
                    k="Cap rate, appraisal"
                    v={st.yieldOnGross !== null && gross > 0 ? pct((st.noi / gross) * 100) : "None"}
                  />
                  <Row k="Building area" v={st.totSf ? sf(st.totSf) : "Land only"} />
                  {st.askPsf !== null && <Row k="Asking/sf" v={`$${st.askPsf.toFixed(0)}`} />}
                  {mix && <Row k="Types" v={mix} />}
                  <Row
                    k="On the market"
                    v={monthsOut === 0 ? monthLabel(p.listedM) : `${monthsOut} mo, since ${monthLabel(p.listedM)}`}
                  />
                  {p.cuts > 0 && <Row k="Price cuts" v={`${p.cuts}, quarterly`} />}
                </div>
                  <table className="tbl" style={{ marginTop: 8 }}>
                    <thead>
                      <tr>
                        <th>Property</th>
                        <th>Type</th>
                        <th className="num">Size</th>
                        <th className="num">Occupancy</th>
                        <th className="num" title={TIP.noi}>NOI/yr</th>
                        <th className="num">Appraised value</th>
                        <th className="num" title="Package price split by value today">Share of price</th>
                        <th className="num">Cap rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {st.assets.map((a) => {
                        const shareCap = a.askShare > 0 && !a.land ? (a.noi / a.askShare) * 100 : null;
                        return (
                          <tr key={a.bbl} style={{ cursor: "pointer" }} onClick={() => go(a.bbl)}>
                            <td>{a.address}</td>
                            <td className="dim">{a.land ? CLASS_LABEL.land : CLASS_LABEL[a.cls as keyof typeof CLASS_LABEL] ?? a.cls}{a.floors ? `, ${a.floors} floor${a.floors === 1 ? "" : "s"}` : ""}</td>
                            <td className="num">{a.land ? "" : sf(a.sf)}</td>
                            <td className={"num" + (!a.land && a.occ < 0.7 ? " neg" : "")}>
                              {a.land ? "" : `${(a.occ * 100).toFixed(0)}%`}
                            </td>
                            <td className={"num" + (a.noi <= 0 && !a.land ? " neg" : "")}>
                              {a.land ? "" : usd(a.noi)}
                            </td>
                            <td className="num">{usd(appraisedAt(game, parcels, a.bbl))}</td>
                            <td className="num">{usd(a.askShare)}</td>
                            <td className="num">{shareCap !== null ? pct(shareCap) : ""}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                {p.talks && (
                  <div className="hint" style={{ marginTop: 8 }}>
                    Seller at {usd(p.talks.theirPrice)}{p.talks.final ? ", final" : ""}
                  </div>
                )}
                <div className="btn-row" style={{ marginTop: 8, flexWrap: "wrap", gap: 8 }}>
                  <label className="dim" style={{ display: "flex", alignItems: "center", gap: 8 }}>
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
                    Offer {usd(offer)}, {usd(withClosing(offer))} with closing
                  </button>
                  {p.talks && (
                    <button
                      className="btn btn-buy"
                      disabled={purse < withClosing(p.talks.theirPrice)}
                      onClick={() => acceptStreetBook(p.id)}
                    >
                      Accept {usd(p.talks.theirPrice)}, {usd(withClosing(p.talks.theirPrice))} with closing
                    </button>
                  )}
                  <button className="btn btn-buy" disabled={purse < need} onClick={() => buyStreetBook(p.id)}>
                    Pay asking, {usd(need)} with closing
                  </button>
                </div>
                <div className="hint" style={{ marginTop: 8 }}>
                  Cash only. If the seller takes your offer you pay at once and own all {p.bbls.length} buildings. {purseText(game.cash, purse).replace(/^y/, "Y")}{purse < need ? `, ${usd(need - purse + Math.max(0, -game.cash))} short of the ask with closing costs.` : "."}
                </div>
                </>}
              </div>
            );
          })}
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
        {liveBrokerCalls(game).length === 1 ? "1 off market offer" : `${liveBrokerCalls(game).length} off market offers`} from brokers. View
      </button>}
      <ForSale game={game} parcels={parcels} mine={mine} go={go} />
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
          const raw = rel ? rel.fees : 0;
          // The score halves once you have been quiet long enough to be a
          // story about the past. Read the fade off the engine's own
          // arithmetic — score disagreeing with the raw ledger — rather than
          // keeping a second copy of its window.
          const faded = !!rel && raw !== 0 && score !== raw;
          return { id, name: rel?.name ?? houseBrokerName(game, i), rel, score, faded };
        });
        return (
          <section className="page-section">
            <div className="deal-head">Your standing with brokers</div>
            <div className="hint">
              At {EARLY_FEES} closed deals a broker shows you listings {EARLY_WINDOW_M} mo early, fewer of a type you pass on. Deals count half after a long gap.
            </div>
            <table className="tb mkt-shops">
              <thead><tr><th>Broker</th><th className="n">Deals</th><th>Early listings</th></tr></thead>
              <tbody>
                {shops.map((sh) => {
                  const deals = sh.rel?.fees ?? 0;
                  const odds = sh.score >= EARLY_FEES ? brokerLooks(game, sh.id) : [];
                  // one deal ends the fade, so the count still to go is on the full score
                  const more = Math.max(1, EARLY_FEES - deals);
                  return (
                    <tr key={sh.id}>
                      <td>{sh.name}</td>
                      <td className="n">{deals}{sh.faded ? ", halved" : ""}</td>
                      <td>{sh.score < EARLY_FEES ? `${more} more needed`
                        : odds.length ? odds.map((o) => `${CLASS_LABEL[o.class as keyof typeof CLASS_LABEL] ?? o.class} about ${Math.round(o.odds * 100)}%`).join(", ") : "Yes"}
                        {sh.faded ? ". No recent deals" : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      }

/**
 * LAND (owner, Nov 2026: land "its own tab"). The site finder — vacant lots on
 * the tape and the off-market dirt that pencils — over the land index.
 */
export function LandPage() {
  // the lots with nothing worth building are on For sale: open it on vacant land
  const allLots = () => { showFilters({ ...NO_FILTERS, only: CLASS_LABEL.land }); useStore.getState().setPage("market"); };
  return <div><SiteFinder allLots={allLots} /><RebuildList /><LandValueChart /></div>;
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
/** The land price a foot across the city, as each lot was appraised last January, and at the best ground in it: the spread between them is what "location"
 *  is worth in dollars. */
function* readLandPrices(game: GameState, parcels: ParcelTable): Generator<void, LandPrices> {
  const psf: { psf: number; d: number }[] = [];
  for (const b of Object.keys(parcels)) {
    yield;
    const rec = resolveRec(parcels, game, b);
    if (rec && rec.lotArea > 0) psf.push({ psf: cityAppraisal(game, b).land, d: rec.demandScore });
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
  // (from its first month on, as City, Land reads it: month 0 holds the opening survey, not the market, and with it this page
  // said land had fallen 14% where that one said it had risen 97%)
  const h = (game.econ.history ?? []).slice(1);
  const e = game.econ;

  const land = useReadInTurns("landPrices", game, () => readLandPrices(game, parcels), [game, parcels]);
  const perSf = (v: number) => `${v < 1 ? "under $1" : `$${Math.round(v).toLocaleString()}`} per sf of lot`;
  const late = lateTitle(land, "land prices");
  const psfRow = (k: string, v: (l: LandPrices) => string, more?: { strong?: boolean; title?: string }) =>
    <Row k={k} v={land.got ? v(land.got) : "…"} {...more} late={land.late} title={late ?? more?.title} />;

  // both charts of land (here and City, Land) start at 100 on the first month
  const from = h[0]?.landIdx || e.landIdx || 1;

  // A horizon longer than the history has no figure (playtest M11): it printed +0.0%.
  const yrs = (n: number): number | null => h.length > n ? h[h.length - 1].landIdx / h[h.length - 1 - n].landIdx - 1 : null;
  const yrsRow = (k: string, n: number) => { const v = yrs(n); return <Row k={k} v={v === null ? "None" : `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}%`} bad={v !== null && v < 0} />; };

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
      {h.length < 4 && <div className="hint">Chart available after 5 months.</div>}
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
        <Row k="Land index" v={`${((h[h.length - 1]?.landIdx ?? e.landIdx) / from * 100).toFixed(0)}, start 100`} strong />
        {yrsRow("5 yr", 60)}
        {yrsRow("20 yr", 240)}
        <Row k="As appraised in January" v="" />
        {psfRow("Bottom quartile", (l) => (l.quarter < 1 ? perSf(l.quarter) : `up to ${perSf(l.quarter)}`))}
        {psfRow("Median lot", (l) => perSf(l.middle), { strong: true })}
        {psfRow("Top decile", (l) => `from ${perSf(l.dearest)}`)}
        {psfRow("Best areas", (l) => l.best !== null ? perSf(l.best) : "None", { title: "Average, demand 80 or higher" })}
        {psfRow("Outskirts", (l) => l.outskirts !== null ? perSf(l.outskirts) : "None", { title: "Average, demand 25 or lower" })}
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
  // (asked here, not of the engine, whose answer comes a moment later and reads "nothing set" until then: a tick on any set of
  // criteria not asked about before wiped them all)
  const asks = (b: BuyBox) => !!(b.uses?.length || b.land || (b.minCap ?? 0) > 0 || (b.maxAsk ?? 0) > 0);
  const set = (b: BuyBox) => useStore.getState().setBuyBox(asks(b) ? b : undefined);
  const USES = ["office", "retail", "multifamily", "industrial"] as const;
  const on = asks(box);
  const wants = [...USES.filter((u) => box.uses?.includes(u)).map((u) => CLASS_LABEL[u]), ...(box.land ? ["Land worth building on"] : [])];
  return (
    <section className="page-section">
      <div className="deal-head">Buying criteria</div>
      <div className="mkt-bar">
        <Menu label={wants.length ? wants.join(", ") : "Any type"} items={[
          ...USES.map((u): MenuItem => {
            const sel = box.uses?.includes(u) ?? false;
            return { label: CLASS_LABEL[u], tick: true, on: sel, act: () => set({ ...box, uses: sel ? (box.uses ?? []).filter((x) => x !== u) : [...(box.uses ?? []), u] }) };
          }),
          { label: "Land worth building on", tick: true, on: !!box.land, note: "Lots priced at or below residual land value", act: () => set({ ...box, land: !box.land || undefined }) },
        ]} />
        <label className="buybox-field">Min cap rate
          <input type="number" step="0.25" min="0" max="20" value={box.minCap ?? ""} placeholder="any"
            onChange={(e) => set({ ...box, minCap: e.target.value === "" ? undefined : Number(e.target.value) })} />%
        </label>
        <label className="buybox-field">Max price $
          <input type="number" step="0.5" min="0" value={box.maxAsk ? box.maxAsk / 1e6 : ""} placeholder="any"
            onChange={(e) => set({ ...box, maxAsk: e.target.value === "" ? undefined : Math.round(Number(e.target.value) * 1e6) })} />M
        </label>
        {on && <button type="button" className="btn btn-sm" onClick={() => set({})}>Clear</button>}
      </div>
      <div className="hint">
        {on ? "Matching broker offers you can afford pause the game before they expire."
          : "Broker offers you can afford pause the game before they expire. Set criteria to limit them."}
      </div>
    </section>
  );
}

/** Sales nobody chose to make: the only reasons that earn a chip on the tape. */
const FORCED_REASONS = new Set(["deleverage", "receiver", "fund-life", "maturity"]);
const underPressure = (l: { distress?: boolean; reason?: string }) => !!l.distress || (!!l.reason && FORCED_REASONS.has(l.reason));
function reasonText(r: string): string {
  return r === "merchant" ? "Merchant builder sale"
    : r === "fund-life" ? "Fund liquidation"
      : r === "estate" ? "Estate sale"
        : r === "non-core" ? "Non-core disposition"
          : r === "deleverage" ? "Covenant breach, forced sale"
            : r === "receiver" ? "Bank-owned"
              : r === "maturity" ? "Loan maturity, forced sale"
                : "Owner sale";
}
/** The tag of a sale nobody chose to make. */
const REASON_TAG: Record<string, string> = { deleverage: "Loan in breach", receiver: "Bank-owned", "fund-life": "Fund closing", maturity: "Loan due" };

// ---------------------------------------------------------------- the tape, as a search

type Mine = { bbl: string; ask: number; mine: true; distress: boolean; reason: undefined; sale: NonNullable<Holding["sale"]> };
/** A building in trouble that nobody has listed: its lender has called a foreclosure sale, or its loan is unpaid or shaky. */
type Unlisted = { bbl: string; ask: number; distress: false; reason: undefined; /** starred: only on your shortlist, with no trouble known */ trouble: "sale" | "default" | "risk" | "starred"; owes: number; lender: string; saleM?: number };
type Li = GameState["listings"][number] | Mine | Unlisted;
type Tab = "all" | "distress" | "watch";
type Reach = "any" | "loan" | "bridge" | "cash";
interface Filters { tab: Tab; only: string; reach: Reach; lo: number | null; hi: number | null; cap: number; hood: string; sfMin: number; waltMin: number;
  /** What a right click on a heading set (ui/kit/HeadFilter.tsx), by column. The ends the controls over the table hold are kept there. */
  heads: Record<string, HeadRange> }
const NO_FILTERS: Filters = { tab: "all", only: "all", reach: "any", lo: null, hi: null, cap: 0, hood: "", sfMin: 0, waltMin: 0, heads: {} };
const FILTER_KEY = "bw.market.filters";
const ROW_H = 30, PICTURE_ROW_H = 40;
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
/** Filters another page asked for. For sale stays mounted while hidden (RightPanel.tsx), so it takes them as it is shown again. */
let asked: Filters | null = null;
function showFilters(f: Filters) { saveFilters(f); asked = f; }
function saveFilters(f: Filters) { try { localStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch { /* private mode */ } }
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

/** What a builder can pay for the lot less the price asked; null where nothing is worth building or no price is named. */
export const buildGain = (rec: ParcelRecord, lr: LandRead | undefined, ask: number): number | null => {
  const pay = lr ? payNow(lr) * rec.lotArea : 0;
  return pay > 0 && ask > 0 ? pay - ask : null;
};
/** A heading's range on For sale. The price, the lowest cap rate, size and WALT each have a control over the table: one figure, one
 *  setting, whichever of the two the player used. */
const headOf = (f: Filters, id: string): HeadRange => {
  const r = f.heads[id] ?? NO_RANGE;
  return id === "ask" ? { lo: f.lo, hi: f.hi } : id === "cap" ? { ...r, lo: f.cap || null } : id === "area" ? { ...r, lo: f.sfMin || null } : id === "walt" ? { ...r, lo: f.waltMin || null } : r;
};
const withHead = (f: Filters, id: string, r: HeadRange): Partial<Filters> => {
  const heads = { ...f.heads, [id]: { ...r, lo: null } }, lo = Math.max(0, r.lo ?? 0);
  return id === "ask" ? { lo: r.lo, hi: r.hi } : id === "cap" ? { cap: lo, heads } : id === "area" ? { sfMin: lo, heads } : id === "walt" ? { waltMin: lo, heads } : { heads: { ...f.heads, [id]: r } };
};
/** A list's steps with the figure a heading's filter set between two of them. */
const steps = (of: number[], now: number): number[] => (of.includes(now) ? of : [...of, now].sort((a, b) => a - b));
const OWN_KEY = "bw.market.own";

/** Worked out the first time it is asked for, then kept. */
function once<T>(f: () => T): () => T { let got = false, v: T; return () => { if (!got) { v = f(); got = true; } return v; }; }

/**
 * THE TAPE'S ROWS. The record and the roll in place are read for every listing (the tape is ordered by the income on
 * the ask); the rest of a row only when it is drawn, sorted by or filtered on, because each is a question to the
 * engine: read for all of them at once, a big town's 630 listings asked 7,300 to draw thirty rows.
 */
function readTape(game: GameState, parcels: ParcelTable, list: Li[]) {
  let waiting = false;
  const rows = list.map((li0) => {
    const { value: rec, placeholder: noRec } = withReadStatus(() => resolveRec(parcels, game, li0.bbl));
    if (!rec) { waiting ||= noRec; return null; }
    const worth = once(() => withReadStatus(() => {
      const h = game.holdings[li0.bbl];
      return h ? cityAppraisal(game, h.bbl).v : appraisedAt(game, parcels, li0.bbl);
    }));
    // NOBODY HAS NAMED A PRICE on an unlisted one: its appraisal stands in, for the filters and its running costs
    const off = "trouble" in li0 ? li0 : null;
    const li: Li = off ? { ...off, ask: worth().value } : li0;
    const built = rec.class !== "land" && rec.bldgArea > 0;
    // (each keeps whether the engine had answered: a figure still on its way is drawn as "…", not as a zero)
    const { value: ip, placeholder: noRoll } = withReadStatus(() => (built ? inPlace(rec, game, li.bbl, li.ask) : null));
    // your own at your ask as a buyer reads it, taxes reset: the cap your bids page and Sell desk show
    const own = "mine" in li ? game.holdings[li.bbl] : undefined;
    const { value: ownNoi, placeholder: noOwn } = withReadStatus(() => (own && built && li.ask > 0 && !own.groundLeased ? buyerNoiYr(game, rec, own, li.ask) : null));
    const noi = ownNoi ?? ip?.noi ?? 0;
    const goingIn = built && li.ask > 0 ? (noi / li.ask) * 100 : 0;
    const cap = built && li.ask > 0 ? noi / li.ask : -1;
    const psf = li.ask / Math.max(1, built ? rec.bldgArea : rec.lotArea);
    const yours = "mine" in li;
    const cls = typeName(rec);
    const rr = once(() => withReadStatus(() => (built ? rollRead(ip, game.month, rec, game.econ) : null)));
    const sp = once(() => withReadStatus(() => listingScore(game, rec, li)));
    const dmd = once(() => withReadStatus(() => Math.round(demandNow(game, rec))));
    const cold = once(() => (yours ? null : coldOwner(game, parcels, li.bbl)));
    const land = once(() => (!built && !yours && !off && rec.lotArea > 0 ? { lr: landRead(rec, game.econ), ...landPencils(rec, game.econ, li.ask) } : null));
    const boxed = once(() => !yours && !off && buyBoxSet(game.buyBox) && inBuyBox(game, parcels, li.bbl, li.ask));
    /** why today's cap rate will not last, if it will not (the appraisal's own steps) */
    const why = once(() => (built && noi > 0 && !yours && !off ? capNote(marketValueBridge(game, rec, li.bbl, gradeOf(game, rec), parcels), li.ask) : undefined));
    /** the row's value under a column's key, for the sort */
    const v = (key: string): number | string => {
      switch (key) {
        case "addr": return rec.address;
        case "cls": return cls;
        case "area": return built ? rec.bldgArea : rec.lotArea;
        case "ask": return li.ask;
        case "psf": return psf;
        // an unlisted one has no ask to set against its value: the deepest in debt comes first
        case "vs": return off ? -off.owes / Math.max(1, worth().value) : worth().value > 0 ? li.ask / worth().value - 1 : 0;
        case "noi": return built ? noi : -1;
        case "cap": return built ? cap * 100 : -1;
        case "occ": return built ? (ip?.occ ?? 0) : -1;
        case "rent": return rr().value?.rent ?? -1;
        case "walt": return rr().value?.walt ?? -1;
        case "yr": return built ? (rec.yearBuilt || -1) : -1;
        case "gain": return buildGain(rec, land()?.lr, li.ask) ?? -Infinity;
        case "dmd": return dmd().value;
        default: return sp().value?.score ?? -1;
      }
    };
    /** the figure a heading's filter goes by: the one its cell prints, rounded as it prints it, and none where the cell is empty */
    const fig = (key: string): number | string | null => {
      const r = (x: number | null | undefined, dp: number) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10 ** dp) / 10 ** dp);
      switch (key) {
        case "addr": return rec.address;
        case "ask": return li.ask;
        case "area": return r(built ? rec.bldgArea : rec.lotArea, 0);
        case "psf": return off ? null : r(psf, psf < 100 && !built ? 2 : 0);
        case "vs": return off || !(worth().value > 0) ? null : r((li.ask / worth().value - 1) * 100, 0);
        case "cap": return built && !off && noi > 0 ? r(goingIn, 2) : null;
        case "noi": return built ? r(noi, 0) : null;
        case "occ": return built ? r((ip?.occ ?? 0) * 100, 0) : null;
        case "rent": return r(rr().value?.rent, 2);
        case "walt": return r(rr().value?.walt, 1);
        case "yr": return built && rec.yearBuilt ? rec.yearBuilt : null;
        case "gain": return buildGain(rec, land()?.lr, li.ask);
        case "dmd": return dmd().value;
        default: return sp().value?.score ?? null;
      }
    };
    return {
      li, off, rec, cls, built, ip, noi, goingIn, cap, psf, yours, v, fig,
      get worth() { return worth().value; }, get noWorth() { return worth().placeholder; },
      get rr() { return rr().value; }, get sp() { return sp().value; },
      noRoll: noRoll || noOwn, get noRent() { return noRoll || rr().placeholder; }, get noScore() { return sp().placeholder; },
      /** the location's demand, null until the engine has answered */
      get dmd() { return dmd().placeholder ? null : dmd().value; },
      get cold() { return cold(); }, get land() { return land(); }, get boxed() { return boxed(); }, get why() { return why(); },
      hood: rec.districtName ?? rec.district,
    };
  }).filter((x): x is NonNullable<typeof x> => !!x);
  return { rows, waiting };
}
/** Everything a drawn row shows, asked for now. */
function askRow(r: TapeRead): void { void r.rr; void r.worth; void r.dmd; void r.sp; void r.cold; void r.land; void r.boxed; void r.why; }

/** The heads of the Distressed tab, in the order trouble runs: for sale, called for sale, unpaid, shaky. */
const GROUPS = [
  { t: "For sale now", tip: "Motivated sellers, banks and lenders" },
  { t: "Foreclosure sales", tip: "Announced July, closed August. If the bank is not outbid, it takes title and lists the building" },
  { t: "Loans in default, not listed", tip: "Owner still holds title and may accept an offer" },
  { t: "Loans at risk, not listed", tip: "On the lender's watchlist, still paying" },
];
const groupOf = (li: Li): number => ("trouble" in li ? { sale: 1, default: 2, risk: 3, starred: 4 }[li.trouble] : 0);

/**
 * MARKET › FOR SALE: ONE SHEET (owner, 2026-12-23). Everything for sale is in
 * one table, distressed or not, with a tag on each sale nobody chose. Its tabs
 * are the whole list, the distressed part of it with the buildings heading the
 * same way under it, and your shortlist. The filters are one row, the rest
 * under More; the table scrolls on its own with the header pinned.
 */
function ForSale({ game, parcels, mine, go: open }: { game: GameState; parcels: ParcelTable; mine: Mine[]; go: (bbl: string) => void }) {
  useNativeReads();
  const lens = useStore((s) => s.lens);
  const setLens = useStore((s) => s.setLens);
  const callsOff = useStore((s) => !!s.game!.brokersOff);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [F, setF0] = useState<Filters>(loadFilters);
  useEffect(() => { if (asked) { setF0(asked); asked = null; } }, []);
  const setF = (patch: Partial<Filters>) => setF0((f) => { const n = { ...f, ...patch }; saveFilters(n); return n; });
  // the tabs are places, not filters: clearing keeps you where you are
  const clear = () => setF({ ...NO_FILTERS, tab: F.tab });
  const { rows: listed, waiting: waitListed } = useMemo(() => readTape(game, parcels, [...game.listings, ...mine]), [nativeReadsVersion(), game, parcels, mine]);
  const distressTab = F.tab === "distress";
  // THE ONES NOBODY HAS LISTED, read only while their tab is open: a foreclosure called, then loans unpaid, then
  // loans the lender is watching. One building once, and none that is for sale or yours.
  const { rows: unlisted, waiting: waitUnlisted } = useMemo(() => {
    if (!distressTab) return { rows: [], waiting: false };
    const seen = new Set<string>([...game.listings.map((l) => l.bbl), ...Object.keys(game.holdings)]);
    const out: Unlisted[] = [];
    const add = (u: Omit<Unlisted, "ask" | "distress" | "reason">) => { if (!seen.has(u.bbl)) { seen.add(u.bbl); out.push({ ...u, ask: 0, distress: false, reason: undefined }); } };
    for (const f of game.bankFcls ?? []) add({ bbl: f.bbl, trouble: "sale", owes: f.debt, lender: f.lender, saleM: f.saleM });
    const loans = Object.values(game.cityLoans ?? {});
    for (const l of loans) if (l.status === "workout") add({ bbl: l.bbl, trouble: "default", owes: l.balance, lender: l.lender });
    for (const l of loans) if (l.status === "watch") add({ bbl: l.bbl, trouble: "risk", owes: l.balance, lender: l.lender });
    return readTape(game, parcels, out);
  }, [nativeReadsVersion(), game, parcels, distressTab]);
  const forced = listed.filter((r) => underPressure(r.li));
  const starred = listed.filter((r) => !r.yours && game.watch?.includes(r.li.bbl));
  // every building you starred and do not own: the ones nobody is selling are read only while their tab is open
  const unsold = useMemo(() => { const sale = new Set(game.listings.map((l) => l.bbl)); return (game.watch ?? []).filter((b) => !sale.has(b) && !game.holdings[b]); }, [game]);
  const { rows: offMarket, waiting: waitOff } = useMemo(() => (F.tab === "watch" ? readTape(game, parcels, unsold.map((bbl): Unlisted => ({ bbl, ask: 0, distress: false, reason: undefined, trouble: "starred", owes: 0, lender: "" }))) : { rows: [], waiting: false }),
    [nativeReadsVersion(), game, parcels, F.tab, unsold]);
  const watched = [...starred, ...offMarket], letters = F.tab === "watch" ? lettersTo(game).length : 0;
  const waiting = waitListed || waitUnlisted || waitOff;
  const rows = distressTab ? [...forced, ...unlisted] : F.tab === "watch" ? watched : listed;
  // ONLY THE ROWS IN VIEW ARE DRAWN (rule 8): every row is ROW_H tall, so the
  // scroll offset says which ones show; padding rows keep the scrollbar honest.
  const [top, setTop] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [cmp, setCmp] = useState(false);
  const [ownOpen, setOwnOpen] = useState(() => { try { return localStorage.getItem(OWN_KEY) === "1"; } catch { return false; } });
  const foldOwn = () => { setOwnOpen(!ownOpen); try { localStorage.setItem(OWN_KEY, ownOpen ? "0" : "1"); } catch { /* storage blocked */ } };
  const [more, setMore] = useState(() => F.reach !== "any" || !!F.hood || F.sfMin > 0 || F.waltMin > 0);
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
      // "With bank loan" leaves bridge loans out; "With any loan" lets the least any desk takes count
      const c = cashToClose(game, parcels, r.li.bbl, r.li.ask);
      m.set(r.li.bbl, ((F.reach === "bridge" ? c.loan : c.bankLoan) ?? Infinity) <= purse);
    }
    return { m, purse };
  }, [nativeReadsVersion(), F.reach, F.tab, listed, unlisted, offMarket, game, parcels]);
  const hoods = useMemo(() => [...new Set(listed.map((r) => r.hood))].sort(), [nativeReadsVersion(), listed]);
  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.cls] = (counts[r.cls] ?? 0) + (r.yours ? 0 : 1);
  // THE CAP FILTER LEAVES DISTRESS ALONE: an empty building has no cap rate, and most of what banks sell is half empty
  // (Distressed keeps a cap rate of its own: the one set by a right click on its heading there.) A list of lots goes by its own columns.
  const lots = F.only === CLASS_LABEL.land;
  const all = lots ? LOT_COLS : MARKET_COLS, own0 = (id: string) => (id === "cap" && distressTab ? "capForced" : id);
  const ranges = [{ id: "addr" }, ...all].filter((c) => c.id !== "cls").map((c) => ({ id: c.id, r: headOf(F, own0(c.id)) })).filter((x) => rangeOn(x.r));
  const keep = (r: TapeRead, cap = true) =>
    (F.only === "all" || r.cls === F.only)
    && (!reach || reach.m.get(r.li.bbl) === true)
    && (!F.hood || r.hood === F.hood)
    && ranges.every((x) => (x.id === "cap" && !cap) || inRange(r.fig(x.id), x.r));
  const shown = rows.filter((r) => keep(r)).sort((a, b) => {
    if (distressTab && groupOf(a.li) !== groupOf(b.li)) return groupOf(a.li) - groupOf(b.li);
    if (sort) {
      const x = a.v(sort.key), y = b.v(sort.key);
      const c = typeof x === "string" || typeof y === "string" ? String(x).localeCompare(String(y)) : (x as number) - (y as number);
      if (c !== 0) return c * sort.dir;
    }
    // Distress reads deepest discount first, then deepest in debt.
    if (distressTab) return (a.v("vs") as number) - (b.v("vs") as number);
    // on the shortlist, what you can buy today comes before what nobody is selling
    if (!a.off !== !b.off) return a.off ? 1 : -1;
    // THE DEFAULT IS STILL THE WAY A BUYER READS A TAPE: income first, best
    // going-in yield at the top, then the dirt by price per foot.
    if (F.only === CLASS_LABEL.land) { const x = a.v("gain") as number, y = b.v("gain") as number; return x === y ? a.psf - b.psf : y - x; }
    return a.built === b.built ? (a.built ? b.cap - a.cap : a.psf - b.psf) : (a.built ? -1 : 1);
  });
  // (the order is kept as it stands when a row is opened: Next and Previous on the building go through it)
  const order = useRef<string[]>([]);
  order.current = shown.filter((r) => !r.yours).map((r) => r.li.bbl);
  const go = useCallback((bbl: string) => { keepOrder(useStore.getState().game!, order.current); open(bbl); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** forced sales the cap filter alone keeps off the whole list, said out loud beside the count: Distressed shows them */
  const missed = F.tab === "all" && ranges.some((x) => x.id === "cap") ? forced.filter((r) => keep(r, false) && !keep(r)).length : 0;
  // each building's picture before its address, where the window has the height for it; a list of lots has none
  const drawn3d = usePictures(), roomy = useMedia("(min-width: 1440px) and (min-height: 860px)");
  const pics = drawn3d && roomy && !lots;
  const rowH = pics ? PICTURE_ROW_H : ROW_H;
  // The table's lines: the rows, and on Distressed a head over each group. Every line is `rowH` tall.
  // Yours come after everyone else's, under one line that folds shut.
  const lines: (TapeRead | { g: number; n: number } | { own: number })[] = [];
  let g = -1;
  const own = shown.filter((r) => r.yours);
  for (const r of shown) {
    if (r.yours) continue;
    if (distressTab && groupOf(r.li) !== g) { g = groupOf(r.li); const at = g; lines.push({ g, n: shown.filter((x) => groupOf(x.li) === at).length }); }
    lines.push(r);
  }
  if (own.length) { lines.push({ own: own.length }); if (ownOpen) lines.push(...own); }
  const from = Math.max(0, Math.floor(top / rowH) - 4);
  const to = Math.min(lines.length, from + Math.ceil(viewH / rowH) + 8);
  // the rows about to scroll in are asked for ahead of time, once the ones in view are drawn
  // (in the page's spare moments: with the page's own engine each question is answered on the spot, on this thread)
  useEffect(() => {
    const near = lines.slice(Math.max(0, from - 30), to + 30).filter((x): x is TapeRead => "li" in x);
    let i = 0, id = 0;
    const some = (d: IdleDeadline) => {
      while (i < near.length && d.timeRemaining() > 4) askRow(near[i++]);
      if (i < near.length) id = requestIdleCallback(some);
    };
    id = requestIdleCallback(some);
    return () => cancelIdleCallback(id);
  });
  const pad = from * rowH, padEnd = (lines.length - to) * rowH;
  // side by side in the order they were starred, three at most
  const compared = useMemo(() => (game.watch ?? []).map((b) => listed.find((r) => !r.yours && r.li.bbl === b)).filter((r) => !!r).slice(0, 3), [listed, game.watch]);
  // CLICK A DOT, FIND ITS ROW: scroll the tape to it and light it
  const pick = (bbl: string) => {
    const i = lines.findIndex((r) => "li" in r && r.li.bbl === bbl);
    if (i >= 0 && scrollRef.current) scrollRef.current.scrollTop = Math.max(0, i * rowH - 3 * rowH);
    setHover(bbl);
  };
  const tucked = (F.reach !== "any" ? 1 : 0) + (F.hood ? 1 : 0) + (F.sfMin > 0 ? 1 : 0) + (F.waltMin > 0 ? 1 : 0);
  const filtered = F.only !== "all" || ranges.length > 0 || tucked > 0;
  const cols = useColumns("market", MARKET_COLS), lotCols = useColumns("market-lots", LOT_COLS);
  const of = lots ? lotCols : cols;
  const draws = (lots ? LOT_COLS : MARKET_COLS).filter((c) => of.has(c.id));
  const drawn = draws.map((c) => c.id).join(" ");   // a string: a row is drawn again only when it changes
  const heads: Col[] = [{ id: "addr", label: "Property" }, ...draws];
  const opts = ["all", ...TYPES, CLASS_LABEL.land].filter((k) => k === "all" || k in counts || F.only === k);
  // a right click on any heading filters by it; a range the controls above the table do not show is a tag under them
  const headCols: HeadCol[] = [{ id: "addr", label: "Property" }, ...all].map((c: Col): HeadCol => (c.id === "cls"
    ? { id: "cls", label: c.label, pick: { all: "All types", of: opts.slice(1), now: F.only === "all" ? null : F.only, set: (v) => setF({ only: v ?? "all" }) } }
    : { id: c.id, label: c.label, unit: c.unit, plain: c.plain, text: !c.num }));
  const hf = useHeadFilter(headCols, (id) => headOf(F, own0(id)), (id, r) => { setF(withHead(F, own0(id), r)); setTop(0); if (scrollRef.current) scrollRef.current.scrollTop = 0; },
    (id) => { const r = headOf(F, own0(id)); return id === "ask" ? NO_RANGE : (id === "cap" && !distressTab && !lots) || (more && (id === "area" || id === "walt")) ? { ...r, lo: null } : r; });
  const tabs: [Tab, string, number, string][] = [
    ["all", "For sale", listed.length - mine.length, "All listings but yours"],
    ["distress", "Distressed", forced.length, "Forced sales and troubled loans"],
    ["watch", "Shortlist", starred.length + unsold.length, "Buildings you starred"],
  ];
  return (
    <>
      {/* ONE LINE: which list, then what finds a building in it; the rare controls are in the menus at its end */}
      <div className="mkt-bar">
        <div className="mkt-chips" role="group" aria-label="List">
          {tabs.map(([k, label, n, tip]) => (
            <button key={k} type="button" title={tip} className={"mkt-tab" + (F.tab === k ? " on" : "")} aria-pressed={F.tab === k}
              onClick={() => { setF({ tab: k }); setTop(0); if (scrollRef.current) scrollRef.current.scrollTop = 0; }}>
              {label} <span className="mono">{waitListed ? "…" : n}</span></button>
          ))}
        </div>
        <select aria-label="Type" className={"mkt-type" + (F.only !== "all" ? " mkt-set" : "")} value={F.only} onChange={(e) => setF({ only: e.target.value })}>
          {opts.map((k) => (
            <option key={k} value={k}>{k === "all" ? "All types" : `${k}, ${counts[k] ?? 0}`}</option>
          ))}
        </select>
        <span className="mkt-field">
          <MoneyBox key={`lo${F.lo}`} v={F.lo} set={(n) => setF({ lo: n })} place="Min $" label="Min price" />
          <MoneyBox key={`hi${F.hi}`} v={F.hi} set={(n) => setF({ hi: n })} place="Max $" label="Max price" />
        </span>
        {!distressTab && !lots && <select aria-label="Min cap rate" className={F.cap ? "mkt-set" : undefined} value={F.cap} onChange={(e) => setF({ cap: +e.target.value })}>
          {steps([0, 5, 6, 7, 8, 9, 10], F.cap).map((c) => <option key={c} value={c}>{c ? `Cap rate ${c}% and up` : "Any cap rate"}</option>)}
        </select>}
        <button type="button" className={"btn btn-sm" + (more || tucked ? " btn-on" : "")} aria-expanded={more} onClick={() => setMore(!more)}
          >{more ? "Fewer filters" : "More filters"}{tucked ? ` (${tucked})` : ""}</button>
        <span className="controls-end mkt-end">
          <span className="mkt-fcount">
            {missed > 0 && <><button type="button" className="pf-link" onClick={() => setF({ tab: "distress" })}>{missed} distressed hidden</button>, </>}
            {filtered && <><b className="mono">{shown.length - own.length}</b> of {waiting ? "…" : rows.filter((r) => !r.yours).length}</>}
            {filtered && <button type="button" className="pf-link mkt-clear" onClick={clear}>Clear</button>}
          </span>
          {letters > 0 && <WriteOwners n={letters} />}
          {F.tab === "watch" && starred.length >= 2 && (
            <button type="button" className={"btn btn-sm" + (cmp ? " btn-on" : "")} aria-pressed={cmp} onClick={() => setCmp(!cmp)}
              title={starred.length > 3 ? "Compares the first 3 starred" : undefined}>
              Compare {compared.length}{starred.length > 3 ? ` of ${starred.length}` : ""}</button>
          )}
          <ColumnsMenu of={of} />
          <Menu label="More" items={[
            { label: "Highlight on map", tick: true, on: lens === "listings", act: () => setLens(lens === "listings" ? "none" : "listings") },
            { label: "Broker calls", tick: true, on: !callsOff, act: () => useStore.getState().changeGame({ brokersOff: !callsOff }) },
          ]} />
        </span>
      </div>
      {more && <div className="mkt-bar">
        <select aria-label="Affordable" className={F.reach !== "any" ? "mkt-set" : undefined} value={F.reach} onChange={(e) => setF({ reach: e.target.value as Reach })}>
          <option value="any">Any funding</option>
          <option value="loan">Affordable with a bank loan</option>
          <option value="bridge">Affordable with any loan, bridge included</option>
          <option value="cash">Affordable all cash, with closing costs</option>
        </select>
        {reach && <span className="dim mkt-legend">{usd(reach.purse)} cash and credit</span>}
        <select aria-label="Area" className={F.hood ? "mkt-set" : undefined} value={F.hood} onChange={(e) => setF({ hood: e.target.value })}>
          <option value="">Any area</option>
          {hoods.map((h) => <option key={h} value={h}>{h}</option>)}
        </select>
        <select aria-label="Min size" className={F.sfMin ? "mkt-set" : undefined} value={F.sfMin} onChange={(e) => setF({ sfMin: +e.target.value })}>
          {steps([0, 5000, 10000, 25000, 50000, 100000], F.sfMin).map((v) => <option key={v} value={v}>{v ? `${sf(v)} and up` : "Any size"}</option>)}
        </select>
        <select aria-label="Min WALT" title={glossFor("WALT")} className={F.waltMin ? "mkt-set" : undefined} value={F.waltMin} onChange={(e) => setF({ waltMin: +e.target.value })}>
          {steps([0, 1, 2, 3, 5, 7], F.waltMin).map((v) => <option key={v} value={v}>{v ? `WALT ${v} yr and up` : "Any WALT"}</option>)}
        </select>
        <span className="dim mkt-legend">Right click a heading to filter its column</span>
      </div>}
      {hf.tags}{hf.card}
      {lens === "listings" && <MiniMap parcels={parcels} shown={shown} hover={hover} onHover={setHover} onPick={pick} />}
      {cmp && F.tab === "watch" && starred.length >= 2 && <Compare game={game} parcels={parcels} rows={compared} go={(bbl) => { keepOrder(game, compared.map((r) => r.li.bbl)); open(bbl); }} close={() => setCmp(false)} />}
      <div className="mkt-scroll" ref={scrollRef}
        onScroll={(e) => setTop((e.target as HTMLElement).scrollTop)}>
        <table className={"tbl mkt-tape" + (pics ? " mkt-pics" : "")}>
          <thead>
            <tr>
              {heads.map((c) => {
                const on = sort?.key === c.id;
                return (
                  <th key={c.id} className={(c.num ? "num" : "") + " th-sort" + (on ? " th-sort-on" : "")} {...hf.th(c.id, c.tip)}
                    onClick={() => setSort(on ? { key: c.id, dir: sort!.dir === 1 ? -1 : 1 } : { key: c.id, dir: c.desc ? -1 : 1 })}>
                    {c.label}{on ? (sort!.dir === 1 ? " ▲" : " ▼") : ""}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pad > 0 && <tr className="mkt-pad" aria-hidden style={{ height: pad }} />}
            {lines.slice(from, to).map((r) => "li" in r
              ? <TapeRow key={r.li.bbl} r={r} game={game} go={go} cols={drawn} onHover={setHover} lit={hover === r.li.bbl} pics={pics} />
              : "own" in r ? <tr key="own" className="mkt-group"><td colSpan={heads.length}><button type="button" className="pf-link" aria-expanded={ownOpen} onClick={foldOwn}>{ownOpen ? "Hide" : "Show"} your listings, {r.own}</button></td></tr>
              : <tr key={`g${r.g}`} className="mkt-group"><td colSpan={heads.length} title={GROUPS[r.g].tip}>{GROUPS[r.g].t}, {r.n}</td></tr>)}
            {padEnd > 0 && <tr className="mkt-pad" aria-hidden style={{ height: padEnd }} />}
            {shown.length === 0 && <tr><td colSpan={heads.length} className="dim mkt-none">{waiting ? "…" : filtered ? "None match" : F.tab === "watch" ? "No buildings on your shortlist" : "None for sale this month"}{filtered ? ". " : ""}{filtered && <button type="button" className="pf-link" onClick={clear}>Clear filters</button>}{!waiting && !filtered && F.tab !== "watch" && <>. <button type="button" className="pf-link" onClick={() => useStore.getState().setPage("buildings")}>Offer on any building</button></>}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}


type TapeRead = ReturnType<typeof readTape>["rows"][number];
/** One line of the tape. Memoised on its read and the month, so a filter that
 *  keeps a row on screen does not draw it again. */
const TapeRow = memo(function TapeRow({ r, game, go, cols, onHover, lit, pics }: { pics: boolean; r: TapeRead; game: GameState; go: (bbl: string) => void; /** the columns drawn, in order */ cols: string; onHover: (bbl: string | null) => void; lit: boolean }) {
        useNativeReads();
        const { li, off, rec, built, ip, noi, goingIn, yours } = r;
        const h = yours ? game.holdings[li.bbl] : null;
        const cold = r.cold;   // the owner who will not sell to you, by name
        const listing = "mine" in li || "trouble" in li ? undefined : li;
        const sale = listing?.reason === "receiver" ? bankSale(listing) : null;
        const reason = sale === "failed" ? `${listing?.receiverFor ?? "The owner"} failed, buildings being sold`
          : sale === "behind" ? "Loan delinquent, lender sale" : sale === "wound up" ? `Liquidation, ${listing?.receiverFor ?? "its investors"}` : li.reason && reasonText(li.reason);
        // what is owed against what it is worth today: how hard the owner is pressed
        const debt = off && off.trouble !== "starred" && `Owes ${off.lender} ${usd(off.owes)}${!r.noWorth && r.worth > 0 ? `, ${Math.round((off.owes / r.worth) * 100)}% of its ${usd(r.worth)} appraisal` : ""}`;
        const early = listing?.earlyUntilM !== undefined ? Math.max(0, listing.earlyUntilM - game.month) : 0;
        const half = listing?.halfBuilt;
        /* IS IT WORTH BUILDING ON: the trade's own residual (landRead: what a builder can pay for this lot after cost and
            margin at today's rents) set against the ask, the same test the buy box applies. Most lots
            are not: that is no tag of its own but the Residual/sf column, and the row's hover. */
        const pays = r.land ? payNow(r.land.lr) : 0, to = r.land && buildNow(r.land.lr);
        // to the cent on cheap land, where whole dollars read as the same price
        const gain = half ? null : buildGain(rec, r.land?.lr, li.ask);
        const per = (v: number) => `$${v.toFixed(pays < 100 ? 2 : 0)}`;
        const lotSays = !r.land || half ? "" : pays <= 0 ? "Not worth building on at current rents"
          : `Residual land value ${per(pays)} per lot sf${to ? ` for ${to.floors} floor${to.floors === 1 ? "" : "s"} of ${CLASS_LABEL[to.use as keyof typeof CLASS_LABEL]?.toLowerCase() ?? to.use}` : ""}. Asking ${per(r.land.askPsf)}, ${per(r.land.askPsf * (1 + closingCosts(game, li.ask, 1) / li.ask))} with closing costs`;
        const cityLandmark = game.landmarks?.[li.bbl] !== undefined;
        // ONE TAG A ROW, the rest under "+2" (DECLUTTER rule 4), worst first. RED, A LENDER IS SELLING; AMBER, THE OWNER IS
        // PRESSED; GREY, NOT FOR SALE YET. An ordinary reason for selling rides in the row's hover (cleanup plan §3).
        const tags: Warn[] = [];
        const tag = (label: string, chip: string, tip?: string) => tags.push({ label, chip, tip });
        if (li.reason && FORCED_REASONS.has(li.reason)) tag(sale === "failed" ? "Owner failed" : sale === "behind" ? "Lender sale" : sale === "wound up" ? "Liquidation" : REASON_TAG[li.reason], sale ? "chip-distress" : "chip-pressed", sale === "taken" ? `${listing?.receiverFor ?? "A bank"} foreclosed and is selling` : reason || undefined);
        if (off?.trouble === "starred") tag("Not for sale", "chip-cold");
        else if (off) tag(off.trouble === "sale" ? `Sale ${monthLabel(off.saleM!)}` : off.trouble === "default" ? "Default" : "At risk", "chip-cold", debt || undefined);
        if (cold) tag("Asking price only", "chip-cold", `After your past dealings, ${cold} takes no less from you`);
        if (early > 0) tag("First look", "chip-listed", `First look from ${listing?.quietFrom ?? game.brokerRel?.[listing?.via ?? ""]?.name ?? "a broker"}. Exclusive for ${early} mo.`);
        if (r.land?.pencils && !half) tag("Worth building", "chip-pencils", `${lotSays}.`);
        // (after the first look, which runs out)
        if (li.distress && !(li.reason && FORCED_REASONS.has(li.reason))) tag("Motivated", "chip-pressed", reason || "Motivated seller");
        // a landmark is flagged on the listing, not first found at the demolish button (owner, 2026-12-12)
        if (cityLandmark) tag(HISTORIC, "chip-landmark", HISTORIC_STOPS);
        else if (game.landmarkCalendar?.[li.bbl]) tag("Historic landmark vote", "chip-landmark", "If it passes, no demolition, enlargement or conversion.");
        if (half) tag(`Half-built, ${Math.round(half.progress * 100)}% complete`, "", `${usd(half.costToComplete)} to finish`);
        if (r.boxed) tag("Match", "chip-pencils", "Meets your buying criteria");
        const nodes: Record<string, () => React.ReactNode> = {
          cls: () => <td key="cls">{r.cls}</td>,
          area: () => <td key="area" className="num">{Math.round(built ? rec.bldgArea : rec.lotArea).toLocaleString("en-US")}</td>,
          ask: () => <td key="ask" className="num" title={off ? "Not listed" : undefined}>{off ? "" : usd(li.ask)}</td>,
          psf: () => <td key="psf" className="num">{off ? "" : r.land && r.psf < 100 ? `$${r.psf.toFixed(2)}` : "$" + Math.round(r.psf).toLocaleString("en-US")}</td>,
          vs: () => {
            if (off) return <td key="vs" className="num dim" title={debt || undefined}>{!debt ? "" : r.noWorth ? "…" : r.worth > 0 ? `owes ${Math.round((off.owes / r.worth) * 100)}%` : ""}</td>;
            if (r.noWorth) return <td key="vs" className="num">…</td>;
            // under the appraisal is a gain; over it is the usual ask, and plain (DECLUTTER rule 5)
            const p = r.worth > 0 ? Math.round((li.ask / r.worth - 1) * 100) : null;
            return <td key="vs" className="num" style={p !== null && p <= -3 ? { color: "var(--pos)" } : undefined}
              title={p === null ? "No appraisal" : `Appraised at ${usd(r.worth)}`}>{p === null ? "" : `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}%`}</td>;
          },
          gain: () => <td key="gain" className={"num" + (gain !== null && gain > 0 ? " pos" : "")} title={gain === null ? lotSays || undefined : `${lotSays}. ${(pays * rec.lotArea / li.ask).toFixed(2)}x asking`}>{gain === null ? (r.land ? "None" : "") : usdSigned(gain)}</td>,
          noi: () => <td key="noi" className="num">{r.noRoll ? "…" : built ? (off ? "~" : "") + usd(noi) : ""}</td>,
          // A YIELD NEEDS INCOME. An empty building with a tax bill printed "-14.80%", which is not a cap rate anybody quotes.
          cap: () => <td key="cap" className="num" title={built && !r.noRoll && noi <= 0 ? "OpEx and taxes exceed income" : why}>
            {r.noRoll ? "…" : off ? "" : built ? (noi > 0 ? goingIn.toFixed(2) + "%" : "negative") : ""}{why && <span className="mkt-note">*</span>}
          </td>,
          // THE BUILDING'S OCCUPANCY off the roll the deed conveys (Listing.roll), not the class model's
          occ: () => <td key="occ" className={"num" + (ip?.disclosed ? "" : " dim")} title={!built ? undefined : ip?.disclosed ? "Rent roll" : "Estimate"}>
            {r.noRoll ? "…" : built ? (ip?.disclosed ? "" : "~") + ((ip?.occ ?? 0) * 100).toFixed(0) + "%" : ""}
          </td>,
          rent: () => <td key="rent" className="num" title={r.noRent || r.rr || !built ? undefined : "No leases"}>{r.noRent ? "…" : r.rr ? "$" + r.rr.rent.toFixed(2) : ""}</td>,
          walt: () => {
            if (r.noRent) return <td key="walt" className="num">…</td>;
            const rr = r.rr;
            return <td key="walt" className="num" title={!built ? undefined : rr?.walt != null ? (rec.class === "multifamily" || (rec.mix?.multifamily ?? 0) > 0 ? "Commercial leases only. Apartments lease yearly" : undefined) : rr ? "Apartments lease yearly" : "No leases"}>{rr?.walt != null ? <span className={rr.walt < 0.05 ? "mkt-under" : undefined}>{leaseYears(rr.walt)}</span> : ""}</td>;
          },
          yr: () => <td key="yr" className="num">{built && rec.yearBuilt ? rec.yearBuilt : ""}</td>,
          dmd: () => <td key="dmd" className="num">{r.dmd ?? "…"}</td>,
          // THE ONE NUMBER (owner, 2026-11-18): what a tenant shops on, the address and the building blended
          // (value.ts overallScore), with the building's letter beside it and the parts on hover.
          score: () => {
            const sp = r.sp;
            if (!sp || r.noScore) return <td key="score" className="num">…</td>;
            return <td key="score" className="num" title={scoreTitle(sp)}>
              {sp.score}{sp.building && <span className="dim" style={{ marginLeft: 4 }}>{sp.building.grade}</span>}
            </td>;
          },
        };
        const why = r.why;
        return (
          <tr key={li.bbl} onClick={() => go(li.bbl)} data-bbl={li.bbl}
              onMouseEnter={() => onHover(li.bbl)} onMouseLeave={() => onHover(null)}
              onKeyDown={(e) => { if (e.key === "Enter") go(li.bbl); }}
              tabIndex={0}
              title={off ? `${rec.address}${debt ? `. ${debt}` : ""}`
                : `${rec.address}${reason ? `. ${reason}` : li.distress ? ". Motivated seller" : ""}${lotSays ? `. ${lotSays}` : ""}`}
              className={(yours ? "row-mine" : "") + (lit ? " mkt-lit" : "") || undefined}>
              <td>
                {pics && (built || half ? <BuildingPicture bbl={li.bbl} w={56} h={38} patient /> : <span className="bld-pic" />)}
                {!yours && <Star bbl={li.bbl} />}
                {rec.address}
                {/* THE ADDRESS, THEN THE TAGS: ahead of it, one tag alone pushed it out of the cell */}
                {yours && <span className="chip">Owned</span>}
                {tags.length > 0 && <OneWarning of={tags} />}
                {yours && h?.sale?.bids && h.sale.bids.length > 0 && (
                  <span className="dim"> {h.sale.bids.length} bid{h.sale.bids.length === 1 ? "" : "s"}, best {usd(h.sale.bids[0].price)}</span>
                )}
                {yours && h?.sale?.offer && !(h.sale.bids && h.sale.bids.length) && (
                  <span className="dim"> {usd(h.sale.offer.price)} offered</span>
                )}
                {yours && h?.sale && !h.sale.offer && !(h.sale.bids && h.sale.bids.length) && (
                  <span className="dim">
                    {" "}For sale since {monthLabel(h.sale.listedM)}, no bids
                  </span>
                )}
              </td>
              {cols.split(" ").map((c) => nodes[c]?.())}
            </tr>
        );
}, (a, b) => a.r === b.r && a.game === b.game && a.lit === b.lit && a.cols === b.cols && a.pics === b.pics);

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
        b.globalAlpha = 0.22; b.fillStyle = css.getPropertyValue("--text-3").trim() || "#888";
        for (const [x, y] of base.pts) b.fillRect(x - 0.5, y - 0.5, 1, 1);
      }
      gr = ground.current = {
        key: base, theme, dpr, c: bg,
        ink: { teal: css.getPropertyValue("--teal").trim() || "#2f7a72", gold: css.getPropertyValue("--accent").trim() || "#b8892c", ring: css.getPropertyValue("--surface-1").trim() || "#fff" },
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
      onMouseMove={(e) => onHover(near(e))} onMouseLeave={() => onHover(null)}
      onClick={(e) => { const b = near(e); if (b) onPick(b); }} />
  );
}

/**
 * SIDE BY SIDE (§1c). Two or three starred buildings in columns, the better
 * figure in each row marked. Income, cap, occupancy and WALT are the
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
    { k: "Asking price", v: (x) => x.r.li.ask, f: usd, best: -1 },
    { k: "Cap rate", v: (x) => (x.r.built && x.r.noi > 0 ? x.r.goingIn : null), f: (n) => `${n.toFixed(2)}%`, best: 1, note: (x) => x.note },
    { k: "NOI/yr", v: (x) => (x.r.built ? x.r.noi : null), f: usd, best: 1, title: TIP.noi },
    { k: "Occupancy", v: (x) => (x.r.built && x.r.ip ? x.r.ip.occ : null), f: (n) => `${Math.round(n * 100)}%`, best: 1 },
    { k: "WALT", v: (x) => x.r.rr?.walt ?? null, f: leaseYears, best: 1, title: "Commercial leases only" },
    { k: "Rent vs market", v: (x) => (x.m.inPlaceRent !== null && x.m.marketOnLet ? x.m.inPlaceRent / x.m.marketOnLet - 1 : null), f: (n) => `${n >= 0 ? "+" : "−"}${Math.abs(Math.round(n * 100))}%`, best: 0 },
    { k: "Cash to close", v: (x) => x.c.usual ?? x.c.loan ?? x.c.cash, f: usd, best: -1, title: "With the cheapest loan, or all cash if none" },
    { k: "Score", v: (x) => (x.r.sp ? x.r.sp.score : null), f: (n) => `${Math.round(n)}`, best: 1, title: "Location and building, 0 to 100" },
    { k: "Location", v: (x) => (x.r.sp ? x.r.sp.location : null), f: (n) => `${Math.round(n)}`, best: 1 },
  ];
  return (
    <section className="mkt-cmp" aria-label="Compare the shortlist">
      <div className="mkt-cmp-grid" style={{ gridTemplateColumns: `140px repeat(${cols.length}, minmax(0, 1fr))` }}>
        <div className="mkt-cmp-corner"><button type="button" className="pf-link" onClick={close}>Close</button></div>
        {cols.map((x) => (
          <div key={x.r.li.bbl} className="mkt-cmp-h">
            <b title={x.r.rec.address}>{x.r.rec.address}</b>
            <span className="dim">{x.r.cls}, {x.r.hood}</span>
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
              return <div key={l.k + i} title={note} className={"mkt-cmp-v mono" + (best !== null && v === best ? " best" : "")}>{v === null ? "" : l.f(v)}{note && <span className="mkt-note">*</span>}</div>;
            }),
          ];
        })}
        <div />
        {cols.map((x) => (
          <div key={"go" + x.r.li.bbl} className="mkt-cmp-go"><button type="button" className="btn btn-sm" onClick={() => go(x.r.li.bbl)}>Make offer</button></div>
        ))}
      </div>
    </section>
  );
}
