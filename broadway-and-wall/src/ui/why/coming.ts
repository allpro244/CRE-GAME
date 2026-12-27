// WHAT THE NEXT TWELVE MONTHS HOLD: loans due, tests that will take cash, the leases that carry the rent, a fund's end.
import type { GameState, Loan } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { derive } from "@/ui/derive";
import { usd } from "@/ui/format";
import { placeName } from "@/ui/placeName";
import { flatsRollPsf, resolveRec, useRentableSf } from "@/iface/gen/value";
import { loanName, loanTests, worthSaying } from "@/state/moneyAhead";

export interface Coming { key: string; m: number; what: string; detail: string; bbl?: string; tab?: "leasing" | "summary" }
/** A lease that is this much of all your rent is said by name. */
const LARGE_LEASE = 0.05;

/** Every lease and flat you let, a year's rent (Portfolio's Exposure reads the same). */
export function rentRoll(game: GameState, parcels: ParcelTable): number {
  let roll = 0;
  for (const h of Object.values(game.holdings)) {
    const rec = resolveRec(parcels, game, h.bbl);
    if (!rec) continue;
    for (const t of h.tenants) roll += t.rentPsf * t.sf;
    const flats = useRentableSf(rec, "multifamily") * (h.occ ?? 0);
    if (flats > 0) roll += flats * flatsRollPsf(rec, game.econ, h);
  }
  return roll;
}

export function comingUp(game: GameState, parcels: ParcelTable, months = 12): Coming[] {
  return derive(game, `coming:${months}`, () => {
    const to = game.month + months, out: Coming[] = [];
    const at = (b: string) => placeName(parcels[b]?.address, b);
    const loan = (l: Loan | null | undefined, where: string, key: string, bbl?: string) => {
      if (l && l.balance > 0 && l.maturityM <= to) out.push({ key, m: l.maturityM, what: `Loan due, ${where}`, detail: usd(l.balance), bbl, tab: "summary" });
    };
    const roll = rentRoll(game, parcels);
    for (const h of Object.values(game.holdings)) {
      loan(h.loan, at(h.bbl), `loan:${h.bbl}`, h.bbl);
      loan(h.mezz, `${at(h.bbl)}, mezzanine`, `mezz:${h.bbl}`, h.bbl);
      h.tenants.forEach((t, i) => {
        const share = roll > 0 ? (t.rentPsf * t.sf) / roll : 0;
        if (t.endM > game.month && t.endM <= to && share >= LARGE_LEASE) {
          out.push({ key: `lease:${h.bbl}:${i}`, m: t.endM, what: `Lease ends, ${t.name}, ${at(h.bbl)}`, detail: `${Math.round(share * 100)}% of rent`, bbl: h.bbl, tab: "leasing" });
        }
      });
    }
    const f = game.facility;
    if (f && f.balance > 0 && f.maturityM <= to) out.push({ key: "facility", m: f.maturityM, what: "Loan due, portfolio facility", detail: usd(f.balance) });
    if (!game.noAutoCure) for (const t of loanTests(game, parcels).filter(worthSaying)) {
      if (t.testM <= to) out.push({ key: `test:${t.bbl}`, m: t.testM, what: `Loan test fails, ${loanName(t.bbl, at)}`, detail: `about ${usd(t.need)}`, bbl: game.holdings[t.bbl] ? t.bbl : undefined, tab: "summary" });
    }
    for (const d of Object.values(game.developments)) if (d.deliverM > game.month && d.deliverM <= to) out.push({ key: `job:${d.bbl}`, m: d.deliverM, what: `Opens, ${at(d.bbl)}`, detail: `${Math.round(d.sf).toLocaleString()} sf`, bbl: d.bbl, tab: "summary" });
    return out.sort((a, b) => a.m - b.m);
  }, [parcels]);
}
