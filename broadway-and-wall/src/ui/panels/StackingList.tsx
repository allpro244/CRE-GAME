// FLOORPLATE STACKING — a list, not a diagram. Tenant / vacant block per floor.
import { monthLabel } from "@/shared/types";
import type { GameState, Holding, Tenant } from "@/shared/engineTypes";
import { BizLink } from "@/ui/BizSheet";
import type { ParcelRecord } from "@/data/types";
import { blocksOf, stacksOf } from "@/iface/gen/plates";
import { marketedAgeM } from "@/iface/gen/leasing";
import { assignTenantFloors } from "@/ui/panels/plates";
import { monthsWord, sf } from "@/ui/format";
import { useNativeReads } from "@/state/nativeReads";

export function StackingList({
  rec, holding, vacantOnly, game,
}: {
  /** Only the empty floors: the rent roll below carries each tenant's floors. */
  vacantOnly?: boolean;
  rec: ParcelRecord;
  holding: Holding;
  game: GameState;
}) {
  useNativeReads();
  // the floors and the empty blocks on a copy of the roll: a screen must never stamp the store (plates.ts blocksRead)
  const fl = holding.tenants.map((t) => ({ ...t }));
  assignTenantFloors(rec, fl);
  const stacks = stacksOf(rec);
  const blocks = blocksOf(rec, { ...holding, tenants: fl });
  if (!stacks.length) return null;
  const rows: {
    key: string;
    floors: string;
    who: string;
    area: number;
    /** what a tenant pays and when it ends; how long a vacant block has been empty */
    rent?: string;
    when: string;
    vacant?: boolean;
    t?: Tenant;
    floorLo: number;
    floorHi: number;
  }[] = [];
  for (const [i, t] of (vacantOnly ? [] : holding.tenants).entries()) {
    if (t.use === "multifamily") continue;
    const { floorLo, floorHi } = fl[i];
    if (floorLo == null || floorHi == null) continue;
    rows.push({
      key: `t:${t.name}:${t.startM}`,
      floors: floorLo === floorHi ? `${floorLo}` : `${floorLo} to ${floorHi}`,
      who: t.name,
      t,
      area: t.sf,
      rent: `$${t.rentPsf.toFixed(2)}/sf`,
      when: monthLabel(t.endM),
      floorLo,
      floorHi,
    });
  }
  for (const b of blocks) {
    const empty = Math.round(marketedAgeM(holding, b.use, game.month));
    rows.push({
      key: `v:${b.id}`,
      floors: b.floorLo === b.floorHi ? `${b.floorLo}` : `${b.floorLo} to ${b.floorHi}`,
      who: b.kind === "floors" ? "Full floor" : b.kind === "remnant" ? "Remnant" : "Partial floor",
      area: b.sf,
      when: empty > 0 ? monthsWord(empty) : "",
      vacant: true,
      floorLo: b.floorLo,
      floorHi: b.floorHi,
    });
  }
  rows.sort((a, b) => a.floorLo - b.floorLo || a.floorHi - b.floorHi);
  if (vacantOnly && !rows.length) return null;
  return (
    <div className="page-section">
      <div className="page-section-head">{vacantOnly ? "Vacant floors" : "Stacking plan"}</div>
      <table className="tb">
        <thead>
          <tr>
            <th>Floor</th><th>{vacantOnly ? "Space" : "Tenant"}</th><th className="n">Area</th>
            {!vacantOnly && <th className="n">Rent</th>}
            <th className="n">{vacantOnly ? "Vacant for" : "Expires"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={r.vacant ? "dim" : ""}>
              <td>{r.floors}</td>
              <td>{r.t ? <BizLink t={r.t} /> : vacantOnly ? r.who : `Vacant, ${r.who.toLowerCase()}`}</td>
              <td className="n">{sf(r.area)}</td>
              {!vacantOnly && <td className="n">{r.rent}</td>}
              <td className="n">{r.vacant && !vacantOnly ? (r.when ? `Vacant ${r.when}` : "") : r.when}</td>
            </tr>
          ))}
          {!rows.length && (
            <tr><td colSpan={5}>No commercial leases.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
