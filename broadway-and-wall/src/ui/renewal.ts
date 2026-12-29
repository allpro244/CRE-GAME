// WHETHER A LOAN COMING DUE RENEWS BY ITSELF, for every mark and page that shows its date: the engine's own row (attention.rs
// "balloon:"), up for the last twelve months. Red is kept for one that does not.
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { attentionItems } from "@/iface/gen/sim";
import { usd } from "@/ui/format";

/** The rows of loans coming due, by building. */
export function renewals(game: GameState, parcels: ParcelTable | null): Map<string, { rolls: boolean; ratePct?: number; cash?: number }> {
  const out = new Map<string, { rolls: boolean; ratePct?: number; cash?: number }>();
  for (const a of attentionItems(game, parcels)) {
    const k = a.key.split(":");
    if (k[0] === "balloon") out.set(k[1], { rolls: k[3] === "rolls", ...a.renews });
  }
  return out;
}
/** "Renews at 7.33%, $43K" */
export const renewsWords = (r: { ratePct?: number; cash?: number }): string =>
  `Renews at ${(r.ratePct ?? 0).toFixed(2)}%${(r.cash ?? 0) >= 1000 ? `, ${usd(r.cash!)}` : ""}`;
