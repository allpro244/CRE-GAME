// Moved from src/engine/investors.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { InvestorSource } from "@/shared/engineTypes";
import type { Band } from "@/shared/engineTypes";

/** Private real-estate equity raised a year per head, in today's dollars. Calibration (see header). */
export const EQUITY_PER_HEAD = 1500;

/** The investor types, their share of the city's pool, and the band each opens at. Shares: LP composition (see header). */
export const INVESTOR_TYPES: { id: Exclude<InvestorSource, "ff">; label: string; share: number; band: Band }[] = [
  { id: "local", label: "Local private investors", share: 0.30, band: "Emerging" },
  { id: "family", label: "Family offices and platforms", share: 0.25, band: "Proven" },
  { id: "endowment", label: "Endowments and smaller pensions", share: 0.20, band: "Institutional" },
  { id: "pension", label: "Large pensions, insurers and sovereign funds", share: 0.25, band: "Blue-chip" },
];
