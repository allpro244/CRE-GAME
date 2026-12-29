import { Icon } from "@/ui/kit/Icon";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MenuItem } from "@/ui/kit/Menu";

export interface BarFigure { id: string; label: string; value: string; note?: ReactNode; go?: () => void }

/**
 * THE REST OF THE BAR (ui-revamp/DECLUTTER.md). The bar holds four figures, the next date and Open items; the others are one
 * click away here, each with its page, and a tick puts one on the bar for good (useColumns "topbar").
 */
export default function BarMore({ of, picks }: { of: BarFigure[]; picks: MenuItem[] }) {
  const [left, setLeft] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const open = left !== null;
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setLeft(null); };
    // (the Escape that puts the list away must not also close the page under it)
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); setLeft(null); } };
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("mousedown", down); window.removeEventListener("keydown", key, true); };
  }, [open]);
  return (
    <div className="open-items" ref={ref}>
      <button type="button" className="tstat tstat-keep tstat-btn bar-more-btn" aria-expanded={open} aria-haspopup="dialog"
        onClick={(e) => setLeft(open ? null : Math.max(12, Math.min(e.currentTarget.getBoundingClientRect().left, window.innerWidth - 380 - 12)))}>
        <span className="tstat-value">More<Icon name="down" /></span>
      </button>
      {left !== null && (
        <div className="nw-pop bar-more" role="dialog" aria-label="More figures" style={{ left }}>
          <table className="tb">
            <thead><tr><th>Figure</th><th className="n" /><th className="n">On the bar</th></tr></thead>
            <tbody>
              {of.map((f) => {
                const pick = picks.find((p) => p.label === f.label);
                return (
                  <tr key={f.id}>
                    <td>{f.go ? <button type="button" className="tb-link" onClick={() => { setLeft(null); f.go!(); }}>{f.label}</button> : f.label}</td>
                    <td className="n">{f.value}{f.note && <span className="bar-more-note">{f.note}</span>}</td>
                    <td className="n">{pick && <input type="checkbox" checked={!!pick.on} onChange={pick.act} aria-label={`Show ${f.label} on the bar`} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
