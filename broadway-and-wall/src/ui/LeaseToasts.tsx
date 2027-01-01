import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStore } from "@/state/store";
import { settleReads } from "@/state/nativeReads";
import { headOf, leaseNews, rentWords, type LeaseRow } from "@/state/leaseNews";
import type { NewsRow } from "@/state/monthNews";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import { Mark, tenantMark } from "@/ui/kit/Mark";
import { cue } from "@/ui/Sounds";

const SHOW_MS = { good: 7000, bad: 10_000, news: 7000 };
/** Cards at once. The last kind waits its turn. */
const CARDS = 3;
/** Rows spelled out on one card; the rest are counted. */
const ROWS = 3;

/**
 * WHAT THE MONTH BROUGHT, IN THE CORNER. Green for a lease signed, red for a tenant who left (owner, 2026-12-01 and
 * 2026-12-31: "new leases signed to be in the top left or right and show green when a lease is signed and the details of
 * the lease and red for when someone moves out"), green for a building of yours that is complete, and plain for the rest:
 * a competitor, the market, money paid as you were told it would be. A card a kind, each the month's: what you sign in
 * the same month joins it. They want nothing, leave by themselves, wait under the pointer, never stop the clock, and a
 * press on a row goes to what it names. What wants an answer is in Open items (docket/Docket.tsx).
 */
export default function LeaseToasts() {
  const game = useStore((s) => s.game);
  const photo = useStore((s) => s.photoFrame);
  const [good, setGood] = useState<LeaseRow[]>([]);
  const [bad, setBad] = useState<LeaseRow[]>([]);
  const told = useRef<GameState | null>(null);
  useEffect(() => {
    const was = told.current, { prevForDigest, parcels, leaseNote, alertsOff, mutedAlerts } = useStore.getState();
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
    void settleReads(() => leaseNews(was, game, parcels, !alertsOff && !mutedAlerts.includes("tenant")), () => useStore.getState().game === game).then((news) => {
      if (!news) return;
      told.current = game;
      const join = (fresh: LeaseRow[]) => (rows: LeaseRow[]) => [...fresh, ...rows.filter((r) => r.m === game.month && !fresh.some((x) => x.key === r.key))];
      const paid = leaseNote?.m === game.month ? leaseNote : null;
      const signed = news.signed.map((r) => (r.bbl === paid?.bbl && r.name === paid.name ? { ...r, why: paid.text } : r));
      if (signed.length) { setGood(join(signed)); cue("signed"); }
      if (news.left.length) { setBad(join(news.left)); cue("left"); }
    });
  }, [game]);
  const month = useStore((s) => s.monthNews);
  const [read, setRead] = useState<{ m: number; keys: string[] }>({ m: -1, keys: [] });
  const unread = month && game && !game.gameOver ? month.rows.filter((r) => read.m !== month.m || !read.keys.includes(r.key)) : [];
  const built = unread.filter((r) => r.built), news = unread.filter((r) => !r.built);
  const done = (rows: NewsRow[]) => () => setRead((was) => ({ m: month!.m, keys: [...(was.m === month!.m ? was.keys : []), ...rows.map((r) => r.key)] }));
  const cards = [
    bad.length > 0 && <Card key="bad" rows={bad} good={false} close={() => setBad([])} />,
    good.length > 0 && <Card key="good" rows={good} good close={() => setGood([])} />,
    built.length > 0 && <Frame key="built" tone="good" head={built.length === 1 ? "Building complete" : `${built.length} buildings complete`} close={done(built)} of={built.length}>{built.map((r) => <News key={r.key} r={r} />)}</Frame>,
    news.length > 0 && <Frame key="news" tone="news" head={monthLabel(month!.m)} close={done(news)} of={news.length} ms={readMs(news)}>{news.map((r) => <News key={r.key} r={r} />)}</Frame>,
  ].filter(Boolean).slice(0, CARDS);
  if (photo || !cards.length) return null;
  return (
    <div className="lease-toasts" aria-live="polite">
      {cards}
    </div>
  );
}

/** As long as the words take to read. */
const readMs = (rows: NewsRow[]) => Math.min(14_000, SHOW_MS.news + rows.reduce((n, r) => n + r.title.length + (r.sub?.length ?? 0), 0) * 30);

function News({ r }: { r: NewsRow }) {
  const st = useStore.getState;
  const go = r.year ? () => st().openYearReview() : r.attnKey ? () => { void st().openAttention(r.attnKey!); } : r.bbl ? () => st().focus(r.bbl!, true) : undefined;
  const words = <><span className="lease-toast-who">{r.title}</span>{r.sub && <span className="lease-toast-line">{r.sub}</span>}</>;
  return go ? <button type="button" className="lease-toast-row" onClick={go}>{words}</button> : <div className="lease-toast-row is-still">{words}</div>;
}

function Card({ rows, good, close }: { rows: LeaseRow[]; good: boolean; close: () => void }) {
  const one = rows.length === 1, more = rows.length - ROWS;
  return (
    <Frame tone={good ? "good" : "bad"} head={headOf(rows, good)} sum={rentWords(rows, good)} close={close} of={rows}>
      {rows.slice(0, ROWS).map((r) => (
        <button key={r.key} type="button" className="lease-toast-row" onClick={() => useStore.getState().focus(r.bbl, true)}>
          <span className="lease-toast-who"><Mark kind={tenantMark(r.use)} name={r.name} />{r.name}</span>
          <span className="lease-toast-where">{r.place}</span>
          {one
            ? <span className="lease-toast-kv">{r.facts.map(([k, v]) => <span key={k}><i>{k}</i><b>{v}</b></span>)}</span>
            : <span className="lease-toast-line">{r.line}</span>}
          {r.why && <span className="lease-toast-line">{r.why}</span>}
        </button>
      ))}
      {more > 0 && <div className="lease-toast-more">{more} more</div>}
    </Frame>
  );
}

/** `of`: what is on the card. When it changes the time starts again. */
function Frame({ tone, head, sum, ms = SHOW_MS[tone], of, close, children }: {
  tone: "good" | "bad" | "news"; head: string; sum?: string; ms?: number; of: unknown; close: () => void; children: ReactNode;
}) {
  const [held, setHeld] = useState(false);
  const shut = useRef(close);
  shut.current = close;
  useEffect(() => {
    if (held) return;
    // (a card in the middle of the screen covers these: their time starts again once it is answered)
    let left = ms;
    const t = setInterval(() => {
      if (document.querySelector(".app > .modal-backdrop, .app > .delivery-ceremony")) { left = ms; return; }
      left -= 500;
      if (left <= 0) shut.current();
    }, 500);
    return () => clearInterval(t);
  }, [of, held, ms]);
  return (
    <section className={`lease-toast is-${tone}`} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      <header className="lease-toast-head">
        <span>{head}</span>
        {sum && <span className="lease-toast-sum">{sum}</span>}
        <button type="button" className="lease-toast-x" aria-label="Close" onClick={close}>×</button>
      </header>
      {children}
    </section>
  );
}
