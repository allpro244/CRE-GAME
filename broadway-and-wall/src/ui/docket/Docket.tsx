// THE MONTH-CLOSE DOCKET — the one stream everything that wants the player
// arrives through without stopping the clock: standing attention conditions,
// the balloon and rollover watchlist, this month's tape, the year-one nudge.
// It never blocks time — the decisions that must stop the clock keep their
// cards (ui/panels/modals.tsx); this rail is for everything that can wait a
// beat but should not wait a season.
import { useEffect, useMemo, useRef, useState } from "react";
import { useNativeReads } from "@/state/nativeReads";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { buildDocket, snoozeUntil, type DocketItem } from "@/ui/docket/build";
import { openFrom } from "@/ui/listOrder";
import "./docket.css";

/** `drop`: the same list under the top bar's button, over any page: always open, and `onGo` closes it. */
export default function Docket({ drop = false, onGo }: { drop?: boolean; onGo?: () => void }) {
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);
  const snooze = useStore((s) => s.docketSnooze);
  const page = useStore((s) => s.page);

  // Collapsed state survives reload; it is a reading preference, not a fact
  // about the campaign, so it lives in localStorage rather than the save.
  const notes = useStore((s) => s.monthNotes);
  const [openPref, setOpen] = useState(() => {
    try { return localStorage.getItem("bw:docket") !== "shut"; } catch { return true; }
  });
  const open = drop || openPref;
  // The month whose arrivals the header should pulse for, or null when quiet.
  const [pulseM, setPulseM] = useState<number | null>(null);
  // "+N more" was dead text; it opens the rest now (the list scrolls).
  const [showAll, setShowAll] = useState(false);
  const prevRef = useRef<{ month: number; keys: Set<string> } | null>(null);

  const reads = useNativeReads();
  const items = useMemo<DocketItem[]>(() => {
    if (!game || game.gameOver) return [];
    return buildDocket(game, parcels, snooze, showAll, notes);
  }, [reads, game, parcels, snooze, showAll, notes]);

  // Pulse the header once when an advance lands a month that brought
  // something new — a snooze expiring or a re-render does not qualify.
  useEffect(() => {
    if (!game) { prevRef.current = null; return; }
    const prev = prevRef.current;
    if (prev && game.month !== prev.month && items.some((it) => !prev.keys.has(it.key))) {
      setPulseM(game.month);
    }
    prevRef.current = { month: game.month, keys: new Set(items.map((it) => it.key)) };
  }, [game, items]);

  // HOW MANY ROWS ARE BELOW THE EDGE: at 1280x720 three of eight showed, and only a fade said there was more.
  const listRef = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(0);
  const measure = () => {
    const el = listRef.current;
    if (!el) { setBelow(0); return; }
    const end = el.getBoundingClientRect().bottom;
    setBelow([...el.querySelectorAll(".docket-row:not(.docket-more)")].filter((r) => { const b = r.getBoundingClientRect(); return (b.top + b.bottom) / 2 > end; }).length);
  };
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [items, open]);

  if (!game || game.gameOver || (items.length === 0 && !drop)) return null;

  // TWO GROUPS (UI_IMPROVEMENTS_PLAN §2): what wants an answer, by when; and
  // what is worth knowing. buildDocket already put the answers first.
  const answer = items.filter((it) => it.more === undefined && (it.urgent || it.due !== undefined));
  const know = items.filter((it) => !answer.includes(it));
  const folded = items.reduce((n, it) => n + (it.more ?? 0), 0);
  const knowN = know.reduce((n, it) => n + (it.more ?? 1), 0);
  const counts = [answer.length ? `${answer.length} to answer` : "", knowN ? `${knowN} notice${knowN === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ");
  // folded, the rail is one line that still says what is waiting
  const kicker = !open ? counts : `Open items ${answer.length + knowN}`;

  const toggle = () => {
    const v = !open;
    try { localStorage.setItem("bw:docket", v ? "open" : "shut"); } catch { /* private mode */ }
    setOpen(v);
  };

  const openItem = (it: DocketItem) => {
    const st = useStore.getState();
    onGo?.();
    if (it.bbls) { openFrom(it.bbls, it.bbls[0], /^(parts|repairs)-fold/.test(it.key) ? "works" : it.key.startsWith("vacant-fold") ? "leasing" : "summary"); return; }
    if (it.attnKey) { st.openAttention(it.attnKey); return; }
    if (it.bbl && it.page) { st.focus(it.bbl); st.setPage(it.page); return; }
    if (it.bbl) { st.focus(it.bbl, true); return; }
    if (it.page) st.setPage(page === it.page ? "none" : it.page);
  };
  const later = (it: DocketItem, until: number) => useStore.getState().snoozeDocket(it.key, until);

  return (
    <div className={"year-rail docket" + (drop ? " docket-drop" : "")} role="status" aria-label="Open items">
      <div
        className={"docket-head" + (pulseM === game.month ? " docket-head-pulse" : "")}
        onAnimationEnd={() => setPulseM(null)}
      >
        <div className="year-rail-kicker docket-kicker">{kicker}</div>
        {!drop && <button
          type="button"
          className="docket-chev"
          aria-expanded={open}
          onClick={toggle}
        >
          {open ? "Hide" : "Show"}
        </button>}
      </div>

      {open && (
        <div className="docket-list" ref={listRef} onScroll={measure}>
          {items.length === 0 && <div className="docket-sub">None</div>}
          {[["Answer by", answer], ["Notices", know]].map(([label, list]) => (list as DocketItem[]).length > 0 && (
            <div key={label as string} className="docket-group">
              {answer.length > 0 && <div className="docket-group-h">{label as string}</div>}
              {(list as DocketItem[]).map((it) =>
            it.more !== undefined ? (
              <button key={it.key} type="button" className="docket-row docket-more docket-more-btn" onClick={() => setShowAll(true)}>{it.title}</button>
            ) : (
              <div key={it.key} className={"docket-row" + (answer.includes(it) ? "" : " docket-plain") + (it.urgent ? " docket-urgent" : "") + (it.nudge ? " docket-nudge" : "")}>
                {answer.includes(it) && <Due due={it.due} month={game.month} urgent={it.urgent} />}
                {/* The words are the link. Every row used to carry an Open button
                    as well — two buttons a row, twelve on a busy month, every one
                    of them saying the same thing. The sentence is the target now;
                    buttons are kept for rows whose action is something other
                    than "go there". */}
                {(it.attnKey || it.bbl || it.bbls || it.page) ? (
                  <button
                    type="button"
                    className="docket-title docket-title-link"
                    onClick={() => openItem(it)}
                  >
                    <span className="docket-line">{said(it)}</span>
                    {it.sub && <span className="docket-sub">{it.sub}</span>}
                  </button>
                ) : (
                  <span className="docket-title">
                    <span className="docket-line">{said(it)}</span>
                    {it.sub && <span className="docket-sub">{it.sub}</span>}
                  </span>
                )}
                {it.leaseId !== undefined ? (
                  <span className="docket-lease-actions">
                    <button type="button" className="year-rail-go" disabled={!!it.signOff}
                      title={it.signOff}
                      onClick={() => useStore.getState().respondLoi(it.leaseId!, "accept")}>{it.prelease ? "Accept" : `Sign${it.signCost ? `, ${it.signCost}` : ""}`}</button>
                    {!it.final && <button type="button" className="year-rail-go"
                      onClick={() => {
                        onGo?.();
                        useStore.getState().setLoiFocus(it.leaseId!, true);
                        if (it.bbl) useStore.getState().focus(it.bbl);
                        useStore.getState().setPage("deals");
                      }}>Counter</button>}
                    <button type="button" className="year-rail-go"
                      onClick={() => useStore.getState().respondLoi(it.leaseId!, "decline")}>Decline</button>
                    {it.signOff && <span className="docket-off">{it.signOff}</span>}
                  </span>
                ) : it.askFix !== undefined || it.viewLoi ? (
                  <span className="docket-lease-actions">
                    {it.askFix !== undefined && <button type="button" className="year-rail-go"
                      onClick={() => { onGo?.(); useStore.getState().openProperty(it.askFix!, "ask"); }}>Set asking rent</button>}
                    <button type="button" className="year-rail-go"
                      onClick={() => {
                        onGo?.();
                        if (!it.final && it.attnKey?.startsWith("loi:")) useStore.getState().setLoiFocus(Number(it.attnKey.slice(4)));
                        useStore.getState().setPage("deals");
                      }}>{it.key.startsWith("lois:") ? "View LOIs" : "View LOI"}</button>
                  </span>
                ) : it.askId !== undefined ? (
                  <span className="docket-lease-actions">
                    <button type="button" className="year-rail-go" disabled={!!it.askOff}
                      title={it.askOff}
                      onClick={() => useStore.getState().answerAsk(it.askId!, "grant")}>Grant</button>
                    <button type="button" className="year-rail-go"
                      onClick={() => useStore.getState().answerAsk(it.askId!, "decline")}>Decline</button>
                    {it.askOff && <span className="docket-off">{it.askOff}</span>}
                  </span>
                ) : it.hire !== undefined ? (
                  <span className="docket-lease-actions">
                    <button type="button" className="year-rail-go" onClick={() => useStore.getState().broker(it.hire!, true)}>Hire broker</button>
                  </span>
                ) : it.apply ? (
                  <button type="button" className="year-rail-go docket-apply"
                    onClick={() => {
                      if (it.apply?.buyBox) useStore.getState().setBuyBox(it.apply.buyBox);
                    }}>
                    {it.apply.label}
                  </button>
                ) : <span />}
                {/* urgent items get no Later — a balloon inside six months
                    does not go away because you asked */}
                {/* A tape line is this month's news and leaves the docket next
                    month on its own, so "Later" (three months) meant nothing on
                    it: the honest control is dismiss. */}
                {it.urgent ? <span /> : it.key.startsWith("news:") ? (
                  <button
                    type="button"
                    className="year-rail-go docket-later docket-dismiss"
                    onClick={() => later(it, game.month + 1)}
                    aria-label="Dismiss"
                  >
                    ×
                  </button>
                ) : snoozeUntil(it, game.month) === undefined ? <span /> : (
                  <button
                    type="button"
                    className="year-rail-go docket-later"
                    onClick={() => later(it, snoozeUntil(it, game.month)!)}
                  >
                    Snooze {snoozeUntil(it, game.month)! - game.month} mo
                  </button>
                )}
              </div>
            ),
          )}
            </div>
          ))}
        </div>
      )}
      {open && below > 0 && <button type="button" className="docket-below" onClick={() => { if (folded) setShowAll(true); listRef.current?.scrollBy({ top: listRef.current.clientHeight * 0.8, behavior: "smooth" }); }}>{below + folded} more below</button>}
    </div>
  );
}

/** The last month to answer. Red at a month or less, or where cash is already spoken for (rule 6: red means act now). */
function Due({ due, month, urgent }: { due?: number; month: number; urgent?: boolean }) {
  return <span className={"docket-due" + (urgent || due === undefined || due - month <= 1 ? " docket-due-now" : "")}>{due === undefined ? "Now" : monthLabel(due)}</span>;
}

/** The engine's sentence, less the "answer by Oct 2000" the date beside it already says. */
function said(it: DocketItem): string {
  const s = it.due !== undefined ? it.title.replace(/[\s,.—-]*\b(answer|reply) by [A-Z][a-z]{2} \d{4}\.?$/i, "") : it.title;
  return s.replace(/\s+[—–]\s+/g, ", ");
}
