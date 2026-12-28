// WHY NET WORTH MOVED, for every screen that says so: the engine's own split (engine-rs/src/month/nwwhy.rs), asked once a
// state. The parts add up to the change to the dollar, so no screen works out one of its own.
import { derive } from "@/ui/derive";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import type { NwCause, NwMove } from "@/shared/types/engine/standing";
import { nwMove } from "@/iface/gen/standing";

/** In the engine's order. */
export const CAUSES: readonly { k: NwCause; label: string }[] = [
  { k: "rent", label: "NOI" },
  { k: "leasing", label: "TI, LC and capex" },
  { k: "values", label: "Property values" },
  { k: "loans", label: "Interest and loan fees" },
  { k: "building", label: "Construction" },
  { k: "deals", label: "Purchases and sales against appraisal" },
  { k: "partners", label: "Partners' share" },
  { k: "taxes", label: "Income taxes" },
  { k: "overhead", label: "G&A" },
  { k: "lending", label: "Interest earned" },
  { k: "fund", label: "Your fund" },
  { k: "deposits", label: "Lost deposits" },
];
/** How many of them a building can have: the rest are the firm's. */
export const ON_DEEDS = 7;

/** From the close of month `from` to that of `to`, or to now where `to` is this month. */
export const nwMoveOf = (game: GameState, parcels: ParcelTable, from: number, to: number): NwMove | null =>
  derive(game, `nwMove:${from}:${to}`, () => nwMove(game, parcels, from, to), [parcels]);

/** What January's appraisal puts a change of value down to, in the engine's order (OF_VALUES). */
export const OF_VALUES = ["Market", "Leases", "Condition", "First appraisal against price paid"] as const;

/** The first month the record holds, or null where the game has none yet. */
export const recordFrom = (g: GameState): number | null =>
  (g.nwYears?.[0] as { from: number } | undefined)?.from ?? g.nwMark?.m ?? null;
