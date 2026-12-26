import { useEffect } from "react";
import { useStore } from "@/state/store";
import { yearReview, positiveLeverage } from "@/iface/gen/standing";
import { MILESTONES } from "@/shared/sim";
import { goalProgress, goalDef, goalsOpen } from "@/iface/gen/goals";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { openViewOn } from "@/ui/panels/shared";
import { nth, usd, usdSigned, pctSigned } from "@/ui/format";
import { FundPayout, PayoutButton } from "@/ui/panels/FundPayout";
import { Facts } from "@/ui/Facts";
import { Gloss } from "@/ui/Glossary";
import { placeName } from "@/ui/placeName";
import { useCardWait, useNativeReads } from "@/state/nativeReads";

/**
 * THE YEAR, TOLD BACK — once a December closes. A year used to pass with a
 * toast; everything a player works for (the net worth, the place on the
 * street, the milestones) was on pages they had to go and open. This is the
 * one moment the game stops and says how it went, in tables: this year beside
 * the last, the year's cash and deals, the competitors. Dismiss it anywhere.
 */
export default function YearReview() {
  useNativeReads();
  const y = useStore((s) => (s.yearReviewOpen ? s.yearReviewY : null));
  const game = useStore((s) => s.game);
  const dismiss = useStore((s) => s.dismissYearReview);
  if (y === null || !game || game.gameOver) return null;
  const r = yearReview(game, y, MILESTONES, START_YEAR);
  if (!r) return null;
  const pct = (x: number) => pctSigned(x / 100);
  const moved = r.rank0 - r.rank1;
  const parcels = useStore.getState().parcels;
  const at = (bbl: string, tab: "summary" | "leasing" | "deal") => (
    <button type="button" className="tb-link" onClick={() => { useStore.getState().openProperty(bbl, tab); dismiss(); }}>{placeName(parcels?.[bbl]?.address, bbl)}</button>
  );
  const g = game.goal;
  const goal = g ? goalProgress(game, parcels) : null;
  const pl = parcels ? positiveLeverage(game, parcels) : null;
  const go = (page: "players" | "books" | "market") => {
    if (page === "players") openViewOn("players", "street");
    useStore.getState().setPage(page);
    dismiss();
  };
  return (
    <div className="delivery-ceremony year-review" role="dialog" aria-modal="true" aria-labelledby="yr-title" onClick={dismiss}>
      <div className="delivery-stamp year-review-card" onClick={(e) => e.stopPropagation()}>
        <div className="delivery-title" id="yr-title">{r.year} annual review</div>
        <table className="tb">
          <thead><tr><th>Firm</th><th className="n">{r.year - 1}</th><th className="n">{r.year}</th><th className="n">Change</th></tr></thead>
          <tbody>
            <tr><td>Net worth</td><td className="n">{usd(r.nw0)}</td><td className="n"><b>{usd(r.nw1)}</b></td><td className={"n" + (r.nwPct < 0 ? " neg" : "")}>{pct(r.nwPct)}</td></tr>
            <tr><td>Median competitor net worth</td><td className="n" /><td className="n" /><td className="n">{pct(r.streetPct)}</td></tr>
            <tr><td>Size rank, of {r.of}</td><td className="n">{nth(r.rank0)}</td><td className="n">{nth(r.rank1)}</td>
              <td className={"n" + (moved < 0 ? " neg" : "")}>{moved === 0 ? "" : `${moved > 0 ? "Up" : "Down"} ${Math.abs(moved)}`}</td></tr>
            {r.tier1 && <tr><td>Reputation</td><td className="n">{r.tier0 ?? ""}</td><td className="n">{r.tier1}</td><td className="n" /></tr>}
            {r.star && <tr><td>Largest <Gloss term="NOI" /> gain: {at(r.star.bbl, "summary")}</td><td className="n">{usd(r.star.noi0)}</td><td className="n">{usd(r.star.noi1)}</td><td className="n">{usdSigned(r.star.noi1 - r.star.noi0)}</td></tr>}
            {r.worry && <tr><td>Largest occupancy loss: {at(r.worry.bbl, "leasing")}</td><td className="n">{Math.round(r.worry.occ0 * 100)}%</td><td className="n">{Math.round(r.worry.occ1 * 100)}%</td>
              <td className="n neg">{Math.round((r.worry.occ1 - r.worry.occ0) * 100).toString().replace("-", "\u2212")} pts</td></tr>}
          </tbody>
        </table>
        <Facts head={["Cash and deals"]} rows={[
          ["Buildings, after leasing, capex and debt service", usd(r.cashFromBuildings), r.cashFromBuildings < 0 ? "neg" : ""],
          [<Gloss key="g" term="G&A" />, usd(-r.overhead)],
          r.taxes > 0 && ["Taxes", usd(-r.taxes)],
          ["Bought, sold", `${r.deedsIn}, ${r.deedsOut}`],
          ["Leases signed", r.leases],
        ]} />
        {(r.street.deal || r.street.failed.length > 0 || r.street.raised.length > 0 || r.passed || r.passedBy) && <Facts head={["Competitors"]} rows={[
          r.street.deal && ["Top purchase", `${r.street.deal.buyer}, ${r.street.deal.address}, ${usd(r.street.deal.price)}`],
          r.street.failed.length > 0 && ["Bankrupt", r.street.failed.join(", ")],
          r.street.raised.length > 0 && ["New", r.street.raised.join(", ")],
          r.passed ? ["You passed", r.passed] : r.passedBy && ["Passed you", r.passedBy],
        ]} />}
        {(r.milestones.length > 0 || r.next || (g && goal)) && <Facts head={["Targets"]} rows={[
          r.milestones.length > 0 && ["Milestones reached", r.milestones.join(", ")],
          r.next && ["Next milestone", r.next.label],
          g && goal && [`Goal: ${goalDef(g.id).label}`, g.doneM !== undefined ? "Met" : g.failedM !== undefined ? "Missed"
            : `${goal.text}, ${Math.max(0, Math.ceil((g.deadlineM - game.month) / 12))} yr left`],
        ]} />}
        {pl && pl.of > 0 && <Facts head={["Buildings for sale"]} rows={[
          ["Cap rate above the cheapest loan rate", `${pl.count} of ${pl.of}`],
          pl.count > 0 && pl.best && [<>Best: {at(pl.best.bbl, "deal")}</>, `${pl.best.cap.toFixed(2)}% cap, ${pl.best.coupon.toFixed(2)}% loan`],
        ]} />}
        <div className="btn-row" style={{ marginTop: 14, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" data-esc onClick={dismiss}>Close</button>
          <button type="button" className="btn" onClick={() => go("players")}>Competitors</button>
          <button type="button" className="btn" onClick={() => go("books")}>Books</button>
          <button type="button" className="btn" onClick={() => go("market")}>Market</button>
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
