/** UI re-export — routing logic lives in engine for harness coverage. */
import type { GameState } from "@/shared/engineTypes";
import type { Page } from "@/state/store";
import { routeAttention as routeAttentionEngine } from "@/iface/gen/attentionRoute";
import type { AttentionRoute as EngineAttentionRoute } from "@/shared/types/engine/attentionRoute";

export type AttentionRoute = Omit<EngineAttentionRoute, "page"> & { page?: Page };

export function routeAttention(key: string, game: GameState | null): AttentionRoute {
  return routeAttentionEngine(key, game);
}
