import { useEffect, useMemo, useRef, useState } from "react";
import { useNativeReads } from "@/state/nativeReads";
import { useStore } from "@/state/store";
import { buildDocket } from "@/ui/docket/build";
import Docket from "@/ui/docket/Docket";

/**
 * OPEN ITEMS, ON EVERY PAGE (click count 4). The list was on the map alone: someone who advances from Portfolio or
 * Leasing never saw it, and a tenant's request lapsed unread. The top bar's button counts it and drops the same list.
 */
export default function OpenItems() {
  const reads = useNativeReads();
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);
  const snooze = useStore((s) => s.docketSnooze);
  const notes = useStore((s) => s.monthNotes);
  const page = useStore((s) => s.page);
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(12);
  const ref = useRef<HTMLDivElement>(null);
  const items = useMemo(() => (game && !game.gameOver && !game.spectator ? buildDocket(game, parcels, snooze, true, notes) : []), [reads, game, parcels, snooze, notes]);
  // red only for what cannot wait: something urgent, or an answer due this month
  const now = !!game && items.some((it) => it.urgent || (it.due !== undefined && it.due <= game.month));
  useEffect(() => { setOpen(false); }, [page]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    // (the Escape that puts the list away must not also close the page under it)
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); setOpen(false); } };
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("mousedown", down); window.removeEventListener("keydown", key, true); };
  }, [open]);
  if (!game || game.spectator) return null;
  const toggle = (e: React.MouseEvent<HTMLElement>) => {
    setLeft(Math.max(12, Math.min(e.currentTarget.getBoundingClientRect().left, window.innerWidth - 460 - 12)));
    setOpen(!open);
  };
  return (
    <div className="open-items" ref={ref}>
      <button type="button" className="tstat tstat-keep tstat-btn" style={{ "--tw": "72px" } as React.CSSProperties} onClick={toggle} aria-expanded={open} aria-haspopup="dialog">
        <span className="tstat-label">Open items</span>
        <span className={"tstat-value mono" + (now ? " neg" : "")}>{items.length}</span>
      </button>
      {open && !game.gameOver && <div className="nw-pop open-items-pop" role="dialog" aria-label="Open items" style={{ left }}><Docket drop onGo={() => setOpen(false)} /></div>}
    </div>
  );
}
