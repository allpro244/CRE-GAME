import { useMemo } from "react";
import { nativeReadsVersion } from "@/iface/runtime";
import { districtLabel } from "@/iface/gen/mix";
import { useStore } from "@/state/store";
import { useLabel } from "@/ui/panels/shared";
import { resolveRec, ownedHoldingValue, useRentableSf, flatsRollPsf } from "@/iface/gen/value";
import { usd } from "@/ui/format";
import { jobMoney } from "@/ui/deedMarks";
import { tenantTrade } from "@/ui/econView";
import "./rollups.css";

/**
 * WHERE THE EGGS ARE.
 *
 * Concentration is the risk that does not show up in any single building's
 * numbers: a book of sound deeds that are all offices, or all on the same
 * three blocks, or all let to banks, is one bad decade wide. Three tables,
 * largest first: by use, by district, by tenant trade.
 *
 * Use and district weigh by appraised value (`ownedHoldingValue`, the same
 * mark the book table prints), because a building is exposure whether or not
 * it is currently earning. The trade table weighs by contract rent, because a
 * industry you are exposed to THROUGH TENANTS hits the income first. The flats'
 * rent is in that table as one share: it is income no industry can take with it.
 */

const FLATS = "Apartments";

interface Share { name: string; amt: number }

/** Sort, keep the six biggest, fold the tail into one row. */
function shares(m: Map<string, number>): Share[] {
  const all = [...m.entries()].sort((a, b) => b[1] - a[1]);
  const head = all.slice(0, 6).map(([name, amt]) => ({ name, amt }));
  const tail = all.slice(6).reduce((a, [, v]) => a + v, 0);
  if (tail > 0) head.push({ name: `${all.length - 6} more`, amt: tail });
  return head;
}

/** `limit`: a largest share over this is a warning. */
function Shares({ by, of, list, total, limit }: { by: string; of: string; list: Share[]; total: number; limit?: number }) {
  if (total <= 0 || !list.length) return null;
  return (
    <table className="tb">
      <thead><tr><th>{by}</th><th className="n">{of}</th><th className="n">Share</th></tr></thead>
      <tbody>{list.map((s) => (
        <tr key={s.name}><td>{s.name}</td><td className="n">{usd(s.amt)}</td><td className={"n" + (limit !== undefined && s === list[0] && s.amt / total > limit ? " warn" : "")}>{((s.amt / total) * 100).toFixed(0)}%</td></tr>
      ))}</tbody>
    </table>
  );
}

export function Concentration() {
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);

  const conc = useMemo(() => {
    if (!game || !parcels) return null;
    const byClass = new Map<string, number>();
    const byDistrict = new Map<string, number>();
    const bySector = new Map<string, number>();
    let totV = 0, totRent = 0;
    for (const h of Object.values(game.holdings)) {
      if (game.merged?.[h.bbl]) continue;
      const rec = resolveRec(parcels, game, h.bbl);
      if (!rec) continue;
      const job = game.developments[h.bbl], v = ownedHoldingValue(game, parcels, h) + jobMoney(game, h.bbl).spent;
      totV += v;
      // the same name the Portfolio table gives it (playtest M8)
      const cls = job ? "Under construction" : h.groundLeased ? "Leased land" : useLabel(rec);
      byClass.set(cls, (byClass.get(cls) ?? 0) + v);
      byDistrict.set(districtLabel(rec), (byDistrict.get(districtLabel(rec)) ?? 0) + v);
      for (const t of h.tenants) {
        const rent = t.rentPsf * t.sf;
        totRent += rent;
        const name = tenantTrade(game, t);
        bySector.set(name, (bySector.get(name) ?? 0) + rent);
      }
      const flats = useRentableSf(rec, "multifamily") * (h.occ ?? 0);
      if (flats > 0) {
        const rent = flats * flatsRollPsf(rec, game.econ, h);
        totRent += rent;
        bySector.set(FLATS, (bySector.get(FLATS) ?? 0) + rent);
      }
    }
    return {
      totV, totRent,
      cls: shares(byClass),
      dist: shares(byDistrict),
      sect: shares(bySector),
    };
  }, [nativeReadsVersion(), game, parcels]);

  if (!conc || (conc.totV <= 0 && conc.totRent <= 0)) return null;
  return (
    <div className="page-section">
      <div className="page-section-head">Concentration</div>
      <div className="conc-tables">
        <Shares by="Property type" of="Value" list={conc.cls} total={conc.totV} />
        <Shares by="District" of="Value" list={conc.dist} total={conc.totV} />
        <Shares by="Tenant industry" of="Rent/yr" list={conc.sect} total={conc.totRent} limit={0.4} />
      </div>
    </div>
  );
}
