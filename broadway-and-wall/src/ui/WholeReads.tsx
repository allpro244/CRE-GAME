import { useEffect, useLayoutEffect, useReducer, useRef, type ReactNode } from "react";
import { nativeReadsWanted } from "@/iface/runtime";
import { useNativeReads } from "@/state/nativeReads";
import { useStore } from "@/state/store";
import { figuresOwed } from "@/ui/derive";

/**
 * A PAGE OPENS WITH ITS FIGURES IN. The engine answers a screen a moment after it first asks, and until then a read has its empty
 * value: the first look at a page said every firm was worth $0 and no lot was worth building on. So what is in here says Loading
 * (index.css) until one drawing of all of it owes nothing, and shows from then on for as long as it is about the same thing.
 * What reads the engine must be drawn inside: a figure read by the component that holds this one is not counted.
 */
export function WholeReads({ about, page, children }: { about: string; /** The desk page it holds (index.css, SectionNav). */ page?: string; children: ReactNode }) {
  useNativeReads();
  useStore((s) => s.game);   // (drawn again with what is in it, so the count below spans it all)
  const box = useRef<HTMLDivElement>(null), shown = useRef<string | null>(null), left = useRef(false);
  const [, drawAgain] = useReducer((n: number) => n + 1, 0);
  const before = figuresOwed();
  useLayoutEffect(() => {
    if (figuresOwed() === before && !left.current) shown.current = about;
    box.current?.toggleAttribute("data-owed", shown.current !== about);
  });
  // a desk left and opened again (RightPanel's kept desks) may hold another month's figures: it counts afresh
  useEffect(() => {
    if (left.current) { left.current = false; drawAgain(); }
    return () => { left.current = true; shown.current = null; };
  }, []);
  // a read that is never answered must not keep a page shut: with nothing on its way, it opens as it is
  useEffect(() => {
    const t = window.setInterval(() => {
      if (!box.current?.hasAttribute("data-owed") || nativeReadsWanted()) return;
      shown.current = about;
      box.current.removeAttribute("data-owed");
    }, 1000);
    return () => window.clearInterval(t);
  }, [about]);
  return <div ref={box} className={page ? "page-view" : undefined} data-page={page}>{children}</div>;
}
