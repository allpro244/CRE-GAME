// THE SITE FINDER (MDGA phase 6) — one list of the dirt that pencils.
//
// A developer's first question is "where can I build that pays?", and the game
// had the answer in every vacant lot's land read — the builder's residual
// (margin included) against what the dirt costs — and showed it one lot at a
// time, after you had already clicked the lot. This puts the same numbers in
// one ranked list, in two halves: the vacant lots on the tape, by how far the
// builder's residual clears the ask; and the lots nobody is marketing where a
// builder's residual sets the price (sitesThatPencil, the land broker's site
// list), cheapest first, with whose they are. It used to be two lists on the
// Market page, one of each half, built separately; the off-market half here is
// the engine's, which leaves out lots under construction, ground-leased,
// landmarked, civic or merged. Nothing here is a second model: it is
// `landRead`, the number the land market prices off.
import { useState } from "react";
import type { ParcelTable } from "@/data/types";
import type { GameState } from "@/shared/engineTypes";
import { ownerName } from "@/ui/derive";
import { lateTitle, useReadInTurns } from "@/ui/readInTurns";
import { useStore } from "@/state/store";
import { landRead, landValue, resolveRec } from "@/iface/gen/value";
import { appraisedAt } from "@/ui/panels/broker";
import { sitesThatPencil, isOpenSite, landPencils } from "@/iface/gen/buybox";
import { demandNow } from "@/iface/gen/demand";
import { spendable } from "@/iface/gen/credit";
import { usd, sf } from "@/ui/format";
import { CLASS_LABEL } from "@/data/types";
import { glossFor } from "@/ui/Glossary";
import { useNativeReads } from "@/state/nativeReads";
import { Star } from "@/ui/kit/Star";
import { openFrom } from "@/ui/listOrder";
import { useSort } from "@/ui/kit/sort";
import { buildNow, payNow } from "@/ui/kit/scheme";
import { ColumnsMenu, useColumns, type Choice } from "@/ui/kit/Columns";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { pctSigned, usdSigned } from "@/ui/format";

type Row = { bbl: string; address: string; lotSf: number; price: number; pay: number; gain: number; works?: boolean; scheme: string; owner?: string; dmd: number };

export const schemeLabel = (use: string, floors: number) => `${CLASS_LABEL[use as keyof typeof CLASS_LABEL] ?? use}, ${floors} floor${floors === 1 ? "" : "s"}`;
const SHOW = 8;
/** One choice for both lists. Off: what the price and the ratio already say, and whose it is. */
const COLS: readonly Choice[] = [
  { id: "size", label: "Lot size" }, { id: "price", label: "Price" }, { id: "gain", label: "Gain" }, { id: "scheme", label: "Scheme" },
  { id: "pay", label: "Residual", off: true }, { id: "demand", label: "Demand", off: true }, { id: "owner", label: "Owner, off market", off: true },
];

interface Sites { listed: Row[]; offMarket: Row[]; vacant: number; pencilAtMarket: number; pencilTalks: number }
const NONE: Sites = { listed: [], offMarket: [], vacant: 0, pencilAtMarket: 0, pencilTalks: 0 };
function* readSites(game: GameState, parcels: ParcelTable): Generator<void, Sites> {
  const asks = new Map(game.listings.map((l) => [l.bbl, l.ask] as const));
  const listed: Row[] = [];
  let vacant = 0, pencilAtMarket = 0, pencilTalks = 0;
  // Rust checks active jobs on the held state. Passing a JS Set here
  // prevents the native call entirely (the optional argument is unsent).
  for (const bbl of Object.keys(parcels)) {
    yield;
    const raw = parcels[bbl];
    // (a lot for sale whose building has been torn down: the engine's site test goes by the town as it was drawn)
    const cleared = asks.has(bbl) && (raw.class !== "land" || raw.bldgArea > 0);
    if (!cleared && (raw.class !== "land" || raw.bldgArea > 0 || !isOpenSite(game, parcels, bbl))) continue;
    const rec = resolveRec(parcels, game, bbl);
    if (!rec || rec.class !== "land" || rec.bldgArea > 0 || !(rec.lotArea > 0)) continue;
    vacant++;
    const read = landRead(rec, game.econ);
    const pay = payNow(read) * rec.lotArea;
    // the engine's own test (sitesThatPencil): the builder is the land's top bidder, and covers the closing costs too
    const pencils = read.winner === "builder" && landPencils(rec, game.econ, Math.round(landValue(rec, game.econ))).pencils;
    const ask = asks.get(bbl);
    if (pencils) { pencilAtMarket++; if (ask === undefined && game.approaches[bbl]) pencilTalks++; }
    if (ask === undefined) continue;
    const sc = buildNow(read);
    listed.push({ bbl, address: rec.address, lotSf: rec.lotArea, price: ask, pay, gain: pay - ask, works: landPencils(rec, game.econ, ask).pencils, scheme: sc ? schemeLabel(sc.use, sc.floors) : "None", dmd: demandNow(game, rec) });
  }
  listed.sort((a, b) => b.gain - a.gain);
  // the off-market half is the engine's site list; an owner you are already
  // talking to is on the deals desk, not here
  yield;
  const offMarket: Row[] = [];
  for (const p of sitesThatPencil(game, parcels, 999)) {
    if (game.approaches[p.bbl]) continue;
    yield;
    const pay = p.builderPsf * p.lotArea, price = appraisedAt(game, parcels, p.bbl);
    const rec = resolveRec(parcels, game, p.bbl);
    offMarket.push({
      bbl: p.bbl, address: p.address, lotSf: p.lotArea, price, pay, gain: pay - price,
      scheme: schemeLabel(p.use, p.floors), owner: ownerName(game, parcels, p.bbl) ?? "Unknown", dmd: rec ? demandNow(game, rec) : -1,
    });
  }
  return { listed, offMarket, vacant, pencilAtMarket, pencilTalks };
}

/** `allLots` opens For sale on every vacant lot listed. */
export function SiteFinder({ allLots }: { allLots: () => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const month = game.month;
  const [allOff, setAllOff] = useState(false);
  const [allListed, setAllListed] = useState(false);
  // the land read is monthly; the tape changes with listings, and an owner you call leaves the list
  const sites = useReadInTurns("siteFinder", game, () => readSites(game, parcels), [game.listings, month, game.holdings, game.approaches, parcels]);
  const old = sites.late ? " mt-late" : "", late = lateTitle(sites, "building sites");
  const purse = spendable(game, parcels).total;

  const cols = useColumns("sites", COLS);
  // best first, as each list comes: every column sorts it, all of it before the first few are shown
  const val = (r: Row, k: string) => (k === "lot" ? r.address : k === "size" ? r.lotSf : k === "demand" ? (r.dmd >= 0 ? r.dmd : null) : k === "price" ? r.price : k === "pay" ? r.pay : r.gain);
  const sale = useSort("gain"), market = useSort("gain");
  const table = (all: Row[], showAll: boolean, { by, th }: ReturnType<typeof useSort>, priceLabel: string, owners: boolean) => { const sorted = by(all, val), rows = showAll ? sorted : sorted.slice(0, SHOW); return (
    <table className="tbl mkt-sites">
      <thead>
        <tr>
          {th("lot", "Lot", true)}
          {cols.has("size") && th("size", "Lot size")}
          {cols.has("price") && th("price", priceLabel)}
          {cols.has("gain") && th("gain", <span title={`Residual land value less ${priceLabel.toLowerCase()}`}>Gain</span>)}
          {cols.has("scheme") && <th className="mkt-words">Scheme</th>}
          {cols.has("pay") && th("pay", <span title={glossFor("residual land value")}>Residual</span>)}
          {cols.has("demand") && th("demand", "Demand")}
          {owners && cols.has("owner") && <th className="mkt-words">Owner</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.bbl} onClick={() => openFrom(sorted.map((x) => x.bbl), r.bbl)} style={{ cursor: "pointer" }}>
            <td>{owners && <Star bbl={r.bbl} />}{r.address}</td>
            {cols.has("size") && <td className="num">{sf(r.lotSf)}</td>}
            {/* dimmed: the dirt plus a builder's carry is more than you can fund today */}
            {cols.has("price") && <td className={"num" + (r.price * 1.4 > purse ? " dim" : "")} title={!late && r.price * 1.4 > purse ? "Exceeds your cash and credit with construction" : undefined}>{usd(r.price)}</td>}
            {cols.has("gain") && <td className={"num" + (r.gain > 0 ? " pos" : "")} title={r.price > 0 ? `${usd(r.pay)} residual land value, ${(r.pay / r.price).toFixed(2)}x` : undefined}>{usdSigned(r.gain)}</td>}
            {cols.has("scheme") && <td className="nowrap mkt-words">{r.scheme}</td>}
            {cols.has("pay") && <td className="num">{r.pay > 0 ? usd(r.pay) : "$0"}</td>}
            {cols.has("demand") && <td className="num">{r.dmd >= 0 ? Math.round(r.dmd) : ""}</td>}
            {owners && cols.has("owner") && <td className="dim mkt-words">{r.owner}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  ); };

  const { listed, offMarket, vacant, pencilAtMarket, pencilTalks } = sites.got ?? NONE;
  const works = listed.filter((r) => r.works);
  const rest = listed.length - works.length;
  const more = (all: boolean, set: (v: boolean) => void, count: number) => count > SHOW && (
    <button type="button" className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => set(!all)}>{all ? "Show fewer" : `Show all ${count}`}</button>
  );
  // the land index over the last year, as Land prices below and City, Land read it
  const h = (game.econ.history ?? []).slice(1), yr = h.length > 12 ? h[h.length - 1].landIdx / h[h.length - 13].landIdx - 1 : null;
  if (!sites.got) return <div className="hint" title={late}>Loading</div>;
  return (
    <div className={old} title={late}>
      <KeyFigures items={[
        { label: "Worth building at asking", value: works.length, note: `of ${listed.length} for sale` },
        { label: "Worth building at market value", value: pencilAtMarket, note: `of ${vacant.toLocaleString()} vacant lots${pencilTalks > 0 ? `, ${pencilTalks} in talks` : ""}` },
        yr !== null && { label: "Land prices, 1 yr", value: pctSigned(yr, 1) },
      ]} />
      <div className="mkt-bar">
        <div className="page-section-head mkt-calls-head">For sale</div>
        <span className="controls-end">
          {rest > 0 && <button type="button" className="btn btn-sm" onClick={allLots}>All lots for sale</button>}
          <ColumnsMenu of={cols} />
        </span>
      </div>
      {works.length > 0 ? table(works, allListed, sale, "Asking", false) : <div className="dim">{late ? "Loading" : "None worth building on at asking"}</div>}
      {more(allListed, setAllListed, works.length)}

      <div className="page-section">
        <div className="page-section-head">Off market</div>
        <div className="hint">Worth building on at today's market value. Appraised each January. Owners usually want more.</div>
        {offMarket.length === 0
          ? <div className="dim">{late ? "Loading" : "None"}</div>
          : (
            <>
              {table(offMarket, allOff, market, "Appraised value", true)}
              {more(allOff, setAllOff, offMarket.length)}
            </>
          )}
      </div>
    </div>
  );
}
