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
import { sitesThatPencil, isOpenSite, landPencils } from "@/iface/gen/buybox";
import { demandNow } from "@/iface/gen/demand";
import { spendable } from "@/iface/gen/credit";
import { usd, sf } from "@/ui/format";
import { CLASS_LABEL } from "@/data/types";
import { useNativeReads } from "@/state/nativeReads";

type Row = { bbl: string; address: string; lotSf: number; price: number; pay: number; ratio: number; works?: boolean; scheme: string; owner?: string; dmd: number };

export const schemeLabel = (use: string, floors: number) => `${CLASS_LABEL[use as keyof typeof CLASS_LABEL] ?? use}, ${floors} floor${floors === 1 ? "" : "s"}`;
const SHOW = 8;

interface Sites { listed: Row[]; offMarket: Row[]; vacant: number; pencilAtMarket: number; pencilListed: number; pencilTalks: number }
const NONE: Sites = { listed: [], offMarket: [], vacant: 0, pencilAtMarket: 0, pencilListed: 0, pencilTalks: 0 };
function* readSites(game: GameState, parcels: ParcelTable): Generator<void, Sites> {
  const asks = new Map(game.listings.map((l) => [l.bbl, l.ask] as const));
  const listed: Row[] = [];
  let vacant = 0, pencilAtMarket = 0, pencilListed = 0, pencilTalks = 0;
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
    const pay = Math.max(0, read.builder) * rec.lotArea;
    // the engine's own test (sitesThatPencil): the builder is the land's top bidder, and covers the closing costs too
    const pencils = read.winner === "builder" && read.builder > 0 && !!read.scheme && landPencils(rec, game.econ, Math.round(landValue(rec, game.econ))).pencils;
    const ask = asks.get(bbl);
    if (pencils) { pencilAtMarket++; if (ask !== undefined) pencilListed++; else if (game.approaches[bbl]) pencilTalks++; }
    if (ask === undefined) continue;
    const sc = read.scheme;
    listed.push({ bbl, address: rec.address, lotSf: rec.lotArea, price: ask, pay, ratio: ask > 0 ? pay / ask : 0, works: landPencils(rec, game.econ, ask).pencils, scheme: sc ? schemeLabel(sc.use, sc.floors) : "—", dmd: demandNow(game, rec) });
  }
  listed.sort((a, b) => b.ratio - a.ratio);
  // the off-market half is the engine's site list; an owner you are already
  // talking to is on the deals desk, not here
  yield;
  const offMarket: Row[] = [];
  for (const p of sitesThatPencil(game, parcels, 999)) {
    if (game.approaches[p.bbl]) continue;
    yield;
    const pay = p.builderPsf * p.lotArea;
    const rec = resolveRec(parcels, game, p.bbl);
    offMarket.push({
      bbl: p.bbl, address: p.address, lotSf: p.lotArea, price: p.value, pay, ratio: p.value > 0 ? pay / p.value : 0,
      scheme: schemeLabel(p.use, p.floors), owner: ownerName(game, parcels, p.bbl) ?? "—", dmd: rec ? demandNow(game, rec) : -1,
    });
  }
  return { listed, offMarket, vacant, pencilAtMarket, pencilListed, pencilTalks };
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

  // open the lot's card, where it can be bought or its owner called
  const go = (bbl: string) => {
    const st = useStore.getState();
    st.focus(bbl);
    st.setPage("property");
  };
  const ratioCell = (r: number) => (
    <td className={"num" + (r >= 1 ? " pos" : r < 0.8 ? " dim" : "")}>{r > 0 ? `${r.toFixed(2)}×` : "—"}</td>
  );
  const table = (rows: Row[], priceLabel: string, priceTip: string, times: string, owners: boolean) => (
    <table className="tbl">
      <thead>
        <tr>
          <th>Lot</th><th className="num">Lot size</th>
          <th className="num" title="How much tenants want this area, 0 to 100">Demand</th>
          <th className="num" title={priceTip}>{priceLabel}</th>
          <th className="num" title="The most a builder could pay for the lot, build on it, and still make its profit">Builder's top price</th>
          <th className="num" title={`The builder's top price divided by the ${owners ? "market value" : "ask"}. 1.02× or more means it is worth building at that price: the extra 2% is your closing costs.`}>{times}</th>
          <th title="What would earn a builder the most here">Best building</th>
          {owners && <th>Owner</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.bbl} onClick={() => go(r.bbl)} title={late ?? `Open lot: ${r.address}`} style={{ cursor: "pointer" }}>
            <td>{r.address}</td>
            <td className="num">{sf(r.lotSf)}</td>
            <td className={"num" + (r.dmd >= 70 ? " pos" : r.dmd >= 0 && r.dmd < 40 ? " dim" : "")}>{r.dmd >= 0 ? Math.round(r.dmd) : "—"}</td>
            {/* dimmed: the dirt plus a builder's carry is more than you can fund today */}
            <td className={"num" + (r.price * 1.4 > purse ? " dim" : "")} title={!late && r.price * 1.4 > purse ? "More than you could pay for today with a building on top" : undefined}>{usd(r.price)}</td>
            <td className="num">{r.pay > 0 ? usd(r.pay) : "—"}</td>
            {ratioCell(r.ratio)}
            <td className="dim" style={{ whiteSpace: "nowrap" }}>{r.scheme}</td>
            {owners && <td className="dim">{r.owner}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );

  const { listed, offMarket, vacant, pencilAtMarket, pencilListed, pencilTalks } = sites.got ?? NONE;
  const works = listed.filter((r) => r.works);
  const rest = listed.length - works.length;
  const off = allOff ? offMarket : offMarket.slice(0, SHOW);
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const more = (all: boolean, set: (v: boolean) => void, count: number) => count > SHOW && (
    <button type="button" className="btn btn-sm" style={{ marginTop: 4 }} onClick={() => set(!all)}>{all ? "Show fewer" : `Show all ${count}`}</button>
  );
  if (!sites.got) return (
    <div className="page-section" style={{ marginTop: 14 }} title={late}>
      <div className="page-section-head">Building sites</div>
      <div className="hint">…</div>
    </div>
  );
  return (
    <div className={"page-section" + old} style={{ marginTop: 14 }} title={late}>
      {/* THE HEADER COUNTS WHAT IT LISTS (playtest I3): the listed lots and how
          many a builder could pay for. The town's own count, at market value
          and not at an ask, is a different question: on hover. */}
      <div className="page-section-head">Building sites</div>
      <div className="hint" title={late ?? `At market value, ${pencilAtMarket} of the city's ${vacant} vacant lots are worth building on: ${pencilListed} for sale, ${offMarket.length} not for sale${pencilTalks > 0 ? `, ${pencilTalks} where you are already talking to the owner` : ""}.`}>
        {listed.length === 0 ? late ? "…" : "No vacant lots are for sale this month."
          : `${n(listed.length, "vacant lot is", "vacant lots are")} for sale. A builder could ${works.length ? "" : "not "}pay the ask and closing costs on ${!works.length ? "any of them" : works.length === listed.length ? "all of them" : works.length} and still make its profit.`}
      </div>

      <div className="page-section" style={{ marginTop: 6 }}>On the market</div>
      {works.length > 0 && table(allListed ? works : works.slice(0, SHOW), "Ask", "The price the seller wants", "Times the ask", false)}
      {more(allListed, setAllListed, works.length)}
      {rest > 0 && (
        <div className="hint" style={{ marginTop: 6 }}>
          {n(rest, works.length ? "more lot is" : "lot is", works.length ? "more lots are" : "lots are")} for sale, but nothing is worth building there at the price asked.{" "}
          <button type="button" className="news-link" onClick={allLots}>See every lot for sale</button>
        </div>
      )}

      <div className="page-section" style={{ marginTop: 10 }}>Off-market</div>
      <div className="hint">Lots nobody has listed where building now is the best use of the land, cheapest first. Open one to make its owner an offer. Most owners want more than market value.</div>
      {offMarket.length === 0
        ? <div className="dim">{late ? "…" : "None this month."}</div>
        : (
          <>
            {table(off, "Market value", "What the lot would sell for today. The appraised value on its own page can be a few percent higher or lower", "Times the value", true)}
            {more(allOff, setAllOff, offMarket.length)}
          </>
        )}
    </div>
  );
}
