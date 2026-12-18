// Moved from engine/negotiation.ts (TS_RETIRE_PLAN.md step 5): pure, no game state.
import type { PartyRef } from "@/shared/types/engine/types";

/** One key per party, for ids and lookups. */
export function partyKey(p: PartyRef): string {
  return p.k === "player" ? "player" : `${p.k}:${p.id}`;
}

/** One live talk per buyer per deed. */
export function negId(bbl: string, buyer: PartyRef): string {
  return `${bbl}|${partyKey(buyer)}`;
}
