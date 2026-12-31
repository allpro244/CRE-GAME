import { useEffect, useRef, useState } from "react";
import { useStore } from "@/state/store";
import { docketGroups } from "@/ui/docket/build";
import { useOpenItems } from "@/ui/docket/useOpenItems";
import Docket from "@/ui/docket/Docket";

/**
 * OPEN ITEMS, ON EVERY PAGE (click count 4). The list was on the map alone: someone who advances from Portfolio or
 * Leasing never saw it, and a tenant's request lapsed unread. The top bar's button counts it and drops the same list.
 */
export default function OpenItems() {
  const game = useStore((s) => s.game);
  const page = useStore((s) => s.page);
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(12);
  const ref = useRef<HTMLDivElement>(null);
  const items = useOpenItems();
  // THE ONE ALARM A PAGE KEEPS: the red head of the list is on the map, so over a page, or with the map's panel hidden,
  // the button itself turns red for as long as something is being lost (docket.css). The figure alone is red for an
  // answer that cannot wait.
  const risk = docketGroups(items).risk.length;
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
      <button type="button" className={"tstat tstat-keep tstat-btn" + (risk ? " open-items-risk" : "")} style={{ "--tw": "72px" } as React.CSSProperties} onClick={toggle} aria-expanded={open} aria-haspopup="dialog">
        <span className="tstat-label">Open items</span>
        <span className={"tstat-value mono" + (now && !risk ? " neg" : "")}>{items.length}</span>
      </button>
      {open && !game.gameOver && <div className="nw-pop open-items-pop" role="dialog" aria-label="Open items" style={{ left }}><Docket drop onGo={() => setOpen(false)} /></div>}
    </div>
  );
}
