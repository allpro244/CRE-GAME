import { useEffect, useRef, useState } from "react";
import { useStore } from "@/state/store";
import { settleReads } from "@/state/nativeReads";
import { headOf, leaseNews, rentWords, type LeaseRow } from "@/state/leaseNews";
import type { GameState } from "@/shared/engineTypes";

const SHOW_MS = { good: 7000, bad: 10_000 };
/** Rows spelled out on one card; the rest are counted. */
const ROWS = 3;

/**
 * GREEN FOR A LEASE SIGNED, RED FOR A TENANT WHO LEFT (owner, 2026-12-01 and 2026-12-31: "new leases signed to be in the
 * top left or right and show green when a lease is signed and the details of the lease and red for when someone moves
 * out"). Two cards at most, in the corner, red on top, each the month's: what you sign in the same month joins it. They leave by themselves,
 * wait under the pointer, never stop the clock, and a press on a row goes to the building.
 */
export default function LeaseToasts() {
  const game = useStore((s) => s.game);
  const photo = useStore((s) => s.photoFrame);
  const [good, setGood] = useState<LeaseRow[]>([]);
  const [bad, setBad] = useState<LeaseRow[]>([]);
  const told = useRef<GameState | null>(null);
  useEffect(() => {
    const was = told.current, { prevForDigest, parcels, leaseNote } = useStore.getState();
    if (!game || !parcels) { told.current = null; return; }
    if (was === game) return;
    // another game, or the same one opened again (a load clears `prevForDigest`): nothing happened, and old cards go
    const ran = !!was && game.month > was.month;
    if (!was || was.seed !== game.seed || game.month < was.month || (ran && !prevForDigest) || game.spectator || game.gameOver) {
      told.current = game; setGood([]); setBad([]);
      return;
    }
    if (!ran && was.lois.length === game.lois.length) { told.current = game; return; }
    // (a month that goes by before these are read is told with the next: `told` stays where it was)
    void settleReads(() => leaseNews(was, game, parcels), () => useStore.getState().game === game).then((news) => {
      if (!news) return;
      told.current = game;
      const join = (fresh: LeaseRow[]) => (rows: LeaseRow[]) => [...fresh, ...rows.filter((r) => r.m === game.month && !fresh.some((x) => x.key === r.key))];
      const paid = leaseNote?.m === game.month ? leaseNote : null;
      const signed = news.signed.map((r) => (r.bbl === paid?.bbl && r.name === paid.name ? { ...r, why: paid.text } : r));
      if (signed.length) setGood(join(signed));
      if (news.left.length) setBad(join(news.left));
    });
  }, [game]);
  if (photo || (!good.length && !bad.length)) return null;
  return (
    <div className="lease-toasts" aria-live="polite">
      {bad.length > 0 && <Card rows={bad} good={false} close={() => setBad([])} />}
      {good.length > 0 && <Card rows={good} good close={() => setGood([])} />}
    </div>
  );
}

function Card({ rows, good, close }: { rows: LeaseRow[]; good: boolean; close: () => void }) {
  const [held, setHeld] = useState(false);
  const shut = useRef(close);
  shut.current = close;
  useEffect(() => {
    if (held) return;
    // (a card in the middle of the screen covers these: their time starts again once it is answered)
    let left = good ? SHOW_MS.good : SHOW_MS.bad;
    const t = setInterval(() => {
      if (document.querySelector(".app > .modal-backdrop, .app > .delivery-ceremony")) { left = good ? SHOW_MS.good : SHOW_MS.bad; return; }
      left -= 500;
      if (left <= 0) shut.current();
    }, 500);
    return () => clearInterval(t);
  }, [rows, held, good]);
  const one = rows.length === 1, more = rows.length - ROWS;
  return (
    <section className={`lease-toast ${good ? "is-good" : "is-bad"}`} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      <header className="lease-toast-head">
        <span>{headOf(rows, good)}</span>
        <span className="lease-toast-sum">{rentWords(rows, good)}</span>
        <button type="button" className="lease-toast-x" aria-label="Close" onClick={close}>×</button>
      </header>
      {rows.slice(0, ROWS).map((r) => (
        <button key={r.key} type="button" className="lease-toast-row" onClick={() => useStore.getState().focus(r.bbl, true)}>
          <span className="lease-toast-who">{r.name}</span>
          <span className="lease-toast-where">{r.place}</span>
          {one
            ? <span className="lease-toast-kv">{r.facts.map(([k, v]) => <span key={k}><i>{k}</i><b>{v}</b></span>)}</span>
            : <span className="lease-toast-line">{r.line}</span>}
          {r.why && <span className="lease-toast-line">{r.why}</span>}
        </button>
      ))}
      {more > 0 && <div className="lease-toast-more">{more} more</div>}
    </section>
  );
}
