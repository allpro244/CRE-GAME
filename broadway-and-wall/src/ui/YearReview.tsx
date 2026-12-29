import { useEffect } from "react";
import { useStore } from "@/state/store";
import { MILESTONES } from "@/shared/sim";
import { goalProgress } from "@/iface/gen/goals";
import { GoalNow, GoalPick, goalDetail, goalLabel } from "@/ui/why/Goals";
import { isLive } from "@/shared/goals";
import { firmYear, grew, lastYear, yearsAtRank } from "@/shared/years";
import { nwOf, standingOf } from "@/ui/derive";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { nth, usd, usdExact, usdSigned, pctSigned } from "@/ui/format";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { FundPayout, PayoutButton } from "@/ui/panels/FundPayout";
import { Facts } from "@/ui/Facts";
import { Gloss } from "@/ui/Glossary";
import { placeName } from "@/ui/placeName";
import { useCardWait, useNativeReads } from "@/state/nativeReads";
import { Causes, closeOf, moved } from "@/ui/why/NetWorthWhy";
import { CAUSES, nwMoveOf } from "@/ui/why/nwMove";
import { comingUp } from "@/ui/why/coming";
import Openings from "@/ui/why/Openings";

/**
 * THE YEAR, READ IN TEN SECONDS: what net worth did and why, the buildings behind it, and what the next twelve months hold.
 * With a goal it opens by itself each January, once the cards that want an answer are answered. Without one the message at
 * January's close opens it, and so does any year on the Record. Dismiss it anywhere.
 */
const MATTERED = 4, AHEAD = 6;
export default function YearReview() {
  useNativeReads();
  const y = useStore((s) => (s.yearReviewOpen ? s.yearReviewY : null));
  const game = useStore((s) => s.game), parcels = useStore((s) => s.parcels);
  const dismiss = useStore((s) => s.dismissYearReview);
  // a goal just met or missed has its own card behind this one, with the next to pick
  const decided = useStore((s) => s.goalCard !== null);
  if (y === null || !game || !parcels || game.gameOver) return null;
  // January to January, this January's appraisals with it (shared/years.ts): every figure on the card is of that one year
  const latest = lastYear(game), today = standingOf(game, parcels), t = firmYear(game, y, today);
  if (!t) return null;
  const got = MILESTONES.filter((k) => { const at = game.milestones?.[k.id]; return at !== undefined && at <= t.to && (at > t.from || t.from === 0); }).map((k) => k.label.replace(/\.$/, ""));
  const now = t.to === game.month, own = nwMoveOf(game, parcels, t.from, t.to);
  // (the months of a year more than four back are gone: its causes are the calendar year's, and their own dates and sums stand over them)
  const dec = own ? null : (game.yearMarks ?? []).find((k) => k.y === y), m = own ?? (dec ? nwMoveOf(game, parcels, dec.m - 12, dec.m) : null);
  const first = Math.min(...(game.yearMarks ?? []).filter((k) => k.y >= 0).map((k) => k.y));
  const by = m ? [...m.deeds].sort((a, b) => Math.abs(b.sum) - Math.abs(a.sum)).slice(0, MATTERED) : [];
  const ahead = y === latest ? comingUp(game, parcels) : [];
  const nw1 = own?.nw1 ?? t.nw1, nw0 = own?.nw0 ?? t.nw0, passed = t.rank0 - t.rank1, same = yearsAtRank(game, y, today), worth = y === latest ? nwOf(game, parcels) : 0;
  const open = (bbl: string, tab: "summary" | "leasing") => { useStore.getState().openProperty(bbl, tab); dismiss(); };
  const go = (page: "books" | "firm") => { useStore.getState().setPage(page); dismiss(); };
  const goals = y === latest && !game.setup?.sandbox && !game.spectator && !decided;
  const turn = (to: number) => useStore.getState().openYearReview(to);
  return (
    <div className="delivery-ceremony year-review" role="dialog" aria-modal="true" aria-labelledby="yr-title" onClick={dismiss}>
      <div className="delivery-stamp yr-card" onClick={(e) => e.stopPropagation()}>
        <div className="yr-head">
          <b id="yr-title">{START_YEAR + y}</b>
          <span className="yr-nav">
            <button type="button" className="btn btn-sm" aria-label="Year before" disabled={y <= first} title={y <= first ? "First year" : undefined} onClick={() => turn(y - 1)}>‹</button>
            <button type="button" className="btn btn-sm" aria-label="Year after" disabled={y >= latest} title={y >= latest ? "Latest year" : undefined} onClick={() => turn(y + 1)}>›</button>
          </span>
        </div>
        {/* (a past year's rank would count only the firms still here: 14 of 20 became 14 of 16) */}
        <KeyFigures items={[
          { label: "Net worth", value: usd(nw1), exact: usdExact(nw1), note: <span className={nw1 < nw0 ? "neg" : undefined}>{pctSigned(grew(nw0, nw1))} in the year</span> },
          t.median !== null && { label: "Median competitor", value: pctSigned(t.median) },
          y === latest && { label: "Rank", value: `${nth(t.rank1)} of ${t.of}`, tone: passed < 0 && "bad", note: passed !== 0 ? `was ${nth(t.rank0)}` : same > 1 ? `same for ${same} yr` : undefined },
          worth > 0 && { label: "Cash now", value: usd(game.cash), exact: usdExact(game.cash), note: `${Math.round((game.cash / worth) * 100)}% of net worth` },
        ]} />
        {got.length > 0 && <div className="yr-sum"><span>Reached <b>{got.join(", ")}</b></span></div>}
        {goals && isLive(game.goal) && <div className="yr-goal"><GoalNow leave={dismiss} offer /></div>}
        <div className="yr-cols">
          {m && <Causes key={y} m={m} start={closeOf(own ? t.from : m.from)} end={now ? "Now" : closeOf(own ? t.to : m.to)} compact />}
          <div>
            {by.length > 0 && (
              <table className="tb">
                <thead><tr><th colSpan={2}>Largest changes by property</th></tr></thead>
                <tbody>{by.map((d) => {
                  const top = d.by.map((v, i) => ({ v, i })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v))[0];
                  return (
                    <tr key={d.bbl}><td>{d.held ? <button type="button" className="tb-link" onClick={() => open(d.bbl, "summary")}>{d.address}</button> : d.address}<div className="why-sub">{CAUSES[top.i].label} {usdSigned(top.v)}</div></td>
                      <td className={"n" + (d.sum < 0 ? " neg" : "")} title={moved(d.sum)}>{usdSigned(d.sum)}</td></tr>
                  );
                })}</tbody>
              </table>
            )}
            {y === latest && (
              <table className={"tb" + (by.length ? " cap-gap" : "")}>
                <thead><tr><th colSpan={3}>Next 12 months</th></tr></thead>
                <tbody>
                  {ahead.slice(0, AHEAD).map((c) => (
                    <tr key={c.key}><td className="yr-when">{monthLabel(c.m)}</td><td>{c.bbl ? <button type="button" className="tb-link" onClick={() => open(c.bbl!, c.tab ?? "summary")}>{c.what}</button> : c.what}</td><td className="n">{c.detail}</td></tr>
                  ))}
                  {ahead.length > AHEAD && <tr><td /><td colSpan={2} className="dim">{ahead.length - AHEAD} more</td></tr>}
                  {!ahead.length && <tr><td colSpan={3} className="dim">No loans due or large leases ending</td></tr>}
                </tbody>
              </table>
            )}
          </div>
        </div>
        {/* what may come next, under what the year did */}
        {goals && !isLive(game.goal) && <div className="yr-goal yr-next"><GoalPick first={3} /></div>}
        {now && y === latest && !game.spectator && <Openings leave={dismiss} />}
        <div className="btn-row yr-acts">
          <button type="button" className="btn btn-primary" data-esc onClick={dismiss}>Close</button>
          <button type="button" className="btn" onClick={() => go("books")}>Books</button>
          <button type="button" className="btn" onClick={() => go("firm")}>Record</button>
        </div>
      </div>
    </div>
  );
}

/** The milestone banner: four seconds, gone. The list of them is on Books. */
export function MilestoneFlash() {
  const flash = useStore((s) => s.milestoneFlash);
  useEffect(() => {
    if (!flash) return;
    // under a card it is hidden (hud.css), and its seconds do not run
    let left = 4200;
    const t = setInterval(() => {
      if (document.querySelector(".app > .modal-backdrop, .app > .delivery-ceremony")) return;
      if ((left -= 300) <= 0) useStore.setState({ milestoneFlash: null });
    }, 300);
    return () => clearInterval(t);
  }, [flash]);
  if (!flash) return null;
  return (
    <div className="milestone-flash" role="status" onClick={() => useStore.setState({ milestoneFlash: null })}>
      <div className="delivery-kicker">Milestone</div>
      {flash.map((m) => <div key={m} className="milestone-flash-line">{m}</div>)}
    </div>
  );
}

/**
 * A SALE, CLOSED. An exit is the other half of every deal — the number the
 * whole hold was for — and it used to end in "Closed. Cash is position." The
 * Exit record already carried the dates, the price and the basis; this reads
 * them back. The per-year figure is the PRICE's growth over the basis — what
 * the building did. What the EQUITY did comes from the deed's own cash ledger
 * (GameState.deedCf): every dollar in and every dollar back over the hold,
 * levered and before tax, with the IRR on the dated flows. A deed with no
 * complete ledger (bought before it existed, taken through a note, financed in
 * a crossed pool) shows no equity rows rather than wrong ones.
 */
export function ExitCard() {
  useNativeReads();
  const waits = useCardWait();
  const card = useStore((s) => s.exitCards[0]);
  const game = useStore((s) => s.game);
  const dismiss = useStore((s) => s.dismissExitCard);
  const yr = useStore((s) => (s.yearReviewOpen ? s.yearReviewY : null));
  if (!card || !game || game.gameOver || yr !== null) return null;
  const e = game.exits?.[card.i];
  if (!e) return null;
  const yrs = Math.max(0, (e.soldM - e.boughtM) / 12);
  const mult = e.basis > 0 ? e.price / e.basis : 0;
  const perYr = e.basis > 0 && yrs >= 1 ? (Math.pow(mult, 1 / yrs) - 1) * 100 : null;
  // e.gain is the gain the tax is worked out on (after sale costs, on the depreciated cost), so it is not price less cost
  const over = e.price - e.basis;
  return (
    <div className="delivery-ceremony year-review" role="dialog" aria-modal="true" aria-labelledby="exit-title" data-waiting={waits(`exit:${card.i}`)} onClick={dismiss}>
      <div className="delivery-stamp year-review-card" onClick={(ev) => ev.stopPropagation()}>
        <div className="delivery-title" id="exit-title">Sold, {placeName(e.address, e.bbl)}</div>
        <Facts rows={[
          ["Purchased", monthLabel(e.boughtM)],
          ["Sold", `${monthLabel(e.soldM)}, held ${yrs < 1 ? `${e.soldM - e.boughtM} mo` : `${yrs.toFixed(1)} yr`}`],
          ["Sale price", usd(e.price)],
          ["Cost basis", usd(e.basis)],
          [over < 0 ? "Loss" : "Gain", <b key="g">{usd(Math.abs(over))}{mult > 0 ? `, ${mult.toFixed(2)}x` : ""}</b>, over < 0 ? "neg" : "pos"],
          perYr !== null && ["Growth per year over cost basis", pctSigned(perYr / 100)],
          [e.gain < 0 ? "Taxable loss" : "Taxable gain", usd(Math.abs(e.gain))],
          card.cash !== undefined && [card.cash < 0 ? "Paid from cash" : "Added to cash", usd(Math.abs(card.cash))],
        ]} />
        {e.equityIn ? <Facts head={["Equity, before tax"]} rows={[
          ["Invested", usd(e.equityIn)],
          ["Returned", usd(e.equityOut ?? 0)],
          [<Gloss key="m" term="equity multiple">Equity multiple</Gloss>, `${((e.equityOut ?? 0) / e.equityIn).toFixed(2)}x`, (e.equityOut ?? 0) < e.equityIn ? "neg" : ""],
          [<Gloss key="i" term="IRR" />, e.irr != null ? pctSigned(e.irr) : "None", e.irr != null && e.irr < 0 ? "neg" : ""],
        ]} /> : null}
        {card.fund && <FundPayout game={game} />}
        <div className="btn-row" style={{ marginTop: 16, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" data-esc onClick={dismiss}>Close</button>
          {card.fund && <PayoutButton game={game} done={dismiss} />}
          <button type="button" className="btn" onClick={() => { useStore.getState().setPage("market"); dismiss(); }}>Market</button>
          <button type="button" className="btn" onClick={() => { useStore.getState().setPage("portfolio", "Sales record"); dismiss(); }}>Sales record</button>
        </div>
      </div>
    </div>
  );
}

/**
 * THE GOAL, DECIDED. Met or out of time — the one ending a hundred-year town
 * has, because the player drew it. The game goes on either way.
 */
export function GoalCard() {
  useNativeReads();
  const waits = useCardWait();
  const verdict = useStore((s) => s.goalCard);
  const game = useStore((s) => s.game);
  if (!verdict || !game?.goal) return null;
  const g = game.goal;
  const m = (verdict === "done" ? g.doneM : g.failedM) ?? game.month;
  const close = () => useStore.setState({ goalCard: null });
  return (
    <div className="delivery-ceremony year-review" role="dialog" aria-modal="true" aria-labelledby="goal-title" data-waiting={waits(`goal:${verdict}`)} onClick={close}>
      <div className="delivery-stamp year-review-card" onClick={(e) => e.stopPropagation()}>
        <div className="delivery-title" id="goal-title">Goal {verdict === "done" ? "met" : "missed"}: {goalLabel(g)}</div>
        <Facts rows={[
          ["Target", goalDetail(g)],
          ["Deadline", monthLabel(g.deadlineM)],
          verdict === "done" ? ["Met", `${monthLabel(m)}, ${m - g.setM < 24 ? `${m - g.setM} mo` : `${((m - g.setM) / 12).toFixed(1)} yr`}`]
            : ["Result", g.result ?? goalProgress(game, useStore.getState().parcels)?.text ?? "None"],
        ]} />
        <GoalPick />
        <div className="btn-row" style={{ marginTop: 16 }}>
          <button type="button" className="btn btn-primary" data-esc onClick={close}>Close</button>
        </div>
      </div>
    </div>
  );
}
