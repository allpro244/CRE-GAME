import type { ReactNode } from "react";
import type { BridgeKey, BuiltClass, Econ, Holding, ValueBridge as Bridge } from "@/shared/engineTypes";
import type { ParcelRecord } from "@/data/types";
import { dominantUse } from "@/iface/gen/mix";
import { marketRentFor } from "@/iface/gen/leasing";
import { usd, usdSigned } from "@/ui/format";

/**
 * WHICH ADJUSTMENT (owner, 2026-11-27). A stabilised, fully let building
 * appraises at its in-place NOI over the market's own cap unless a named,
 * sourced adjustment explains the gap, and the screen says which. The steps
 * are the engine's own (value.ts valueBridge): each is a difference of two
 * terms of the mark, so they sum to the centre of the appraisal band shown
 * beside them. This file only words them.
 */
const CLASS_WORD: Record<string, string> = { office: "office", retail: "retail", multifamily: "apartment", industrial: "industrial" };
const pct = (x: number, d = 2) => `${(100 * x).toFixed(d)}%`;

/** What the shop and office tenants pay against what their space lets for today, as a share over (+) or under (−); null with no such leases. */
export function leaseRentVsMarket(econ: Econ, rec: ParcelRecord, roll: Holding): number | null {
  let paid = 0, market = 0;
  for (const t of roll.tenants ?? []) {
    paid += t.sf * t.rentPsf;
    market += t.sf * marketRentFor(econ, rec, roll, (t.use ?? dominantUse(rec)) as BuiltClass, "effective");
  }
  return paid > 0 && market > 0 ? paid / market - 1 : null;
}

/** `mixed`: the cap is a blend over its uses, not the market's for one (Markets prints that). `rentVs` is leaseRentVsMarket for the same roll: with it, the lease step can say whether rent or occupancy is behind it. */
export function bridgeLine(key: BridgeKey, br: Bridge, rentVs?: number | null, mixed = false): string {
  const p = br.parts, i = br.info;
  switch (key) {
    case "anchor": return `NOI ${usd(p.noi)} at ${pct(p.capIdx)} ${mixed ? "blended" : CLASS_WORD[i.cls] ?? i.cls} cap`;
    case "stabilised": return "Stabilized value, no income today";
    case "buildingCap": return `Property cap rate ${pct(p.cap)}`
      + (Math.abs(p.locPrem ?? 0) >= 0.0005 ? `, location ${p.locPrem > 0 ? "+" : "−"}${Math.round(Math.abs(p.locPrem) * 10000)} bps` : "");
    case "flatsRoll": {
      const f = i.flatsVsMkt ?? 0;
      // the appraiser prices the repairs and the rent they bring together: the gap is then to a building already repaired
      if ((p.works ?? 0) > 0) return `Apartment rents after the replacements, ${Math.round(i.flatsMonths ?? 12)} mo`;
      return `Apartment rents ${Math.abs(100 * f).toFixed(1)}% ${f >= 0 ? "above" : "below"} market, ${Math.round(i.flatsMonths ?? 12)} mo`;
    }
    case "leaseRoll": {
      // `up`: the leases earn more than a stabilized roll. The NOI line already counts that income for good, so the step then
      // takes off what ends with the leases; with no NOI line the step is the gap itself.
      const step = br.steps.find((s) => s.key === "leaseRoll")?.v ?? p.gapC, noNoi = br.steps[0]?.key === "stabilised";
      const up = noNoi ? step >= 0 : step < 0, walt = i.leases > 0 ? `, ${i.walt.toFixed(1)} yr WALT` : "";
      // the rent is the cause when it is clearly off market in that direction
      if (i.leases > 0 && rentVs != null && Math.abs(rentVs) > 0.03 && rentVs > 0 === up) {
        return `Rents ${Math.round(100 * Math.abs(rentVs))}% ${up ? "above" : "below"} market until leases end${walt}`;
      }
      const fuller = i.occ - i.stabOcc;
      if (Math.abs(fuller) > 0.005 && fuller > 0 === up && (rentVs !== undefined || i.leases === 0)) {
        return `${Math.round(100 * i.occ)}% leased, stabilized ${Math.round(100 * i.stabOcc)}%${walt}`;
      }
      return `Income ${up ? "above" : "below"} stabilized${walt}`;
    }
    case "vacancy": return "Lease-up of vacant space";
    case "firstLeaseUp": return "Initial lease-up";
    case "unlet": return "Lease-up profit";
    case "freeRent": return "Free rent outstanding";
    case "landFloor": return "Site premium";
    case "taxAbatement": return "Tax abatement remaining";
    case "noResidual": return "Floor at zero";
    case "runOff": return "In-place cash flow only, no capex";
    case "catchUp": return "Deferred maintenance";
    // (the set that adds more than it costs, replaced together: one of them can lose money alone)
    case "works": return "Cost of parts worth replacing together";
    case "groundRent": return "Ground rent";
    case "leaving": return "Known move-outs";
    case "rollover": return "Re-leasing costs, next 12 mo";
    case "sales": return "Recent sales";
    case "appraiser": return "Appraiser judgment";
    case "other": return "Other";
  }
}

/** The bridge as a fold: the summary is whatever the caller already showed (the appraisal band), the lines open under it. */
export function ValueBridgeFold({ br, summary, rentVs, mixed }: { br: Bridge | null; summary: ReactNode; rentVs?: number | null; mixed?: boolean }) {
  if (!br) return <div className="hint">{summary}</div>;
  return (
    <details className="loi-terms-fold value-bridge">
      <summary><span className="loi-terms-label">Appraisal</span><span>{summary}</span></summary>
      <table className="tb">
        <tbody>{br.steps.map((st, n) => <tr key={st.key}><td>{bridgeLine(st.key, br, rentVs, mixed)}</td><td className="n">{n === 0 ? usd(st.v) : usdSigned(st.v)}</td></tr>)}</tbody>
        <tfoot><tr><td>Appraised value</td><td className="n">{usd(br.total)}</td></tr></tfoot>
      </table>
    </details>
  );
}

/** The bridge as one tooltip, for a tile that has no room for a fold. */
export function bridgeTitle(br: Bridge | null, rentVs?: number | null): string | undefined {
  if (!br) return undefined;
  return br.steps.map((st, n) => `${n === 0 ? usd(st.v) : usdSigned(st.v)}  ${bridgeLine(st.key, br, rentVs)}`).join("\n")
    + `\n= ${usd(br.total)}`;
}

/**
 * The slider's own rule for a price against the appraisal's centre — below
 * 0.95 is under market, above 1.12 over it — so the cap line and the slider
 * can never disagree about the same ask.
 */
export function priceVerdict(price: number, mid: number): "below market" | "above market" | "at market" {
  return price < mid * 0.95 ? "below market" : price > mid * 1.12 ? "above market" : "at market";
}
