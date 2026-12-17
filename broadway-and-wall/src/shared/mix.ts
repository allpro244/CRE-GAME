// Moved from src/engine/mix.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { BuiltClass } from "@/shared/engineTypes";

export const USE_WORD: Record<BuiltClass, string> = {
  office: "office",
  retail: "retail",
  multifamily: "apartments",
  industrial: "industrial",
};
