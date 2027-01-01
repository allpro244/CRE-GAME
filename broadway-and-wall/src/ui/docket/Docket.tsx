// THE MONTH-CLOSE DOCKET — the one stream everything that wants the player
// arrives through without stopping the clock: standing attention conditions,
// the balloon and rollover watchlist, this month's tape, the year-one nudge.
// It never blocks time — the decisions that must stop the clock keep their
// cards (ui/panels/modals.tsx); this rail is for everything that can wait a
// beat but should not wait a season.
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { docketGroups, snoozeUntil, type DocketItem } from "@/ui/docket/build";
import { useOpenItems } from "@/ui/docket/useOpenItems";
import { openFrom } from "@/ui/listOrder";
import { placeName } from "@/ui/placeName";
import "./docket.css";

/** `drop`: the same list under the top bar's button, over any page: always open, and `onGo` closes it. */
export default function Docket({ drop = false, onGo }: { drop?: boolean; onGo?: () => void }) {
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);
  const page = useStore((s) => s.page);

  // Collapsed state survives reload; it is a reading preference, not a fact
  // about the campaign, so it lives in localStorage rather than the save.
  const [openPref, setOpen] = useState(() => {
    try { return localStorage.getItem("bw:docket") !== "shut"; } catch { return true; }
  });
  const open = drop || openPref;
  // NOTICES ARE ONLY NEWS (owner, 2026-12-31): one line with their number while something above them wants you, until the
  // player opens them, and then as they left it.
  const [knowPref, setKnow] = useState(() => {
    try { return localStorage.getItem("bw:docket-notices"); } catch { return null; }
  });
  // What the last month put on the list: washed once, so a new row is seen without a message about it.
  const [fresh, setFresh] = useState<{ month: number; keys: Set<string> } | null>(null);
  const prevRef = useRef<{ month: number; keys: Set<string> } | null>(null);

  const items = useOpenItems();

  // A row that comes back from a snooze, or a re-render, is not new: only one a month played here brought.
  useEffect(() => {
    if (!game) { prevRef.current = null; return; }
    const prev = prevRef.current;
    if (prev && game.month > prev.month) setFresh({ month: game.month, keys: new Set(items.filter((it) => !prev.keys.has(it.key)).map((it) => it.key)) });
    // (the month's answers may land a moment after it: what they add is new too)
    else if (prev && fresh?.month === game.month) {
      const more = items.filter((it) => !prev.keys.has(it.key) && !fresh.keys.has(it.key));
      if (more.length) setFresh({ month: game.month, keys: new Set([...fresh.keys, ...more.map((it) => it.key)]) });
    }
    prevRef.current = { month: game.month, keys: new Set(items.map((it) => it.key)) };
  }, [game, items]); // eslint-disable-line react-hooks/exhaustive-deps

  // HOW MANY ROWS ARE BELOW THE EDGE: at 1280x720 three of eight showed, and only a fade said there was more.
  const listRef = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(0);
  const measure = () => {
    const el = listRef.current;
    if (!el) { setBelow(0); return; }
    const end = el.getBoundingClientRect().bottom;
    setBelow([...el.querySelectorAll(".docket-row")].filter((r) => { const b = r.getBoundingClientRect(); return (b.top + b.bottom) / 2 > end; }).length);
  };
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [items, open, knowPref]);

  if (!game || game.gameOver || (items.length === 0 && !drop)) return null;

  // WHAT NEEDS YOU, THEN WHAT IS ONLY NEWS (owner, 2026-12-31): what is being lost under a red head, what wants an answer
  // under a blue one, and the notices last. buildDocket already put them in this order.
  const { risk, answer, know } = docketGroups(items);
  const needs = risk.length + answer.length;
  const knowOpen = drop || needs === 0 || knowPref === "open";
  const notices = `${know.length} notice${know.length === 1 ? "" : "s"}`;
  // folded, the rail is one line that still says what is waiting
  const kicker = open ? (needs ? "Needs you" : "Open items") : needs ? "Needs you" : notices;

  const toggle = () => {
    const v = !open;
    try { localStorage.setItem("bw:docket", v ? "open" : "shut"); } catch { /* private mode */ }
    setOpen(v);
  };
  const toggleKnow = () => {
    const v = knowOpen ? "shut" : "open";
    try { localStorage.setItem("bw:docket-notices", v); } catch { /* private mode */ }
    setKnow(v);
    // opened, they come up from under the edge
    if (v === "open") requestAnimationFrame(() => {
      const el = listRef.current, head = el?.querySelector<HTMLElement>(".docket-know");
      if (el && head) el.scrollBy({ top: head.getBoundingClientRect().top - el.getBoundingClientRect().top, behavior: "smooth" });
    });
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

  const placeOf = (it: DocketItem) => { const b = it.bbl ?? it.attnKey?.split(":")[1]; return b && parcels?.[b] ? placeName(parcels[b].address, b) : undefined; };
  const rows = (list: DocketItem[], wants: boolean) => list.map((it) => (
    <Row key={it.key} it={it} month={game.month} wants={wants} fresh={fresh?.month === game.month && fresh.keys.has(it.key)}
      place={placeOf(it)} open={() => openItem(it)} later={later} onGo={onGo} />
  ));

  const knowHead = drop
    ? <div className="docket-know"><span>{notices}</span></div>
    : <button type="button" className="docket-know" aria-expanded={knowOpen} onClick={toggleKnow}><span>{notices}</span><b>{knowOpen ? "Hide" : "Show"}</b></button>;

  return (
    <div className={"year-rail docket" + (drop ? " docket-drop" : "")} role="status" aria-label="Open items">
      <div className="docket-head">
        <div className="docket-kicker">{kicker}{needs > 0 && <b className={risk.length ? "neg" : ""}>{needs}</b>}</div>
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
        <div className={"docket-list" + (below > 0 ? " is-cut" : "")} ref={listRef} onScroll={measure}>
          {items.length === 0 && <div className="docket-sub">None</div>}
          {risk.length > 0 && <div className="docket-group">
            <div className="docket-band is-risk"><span>At risk</span><b>{risk.length}</b></div>
            {rows(risk, true)}
          </div>}
          {answer.length > 0 && <div className="docket-group">
            <div className="docket-band is-ask"><span>To answer</span><b>{answer.length}</b></div>
            {rows(answer, true)}
          </div>}
          {know.length > 0 && knowOpen && <div className="docket-group">
            {needs > 0 && knowHead}
            {rows(know, false)}
          </div>}
        </div>
      )}
      {open && below > 0 && <button type="button" className="docket-below" onClick={() => listRef.current?.scrollBy({ top: listRef.current.clientHeight * 0.8, behavior: "smooth" })}>{below} more below</button>}
      {/* folded, their line stands under the list: inside it, it fell below the edge unseen */}
      {open && know.length > 0 && !knowOpen && knowHead}
    </div>
  );
}

/**
 * ONE ROW. What wants you: who or where in a larger type with the last month to answer beside it, the terms on a line
 * under it, then what you can do, the answer that takes it solid. A notice is the sentence and Snooze.
 */
function Row({ it, month, wants, fresh, place, open, later, onGo }: {
  it: DocketItem; month: number; wants: boolean; fresh: boolean; place?: string;
  open: () => void; later: (it: DocketItem, until: number) => void; onGo?: () => void;
}) {
  const st = useStore.getState;
  const [head, rest] = headOf(it, wants ? place : undefined);
  const link = !!(it.attnKey || it.bbl || it.bbls || it.page);
  const until = snoozeUntil(it, month);
  const go = (label: string, act: () => void, main = false, off?: string) => (
    <button type="button" className={"year-rail-go" + (main ? " docket-main" : "")} disabled={!!off} title={off} onClick={act}>{label}</button>
  );
  const bench = (tab: "paydown" | "money" | "deal") => () => { onGo?.(); st().openProperty(it.loan!, tab); };
  const acts = it.leaseId !== undefined ? <>
    {go(it.prelease ? "Accept" : `Sign${it.signCost ? `, ${it.signCost}` : ""}`, () => { void st().respondLoi(it.leaseId!, "accept"); }, true, it.signOff)}
    {!it.final && go("Counter", () => {
      onGo?.();
      st().setLoiFocus(it.leaseId!, true);
      if (it.bbl) st().focus(it.bbl);
      st().setPage("deals");
    })}
    {go("Decline", () => { void st().respondLoi(it.leaseId!, "decline"); })}
  </> : it.askFix !== undefined || it.viewLoi ? <>
    {it.askFix !== undefined && go("Set asking rent", () => { onGo?.(); st().openProperty(it.askFix!, "ask"); })}
    {go(it.key.startsWith("lois:") ? "View LOIs" : "View LOI", () => {
      onGo?.();
      if (!it.final && it.attnKey?.startsWith("loi:")) st().setLoiFocus(Number(it.attnKey.slice(4)));
      st().setPage("deals");
    })}
  </> : it.askId !== undefined ? <>
    {go("Grant", () => { void st().answerAsk(it.askId!, "grant"); }, true, it.askOff)}
    {go("Decline", () => { void st().answerAsk(it.askId!, "decline"); })}
  </> : it.loan !== undefined ? <>
    {go("Pay down", bench("paydown"), true)}
    {go("Refinance", bench("money"))}
    {go("Sell", bench("deal"))}
  </> : it.hire !== undefined ? go("Hire broker", () => { void st().broker(it.hire!, true); })
    : it.apply ? go(it.apply.label, () => { if (it.apply?.buyBox) st().setBuyBox(it.apply.buyBox); }) : null;
  const off = it.signOff ?? it.askOff;
  // what is urgent has no Snooze: a loan due inside six months does not go away because you asked. This month's news
  // leaves on its own next month, so it is dismissed and not put off.
  const put = it.urgent ? null : it.key.startsWith("news:")
    ? <button type="button" className="year-rail-go docket-later" onClick={() => later(it, month + 1)} aria-label="Dismiss">×</button>
    : until === undefined ? null
    : <button type="button" className="year-rail-go docket-later" onClick={() => later(it, until)} title={`${until - month} mo`}>{acts ? "Snooze" : `Snooze ${until - month} mo`}</button>;
  const due = wants && <Due due={it.due} month={month} />;
  const words = <>
    {acts && due}
    <span className="docket-line">{head}</span>
    {rest && <span className="docket-sub">{rest}</span>}
    {it.sub && <span className="docket-sub">{it.sub}</span>}
  </>;
  return (
    <div className={"docket-row" + (wants ? "" : " docket-plain") + (fresh ? " docket-new" : "")}>
      {link ? <button type="button" className="docket-title docket-title-link" onClick={open}>{words}</button> : <span className="docket-title">{words}</span>}
      {!acts && <span className="docket-side">{due}{put}</span>}
      {acts && <span className="docket-lease-actions">{acts}{put}</span>}
      {off && <span className="docket-off">{off}</span>}
    </div>
  );
}

/** The last month to answer. Red at a month or less (rule 6: red means act now); that cash is at stake the head says. */
function Due({ due, month }: { due?: number; month: number }) {
  return <span className={"docket-due" + (due === undefined || due - month <= 1 ? " docket-due-now" : "")}>{due === undefined ? "Now" : `By ${monthLabel(due)}`}</span>;
}

/** The engine's sentence, less the "answer by Oct 2000" the date beside it already says. */
function said(it: DocketItem): string {
  const s = it.due !== undefined ? it.title.replace(/[\s,.—-]*\b(answer|reply) by [A-Z][a-z]{2} \d{4}\.?$/i, "") : it.title;
  return s.replace(/\s+[—–]\s+/g, ", ");
}
/** A sentence that starts with its building, "9 Larkin St: loan due", as a head and the rest. */
function headOf(it: DocketItem, place?: string): [string, string | undefined] {
  const s = said(it);
  if (!place || !s.startsWith(`${place}: `)) return [s, undefined];
  const rest = s.slice(place.length + 2);
  return [place, rest.charAt(0).toUpperCase() + rest.slice(1)];
}
