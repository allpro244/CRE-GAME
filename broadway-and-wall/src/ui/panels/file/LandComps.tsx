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
import { usd } from "@/ui/format";
import { landSaleComps, LAND_COMP_WINDOW_M } from "./comps";
import { useNativeReads } from "@/state/nativeReads";

export function LandComps({ game, parcels, bbl }: { game: GameState; parcels: ParcelTable; bbl: string }) {
  useNativeReads();
  const rows = useMemo(() => landSaleComps(game, parcels, bbl), [nativeReadsVersion(), game.month, game.comps?.length, bbl]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="tb-scroll"><table className="tb tb-land">
      <thead><tr><th>Land sales nearby</th><th className="n">Price</th><th className="n">Price/sf</th><th className="n">Lot sf</th><th className="n">Sold</th><th className="n">Location</th><th className="n">Distance</th></tr></thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={7}>None in {LAND_COMP_WINDOW_M / 12} yr</td></tr>}
        {rows.map((c) => (
          <tr key={c.bbl}>
            <td>{c.address}{c.forced ? ", distressed" : c.offMarket ? ", off market" : ""}</td>
            <td className="n">{usd(c.price)}</td>
            <td className="n">${c.psf < 100 ? c.psf.toFixed(2) : Math.round(c.psf).toLocaleString("en-US")}</td>
            <td className="n">{Math.round(c.lotSf).toLocaleString("en-US")}</td>
            <td className="n">{monthLabel(c.soldM)}</td>
            <td className="n">{c.demand}/100</td>
            <td className="n">{c.km < 0.3 ? `${Math.round(c.km * 3280.84)} ft` : `${(c.km * 0.621371).toFixed(1)} mi`}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}
