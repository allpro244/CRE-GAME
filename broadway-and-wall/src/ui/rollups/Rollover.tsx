import { useMemo } from "react";
import { nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import { START_YEAR } from "@/shared/types";
import { resolveRec } from "@/iface/gen/value";
import { usd, sf } from "@/ui/format";

/**
 * WHEN THE INCOME ROLLS.
 *
 * The rent roll is a stack of contracts, and every contract has a last month.
 * Bucketed by calendar year: how much of the contract rent — and how many
 * square feet — comes up for renewal, eight years out. The shares are the
 * same arithmetic as the exposure grid's "rolling within 2 yrs" line: every
 * tenant on every deed, weighted by what their lease actually pays.
 *
 * A HEAVY YEAR is a quarter of the income expiring into a single year. Leases
 * signed in the same good year all roll in the same later year, and whatever
 * market that year holds reprices all of them at once — the leasing twin of
 * the maturity wall one section up.
 */
export function Rollover() {
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);

  const roll = useMemo(() => {
    if (!game || !parcels) return null;
    const y0 = Math.floor(game.month / 12);
    const years = Array.from({ length: 8 }, (_, i) => ({ yr: y0 + i, rent: 0, sf: 0, n: 0 }));
    let totRent = 0, beyondRent = 0, beyondSf = 0, beyondN = 0, hasMf = false;
    for (const h of Object.values(game.holdings)) {
      if (game.merged?.[h.bbl]) continue;
      const rec = resolveRec(parcels, game, h.bbl);
      if (rec && (rec.class === "multifamily" || (rec.mix?.multifamily ?? 0) > 0)) hasMf = true;
      for (const t of h.tenants) {
        const rent = t.rentPsf * t.sf;
        totRent += rent;
        // A lease already past its end month is holding over — it is rolling
        // NOW, so it lands in the current year rather than off the left edge.
        const yi = Math.max(0, Math.floor(t.endM / 12) - y0);
        if (yi >= 8) { beyondRent += rent; beyondSf += t.sf; beyondN++; continue; }
        years[yi].rent += rent;
        years[yi].sf += t.sf;
        years[yi].n++;
      }
    }
    return { years, totRent, beyondRent, beyondSf, beyondN, hasMf };
  }, [nativeReadsVersion(), game, parcels]);

  if (!roll || roll.totRent <= 0) return null;

  const row = (when: string, y: { rent: number; sf: number; n: number }) => {
    const share = y.rent / roll.totRent;
    // a heavy year: over a quarter of the rent
    return (
      <tr key={when}><td>{when}</td><td className="n">{y.n || ""}</td><td className="n">{y.n ? sf(y.sf) : ""}</td><td className="n">{y.n ? usd(y.rent) : ""}</td>
        <td className={"n" + (share > 0.25 && when !== later ? " warn" : "")}>{y.n ? `${(share * 100).toFixed(0)}%` : ""}</td></tr>
    );
  };
  const later = `After ${START_YEAR + roll.years[7].yr}`;
  return (
    <div className="page-section">
      <div className="page-section-head">Lease expirations</div>
      <table className="tb">
        <thead><tr><th>Year</th><th className="n">Leases</th><th className="n">Area</th><th className="n">Rent/yr</th><th className="n">Share of rent</th></tr></thead>
        <tbody>
          {roll.years.map((y) => row(String(START_YEAR + y.yr), y))}
          {roll.beyondRent > 0 && row(later, { rent: roll.beyondRent, sf: roll.beyondSf, n: roll.beyondN })}
        </tbody>
      </table>
      {roll.hasMf && <div className="hint">Excludes apartments, leased month to month.</div>}
    </div>
  );
}
