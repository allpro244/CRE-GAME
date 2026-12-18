/**
 * HOLDINGS › BUILDINGS, AS A TABLE (PLAN §5 step 5, §3.3).
 *
 * Buildings: one row per deed, every figure the building file prints for it
 * (`ownedHoldingNoiYr`, `ownedHoldingValue`, `dscr`, `occupancyRead`, `walt`).
 */
import { useMemo } from "react";
import { nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { ownedHoldingNoiYr, ownedHoldingValue, resolveRec } from "@/iface/gen/value";
import { occupancyRead, portfolioOccupancy, walt } from "@/iface/gen/leasing";
import { dscr } from "@/iface/gen/debt";
import { derive } from "@/ui/derive";
import { DataTable, Stat, StatStrip, type Col } from "./DataTable";
import { Figure } from "./Figure";
import { debtBook, firmCfMonthly } from "./derive";

// ---------------------------------------------------------------- buildings
interface BldgRow {
  bbl: string; addr: string; cls: string; sf: number; occ: number | null; rent: number | null; noi: number; value: number;
  debt: number; dscr: number | null; cfMo: number; walt: number | null; listed: boolean; land: boolean; job: boolean; doneM: number | null;
}

function bldgRows(g: GameState, p: ParcelTable): BldgRow[] {
  return derive(g, "next.bldgRows", () => {
    const out: BldgRow[] = [];
    for (const h of Object.values(g.holdings)) {
      if (g.merged?.[h.bbl]) continue;
      const rec = resolveRec(p, g, h.bbl);
      if (!rec) continue;
      const land = rec.class === "land" || !rec.bldgArea;
      const leased = h.tenants.reduce((a, t) => a + t.sf, 0);
      const noi = ownedHoldingNoiYr(g, p, h);
      const ds = ((h.loan?.monthlyPmt ?? 0) + (h.mezz?.monthlyPmt ?? 0)) * 12;
      out.push({
        bbl: h.bbl, addr: rec.address || h.bbl, cls: rec.class, sf: land ? rec.lotArea : rec.bldgArea,
        occ: land || h.groundLeased ? null : occupancyRead(rec, h).lettableOcc,
        rent: leased > 0 ? h.tenants.reduce((a, t) => a + t.sf * t.rentPsf, 0) / leased : null,
        noi, value: ownedHoldingValue(g, p, h), debt: (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0),
        dscr: h.loan ? dscr(rec, g, h) : null, cfMo: (noi - ds) / 12,
        walt: h.tenants.length ? walt(h, g.month) : null, listed: !!h.sale, land, job: !!g.developments[h.bbl], doneM: g.developments[h.bbl]?.deliverM ?? null,
      });
    }
    return out;
  }, [p]);
}

const bcols: Col<BldgRow>[] = [
  { id: "addr", label: "Address", get: (r) => r.addr, cell: (r) => <span className="nx-strong-cell">{r.addr}{r.listed ? <span className="nx-chip nx-chip-teal">Listed</span> : null}{r.job ? <span className="nx-chip nx-chip-gold">Under construction</span> : null}</span> },
  { id: "cls", label: "Use", get: (r) => r.cls },
  // a job in the ground: the month it is due to deliver (it slips when the job does)
  { id: "done", label: "Completes", get: (r) => r.doneM, cell: (r) => <span className="mono">{r.doneM === null ? "—" : monthLabel(r.doneM)}</span> },
  { id: "sf", label: "sf", get: (r) => r.sf, fmt: "n" },
  { id: "occ", label: "Occ", get: (r) => r.occ, fmt: "pct", tone: (r) => (r.occ !== null && r.occ < 0.75 ? "neg" : undefined) },
  { id: "rent", label: "Rent", get: (r) => r.rent, fmt: "psf" },
  { id: "noi", label: "NOI", get: (r) => r.noi, fmt: "usd", tone: (r) => (r.noi < 0 ? "neg" : undefined) },
  { id: "value", label: "Value", get: (r) => r.value, fmt: "usd" },
  { id: "cap", label: "Cap", get: (r) => (r.value > 0 && !r.land ? r.noi / r.value : null), fmt: "pct", hidden: true },
  { id: "debt", label: "Debt", get: (r) => r.debt, fmt: "usd" },
  { id: "ltv", label: "LTV", get: (r) => (r.value > 0 && r.debt > 0 ? r.debt / r.value : null), fmt: "pct", hidden: true },
  { id: "dscr", label: "DSCR", get: (r) => r.dscr, fmt: "x", tone: (r) => (r.dscr !== null && r.dscr < 1.2 ? "neg" : undefined) },
  { id: "cf", label: "CF / mo", get: (r) => r.cfMo, fmt: "usd", tone: (r) => (r.cfMo < 0 ? "neg" : undefined) },
  { id: "walt", label: "WALT", get: (r) => r.walt, fmt: "x", cell: (r) => <span>{r.walt !== null ? r.walt.toFixed(1) + " y" : "—"}</span> },
];

export function HoldingsBuildings() {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const rows = useMemo(() => bldgRows(game, parcels), [nativeReadsVersion(), game, parcels]);
  const occ = useMemo(() => portfolioOccupancy(game, parcels), [nativeReadsVersion(), game, parcels]);
  const value = rows.reduce((a, r) => a + r.value, 0);
  const noi = rows.reduce((a, r) => a + r.noi, 0);
  const debt = debtBook(game).secured;
  return (
    <div className="nx-place">
      <StatStrip>
        <Stat label="Deeds"><Figure value={rows.length} fmt="n" /></Stat>
        {rows.some((r) => r.job) && <Stat label="Building"><Figure value={rows.filter((r) => r.job).length} fmt="n" /></Stat>}
        <Stat label="Value"><Figure value={value} fmt="usd" drill="nw" /></Stat>
        <Stat label="NOI"><Figure value={noi} fmt="usd" drill="cf" /></Stat>
        <Stat label="Cap"><Figure value={value > 0 ? noi / value : null} fmt="pct" /></Stat>
        <Stat label="Debt"><Figure value={debt} fmt="usd" drill="debt" /></Stat>
        <Stat label="LTV"><Figure value={value > 0 ? debt / value : null} fmt="pct" drill="debt" /></Stat>
        <Stat label="Occ"><Figure value={occ?.occ ?? null} fmt="pct" drill="occ" /></Stat>
        <Stat label="CF / mo"><Figure value={firmCfMonthly(game, parcels)} fmt="usd" drill="cf" /></Stat>
      </StatStrip>
      <DataTable id="holdings-bldgs" cols={bcols} rows={rows} rowKey={(r) => r.bbl} initialSort={{ col: "value", dir: -1 }} empty="No deeds"
        onRow={(r) => useStore.getState().select(r.bbl)} />
    </div>
  );
}

