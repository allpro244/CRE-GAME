import { useEffect, useRef, useState } from "react";

/**
 * HOW MANY CARDS ARE WAITING.
 *
 * The engine's cards (an alert, a default notice, a letter, the auction) and
 * the moments (the year, a goal, an exit, a delivery) now take the screen one
 * at a time — hud.css draws only the first. Without a count, answering one
 * and having another appear reads as the game nagging; with one, it reads as
 * a short stack of mail. The words stand in the head of the card itself
 * (hud.css data-more): in a box of their own they lay over the map's buttons.
 * It counts the cards actually mounted on the shell,
 * so it can never disagree with what is behind the one you are reading.
 */
export default function CardQueue({ extra = 0 }: { extra?: number }) {
  const [n, setN] = useState(0);
  const [card, setCard] = useState<HTMLElement | null>(null);
  const marked = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const app = document.querySelector(".app");
    if (!app) return;
    // A card that holds a queue of its own (four letters, three workouts)
    // says how many with data-queue; anything else counts as one.
    let shown: HTMLElement | null = null;
    const count = () => {
      const cards = Array.from(app.querySelectorAll<HTMLElement>(":scope > .modal-backdrop, :scope > .delivery-ceremony"));
      setN(cards.reduce((a, el) => a + Math.max(1, Number(el.dataset.queue) || 1), 0));
      // FOCUS GOES WITH THE CARD. A card that takes the screen left keyboard
      // focus on whatever was clicked behind it, so Tab walked the hidden
      // page. The card itself takes focus (not its first button — Enter must
      // never sign a lease by accident); Tab moves into its buttons from there.
      const top = cards.find((el) => el.getClientRects().length > 0) ?? null;
      const inner = top?.querySelector<HTMLElement>(".modal, .delivery-stamp") ?? null;
      if (inner && inner !== shown) {
        shown = inner;
        if (!inner.hasAttribute("tabindex")) inner.setAttribute("tabindex", "-1");
        if (!inner.contains(document.activeElement)) inner.focus({ preventScroll: true });
      }
      if (!inner) shown = null;
      setCard(inner);
    };
    // The queue inside a card changes without the card remounting.
    const mo2 = new MutationObserver(count);
    mo2.observe(app, { subtree: true, attributes: true, attributeFilter: ["data-queue"] });
    count();
    const mo = new MutationObserver(count);
    mo.observe(app, { childList: true });
    return () => { mo.disconnect(); mo2.disconnect(); };
  }, []);
  const total = n + (n > 0 ? extra : 0), words = total < 2 ? "" : `${total - 1} more waiting`;
  useEffect(() => {
    if (marked.current && marked.current !== card) marked.current.removeAttribute("data-more");
    marked.current = card;
    if (words) card?.setAttribute("data-more", words); else card?.removeAttribute("data-more");
  }, [card, words]);
  return <div className="sr-live" role="status" aria-live="polite">{words}</div>;
}
