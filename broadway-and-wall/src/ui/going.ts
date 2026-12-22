/**
 * A DECISION ON ITS WAY. The engine takes a moment to answer one, and one clicked while a month closes waits for it
 * (state/store.ts holdWhileTicking). The control it was clicked on keeps its pressed look until the answer is on
 * screen (press.css `data-going`), so the click is seen to be taken.
 */
import { tellDecisions } from "@/state/store";

let clicked: Element | null = null;
const going = new Map<Element, number>();
document.addEventListener("click", (e) => {
  clicked = (e.target as Element | null)?.closest?.("button, [role=button], [role=tab], summary") ?? null;
  setTimeout(() => { clicked = null; }, 0);
}, true);

tellDecisions((over) => {
  const el = clicked;
  if (!el) return;   // (from the keyboard, or not from a click)
  going.set(el, (going.get(el) ?? 0) + 1);
  el.setAttribute("data-going", "");
  const end = () => {
    const n = (going.get(el) ?? 1) - 1;
    if (n > 0) { going.set(el, n); return; }
    going.delete(el);
    el.removeAttribute("data-going");
  };
  over.then(end, end);
});
