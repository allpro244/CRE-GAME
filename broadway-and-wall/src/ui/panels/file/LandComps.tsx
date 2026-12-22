/**
 * LOTS SOLD NEARBY, as a table: the evidence a buyer of dirt pulls before it
 * names a price (comps.ts landSaleComps). Raw, as a broker's sheet: no
 * average, no suggested price, no "best use". What the lot can carry is the
 * player's own study, in the build studio once the deed is theirs.
 */
import { nativeReadsVersion } from "@/iface/runtime";
import { useMemo } from "react";
import type { GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { usd, sf } from "@/ui/format";
import { landSaleComps, LAND_COMP_WINDOW_M } from "./comps";
import { useNativeReads } from "@/state/nativeReads";

export function LandComps({ game, parcels, bbl }: { game: GameState; parcels: ParcelTable; bbl: string }) {
  useNativeReads();
  const rows = useMemo(() => landSaleComps(game, parcels, bbl), [nativeReadsVersion(), game.month, game.comps?.length, bbl]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pf-comps pf-land-comps">
      <div className="pf-h">Lots sold nearby</div>
      {rows.length === 0 ? (
        <div className="pf-fx-note">No lot near here has sold in the last {LAND_COMP_WINDOW_M / 12} years.</div>
      ) : (
        <div className="pf-comps-wrap"><table className="pf-comps-tab"><thead><tr><th>Lot</th><th>Paid</th><th>$/sf</th><th>Lot size</th><th>Zoning</th><th>Sold</th><th>Demand</th><th>Away</th></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.bbl}>
              <td>{c.address}</td>
              <td className="mono">{usd(c.price)}{c.forced ? <em>forced sale</em> : c.offMarket ? <em>off-market</em> : null}</td>
              <td className="mono">${c.psf.toFixed(0)}</td>
              <td className="mono">{sf(Math.round(c.lotSf))}</td>
              <td title={`Zoned ${c.zone}: ${c.far.toFixed(1)} sf of floor allowed for each sf of land (FAR, the floor area ratio)`}>{c.zone} · FAR {c.far.toFixed(1)}</td>
              <td>{monthLabel(c.soldM)}</td>
              <td className="mono">{c.demand}/100</td>
              <td className="mono">{c.km < 1 ? `${Math.round(c.km * 1000)} m` : `${c.km.toFixed(1)} km`}</td>
            </tr>
          ))}</tbody></table></div>
      )}
    </div>
  );
}
