import type { ReactNode } from "react";
import type { BridgeKey, BuiltClass, Econ, Holding, ValueBridge as Bridge } from "@/shared/engineTypes";
import type { ParcelRecord } from "@/data/types";
import { dominantUse } from "@/iface/gen/mix";
import { marketRentFor } from "@/iface/gen/leasing";
import { usd, usdSigned } from "@/ui/format";
import { Row } from "@/ui/panels/shared";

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

/** `rentVs` is leaseRentVsMarket for the same roll: with it, the lease step can say whether rent or occupancy is behind it. */
export function bridgeLine(key: BridgeKey, br: Bridge, rentVs?: number | null): { label: string; tip: string } {
  const p = br.parts, i = br.info;
  switch (key) {
    case "anchor": return {
      label: `Today's NOI ${usd(p.noi)} ÷ ${CLASS_WORD[i.cls] ?? i.cls} market cap rate ${pct(p.capIdx)}`,
      tip: "What buyers in this city pay for income from this type of building, from sales that have closed. The income is after property tax.",
    };
    case "stabilised": return {
      label: "Worth once full (it earns nothing today)",
      tip: "The income it could earn at the usual occupancy for this location, valued at this building's cap rate.",
    };
    case "buildingCap": return {
      label: `This building's own cap rate ${pct(p.cap)} (location, condition, quality`
        + (Math.abs(p.locPrem ?? 0) >= 0.0005 ? `; ${p.locPrem > 0 ? "+" : "−"}${pct(Math.abs(p.locPrem))} for location risk)` : ")"),
      tip: "The market cap rate changed for this building's location, condition and quality. Buyers ask for a higher rate where rents have swung more than usual, and accept a lower one where they have swung less.",
    };
    case "flatsRoll": {
      const f = i.flatsVsMkt ?? 0;
      return {
        label: `Flats' rents are ${Math.abs(100 * f).toFixed(1)}% ${f >= 0 ? "above" : "below"} market, for about ${Math.round(i.flatsMonths ?? 12)} months`,
        tip: "Flats are let for a year at a time, so only some of them move to the market rent each month. Rent control slows this down.",
      };
    }
    case "leaseRoll": {
      const up = p.gapC >= 0, years = `${i.walt.toFixed(1)} years`;
      const tip = i.leases > 0
        ? "Income above or below the usual level lasts only until the leases end, so a buyer pays for those years and not for good."
        : "With no leases to hold it, the income moves back to the usual level over time: about a quarter of the gap each year.";
      // the rent is the cause when it is clearly off market in the step's own direction
      if (i.leases > 0 && rentVs != null && Math.abs(rentVs) > 0.03 && rentVs > 0 === up) return {
        label: `Rent is ${Math.round(100 * Math.abs(rentVs))}% ${up ? "above market and falls" : "below market and can rise"} when leases end (${years} on average)`, tip,
      };
      const occ = `${Math.round(100 * i.occ)}% let, usually ${Math.round(100 * i.stabOcc)}%`;
      const fuller = i.occ - i.stabOcc;
      if (Math.abs(fuller) > 0.005 && fuller > 0 === up && (rentVs !== undefined || i.leases === 0)) return {
        label: `${up ? "Fuller" : "Emptier"} than usual (${occ})${i.leases > 0 ? `, until leases end in ${years} on average` : ", for now"}`, tip,
      };
      return { label: `Leases bring in ${up ? "more" : "less"} than usual${i.leases > 0 ? `, until they end in ${years} on average` : ", for now"}`, tip };
    }
    case "vacancy": return {
      label: "Empty space that will be let in time",
      tip: "Today's income counts the empty space as empty for good. It will be let over the time this market takes, and the rent counts from then.",
    };
    case "firstLeaseUp": return { label: "New building, still finding its first tenants", tip: "What it is worth once full, less the fit-out, the rent lost while it fills, and the risk that it does not." };
    case "vacancyFloor": return { label: "Empty space valued as if it will be let", tip: "What the building is worth once full, less the cost and time to fill the empty floors." };
    case "freeRent": return { label: "Free rent still owed to tenants", tip: "Free months already promised to tenants. A buyer takes them off the price." };
    case "landFloor": return { label: "Worth more as an empty lot", tip: "The land, less the cost of clearing it, is worth more than the building's income." };
    case "taxAbatement": return { label: "Property tax discount still to run", tip: "What the rest of the property tax discount is worth today." };
    case "noResidual": return { label: "Never counted as less than zero", tip: "The repairs cost more than the income is worth, so the value so far is below zero. A building counts as zero at the least." };
    case "runOff": return { label: "Collect today's rents and do no repairs", tip: "What the rents on today's leases bring in, after costs, taxes and maintenance. No new tenants and no resale are counted. Apartments count one year of rent." };
    case "catchUp": return { label: "Overdue repairs", tip: "What it costs to bring worn parts back up to standard." };
    case "groundRent": return { label: "Ground rent you pay", tip: "Someone else owns the land. This is what the rent for it takes off the value." };
    case "leaving": return { label: "Tenants who are leaving", tip: "The building is valued as it will stand once they have left, plus the rent they still owe." };
    case "rollover": return { label: "Cost to re-let leases ending within 12 months", tip: "Fit-out, agents' fees and empty months for the tenants who are likely to leave." };
    case "sales": return { label: "Recent sales", tip: "What buyers have lately paid for buildings of this type, against what appraisers said they were worth. Appraisers follow the sales, a few months behind." };
    case "appraiser": return { label: "The appraiser's own view", tip: "Each building's appraiser reads it a little high or low, and always the same way for the same building." };
    case "other": return { label: "Other small adjustments", tip: "Several small steps added together. Each is under half a percent of the value." };
    default: return { label: "Another adjustment", tip: "A step in the appraisal." };
  }
}

/** The bridge as a fold: the summary is whatever the caller already showed (the appraisal band), the lines open under it. */
export function ValueBridgeFold({ br, summary, rentVs }: { br: Bridge | null; summary: ReactNode; rentVs?: number | null }) {
  if (!br) return <div className="hint">{summary}</div>;
  return (
    <details className="loi-terms-fold value-bridge">
      <summary><span className="loi-terms-label">Why this price</span><span>{summary}</span></summary>
      <div className="grid">
        {br.steps.map((st, n) => {
          const { label, tip } = bridgeLine(st.key, br, rentVs);
          return <Row key={st.key} k={label} v={n === 0 ? usd(st.v) : usdSigned(st.v)} title={tip} />;
        })}
        <Row k="Appraised value, middle of the range" v={usd(br.total)} strong />
      </div>
    </details>
  );
}

/** The bridge as one tooltip, for a tile that has no room for a fold. */
export function bridgeTitle(br: Bridge | null, rentVs?: number | null): string | undefined {
  if (!br) return undefined;
  return br.steps.map((st, n) => `${n === 0 ? usd(st.v) : usdSigned(st.v)}  ${bridgeLine(st.key, br, rentVs).label}`).join("\n")
    + `\n= ${usd(br.total)}, the middle of the range`;
}

/**
 * The slider's own rule for a price against the appraisal's centre — below
 * 0.95 is under market, above 1.12 over it — so the cap line and the slider
 * can never disagree about the same ask.
 */
export function priceVerdict(price: number, mid: number): "below market" | "above market" | "at market" {
  return price < mid * 0.95 ? "below market" : price > mid * 1.12 ? "above market" : "at market";
}
