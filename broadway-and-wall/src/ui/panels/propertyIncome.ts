import type { ParcelRecord } from "@/data/types";
import type { GameState, Holding } from "@/shared/engineTypes";
import { operatingStatement } from "@/iface/gen/value";
import { withReadStatus } from "@/iface/runtime";

/** Request both reads together. Neither a prior month's statement nor a fallback
 * of all zeroes is evidence of this month's rents. A genuine zero is valid. */
export function propertyIncome(game: GameState, rec: ParcelRecord, roll: Holding) {
  const inGut = roll.renovatingUntilM !== undefined && game.month < roll.renovatingUntilM;
  const { value, pending, placeholder } = withReadStatus(() => {
    const os = operatingStatement(rec, game.econ, roll, "contract");
    const cash = inGut ? os : operatingStatement(rec, game.econ, roll, game.month);
    return { os, cash, inGut };
  });
  if (pending || placeholder || !value.os || !value.cash) return null;
  return value;
}
