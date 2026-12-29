import { useEffect, useRef, useState } from "react";
import { overPage } from "@/ui/kit/overPage";
import { Icon } from "@/ui/kit/Icon";
import "./plain.css";

export interface MenuItem {
  label: string; act: () => void;
  /** Tells apart two that read the same ("Tenant left", twice). */
  id?: string;
  /** Its panel is open, or its choice is on. */
  on?: boolean;
  /** Why it cannot be pressed; and a fact beside it. */
  why?: string; note?: string;
  /** Money being lost, or a limit broken. */
  bad?: boolean;
  /** A box to tick: the list stays open for the next one. */
  tick?: boolean;
  /** Pressed several times in a row (Zoom in): the list stays open. */
  stay?: boolean;
}

/**
 * ONE BUTTON, A LIST UNDER IT. The rare controls of a row, a table or a page (ui-revamp/DECLUTTER.md rule 3).
 * `quiet`: a button drawn on every row of a table is plain text until its row is pointed at.
 */
export function Menu({ items, label = "Actions", quiet, className = "", bad, plain }: {
  items: MenuItem[]; label?: string; quiet?: boolean; className?: string; bad?: boolean;
  /** No arrow: a count that says there is more behind it ("+2"). */
  plain?: boolean;
}) {
  // where the list hangs, on the window: inside the table its frame cut the list off under the last rows
  const [at, setAt] = useState<{ right?: number; left?: number; top?: number; bottom?: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const byKey = useRef(false);
  const open = at !== null;
  // a digit key or Back leaves the page without a click. The page stays mounted, hidden (RightPanel's
  // kept desks), and the list is outside it, so it hung over the next page: shut it as the page hides.
  useEffect(() => () => setAt(null), []);
  useEffect(() => {
    if (!open) return;
    if (byKey.current) list.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
    const off = (e: Event) => { if (!btn.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node)) setAt(null); };
    document.addEventListener("mousedown", off);
    document.addEventListener("scroll", off, true);
    const key = (e: KeyboardEvent) => {
      // Escape closes the menu, not the page behind it (which left the menu floating over the map)
      if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); setAt(null); btn.current?.focus(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const all = [...(list.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
      if (!all.length) return;
      e.stopPropagation(); e.preventDefault();
      const i = all.indexOf(document.activeElement as HTMLElement), step = e.key === "ArrowDown" ? 1 : -1;
      all[i < 0 ? (step > 0 ? 0 : all.length - 1) : (i + step + all.length) % all.length].focus();
    };
    window.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("scroll", off, true); window.removeEventListener("keydown", key, true); };
  }, [open]);
  if (!items.length) return null;
  const toggle = (e: React.MouseEvent) => {
    const r = btn.current?.getBoundingClientRect();
    if (open || !r) { setAt(null); return; }
    byKey.current = e.detail === 0;
    const side = r.left < window.innerWidth / 2 ? { left: r.left } : { right: window.innerWidth - r.right };
    const tall = 34 * items.length + 14 * items.filter((i) => i.why ?? i.note).length;
    setAt(r.bottom + tall > window.innerHeight && r.top > window.innerHeight / 2 ? { ...side, bottom: window.innerHeight - r.top + 3 } : { ...side, top: r.bottom + 3 });
  };
  return (
    <span className="row-menu" onClick={(e) => e.stopPropagation()}>
      <button ref={btn} type="button" className={"btn btn-sm row-menu-btn" + (quiet ? " row-menu-quiet" : "") + (open || items.some((i) => i.on && !i.tick) ? " btn-on" : "") + (bad ? " neg" : "") + (className && ` ${className}`)}
        aria-haspopup="menu" aria-expanded={open} onClick={toggle}>{label}{!plain && <Icon name="down" />}</button>
      {at && overPage(
        <div className="row-menu-list" role="menu" ref={list} style={{ ...at, maxHeight: at.top !== undefined ? window.innerHeight - at.top - 8 : window.innerHeight - at.bottom! - 8 }}>
          {items.map((i) => (
            <button key={i.id ?? i.label} type="button" role={i.tick ? "menuitemcheckbox" : "menuitem"} aria-checked={i.tick ? !!i.on : undefined} disabled={!!i.why}
              className={"row-menu-item" + (i.on && !i.tick ? " row-menu-on" : "") + (i.bad ? " neg" : "")}
              onClick={() => { if (!i.tick && !i.stay) setAt(null); i.act(); }}>
              {i.tick && <input type="checkbox" checked={!!i.on} readOnly tabIndex={-1} aria-hidden="true" />}
              {i.label}
              {(i.why ?? i.note) && <span className="row-menu-why">{i.why ?? i.note}</span>}
            </button>
          ))}
        </div>)}
    </span>
  );
}
