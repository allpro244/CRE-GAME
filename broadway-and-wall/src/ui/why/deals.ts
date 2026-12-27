// EVERY DEAL YOU HAVE MADE, from purchase to sale, or to today where you still own it: money in, money back and what is left.
// A sold building's figures are its sale's record (deedexit.rs close_deed_ledger), one you hold has Portfolio's (returnsSoFar).
import type { GameState } from "@/shared/engineTypes";
import type { Exit } from "@/shared/types/engine/types";
import type { ParcelTable } from "@/data/types";
import { derive } from "@/ui/derive";
import { returnsSoFar } from "@/ui/deedMarks";
import { placeName } from "@/ui/placeName";

export interface Deal {
  key: string; bbl: string; address: string; boughtM: number;
  /** null: yours today */
  soldM: number | null;
  /** The lender or creditors that took it. */
  taken?: string;
  equityIn: number; made: number; multiple: number; irr: number | null;
}
export function dealsOf(game: GameState, parcels: ParcelTable): { deals: Deal[]; unknown: Exit[] } {
  return derive(game, "career.deals", () => {
    const deals: Deal[] = [], unknown: Exit[] = [];
    for (const e of game.exits ?? []) {
      if (!e.equityIn) { unknown.push(e); continue; }
      const out = e.equityOut ?? 0;
      deals.push({
        key: `${e.bbl}:${e.soldM}`, bbl: e.bbl, address: placeName(e.address, e.bbl), boughtM: e.boughtM, soldM: e.soldM,
        taken: e.takenBy ?? (e.forced ? "lender" : undefined), equityIn: e.equityIn, made: out - e.equityIn, multiple: out / e.equityIn, irr: e.irr ?? null,
      });
    }
    for (const r of returnsSoFar(game, parcels)) {
      const h = game.holdings[r.bbl];
      if (!h) continue;
      deals.push({
        key: `${r.bbl}:held`, bbl: r.bbl, address: placeName(parcels[r.bbl]?.address, r.bbl), boughtM: h.boughtM, soldM: null,
        equityIn: r.equityIn, made: r.cashBack + r.equityNow - r.equityIn, multiple: r.multiple, irr: r.irr,
      });
    }
    return { deals: deals.sort((a, b) => b.made - a.made), unknown };
  }, [parcels]);
}
