import { useEffect, useRef, useState } from "react";
import { useStore } from "@/state/store";
import type { NewsItem } from "@/shared/engineTypes";

type Card = NonNullable<NewsItem["lease"]> & { id: number };
const SHOW_MS = 7000;
const MAX = 4;

/**
 * A LEASE YOUR TEAM SIGNED, IN THE CORNER (owner, 2026-12-01). Each lease the
 * auto-leasing desk signs shows as a small card at the top right for a few
 * seconds — the space, the rent, the term, the free rent and the fit-out —
 * and never stops the clock. Click one to dismiss it.
 */
export default function LeaseToasts() {
  const game = useStore((s) => s.game);
  const [cards, setCards] = useState<Card[]>([]);
  const seenMonth = useRef<number | null>(null);
  const nextId = useRef(1);
  useEffect(() => {
    if (!game) return;
    const m = game.month;
    const prev = seenMonth.current;
    seenMonth.current = m;
    if (prev === null || m <= prev) return;   // nothing from before the page opened, nothing on a reload
    const fresh: Card[] = [];
    for (const n of game.news ?? []) {
      if (n.q <= prev) break;
      if (n.lease) fresh.push({ ...n.lease, id: nextId.current++ });
    }
    if (!fresh.length) return;
    setCards((cs) => [...fresh.reverse(), ...cs].slice(0, MAX));
    const ids = new Set(fresh.map((c) => c.id));
    setTimeout(() => setCards((cs) => cs.filter((c) => !ids.has(c.id))), SHOW_MS);
  }, [game]);
  if (!cards.length) return null;
  const term = (mo: number) => (mo % 12 === 0 ? `${mo / 12} year${mo === 12 ? "" : "s"}` : `${mo} months`);
  return (
    <div className="lease-toasts" aria-live="polite">
      {cards.map((c) => (
        <button key={c.id} type="button" className="lease-toast" title="Dismiss"
          onClick={() => setCards((cs) => cs.filter((x) => x.id !== c.id))}>
          <div className="lease-toast-tag">Lease signed{c.kind === "renewal" ? " · renewal" : c.kind === "expansion" ? " · expansion" : ""}</div>
          <div className="lease-toast-who">{c.name}</div>
          <div className="lease-toast-where">{c.address}</div>
          <dl className="lease-toast-kv">
            <div><dt>Size</dt><dd>{c.sf.toLocaleString()} sf</dd></div>
            <div><dt>Rent</dt><dd>${c.rentPsf.toFixed(2)}/sf a year</dd></div>
            <div><dt>Term</dt><dd>{term(c.termM)}</dd></div>
            <div><dt>Free rent</dt><dd>{c.freeM > 0 ? `${c.freeM} month${c.freeM === 1 ? "" : "s"}` : "none"}</dd></div>
            <div title="What you pay to fit out the space"><dt>Fit-out</dt><dd>{c.tiPsf > 0 ? `$${Math.round(c.tiPsf)}/sf` : "none"}</dd></div>
          </dl>
        </button>
      ))}
    </div>
  );
}
