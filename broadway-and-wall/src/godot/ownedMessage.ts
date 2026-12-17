// Your buildings as Godot marks them (lot_marks.gd set_owned): every deed you hold gilded, the
// folded children of an assemblage with their parent, and what each deed is doing on its parapet,
// off the same records MapView reads: a sale instruction (listed; an unsolicited approach is
// somebody else's idea, not a listing), a covenant sweep on its senior or mezz paper (1), a
// workout file open with the lender (2). The map bar's Mine (ownedMark) off: nothing is marked.
import type { GameState } from "@/shared/engineTypes";

export interface OwnedStatus { listed?: boolean; distress?: 1 | 2 }
export interface OwnedMessage { t: "owned"; bbls: string[]; status: Record<string, OwnedStatus> }

export function ownedMessage(game: GameState | null | undefined, ownedMark: boolean): OwnedMessage {
  const out: OwnedMessage = { t: "owned", bbls: [], status: {} };
  if (!game || !ownedMark) return out;
  const held = new Set(Object.keys(game.holdings ?? {}));
  for (const h of Object.values(game.holdings ?? {})) {
    const distress = game.workouts?.[h.bbl] ? 2 : (h.loan?.sweep || h.mezz?.sweep) ? 1 : 0;
    const listed = !!h.sale && !h.sale.unsolicited;
    if (listed || distress) out.status[h.bbl] = { ...(listed ? { listed } : {}), ...(distress ? { distress } : {}) } as OwnedStatus;
  }
  const bbls = [...held];
  for (const [child, parent] of Object.entries(game.merged ?? {})) {
    if (!held.has(parent)) continue;
    if (!held.has(child)) bbls.push(child);
    if (out.status[parent]) out.status[child] = out.status[parent];
  }
  out.bbls = bbls.sort();
  return out;
}
