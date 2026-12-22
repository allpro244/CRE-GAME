import { useEffect } from "react";
import { useStore } from "@/state/store";
import { yearReview, positiveLeverage } from "@/iface/gen/standing";
import { MILESTONES } from "@/shared/sim";
import { goalProgress, goalDef, goalsOpen } from "@/iface/gen/goals";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { openViewOn } from "@/ui/panels/shared";
import { nth, usd, pctSigned } from "@/ui/format";
import { useNativeReads } from "@/state/nativeReads";

/**
 * THE YEAR, TOLD BACK — once a December closes. A year used to pass with a
 * toast; everything a player works for (the net worth, the place on the
 * street, the milestones) was on pages they had to go and open. This is the
 * one moment the game stops and says how it went: the verdict first, the
 * numbers behind it, and the next thing worth chasing. Dismiss it anywhere.
 */
export default function YearReview() {
  useNativeReads();
  const y = useStore((s) => (s.yearReviewOpen ? s.yearReviewY : null));
  const game = useStore((s) => s.game);
  const dismiss = useStore((s) => s.dismissYearReview);
  if (y === null || !game || game.gameOver) return null;
  const r = yearReview(game, y, MILESTONES, START_YEAR);
  if (!r) return null;
  const pct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}%`;
  const interest = game.books?.find((b) => b.yr === y)?.interest ?? 0;
  const moved = r.rank0 - r.rank1;
  const parcels = useStore.getState().parcels;
  const addr = (bbl: string) => parcels?.[bbl]?.address ?? bbl;
  const go = (page: "players" | "books" | "market") => {
    if (page === "players") openViewOn("players", "street");
    useStore.getState().setPage(page);
    dismiss();
  };
  return (
    <div className="delivery-ceremony year-review" role="dialog" aria-modal="true" aria-labelledby="yr-title" onClick={dismiss}>
      <div className="delivery-stamp year-review-card" onClick={(e) => e.stopPropagation()}>
        <div className="delivery-kicker">The year · {r.year}</div>
        <div className="delivery-title year-review-verdict" id="yr-title">{r.verdict}</div>
        <div className="year-review-grid mono">
          <span>Net worth</span>
          <span className={r.nwPct < 0 ? "neg" : ""}>{usd(r.nw0)} → {usd(r.nw1)} · {pct(r.nwPct)}</span>
          <span title="How much the net worth of the middle firm in town changed over the year">A typical competitor</span>
          <span>{pct(r.streetPct)}</span>
          <span title="Your place among the firms in town, by size">Size rank</span>
          <span>
            {moved !== 0 && <>{nth(r.rank0)} → </>}<strong>{nth(r.rank1)}</strong> of {r.of}
            {moved !== 0 && <span className={moved > 0 ? "pos" : "neg"}> {moved > 0 ? "▲" : "▼"}{Math.abs(moved)}</span>}
          </span>
          {r.tier1 && (<><span title="How well known your firm is. Your reputation with investors is on Capital, Investors">Firm's standing</span><span>{r.tier0 && r.tier0 !== r.tier1 ? <>{r.tier0} → <strong>{r.tier1}</strong></> : r.tier1}</span></>)}
          {r.street.deal && (<><span>Competitors&rsquo; deal of the year</span><span>{r.street.deal.buyer} · {r.street.deal.address} · {usd(r.street.deal.price)}</span></>)}
          {r.street.failed.length > 0 && (<><span>Went bankrupt</span><span className="neg">{r.street.failed.join(", ")}</span></>)}
          {r.street.raised.length > 0 && (<><span>New competitors</span><span>{r.street.raised.join(", ")}</span></>)}
          <span title="Rent, less running costs, leasing, big works and loan payments">Cash from buildings</span>
          <span className={r.cashFromBuildings < 0 ? "neg" : ""}>{usd(r.cashFromBuildings)}</span>
          <span>Firm overhead</span>
          <span>−{usd(r.overhead)}</span>
          {interest > 0 && (<><span title="What the bank paid you on your cash">Interest on cash</span><span>{usd(interest)}</span></>)}
          {r.taxes > 0 && (<><span>Tax</span><span>−{usd(r.taxes)}</span></>)}
          <span>Deals</span>
          <span>
            {r.deedsIn} bought · {r.deedsOut} sold · {r.leases} new lease{r.leases === 1 ? "" : "s"}
          </span>
        </div>
        {(r.star || r.worry) && (
          <div className="year-review-next">
            {r.star && <div>★ <a className="lnk" onClick={() => { useStore.getState().openProperty(r.star!.bbl, "summary"); dismiss(); }}>{addr(r.star.bbl)}</a>: income went from {usd(r.star.noi0)} to {usd(r.star.noi1)} a year.</div>}
            {r.worry && <div>⚠ <a className="lnk" onClick={() => { useStore.getState().openProperty(r.worry!.bbl, "leasing"); dismiss(); }}>{addr(r.worry.bbl)}</a>: {Math.round(r.worry.occ0 * 100)}% leased a year ago, {Math.round(r.worry.occ1 * 100)}% now.</div>}
          </div>
        )}
        {(r.passed || r.passedBy) && (
          <div className="year-review-next">
            {r.passed ? <>You went past <strong>{r.passed}</strong> this year.</> : <><strong>{r.passedBy}</strong> went past you this year.</>}
          </div>
        )}
        {r.milestones.length > 0 && (
          <div className="year-review-miles">
            {r.milestones.map((m) => <div key={m}>◆ {m}</div>)}
          </div>
        )}
        {r.next && <div className="year-review-next">Next milestone: <strong>{r.next.label}</strong></div>}
        {(() => {
          const g = game.goal;
          const p = goalProgress(game, useStore.getState().parcels);
          if (!g || !p) return null;
          const d = goalDef(g.id);
          const left = Math.max(0, Math.ceil((g.deadlineM - game.month) / 12));
          return (
            <div className="year-review-next">
              Your goal, <strong>{d.label}</strong>: {g.doneM !== undefined ? "met" : g.failedM !== undefined ? "missed" : `${p.text} · ${left} year${left === 1 ? "" : "s"} left`}
              {g.doneM === undefined && g.failedM === undefined && (
                <div className="goal-bar"><span style={{ width: `${Math.round(p.share * 100)}%` }} /></div>
              )}
            </div>
          );
        })()}
        {(() => {
          const pl = parcels ? positiveLeverage(game, parcels) : null;
          if (!pl || pl.of === 0) return null;
          return (
            <div className="year-review-next">
              {pl.count > 0 && pl.best
                ? <><strong>{pl.count} of {pl.of}</strong> buildings for sale earn more on their price than the cheapest loan costs. The widest gap is at <a className="lnk" onClick={() => { useStore.getState().openProperty(pl.best!.bbl, "deal"); dismiss(); }}>{addr(pl.best.bbl)}</a>: {pl.best.cap.toFixed(2)}%, against {pl.best.coupon.toFixed(2)}% for the loan.</>
                : <>None of the {pl.of} buildings for sale earns more on its price than the cheapest loan costs, so borrowing to buy lowers your return for now.</>}
            </div>
          );
        })()}
        <div className="btn-row" style={{ marginTop: 14, justifyContent: "center", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" data-esc onClick={dismiss}>Close</button>
          <button type="button" className="btn" onClick={() => go("players")}>Competitors</button>
          <button type="button" className="btn" onClick={() => go("books")}>Books</button>
          <button type="button" className="btn" onClick={() => go("market")}>Market</button>
        </div>
      </div>
    </div>
  );
}

/** The milestone banner: gold, four seconds, gone. The list of them is on Books. */
export function MilestoneFlash() {
  const flash = useStore((s) => s.milestoneFlash);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => useStore.setState({ milestoneFlash: null }), 4200);
    return () => clearTimeout(t);
  }, [flash]);
  if (!flash) return null;
  return (
    <div className="milestone-flash" role="status" onClick={() => useStore.setState({ milestoneFlash: null })}>
      <div className="delivery-kicker">Milestone</div>
      {flash.map((m) => <div key={m} className="milestone-flash-line">◆ {m}</div>)}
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
  const card = useStore((s) => s.exitCard);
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
  const verdict = over <= 0 ? "Sold for less than it cost." : mult >= 2 ? `Sold for ${mult.toFixed(1)} times what it cost.` : mult >= 1.4 ? "Sold for well above its cost." : "Sold for more than it cost.";
  return (
    <div className="delivery-ceremony year-review" role="dialog" aria-modal="true" aria-labelledby="exit-title" onClick={dismiss}>
      <div className="delivery-stamp year-review-card" onClick={(ev) => ev.stopPropagation()}>
        <div className="delivery-kicker">Sold · {e.address}</div>
        <div className="delivery-title year-review-verdict" id="exit-title">{verdict}</div>
        <div className="year-review-grid mono">
          <span>Bought</span><span>{monthLabel(e.boughtM)} · cost {usd(e.basis)}</span>
          <span>Sold</span><span>{monthLabel(e.soldM)} · {usd(e.price)}</span>
          <span>Held</span><span>{yrs < 1 ? `${e.soldM - e.boughtM} months` : `${yrs.toFixed(1)} years`}</span>
          <span title="The sale price less all the building cost you: what you paid, closing costs and the work since">Price less cost</span>
          <span className={over < 0 ? "neg" : "pos"}><strong>{usd(over)}</strong>{mult > 0 ? ` · ${mult.toFixed(2)}×` : ""}</span>
          <span title="The price after sale costs, less your cost after depreciation. Tax on the sale is worked out on this">Taxable gain</span>
          <span>{usd(e.gain)}</span>
          {perYr !== null && (<><span title="How fast the price moved away from what the building cost you, as a yearly rate">Price change</span><span>{perYr >= 0 ? "+" : "−"}{Math.abs(perYr).toFixed(1)}% a year over cost</span></>)}
          {e.equityIn ? (<>
            <span title="Your part of the price, and all you paid since for leasing, building work and loans">Cash you put in</span><span>{usd(e.equityIn)}</span>
            <span title="The building's income, cash from new loans, and the sale after its costs, before tax">Cash you got back</span><span>{usd(e.equityOut ?? 0)}</span>
            <span title="Cash you got back divided by cash you put in">Equity multiple</span>
            <span className={(e.equityOut ?? 0) < e.equityIn ? "neg" : "pos"}><strong>{((e.equityOut ?? 0) / e.equityIn).toFixed(2)}×</strong></span>
            <span title="Your yearly return on the cash you put in, after loan payments, before tax">Yearly return (IRR)</span>
            <span className={e.irr != null && e.irr < 0 ? "neg" : undefined} title={e.irr != null ? undefined : "No single yearly return fits these cash flows."}>{e.irr != null ? `${pctSigned(e.irr)} a year` : "—"}</span>
          </>) : null}
          {card.cash !== undefined && (<><span title="The price, less the loan paid off, closing costs and any partner's share">{card.cash < 0 ? "Paid to close the sale" : "Added to your cash"}</span><span className={card.cash < 0 ? "neg" : undefined}>{usd(Math.abs(card.cash))}</span></>)}
        </div>
        <div className="btn-row" style={{ marginTop: 14, justifyContent: "center", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" data-esc onClick={dismiss}>Close</button>
          <button type="button" className="btn" onClick={() => { useStore.getState().setPage("market"); dismiss(); }}>Find a building</button>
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
  const verdict = useStore((s) => s.goalCard);
  const game = useStore((s) => s.game);
  if (!verdict || !game?.goal) return null;
  const g = game.goal;
  const d = goalDef(g.id);
  const yrs = ((verdict === "done" ? g.doneM ?? game.month : game.month) - g.setM) / 12;
  const close = () => useStore.setState({ goalCard: null });
  return (
    <div className="delivery-ceremony year-review" role="dialog" aria-modal="true" aria-labelledby="goal-title" onClick={close}>
      <div className="delivery-stamp year-review-card" onClick={(e) => e.stopPropagation()}>
        <div className="delivery-kicker">Your goal · {d.label}</div>
        <div className="delivery-title year-review-verdict" id="goal-title">
          {verdict === "done" ? `Done, in ${yrs.toFixed(1)} years.` : `Time ran out after ${d.years} years.`}
        </div>
        <div className="year-review-next">
          {d.detail}. {verdict === "done"
            ? `The deadline was ${d.years} years; you made it with ${Math.max(0, d.years - yrs).toFixed(1)} to spare.`
            : `Where it stood at the deadline: ${goalProgress(game, useStore.getState().parcels)?.text ?? "—"}.`}
          {" "}The game goes on either way.
        </div>
        <NextGoals />
        <div className="btn-row" style={{ marginTop: 14, justifyContent: "center" }}>
          <button type="button" className="btn btn-primary" data-esc onClick={close}>Carry on without one</button>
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
      <div className="delivery-kicker" style={{ marginTop: 12 }}>Set the next one</div>
      <div className="next-goals-row">
        {open.map((d) => (
          <button key={d.id} type="button" className="start-goal" onClick={() => useStore.getState().setGoal(d.id)}>
            <strong>{d.label}</strong><span>{d.detail} in {d.years} years</span>
          </button>
        ))}
      </div>
    </div>
  );
}
