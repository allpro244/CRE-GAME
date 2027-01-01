/**
 * THE BUILDING ITSELF, SMALL. Godot draws a scheme on its own lot, or a building that stands, one after another in a view
 * of its own, and sends back a small picture and what stands there (godot/bridge.ts requestDeskCards). On the Build desk's
 * cards that is the player's scheme in the design each card stands for (useCardPictures); beside a listing or an offer it
 * is the building it is about (BuildingPicture.tsx). Pictures are kept, so going back to a step, a height or a page shows
 * them at once; a card whose scheme changed keeps its last picture until the new one is there. Without Godot there are none.
 *
 * All of them come from one queue. What the player has just opened is drawn first; a list's pictures are patient: they
 * never push another out, and none is asked for while the clock runs, so a month takes as long with them as without.
 */
import { useEffect, useReducer, useRef } from "react";
import { GODOT, closeDeskCards, requestDeskCards, type DeskCard } from "@/godot/bridge";
import type { Stands } from "@/godot/masonDesign";
import { useStore } from "@/state/store";

/** `worn`: what a building that stands wears now (bridge.ts wornBy): a new picture when it changes. */
export interface CardPicture { id: string; scheme: DeskCard["scheme"]; view: DeskCard["view"]; worn?: string }
interface Kept { url: string | null; as: Stands | undefined }
/** `fresh`: of the scheme as it is now; otherwise the card's last one, shown until the new one is there. */
export type CardShown = Kept & { fresh: boolean };
interface Want { key: string; card: CardPicture }
/** `patient`: one of a list, and the place it lies at, which says whose turn it is: the list is drawn from its top. */
interface Asker { wants: Want[]; patient?: { current: HTMLElement | null }; tell: () => void }

const KEEP = 400;
/** Asked for at a time, so a long list never holds the page while its buildings are worked out. */
const HAND = 5;
/** ms without an answer before the queue is asked again (the city was not up), and before Godot's view for them is shut. */
const LOST = 30000, SHUT = 1500;
const kept = new Map<string, Kept>();
const keyOf = (c: CardPicture, ground: string) => ground + JSON.stringify([c.scheme, c.view, c.worn]);
/** What a scheme does not say of its lot: the town it is in, and the lots joined to it. */
const groundOf = (bbl: string | undefined) => (s: ReturnType<typeof useStore.getState>) => {
  const joined = s.game?.merged ?? {};
  return `${s.game?.citySeed}/${Object.keys(joined).filter((lot) => joined[lot] === bbl).sort()}/`;
};

const askers = new Set<Asker>();     // the newest last
let round = 0, out = 0, timer = 0, watching = false;
/** What is asked for and not answered, in order: the first is being drawn, and comes whatever is asked next. */
let pending: string[] = [];
const running = (s: ReturnType<typeof useStore.getState>) => s.ticking || s.autoplay > 0;
const soon = (ms = 120) => { window.clearTimeout(timer); timer = window.setTimeout(deal, ms); };
const lost = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { pending = []; deal(); }, LOST); };

/** The next hand: what was just opened, newest first, then the lists from their top. It takes the place of one still out. */
function deal() {
  const under = pending.slice(0, 1), hand: Want[] = [], asked = new Set(under), all = [...askers], wait = running(useStore.getState());
  const listed = wait ? [] : all.filter((x) => x.patient && x.wants.some((w) => !kept.has(w.key) && !asked.has(w.key)))
    .map((x) => ({ x, top: x.patient!.current?.getBoundingClientRect().top ?? 0 })).sort((a, b) => a.top - b.top).map(({ x }) => x);
  // one of a list at a time: it may be sorted or scrolled before the next, and the next is then the top one of what shows
  for (const a of [...all.filter((x) => !x.patient).reverse(), ...listed.slice(0, 1)])
    for (const w of a.wants) if (hand.length < HAND && !kept.has(w.key) && !asked.has(w.key)) { asked.add(w.key); hand.push(w); }
  if (!hand.length && !out) return;
  const mine = ++round;
  out = hand.length;
  pending = [...under, ...hand.map((w) => w.key)];
  requestDeskCards(hand.map(({ key, card }) => ({
    scheme: card.scheme, view: card.view,
    done: (jpeg, as) => {
      kept.set(key, { url: jpeg && `data:image/jpeg;base64,${jpeg}`, as });
      if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
      pending = pending.slice(pending.indexOf(key) + 1);     // (answers come in order: one passed over was never begun)
      for (const a of askers) if (a.wants.some((w) => w.key === key)) a.tell();
      if (mine !== round) return;
      if (--out) lost(); else deal();
    },
  })));
  if (pending.length) lost();
}

function ask(a: Asker) {
  if (!watching) {
    watching = true;
    useStore.subscribe((s, was) => { if (askers.size && running(was) && !running(s)) soon(); });
  }
  askers.add(a);
  if (!(a.patient && out)) soon();
}

function leave(a: Asker) {
  askers.delete(a);
  if (!a.patient && out) soon(0);
  if (!askers.size) window.setTimeout(() => {
    if (askers.size) return;
    window.clearTimeout(timer);
    round++;
    out = 0;
    pending = [];
    closeDeskCards();
  }, SHUT);
}

/** The pictures of `cards`, by id, asked for in their order. Nothing is asked for while `hold` (a drag under way). */
export function useCardPictures(cards: CardPicture[], hold = false, patient?: Asker["patient"]): (id: string) => CardShown | undefined {
  const [, again] = useReducer((n: number) => n + 1, 0);
  const last = useRef(new Map<string, Kept>());
  const ground = useStore(groundOf(cards[0]?.scheme.bbl));
  const keys = cards.map((c) => keyOf(c, ground));
  const all = keys.join("\n");
  useEffect(() => {
    if (!GODOT || hold) return;
    // one that came while this was hidden, or between its drawing and now: nobody was told
    if (cards.some((c, i) => { const k = kept.get(keys[i]); return k && last.current.get(c.id) !== k; })) again();
    if (keys.every((k) => kept.has(k))) return;
    const me: Asker = { wants: cards.map((card, i) => ({ card, key: keys[i] })), patient, tell: again };
    ask(me);
    return () => leave(me);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, hold, patient]);
  const fresh = new Set<string>();
  cards.forEach((c, i) => { const k = kept.get(keys[i]); if (k) { last.current.set(c.id, k); fresh.add(c.id); } });
  return (id) => { const k = last.current.get(id); return k && { ...k, fresh: fresh.has(id) }; };
}
