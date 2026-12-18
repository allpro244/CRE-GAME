// Moved from src/engine/industries.ts (TS_RETIRE_PLAN.md step 5): the industries' tables the screens read, built from
// the BEA data (industryData.ts) and nothing else. The engine module re-exports them; nothing here reads a game state.
import { RAW, IO_RAW, INDUSTRY_IDS, COMP_PER_WORKER_2023, type IndustryId } from "./industryData";
export { INDUSTRY_IDS, type IndustryId };

export const N_IND = INDUSTRY_IDS.length;
/** IO_A[i][j]: what industry i buys from industry j per dollar of i's output (INDUSTRY_IDS order). */
export const IO_A: Record<IndustryId, readonly number[]> = IO_RAW;

export const INDUSTRY_INDEX: Record<IndustryId, number> = Object.fromEntries(INDUSTRY_IDS.map((k, i) => [k, i])) as Record<IndustryId, number>;

export type SpaceType = "office" | "industrial-mfg" | "industrial-warehouse" | "retail" | "special";
export type BuyerType = "households" | "firms" | "government" | "construction" | "exports";
export type Where = "local" | "regional" | "outside";

export interface Industry {
  id: IndustryId;
  label: string;
  /** The tenant type the screens group it under (about twenty). */
  type: string;
  group: "making" | "moving" | "selling" | "office" | "other";
  space: SpaceType;
  /** Where its firms are (see the header). */
  where: Where;
  /** Square feet a worker takes [S~]; see the header. */
  sfPerWorker: number;
  /** US employment, thousands (CES 2023) [S~]. */
  empK: number;
  /** Gross output per worker, $k of 2023 [D]. */
  outPerWorkerK: number;
  /** Compensation per worker over the all-industry average (COMP_PER_WORKER_2023) [D]. */
  wageRel: number;
  /** Per $ of output: compensation, taxes on production, gross operating surplus, rent, primary inputs [D]. */
  comp: number; prodTax: number; gos: number; rent: number; primary: number;
  /** Foreign import share of supply, and export share of output, of its commodity [D]. */
  foreignImport: number; foreignExport: number;
  /** Who buys its commodity, shares of all uses [D]. */
  buyers: Record<BuyerType, number>;
  /** What moves it, 0..1 [D]. */
  exposure: { oil: number; credit: number; construction: number; world: number };
}

export const INDUSTRIES: Record<IndustryId, Industry> = Object.fromEntries(INDUSTRY_IDS.map((id) => {
  const r = RAW[id];
  const outPerWorkerK = r.outM / r.empK;
  return [id, {
    id, label: r.label, type: r.type, group: r.group, space: r.space, where: r.where,
    sfPerWorker: r.sfPerWorker, empK: r.empK,
    outPerWorkerK, wageRel: (r.comp * outPerWorkerK * 1000) / COMP_PER_WORKER_2023,
    comp: r.comp, prodTax: r.prodTax, gos: r.gos, rent: r.rent, primary: r.primary,
    foreignImport: r.foreignImport, foreignExport: r.foreignExport,
    buyers: r.buyers, exposure: r.exposure,
  } satisfies Industry];
})) as Record<IndustryId, Industry>;

export const NAT_TREND: Record<IndustryId, number> = Object.fromEntries(INDUSTRY_IDS.map((k) => [k, RAW[k].natTrend])) as Record<IndustryId, number>;

/** The tenant types the screens group the industries under, in the order they list them. */
export const TENANT_TYPES: readonly string[] = [...new Set(INDUSTRY_IDS.map((k) => INDUSTRIES[k].type))];
