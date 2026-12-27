import { useEffect } from "react";
import { useStore } from "@/state/store";
import { yearReview } from "@/iface/gen/standing";
import { MILESTONES } from "@/shared/sim";
import { goalProgress, goalDef, goalsOpen } from "@/iface/gen/goals";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { nth, usd, pctSigned } from "@/ui/format";
import { FundPayout, PayoutButton } from "@/ui/panels/FundPayout";
import { Facts } from "@/ui/Facts";
import { Gloss } from "@/ui/Glossary";
import { placeName } from "@/ui/placeName";
import { useCardWait, useNativeReads } from "@/state/nativeReads";
import { Causes, moved, yearSpan } from "@/ui/why/NetWorthWhy";
import { CAUSES, nwMoveOf } from "@/ui/why/nwMove";
import { comingUp } from "@/ui/why/coming";

/**
 * THE YEAR, READ IN TEN SECONDS: what net worth did and why, the buildings behind it, and what the next twelve months hold.
 * The toast at a December's close opens it, and so does any year on the Record. Dismiss it anywhere.
 */
const MATTERED = 4, AHEAD = 6;
export default function YearReview() {
  useNativeReads();
  const y = useStore((s) => (s.yearReviewOpen ? s.yearReviewY : null));
  const game = useStore((s) => s.game), parcels = useStore((s) => s.parcels);
  const dismiss = useStore((s) => s.dismissYearReview);
  if (y === null || !game || !parcels || game.gameOver) return null;
  const r = yearReview(game, y, MILESTONES, START_YEAR);
  if (!r) return null;
  const sp = yearSpan(game, y), m = nwMoveOf(game, parcels, sp.from, sp.to);
  const latest = Math.max(...(game.yearMarks ?? []).map((k) => k.y)), first = Math.min(...(game.yearMarks ?? []).filter((k) => k.y >= 0).map((k) => k.y));
  const by = m ? [...m.deeds].sort((a, b) => Math.abs(b.sum) - Math.abs(a.sum)).slice(0, MATTERED) : [];
  const ahead = y === latest ? comingUp(game, parcels) : [];
  const nw1 = m?.nw1 ?? r.nw1, nw0 = m?.nw0 ?? r.nw0, passed = r.rank0 - r.rank1;
  const open = (bbl: string, tab: "summary" | "leasing") => { useStore.getState().openProperty(bbl, tab); dismiss(); };
  const go = (page: "books" | "firm") => { useStore.getState().setPage(page); dismiss(); };
  const turn = (to: number) => useStore.getState().openYearReview(to);
  return (
    <div className="delivery-ceremony year-review" role="dialog" aria-modal="true" aria-labelledby="yr-title" onClick={dismiss}>
      <div className="delivery-stamp yr-card" onClick={(e) => e.stopPropagation()}>
        <div className="yr-head">
          <b id="yr-title">{r.year}</b>
          <span className="yr-nav">
            <button type="button" className="btn btn-sm" aria-label="Year before" disabled={y <= first} title={y <= first ? "First year" : undefined} onClick={() => turn(y - 1)}>‹</button>
            <button type="button" className="btn btn-sm" aria-label="Year after" disabled={y >= latest} title={y >= latest ? "Latest year" : undefined} onClick={() => turn(y + 1)}>›</button>
          </span>
        </div>
        <div className="yr-sum">
          <span>Net worth <b className={nw1 < nw0 ? "neg" : undefined}>{pctSigned(nw0 > 0 ? nw1 / nw0 - 1 : 0)}</b></span>
          <span>Median competitor <b>{pctSigned(r.streetPct / 100)}</b></span>
          <span>Rank <b className={passed < 0 ? "neg" : undefined}>{passed === 0 ? nth(r.rank1) : `${nth(r.rank0)} to ${nth(r.rank1)}`}</b> of {r.of}</span>
          {r.milestones.length > 0 && <span>Reached <b>{r.milestones.join(", ").replace(/\.$/, "")}</b></span>}
        </div>
        <div className="yr-cols">
          {m && <Causes key={y} m={m} start={sp.start} end={sp.end} compact />}
          <div>
            {by.length > 0 && (
              <table className="tb">
                <thead><tr><th colSpan={2}>Largest changes by property</th></tr></thead>
                <tbody>{by.map((d) => {
                  const top = d.by.map((v, i) => ({ v, i })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v))[0];
                  return (
                    <tr key={d.bbl}><td>{d.held ? <button type="button" className="tb-link" onClick={() => open(d.bbl, "summary")}>{d.address}</button> : d.address}<div className="why-sub">{CAUSES[top.i].label} {moved(top.v)}</div></td>
                      <td className={"n" + (d.sum < 0 ? " neg" : "")}>{moved(d.sum)}</td></tr>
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
        <div className="btn-row" style={{ marginTop: 16 }}>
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
        <div className="btn-row" style={{ marginTop: 14, flexWrap: "wrap" }}>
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
  const d = goalDef(g.id);
  const yrs = ((verdict === "done" ? g.doneM ?? game.month : game.month) - g.setM) / 12;
  const close = () => useStore.setState({ goalCard: null });
  return (
    <div className="delivery-ceremony year-review" role="dialog" aria-modal="true" aria-labelledby="goal-title" data-waiting={waits(`goal:${verdict}`)} onClick={close}>
      <div className="delivery-stamp year-review-card" onClick={(e) => e.stopPropagation()}>
        <div className="delivery-title" id="goal-title">Goal {verdict === "done" ? "met" : "missed"}: {d.label}</div>
        <Facts rows={[
          ["Target", d.detail],
          ["Deadline", `${d.years} yr`],
          verdict === "done" ? ["Time taken", `${yrs.toFixed(1)} yr`]
            : ["Result", goalProgress(game, useStore.getState().parcels)?.text ?? "None"],
        ]} />
        <NextGoals />
        <div className="btn-row" style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-primary" data-esc onClick={close}>Close</button>
        </div>
      </div>
    </div>
  );
}

/** WHAT NEXT. A decided goal leaves the game with no line to aim at; these are the
 *  ones not already met, each with its own clock starting today. */
function NextGoals() {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const open = goalsOpen(game, parcels);
  if (!open.length) return null;
  return (
    <div className="next-goals">
      <div className="tb-h">Set a new goal</div>
      <div className="next-goals-row">
        {open.map((d) => (
          <button key={d.id} type="button" className="start-goal" onClick={() => useStore.getState().setGoal(d.id)}>
            <strong>{d.label}</strong><span>{d.detail}, {d.years} yr</span>
          </button>
        ))}
      </div>
    </div>
  );
}
