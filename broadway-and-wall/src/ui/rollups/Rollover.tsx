import { useMemo } from "react";
import { nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import { START_YEAR } from "@/shared/types";
import { resolveRec } from "@/iface/gen/value";
import { usd, sf } from "@/ui/format";
import "@/ui/cleanup-leasing.css";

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
    let totRent = 0, beyondRent = 0, hasMf = false;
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
        if (yi >= 8) { beyondRent += rent; continue; }
        years[yi].rent += rent;
        years[yi].sf += t.sf;
        years[yi].n++;
      }
    }
    const max = Math.max(1, ...years.map((y) => y.rent));
    return { years, totRent, beyondRent, hasMf, max };
  }, [nativeReadsVersion(), game, parcels]);

  if (!roll || roll.totRent <= 0) return null;

  return (
    <div className="page-section">
      {/* The explanation is on the head's hover (owner's UI rule). */}
      <div className="page-section-head" title={"The rent on leases that end in each year. Tenants who stay renew at whatever the market pays then, so a year with a lot of rent ending is a risk."
        + (roll.hasMf ? " Flats are not counted: they turn over month to month." : "")}>
        Leases ending by year · next eight years
      </div>
      <div className="lroll">
        {roll.years.map((y) => {
          const share = y.rent / roll.totRent;
          const heavy = share > 0.25;
          return (
            <div key={y.yr} className="lroll-row" title={y.rent > 0
              ? `${y.n} lease${y.n === 1 ? " ends" : "s end"} in ${START_YEAR + y.yr}: ${sf(y.sf)} paying ${usd(y.rent)} a year, ${(share * 100).toFixed(0)}% of the rent on your leases`
              : `No lease ends in ${START_YEAR + y.yr}`}>
              <span className="lroll-year">{START_YEAR + y.yr}</span>
              <span className="lroll-track">
                {y.rent > 0 && <span className={"lroll-fill" + (heavy ? " lroll-heavy" : "")} style={{ width: `${Math.max(2, (y.rent / roll.max) * 100)}%` }} />}
              </span>
              <span className="lroll-amt">
                {y.rent > 0 ? `${usd(y.rent)} · ${(share * 100).toFixed(0)}% · ${sf(y.sf)}` : "none"}
                {heavy && <span className="lroll-flag" title="Over a quarter of the rent on your leases ends in this year."> · heavy year</span>}
              </span>
            </div>
          );
        })}
        {roll.beyondRent > 0 && (
          <div className="lroll-row" title={`Leases that end after ${START_YEAR + roll.years[7].yr}`}>
            <span className="lroll-year">Later</span>
            <span className="lroll-track" />
            <span className="lroll-amt">{usd(roll.beyondRent)} · {((roll.beyondRent / roll.totRent) * 100).toFixed(0)}% · after {START_YEAR + roll.years[7].yr}</span>
          </div>
        )}
      </div>
    </div>
  );
}
