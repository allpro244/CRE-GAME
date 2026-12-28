import type { Tenant } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";

/** The renewal a tenant has signed while its lease still runs: "5,779 sf at $29.71/sf from Nov 2006, 2 mo free". */
export function renewalAhead(t: Tenant): string | null {
  const r = t.renewal;
  return r ? `${Math.round(r.sf).toLocaleString()} sf at $${r.rentPsf.toFixed(2)}/sf from ${monthLabel(r.fromM)}${r.freeM > 0 ? `, ${r.freeM} mo free` : ""}` : null;
}
