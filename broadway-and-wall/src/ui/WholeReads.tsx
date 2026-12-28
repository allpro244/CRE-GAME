import { useEffect, useLayoutEffect, useReducer, useRef, type ReactNode } from "react";
import { nativeReadsVersion, nativeReadsWanted } from "@/iface/runtime";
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
  const game = useStore((s) => s.game);   // (drawn again with what is in it, so the count below spans it all)
  const box = useRef<HTMLDivElement>(null), shown = useRef<string | null>(null), left = useRef(false);
  // the drawing that still owed something: only an answer or another state can change that. This component drawn again on its own,
  // with what is in it left as it was, adds nothing to the count and is no proof
  const owing = useRef<{ about: string; version: number; game: unknown } | null>(null);
  const [, drawAgain] = useReducer((n: number) => n + 1, 0);
  const before = figuresOwed();
  useLayoutEffect(() => {
    const version = nativeReadsVersion(), was = owing.current;
    if (!left.current) {
      if (figuresOwed() !== before) owing.current = { about, version, game };
      else if (!was || was.about !== about || was.version !== version || was.game !== game) { owing.current = null; shown.current = about; }
    }
    box.current?.toggleAttribute("data-owed", shown.current !== about);
  });
  // a desk left and opened again (RightPanel's kept desks) may hold another month's figures: it counts afresh
  useEffect(() => {
    if (left.current) { left.current = false; drawAgain(); }
    return () => { left.current = true; shown.current = null; };
  }, []);
  // a read that is never answered must not keep a page shut: with nothing on its way, or nothing come for as long as the page goes
  // on asking an engine that is away (state/nativeReads.ts later: 20 tries), it opens as it is
  useEffect(() => {
    let since = nativeReadsVersion(), quiet = 0;
    const t = window.setInterval(() => {
      if (!box.current?.hasAttribute("data-owed")) { quiet = 0; return; }
      if (nativeReadsVersion() !== since) { since = nativeReadsVersion(); quiet = 0; }
      if (nativeReadsWanted() && ++quiet < 15) return;
      shown.current = about;
      box.current.removeAttribute("data-owed");
    }, 1000);
    return () => window.clearInterval(t);
  }, [about]);
  return <div ref={box} className={page ? "page-view" : undefined} data-page={page}>{children}</div>;
}
