// Moved from src/engine/reputation.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { Band } from "@/shared/engineTypes";

export const BANDS: Band[] = ["Toxic", "Questioned", "Unknown", "Emerging", "Proven", "Institutional", "Blue-chip"];
