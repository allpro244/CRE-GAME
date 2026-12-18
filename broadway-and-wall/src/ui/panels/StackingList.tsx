// FLOORPLATE STACKING — a list, not a diagram. Tenant / vacant block per floor.
import { monthLabel } from "@/shared/types";
import type { GameState, Holding, Tenant } from "@/shared/engineTypes";
import { BizLink } from "@/ui/BizSheet";
import type { ParcelRecord } from "@/data/types";
import { blocksOf, stacksOf } from "@/iface/gen/plates";
import { assignTenantFloors } from "@/ui/panels/plates";
import { sf } from "@/ui/format";
import { useNativeReads } from "@/state/nativeReads";

export function StackingList({
  rec, holding, vacantOnly,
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
    meta: string;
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
      floors: floorLo === floorHi ? `Fl ${floorLo}` : `Fl ${floorLo}–${floorHi}`,
      who: t.name,
      t,
      meta: `${sf(t.sf)} · $${t.rentPsf.toFixed(0)}/sf · exp ${monthLabel(t.endM)}`,
      floorLo,
      floorHi,
    });
  }
  for (const b of blocks) {
    const dark = holding.darkMs ?? 0;
    rows.push({
      key: `v:${b.id}`,
      floors: b.floorLo === b.floorHi ? `Fl ${b.floorLo}` : `Fl ${b.floorLo}–${b.floorHi}`,
      who: `Vacant · ${b.kind}`,
      meta: `${sf(b.sf)}${dark ? ` · ${dark} mo dark` : ""}`,
      vacant: true,
      floorLo: b.floorLo,
      floorHi: b.floorHi,
    });
  }
  rows.sort((a, b) => a.floorLo - b.floorLo || a.floorHi - b.floorHi);
  if (vacantOnly && !rows.length) return null;
  return (
    <div className="page-section">
      <div className="page-section-head">{vacantOnly ? "Vacant floors" : "Stacking · plates, not suites"}</div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Floors</th><th>Occupant</th><th className="num">Space</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={r.vacant ? "dim" : ""}>
              <td className="mono">{r.floors}</td>
              <td>{r.t ? <BizLink t={r.t} /> : r.who}</td>
              <td className="num">{r.meta}</td>
            </tr>
          ))}
          {!rows.length && (
            <tr><td colSpan={3} className="dim">No commercial plates on this deed.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
