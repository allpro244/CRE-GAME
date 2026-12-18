/**
 * VIEW STATE THE CLASSIC TABLES SHARE. None of it is a fact about the campaign, so none of it is saved with the game:
 * the default financing for a purchase (persisted per browser, like the other display switches) and the open drill
 * (Figure). Kept apart from `state/store.ts`. (It held the shelved new shell's view state too, retired 2026-12-17.)
 */
import { create } from "zustand";

export interface BuyPreset { product: string; lev: number }

const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };

function initialPreset(): BuyPreset {
  try {
    const v = JSON.parse(read("bw:buy-preset") ?? "null");
    if (v && typeof v.product === "string" && typeof v.lev === "number") return v;
  } catch { /* bad json */ }
  // BuyButtons' own default: the cheapest desk that quotes, at its full principal.
  return { product: "cheapest", lev: 1 };
}

interface NextState {
  buyPreset: BuyPreset;
  setBuyPreset: (p: BuyPreset) => void;
  /** The open drill, by anchor id; one at a time. */
  drill: { id: string; key: string; args?: Record<string, unknown>; x: number; y: number } | null;
  setDrill: (d: NextState["drill"]) => void;
}

export const useNext = create<NextState>((set) => ({
  buyPreset: initialPreset(),
  setBuyPreset: (p) => { write("bw:buy-preset", JSON.stringify(p)); set({ buyPreset: p }); },
  drill: null,
  setDrill: (d) => set({ drill: d }),
}));

// For the profiling harness and the screenshot driver, as `__store` is.
(window as unknown as { __nextStore?: typeof useNext }).__nextStore = useNext;
