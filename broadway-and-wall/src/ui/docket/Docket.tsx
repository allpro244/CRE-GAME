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
import { buildDocket, snoozeUntil, type DocketCat, type DocketItem } from "@/ui/docket/build";
import "./docket.css";

// Never color alone: the tag text is the category.
const CAT_TAG: Record<DocketCat, string> = {
  capital: "Money", deals: "Deals", assets: "Buildings", world: "City",
};
const CAT_TITLE: Record<DocketCat, string> = {
  capital: "Loans, cash and the line of credit",
  deals: "Tenants' letters, offers and purchases",
  assets: "The buildings you own",
  world: "The city",
};

export default function Docket() {
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);
  const snooze = useStore((s) => s.docketSnooze);
  const page = useStore((s) => s.page);

  // Collapsed state survives reload; it is a reading preference, not a fact
  // about the campaign, so it lives in localStorage rather than the save.
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem("bw:docket") !== "shut"; } catch { return true; }
  });
  // The month whose arrivals the header should pulse for, or null when quiet.
  const [pulseM, setPulseM] = useState<number | null>(null);
  // "+N more" was dead text; it opens the rest now (the list scrolls).
  const [showAll, setShowAll] = useState(false);
  const prevRef = useRef<{ month: number; keys: Set<string> } | null>(null);

  const reads = useNativeReads();
  const items = useMemo<DocketItem[]>(() => {
    if (!game || game.gameOver) return [];
    return buildDocket(game, parcels, snooze, showAll);
  }, [reads, game, parcels, snooze, showAll]);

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

  if (!game || game.gameOver || items.length === 0) return null;

  // TWO GROUPS (UI_IMPROVEMENTS_PLAN §2): what wants an answer, by when; and
  // what is worth knowing. buildDocket already put the answers first.
  const answer = items.filter((it) => it.more === undefined && (it.urgent || it.due !== undefined));
  const know = items.filter((it) => !answer.includes(it));
  const knowN = know.reduce((n, it) => n + (it.more ?? 1), 0);
  const counts = [answer.length ? `${answer.length} to answer` : "", knowN ? `${knowN} to know` : ""].filter(Boolean).join(" · ");
  // folded, the rail is one line that still says what is waiting
  const kicker = !open ? counts : `On your desk · ${answer.length + knowN}`;

  const toggle = () => {
    const v = !open;
    try { localStorage.setItem("bw:docket", v ? "open" : "shut"); } catch { /* private mode */ }
    setOpen(v);
  };

  const openItem = (it: DocketItem) => {
    const st = useStore.getState();
    if (it.attnKey) { st.openAttention(it.attnKey); return; }
    if (it.bbl && it.page) { st.focus(it.bbl); st.setPage(it.page); return; }
    if (it.bbl) { st.focus(it.bbl, true); return; }
    if (it.page) st.setPage(page === it.page ? "none" : it.page);
  };
  const later = (it: DocketItem, until: number) => useStore.getState().snoozeDocket(it.key, until);
  // the whole row on hover, sentence and figures
  const whole = (it: DocketItem) => (it.sub ? `${said(it)}\n${it.sub}` : said(it));

  return (
    <div className="year-rail docket" role="status" aria-label="On your desk">
      <div
        className={"docket-head" + (pulseM === game.month ? " docket-head-pulse" : "")}
        onAnimationEnd={() => setPulseM(null)}
      >
        <div className="year-rail-kicker docket-kicker">{kicker}</div>
        <button
          type="button"
          className="docket-chev"
          aria-label={open ? "Hide the list" : "Show the list"}
          aria-expanded={open}
          onClick={toggle}
        >
          {open ? "▾" : "▸"}
        </button>
      </div>

      {open && (
        <div className="docket-list">
          {[["Answer by", answer], ["Worth knowing", know]].map(([label, list]) => (list as DocketItem[]).length > 0 && (
            <div key={label as string} className="docket-group">
              {answer.length > 0 && <div className="docket-group-h">{label as string}</div>}
              {(list as DocketItem[]).map((it) =>
            it.more !== undefined ? (
              <button key={it.key} type="button" className="docket-row docket-more docket-more-btn" onClick={() => setShowAll(true)}>{it.title}</button>
            ) : (
              <div key={it.key} className={"docket-row" + (it.urgent ? " docket-urgent" : "") + (it.nudge ? " docket-nudge" : "")}>
                <span className="docket-side">
                  {answer.includes(it) && <DueChip it={it} month={game.month} />}
                  <span className={"docket-tag docket-tag-" + (it.nudge ? "next" : it.cat)} title={it.nudge ? "Your next step" : CAT_TITLE[it.cat]}>
                    {it.nudge ? "Next" : CAT_TAG[it.cat]}
                  </span>
                </span>
                {/* The words are the link. Every row used to carry an Open button
                    as well — two buttons a row, twelve on a busy month, every one
                    of them saying the same thing. The sentence is the target now,
                    with an arrow as its affordance; buttons are kept for rows
                    whose action is something other than "go there". */}
                {(it.attnKey || it.bbl || it.page) ? (
                  <button
                    type="button"
                    className="docket-title docket-title-link"
                    title={whole(it)}
                    onClick={() => openItem(it)}
                  >
                    <span className="docket-line">{said(it)}<span className="docket-go" aria-hidden="true"> →</span></span>
                    {it.sub && <span className="docket-sub mono">{it.sub}</span>}
                  </button>
                ) : (
                  <span
                    className="docket-title"
                    title={whole(it)}
                  >
                    <span className="docket-line">{said(it)}</span>
                    {it.sub && <span className="docket-sub mono">{it.sub}</span>}
                  </span>
                )}
                {it.leaseId !== undefined ? (
                  <span className="docket-lease-actions">
                    <button type="button" className="year-rail-go" disabled={!!it.signOff}
                      title={it.signOff ?? (it.prelease ? "Accept the letter as written. The lease signs, and you pay, when the building opens."
                        : it.signCost ? `Sign the letter as written. ${it.signCost} leaves your account today.` : "Sign the letter as written. The fund pays.")}
                      onClick={() => useStore.getState().respondLoi(it.leaseId!, "accept")}>{it.prelease ? "Accept" : `Sign${it.signCost ? ` · ${it.signCost}` : ""}`}</button>
                    {!it.final && <button type="button" className="year-rail-go" title="Ask for other terms, on Deals"
                      onClick={() => {
                        useStore.getState().setLoiFocus(it.leaseId!);
                        if (it.bbl) useStore.getState().focus(it.bbl);
                        useStore.getState().setPage("deals");
                      }}>Counter</button>}
                    <button type="button" className="year-rail-go" title="Say no: the tenant will look elsewhere"
                      onClick={() => useStore.getState().respondLoi(it.leaseId!, "decline")}>Decline</button>
                    {it.signOff && <span className="docket-off">{it.signOff}</span>}
                  </span>
                ) : it.askFix !== undefined ? (
                  <span className="docket-lease-actions">
                    <button type="button" className="year-rail-go" title="Tenants offer what the building asks. Open its asking rent."
                      onClick={() => useStore.getState().openProperty(it.askFix!, "ask")}>Set the ask</button>
                    <button type="button" className="year-rail-go" title="Read the letter, counter it or sign it on Deals"
                      onClick={() => {
                        if (!it.final && it.attnKey?.startsWith("loi:")) useStore.getState().setLoiFocus(Number(it.attnKey.slice(4)));
                        useStore.getState().setPage("deals");
                      }}>Deals</button>
                  </span>
                ) : it.askId !== undefined ? (
                  <span className="docket-lease-actions">
                    <button type="button" className="year-rail-go" disabled={!!it.askOff}
                      title={it.askOff ?? `Agree to it as written. The ${it.askCost} legal fee leaves your account today.`}
                      onClick={() => useStore.getState().answerAsk(it.askId!, "grant")}>Grant · {it.askCost}</button>
                    <button type="button" className="year-rail-go" title="The lease stays as it is. The full rent makes them more likely to fail."
                      onClick={() => useStore.getState().answerAsk(it.askId!, "decline")}>Decline</button>
                    {it.askOff && <span className="docket-off">{it.askOff}</span>}
                  </span>
                ) : it.apply ? (
                  <button type="button" className="year-rail-go docket-apply" title={it.sub}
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
                    title="Dismiss"
                    aria-label="Dismiss"
                  >
                    ×
                  </button>
                ) : snoozeUntil(it, game.month) === undefined ? <span /> : (
                  <button
                    type="button"
                    className="year-rail-go docket-later"
                    onClick={() => later(it, snoozeUntil(it, game.month)!)}
                    title={`Decide later: back on your desk in ${monthLabel(snoozeUntil(it, game.month)!)}`}
                  >
                    Later
                  </button>
                )}
              </div>
            ),
          )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Months left to answer, or until a loan or a closing is due. Red only at a month or less (rule 6: red means act now). */
function DueChip({ it, month }: { it: DocketItem; month: number }) {
  const { due } = it;
  if (due === undefined) return <span className="docket-due docket-due-now" title="This cannot wait">now</span>;
  const left = due - month;
  const word = left <= 0 ? "now" : `${left} mo`;
  return <span className={"docket-due mono" + (left <= 1 ? " docket-due-now" : "")} title={`${/balloon:|^contract:|^exchange:/.test(it.attnKey ?? "") ? "Due" : "Answer"} by ${monthLabel(due)}`}>{word}</span>;
}

/** The engine's sentence, less the "answer by Oct 2000" the chip beside it already says, in the page's own words. */
function said(it: DocketItem): string {
  const s = it.due !== undefined ? it.title.replace(/(\s+to|\s*[,.—-]?)\s+(answer|reply) by [A-Z][a-z]{2} \d{4}\.?$/i, "") : it.title;
  return s.replace(/^LOI from /, "Letter from ").replace(/\s+[—–]\s+/g, ", ");
}
