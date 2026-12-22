/**
 * VIEW STATE THE TABLES SHARE: the open drill (Figure). It is no fact about the game, so it is not saved with it.
 * Kept apart from `state/store.ts`.
 */
import { create } from "zustand";

/** Read only by kit/buy.ts, which nothing calls any more: delete the two together. */
export interface BuyPreset { product: string; lev: number }

interface NextState {
  /** The open drill, by anchor id; one at a time. */
  drill: { id: string; key: string; args?: Record<string, unknown>; x: number; y: number } | null;
  setDrill: (d: NextState["drill"]) => void;
}

export const useNext = create<NextState>((set) => ({
  drill: null,
  setDrill: (d) => set({ drill: d }),
}));

// For the profiling harness and the screenshot driver, as `__store` is.
(window as unknown as { __nextStore?: typeof useNext }).__nextStore = useNext;
