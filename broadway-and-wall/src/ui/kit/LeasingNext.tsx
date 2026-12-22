/**
 * LEASING, ITS OWN PLACE (owner: "much easier to digest, negotiate, counter,
 * accept — a smooth leasing system").
 *
 * Expiring: the leases across your buildings, soonest first.
 */
import { useMemo } from "react";
import { dominantUse } from "@/iface/gen/mix";
import { nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import type { BuiltClass } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { resolveRec } from "@/iface/gen/value";
import { blendExtendQuote, marketRentFor } from "@/iface/gen/leasing";
import { fundableNow } from "@/iface/gen/credit";
import { DataTable, Stat, StatStrip, type Col, rollTone } from "./DataTable";
import { Figure, fmtFig } from "./Figure";
import { BizLink } from "@/ui/BizSheet";

const sel = (bbl: string) => useStore.getState().select(bbl);

interface RollRow { key: string; bbl: string; addr: string; name: string; fid?: number; sf: number; rent: number; mkt: number; endM: number; idx: number }

/** The hover on a column heading, the same here and on the Rent roll. */
export const RENT_TIP = "Rent a year for each square foot";
export const VS_TIP = "This rent against what the space would get today. Red: the rent is likely to fall when the lease ends. Green: it can rise.";
const EXT_TIP = "What this tenant would sign today to stay longer: the new rent, the years added and the commission you pay";

export function LeasingExpiring() {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const ext = useMemo(() => new Map<string, ReturnType<typeof blendExtendQuote>>(), [nativeReadsVersion(), game, parcels]);
  const rows = useMemo(() => {
    const out: RollRow[] = [];
    for (const h of Object.values(game.holdings)) {
      const rec = resolveRec(parcels, game, h.bbl);
      if (!rec) continue;
      h.tenants.forEach((t, i) => {
        if (t.endM - game.month > 36) return;
        // the market rent for this tenant's own space, as on the Rent roll
        const mkt = marketRentFor(game.econ, rec, h, (t.use ?? dominantUse(rec)) as BuiltClass, "effective");
        const q = h.groundLeased ? null : blendExtendQuote(game, rec, h, i);
        out.push({ key: `${h.bbl}:${i}`, bbl: h.bbl, addr: rec.address || h.bbl, name: t.name, fid: t.fid, sf: t.sf, rent: t.rentPsf, mkt, endM: t.endM, idx: i });
        ext.set(`${h.bbl}:${i}`, q);
      });
    }
    return out;
  }, [nativeReadsVersion(), game, parcels]);
  // WHAT GOING TO THE TENANT EARLY WOULD COST, ON THE ROW (owner, 2026-11-13:
  // "when a tenant is 1.5 years out, reach out and ask if they want to
  // extend"). The button was there with no terms beside it and answered an
  // error for most tenants. Each row now carries the offer the tenant would
  // sign today (its rent, the years it adds, the commission) or why there is none.
  const have = fundableNow(game, parcels);
  const tooDear = (r: RollRow) => (ext.get(r.key)?.cost ?? 0) > have;
  const tooLate = (r: RollRow) => r.endM - game.month <= 9;
  const yrs = (m: number) => `${+(m / 12).toFixed(1)}`;
  const noExt = (r: RollRow) => tooLate(r)
    ? "Too close to the end of the lease to extend early. The tenant will write to you about renewing."
    : "This tenant would not sign an early extension today";
  const cols: Col<RollRow>[] = [
    { id: "name", label: "Tenant", get: (r) => r.name, cell: (r) => <span className="nx-strong-cell"><BizLink t={r} /></span> },
    { id: "addr", label: "Building", get: (r) => r.addr },
    { id: "sf", label: "sf", get: (r) => r.sf, fmt: "n" },
    { id: "rent", label: "$/sf", title: RENT_TIP, get: (r) => r.rent, fmt: "psf" },
    { id: "vs", label: "vs mkt", title: VS_TIP, get: (r) => (r.mkt > 0 ? r.rent / r.mkt - 1 : null), fmt: "pct", tone: (r) => rollTone(r.mkt > 0 ? r.rent / r.mkt - 1 : null) },
    { id: "end", label: "Expires", get: (r) => r.endM, cell: (r) => <span className="mono">{monthLabel(r.endM)}</span>, tone: (r) => (r.endM - game.month <= 12 ? "neg" : undefined) },
    { id: "left", label: "Months left", get: (r) => r.endM - game.month, fmt: "n" },
    { id: "ext", label: "Extend early", title: EXT_TIP, get: (r) => ext.get(r.key)?.addM ?? null,
      cell: (r) => {
        const q = ext.get(r.key);
        return q
          ? <span className="mono lz-ext" title={`${r.name} would sign today: $${q.newRent.toFixed(2)}/sf (now $${q.current.toFixed(2)}) and ${yrs(q.addM)} more years, to ${monthLabel(q.newEndM)}. The commission of ${fmtFig(q.cost, "usd")} is paid now.${
              q.giveUp <= 0 ? "" : q.newRent < q.current ? ` The lower rent costs you ${fmtFig(q.giveUp, "usd")} until the old lease would have ended.`
                : ` The rent is under market: over the added years that is ${fmtFig(q.giveUp, "usd")} less than market rent pays.`}`}>
              ${q.newRent.toFixed(2)}/sf · {yrs(q.addM)} more yrs · <span className={tooDear(r) ? "neg" : undefined}>costs {fmtFig(q.cost, "usd")}</span>
            </span>
          : <span className="nx-dim" title={noExt(r)}>{tooLate(r) ? "too close to the end" : "not today"}</span>;
      } },
  ];
  return (
    <div className="nx-place">
      <StatStrip>
        <Stat label="Ending in 3 yrs"><Figure value={rows.length} fmt="n" text={`${rows.length} lease${rows.length === 1 ? "" : "s"}`} /></Stat>
        {/* why some of the buttons below are off, in view */}
        {rows.some(tooDear) && <Stat label="You can spend"><Figure value={Math.max(0, have)} fmt="usd" tone="neg" /></Stat>}
      </StatStrip>
      <DataTable id="leasing-roll" cols={cols} rows={rows} rowKey={(r) => r.key} initialSort={{ col: "end", dir: 1 }} empty="No lease ends in the next three years"
        onRow={(r) => sel(r.bbl)}
        actions={(r) => <button type="button" className="btn" disabled={!ext.get(r.key) || tooDear(r)}
          title={tooDear(r) ? `The commission is ${fmtFig(ext.get(r.key)!.cost, "usd")}. Your cash and line of credit come to ${fmtFig(Math.max(0, have), "usd")}.`
            : ext.get(r.key) ? `Signs today on the terms in this row, and costs ${fmtFig(ext.get(r.key)!.cost, "usd")} (blend and extend)` : noExt(r)}
          onClick={(e) => { e.stopPropagation(); useStore.getState().extendLease(r.bbl, r.idx); }}>Extend early</button>} />
    </div>
  );
}
