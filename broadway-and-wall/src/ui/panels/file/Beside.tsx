import type { GameState } from "@/shared/engineTypes";
import { beside, step } from "@/ui/listOrder";

/** Previous and Next through the list this building was opened from (listOrder.ts), or nothing. */
export function Beside({ game, bbl }: { game: GameState; bbl: string }) {
  const near = beside(game, bbl);
  return near && <>
    <button type="button" className="btn btn-sm" disabled={!near.prev} onClick={() => step(near.prev!)}>Previous</button>
    <span className="pf-id-at mono">{near.at} of {near.of}</span>
    <button type="button" className="btn btn-sm" disabled={!near.next} onClick={() => step(near.next!)}>Next</button>
  </>;
}
