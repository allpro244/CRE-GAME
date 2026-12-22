/**
 * THE PLAYER'S OWN BUILDING ON EVERY CARD of the Build desk: Godot draws the scheme on its own lot, at its own height, in
 * the design each card stands for, and sends back a small picture and what stands there (godot/bridge.ts
 * requestDeskCards). Pictures are kept, so going back to a step or a height shows them at once; a card whose scheme
 * changed keeps its last picture until the new one is there. Without Godot there are none and the cards show their colours.
 */
import { useEffect, useReducer, useRef } from "react";
import { GODOT, closeDeskCards, requestDeskCards, type DeskCard } from "@/godot/bridge";
import type { Stands } from "@/godot/masonDesign";
import { useStore } from "@/state/store";

export interface CardPicture { id: string; scheme: DeskCard["scheme"]; view: DeskCard["view"] }
interface Kept { url: string | null; as: Stands | undefined }
/** `fresh`: of the scheme as it is now; otherwise the card's last one, shown until the new one is there. */
export type CardShown = Kept & { fresh: boolean };

const KEEP = 400;
/** Asked for at a time, so a long list never holds the page while its buildings are worked out. */
const HAND = 5;
const kept = new Map<string, Kept>();
const keyOf = (c: CardPicture, ground: string) => ground + JSON.stringify([c.scheme, c.view]);
/** What a scheme does not say of its lot: the town it is in, and the lots joined to it. */
const groundOf = (bbl: string | undefined) => (s: ReturnType<typeof useStore.getState>) => {
  const joined = s.game?.merged ?? {};
  return `${s.game?.citySeed}/${Object.keys(joined).filter((lot) => joined[lot] === bbl).sort()}/`;
};

/** The pictures of `cards`, by id, asked for in their order. Nothing is asked for while `hold` (a drag under way). */
export function useCardPictures(cards: CardPicture[], hold = false): (id: string) => CardShown | undefined {
  const [, again] = useReducer((n: number) => n + 1, 0);
  const last = useRef(new Map<string, Kept>());
  const ground = useStore(groundOf(cards[0]?.scheme.bbl));
  const keys = cards.map((c) => keyOf(c, ground));
  const all = keys.join("\n");
  useEffect(() => {
    if (!GODOT || hold) return;
    const left = cards.map((c, i) => ({ c, key: keys[i] })).filter(({ key }) => !kept.has(key));
    if (!left.length) return;
    let stopped = false;
    const next = () => {
      const hand = left.splice(0, HAND);
      if (stopped || !hand.length) return;
      let out = hand.length;
      requestDeskCards(hand.map(({ c, key }) => ({
        scheme: c.scheme, view: c.view,
        done: (jpeg, as) => {
          kept.set(key, { url: jpeg && `data:image/jpeg;base64,${jpeg}`, as });
          if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
          again();
          if (!--out) next();
        },
      })));
    };
    const wait = window.setTimeout(next, 120);
    return () => { stopped = true; window.clearTimeout(wait); requestDeskCards([]); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, hold]);
  useEffect(() => () => { if (GODOT) closeDeskCards(); }, []);
  const fresh = new Set<string>();
  cards.forEach((c, i) => { const k = kept.get(keys[i]); if (k) { last.current.set(c.id, k); fresh.add(c.id); } });
  return (id) => { const k = last.current.get(id); return k && { ...k, fresh: fresh.has(id) }; };
}
