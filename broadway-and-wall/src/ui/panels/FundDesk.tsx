import { Fragment, useRef, useState, type ReactNode } from "react";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import type { PlayerFund } from "@/shared/types/engine/fund";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { gaAddedYr } from "@/iface/gen/sim";
import { fundRaiseQuote, fundCanBuy, successorBar, gpInterestInFund, waterfall, fundReserve, fundDeployment, lpWouldEndPeriod, fundAdvanceCap, fundState } from "@/iface/gen/fund";
import { FUND_PREF, FUND_PROMOTE, FUND_MGMT_FEE, FUND_GP_COINVEST, FUND_LP_REVIEW_M, FUND_BORROW_CAP } from "@/shared/fund";
import { fundShareOf } from "@/iface/gen/vehicles";
import { fundableNow, locRate, spendable } from "@/iface/gen/credit";
import { RAISE_M } from "@/shared/rivals";
import { resolveRec } from "@/iface/gen/value";
import { usd, usdExact } from "@/ui/format";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { ColumnsMenu, useColumns, type Choice } from "@/ui/kit/Columns";
import { deedMark, deedDebtService, deedSheet, yourPart } from "@/ui/deedMarks";
import { fundIrr, investorMultiple } from "@/ui/fundReturns";
import { Facts } from "@/ui/Facts";
import { Gloss } from "@/ui/Glossary";
import { OwnerMark, OwnerShape, fundName, nextFundName } from "@/ui/kit/Owner";
import { useNativeReads } from "@/state/nativeReads";
import { withReadStatus } from "@/iface/runtime";
import Slider from "@/ui/Slider";
import { useSettled } from "@/ui/useSettled";

const pc = (x: number) => `${Math.round(x * 100)}%`;
const mult = (x: number) => `${x.toFixed(2)}x`;

/** The fund as its investors read it: what it is worth, what a sale today would pay each side, and their return. */
function readFund(game: GameState, parcels: ParcelTable, f: PlayerFund, lpNow?: number) {
  const deeds = Object.values(game.holdings).filter((h) => fundShareOf(game, h) > 0).map((h) => {
    const share = fundShareOf(game, h), { value: v, debt, equity } = deedSheet(game, parcels, h.bbl);
    return { h, v, debt, share, eq: equity * share, addr: resolveRec(parcels, game, h.bbl)?.address ?? h.bbl };
  });
  // as net worth counts it (monthclose.rs fund_nav): less the tenants' deposits on its own buildings, plus what it has down on a purchase
  const held = deeds.reduce((a, d) => a + (d.h.fundOwned ? d.h.tenants.reduce((n, t) => n + (t.deposit ?? 0), 0) : 0), 0);
  const down = Object.values(game.talks ?? {}).reduce((a, t) => a + (t.agreed ? t.fundDeposit ?? 0 : 0), 0);
  const nav = f.cash - held + down + deeds.reduce((a, d) => a + d.eq, 0);
  const w = waterfall(f, Math.max(0, Math.round(nav) - Math.round(f.gpAdvance ?? 0)));
  const moves = f.moves ?? [], recorded = moves.reduce((a, x) => a + Math.max(0, x.amt), 0);
  const toLp = lpNow ?? w.toLp;   // (the engine's, which the investor record is scored on)
  const irr = fundIrr(f, { m: game.month, amt: toLp });
  const lpCalled = f.called - f.gpCommit;
  const lpPaid = f.lpDistributed ?? (f.called > 0 ? f.distributed - Math.round(f.distributed * (f.gpCommit / f.called)) : 0);
  return { deeds, nav, w, moves, unlisted: Math.max(0, f.called - recorded), irr,
    value: deeds.reduce((a, d) => a + d.v * d.share, 0), debt: deeds.reduce((a, d) => a + d.debt * d.share, 0),
    moic: lpCalled > 0 ? (lpPaid + toLp) / lpCalled : 0, dpi: lpCalled > 0 ? lpPaid / lpCalled : 0 };
}

const Table = ({ head, rows, foot }: { head: string; rows: [ReactNode, ReactNode, boolean?][]; foot?: [ReactNode, ReactNode] }) => (
  <table className="tb">
    <thead><tr><th>{head}</th><th /></tr></thead>
    <tbody>{rows.map(([k, v, bad], i) => <tr key={i}><td>{k}</td><td className={"n" + (bad ? " neg" : "")}>{v}</td></tr>)}</tbody>
    {foot && <tfoot><tr><td>{foot[0]}</td><td className="n">{foot[1]}</td></tr></tfoot>}
  </table>
);

const LIMIT = { deal: "Largest deal, of fund", jobs: "Development, of fund", land: "Vacant land, of fund", loans: "Loans, of building value" };

/** A button for what cannot be undone: the second click does it. */
function AskTwice({ label, sure, go, off, sm }: { label: string; sure: string; go: () => void; off?: string | null; sm?: boolean }) {
  const [ask, setAsk] = useState(false);
  return <button type="button" className={"btn" + (sm ? " btn-sm" : "") + (ask ? " btn-buy" : "")} disabled={!!off} title={off ?? undefined} onBlur={() => setAsk(false)}
    onClick={() => { if (ask) go(); setAsk(!ask); }}>{ask ? sure : label}</button>;
}

const STEP = 100_000;   // the engine quotes a target to this (engine-rs month/fundraise.rs fund_step)

/** The terms, before you raise: the size you choose, who would back it, what you pay, what you earn, and how long it runs. */
function RaiseTerms({ game }: { game: GameState }) {
  const parcels = useStore((s) => s.parcels)!, sp = spendable(game, parcels), have = sp.cash + sp.line;
  const [want, setWant] = useState<number | null>(null);
  const settled = useSettled(want ?? 0);
  const top = fundRaiseQuote(game);
  // it opens at the largest your cash covers, or the most investors would back where that is less
  const open = Math.max(top.least, Math.min(top.most, top.covers)), size = Math.max(top.least, Math.min(top.most, want ?? open));
  const { value: now, pending } = withReadStatus(() => fundRaiseQuote(game, Math.max(top.least, Math.min(top.most, settled || open))));
  const kept = useRef(now);
  if (!pending) kept.current = now;
  const q = kept.current;
  if (!(top.most > 0)) return <div className="pf-buy-small">{top.reason}</div>;
  // (the engine keeps one fund at a time: the next one waits for this one's end, fundraise.rs tick_fund_raise)
  const held = !!game.fund && !game.fund.settled;
  const n = nextFundName(game), track = Math.max(STEP, Math.round((top.most - top.least) / 200 / STEP) * STEP);
  return (
    <div className="fund-raise">
      <Slider label="Target size" value={size} min={top.least} max={top.most} step={track} editable="price" format={usd} onChange={(v) => setWant(Math.round(v / STEP) * STEP)} disabled={top.most <= top.least}
        marks={[...(top.covers >= top.least && top.covers < top.most ? [{ at: top.covers, label: `Your cash and line cover ${usd(top.covers)}` }] : []), { at: top.most, label: `Investors, up to ${usd(top.most)}` }]} />
      <Table head="What investors would back" rows={[
        ["Your reputation", top.band],
        ...top.backs.map(([k, v]): [string, string] => [k, usd(v)]),
        [`Your own part, ${pc(top.own / top.most)}`, usd(top.own)],
      ]} foot={["Largest fund", usd(top.most)]} />
      <Table head={`${n} terms`} rows={[
        // at the largest fund this is the last line of the table above
        ...(q.size === top.most ? [] : [[`Your own part, ${pc(q.own / q.size)}`, usd(q.own)] as [string, string]]),
        ["Lawyers", `${usd(q.legal)} today`],
        ["Your cash and line of credit", usd(have), have < q.own + q.legal],
        ["Management fee to you", `${(FUND_MGMT_FEE * 100).toFixed(2)}%/yr, ${usd(q.size * FUND_MGMT_FEE)}/yr at target`],
        [<Gloss key="g" term="G&A">G&A it adds to yours</Gloss>, `${usd(gaAddedYr(q.size))}/yr once invested`],
        [<Gloss term="preferred return">Pref to investors</Gloss>, `${pc(FUND_PREF)}/yr`],
        [<Gloss term="promote">Promote to you</Gloss>, `${pc(FUND_PROMOTE)} of profit after pref`],
        [<Gloss key="c" term="clawback">Clawback</Gloss>, "At the end, up to all promote"],
        ["Limits, of fund size", "One deal 25%, development 40%, vacant land 10%"],
        ["Loan limit", "70% of building value"],
        ["Closes", held ? `Once your current fund is wound up, ${monthLabel(game.month + q.raiseM)} at the earliest` : `${monthLabel(game.month + q.raiseM)}, ${q.raiseM} mo`],
        ["Called at closing", `${pc(q.firstCall)} of investors' money, all of yours`],
        ["Buys for", `${q.buyM / 12} yr`],
        ["Runs for", `${q.lifeM / 12} yr`],
      ]} />
      <div className="pf-buy-small">Can close below target. Under 25% of {game.fundHistory?.length ? "your last fund" : "target"}, it fails and the {usd(q.legal)} is lost.</div>
      {!q.ok && <div className="pf-buy-small pf-bad">{q.reason}</div>}
      <div className="btn-row"><button type="button" className="btn btn-buy" disabled={!q.ok || q.size !== size} onClick={() => useStore.getState().raiseFund(q.size)}>Raise {usd(size)}, {usd(q.legal)} today</button></div>
    </div>
  );
}

const FLOW: [string, string[]][] = [
  ["Called", ["call"]], ["Rent after costs and debt", ["deed"]], ["Loans less payoffs", ["loan"]], ["Sales", ["sale", "proceeds"]], ["Interest", ["interest"]],
  ["Purchases", ["purchase", "acquired", "escrow", "deposit"]], ["Construction", ["build", "works"]], ["Management fee", ["fee"]], ["Paid out", ["dist"]],
];

/**
 * THE FUNDS PAGE (FUND_SYSTEM_PLAN.md part 6): your fund and your own money in the same columns, where every dollar of
 * the fund went, how far it is from paying promote, what you decide, and what its investors watch.
 */
const COLS: readonly Choice[] = [
  { id: "cash", label: "Cash" }, { id: "uncalled", label: "Uncalled" }, { id: "value", label: "Value" }, { id: "debt", label: "Debt" }, { id: "buys", label: "Buys until", off: true }, { id: "ends", label: "Ends", off: true },
  { id: "irr", label: "IRR", off: true }, { id: "tvpi", label: "TVPI", off: true }, { id: "dpi", label: "DPI", off: true }, { id: "fees", label: "Fees to you", off: true }, { id: "promote", label: "Promote to you", off: true },
];

export function FundDesk({ part }: { part: "fund" | "returns" | "next" }) {
  useNativeReads();
  const cols = useColumns("fund", COLS);
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const { callFundCapital, distributeFund, openProperty } = useStore.getState();
  const f = game.fund, live = f && !f.settled ? f : null, road = game.fundRaise;
  // (the same read as Open items: your part may come off the credit line, attention.rs "fund-close:")
  const due = road ? Math.round(road.target * FUND_GP_COINVEST) : 0, have = road ? Math.max(0, fundableNow(game, parcels)) : 0;
  const roadRow = road && (
    <Table head="Raising" rows={[["Target", usd(road.target)],
      ["Closes", live ? `When ${fundName(game)} ends${road.m + RAISE_M > game.month ? `, ${monthLabel(road.m + RAISE_M)} at the earliest` : ""}` : monthLabel(road.m + RAISE_M)],
      ["Your share at closing", `Up to ${usd(due)}`], ["Your cash and line of credit", usd(have), have < due]]} />
  );
  const failed = game.fundFailedM !== undefined && (
    <div className="pf-buy-small pf-bad">{f?.defaultM !== undefined ? `Your last fund defaulted in ${monthLabel(f.defaultM)}. Its investors took the buildings.` : `Your last fund lost investors money, ${monthLabel(game.fundFailedM)}.`} It is on your record.</div>
  );
  if (!live) return (
    <div>
      {failed}
      {(game.trustNote?.balance ?? 0) > 0 && <Table head="Your last fund's unsold buildings" rows={[["Your part, owed to you", usd(game.trustNote!.balance)], ["Paid each month", usd(game.trustNote!.monthly)]]} />}
      {roadRow ?? <RaiseTerms game={game} />}
      <PastFunds game={game} />
    </div>
  );
  const fs = fundState(game), r = readFund(game, parcels, live, fs?.lpNow), name = fundName(game), sp = spendable(game, parcels);
  let myV = 0, myD = game.loc?.balance ?? 0;
  for (const h of Object.values(game.holdings)) {
    const part = yourPart(game, h), d = deedSheet(game, parcels, h.bbl);
    myV += d.value * part; myD += d.debt * part;
  }
  const flows: Record<string, number> = live.flows ?? {}, named = new Set(FLOW.flatMap(([, k]) => k));
  const other = Object.entries(flows).reduce((a, [k, v]) => a + (named.has(k) ? 0 : v), 0);
  const uses = FLOW.map(([k, keys]): [string, number] => [k, keys.reduce((a, x) => a + (flows[x] ?? 0), 0)]).concat([["Your loans to it", other]]).filter(([, v]) => Math.abs(v) >= 500);
  const capital = Math.max(0, live.called - (live.capReturned ?? 0)), owed = Math.round(live.gpAdvance ?? 0);
  const toGo = capital + live.prefAccrued + owed - r.nav;
  const d = fundDeployment(live, game.month), buying = fundCanBuy(game);
  const reviewing = !live.deployUnmeasured && live.lpEndedM === undefined && game.month < live.investEndM && d.nextReviewM < live.investEndM;
  const atRisk = reviewing && lpWouldEndPeriod(live, d.nextReviewM);
  const payout = (x: number) => { const back = Math.min(x, owed), w = waterfall(live, x - back); return back + w.toGpCoinvest + w.promote; };
  const addr = (b?: string) => (b ? resolveRec(parcels, game, b)?.address ?? b : "");
  const limits = fs?.limits ?? [], ending = game.month >= live.lifeEndM - 24;
  const jobs = r.deeds.filter((x) => x.h.fundOwned && game.developments[x.h.bbl]);
  const act = useStore.getState();
  const conflicts = (game.fundConflicts ?? []).filter((c) => c.m >= live.raisedM).length;
  if (part === "next") return (
    <div>
      {roadRow ?? (successorBar(live, game.month) ? <div className="pf-buy-small">{successorBar(live, game.month)}</div> : <RaiseTerms game={game} />)}
      <PastFunds game={game} />
    </div>
  );
  if (part === "returns") return (
    <div className="fund-cols">
      <div>
          <Table head="Until you earn promote" rows={[
            ["Capital to return", usd(capital)],
            [<><Gloss term="preferred return">Pref</Gloss> owed, {pc(live.pref)}/yr</>, usd(live.prefAccrued)],
            ...(owed > 0 ? [["Owed to you first", usd(owed)] as [string, string]] : []),
            ["Fund value today", usd(r.nav)],
          ]} foot={toGo > 0 ? ["Short by", <span key="s" className="pf-bad">{usd(toGo)}</span>] : ["Promote if sold today", usd(r.w.promote)]} />
          <Table head={`Your pay from ${name}`} rows={[
            [`Fees, ${((live.mgmtFee ?? 0) * 100).toFixed(2)}%/yr`, `${usd(live.feesPaid ?? 0)} so far`],
            [`Your ${pc(live.gpCommit / live.size)}, worth today`, usd(r.w.toGpCoinvest)],
            ["Promote paid", usd(live.promotePaid)],
            ...(fs && fs.giveBack >= 1 ? [[<Gloss key="g" term="clawback">Clawback</Gloss>, usd(-fs.giveBack), true] as [ReactNode, string, boolean]] : []),
          ]} foot={["In your net worth", usd(gpInterestInFund(live, r.nav))]} />
      </div>
      <div>
          {live.flows && <Table head={`${name}'s money`} rows={uses.map(([k, v]) => [k, usd(v)])} foot={["Cash", usd(live.cash)]} />}
          {(r.moves.length > 0 || r.unlisted > 1) && (
            <table className="tb">
              <thead><tr><th>Calls and distributions</th><th /><th className="n">Investors</th><th className="n">You</th></tr></thead>
              <tbody>
                {[...r.moves].reverse().slice(0, 12).map((x, i) => { const you = x.you ?? 0; return (
                  <tr key={i}><td>{monthLabel(x.m)}</td><td>{x.amt < 0 ? "Distributed" : x.m === live.raisedM && you ? "Called at closing" : `Called${x.bbl ? `, ${addr(x.bbl)}` : ""}`}</td>
                    <td className="n">{usd(-(x.amt - you))}</td><td className="n">{you ? usd(-you) : ""}</td></tr>); })}
                {r.unlisted > 1 && <tr><td colSpan={2}>Called earlier</td><td className="n">{usd(-(r.unlisted - (r.moves.some((x) => x.amt > 0 && x.you) ? 0 : live.gpCommit)))}</td><td className="n">{r.moves.some((x) => x.amt > 0 && x.you) ? "" : usd(-live.gpCommit)}</td></tr>}
              </tbody>
            </table>
          )}
      </div>
    </div>
  );
  const lastM = live.extendedTo ?? live.lifeEndM;
  const c = (id: string, cell: ReactNode) => cols.has(id) && cell;
  return (
    <div>
      {failed}
      {(fs?.unpaid ?? 0) >= 1 && (
        <div className="fund-short">
          <div className="pf-bad">{name} cannot pay {usd(fs!.unpaid)} of bills. Its investors remove you in {monthLabel((live.shortM ?? game.month) + 3)}.</div>
          <div className="btn-row">
            <button type="button" className="btn btn-buy" onClick={() => act.lendToFund(true)}>Lend {usd(fs!.unpaid)}</button>
            {jobs.map((x) => <AskTwice key={x.h.bbl} label={`Stop ${x.addr}`} sure="Stop the job, sell as is" go={() => act.stopFundJob(x.h.bbl)} />)}
          </div>
        </div>
      )}
      <KeyFigures items={[
        { label: "Cash to buy with", value: usd(live.cash + live.uncalled), exact: usdExact(live.cash + live.uncalled), note: `${usd(live.uncalled)} uncalled` },
        { label: "Worth to investors", value: mult(r.moic), tone: r.moic < 1 && "bad", note: r.irr === null ? "per $1 called" : `per $1 called, ${(r.irr * 100).toFixed(1)}% IRR` },
        reviewing ? { label: "Yearly vote", value: monthLabel(d.nextReviewM), tone: atRisk ? "bad" : d.behindM >= 1 && "warn",
          note: d.behindM >= 1 ? <span className="neg">{Math.round(d.behindM)} mo behind</span> : d.behindM <= -1 ? `${Math.round(-d.behindM)} mo ahead` : "On pace" }
          : toGo > 0 ? { label: "Until you earn promote", value: usd(toGo), exact: usdExact(toGo), note: "more value needed" } : { label: "Promote if sold today", value: usd(r.w.promote), exact: usdExact(r.w.promote) },
        { label: ending ? "Ends" : "Buys until", value: monthLabel(ending ? lastM : live.lpEndedM ?? live.investEndM), tone: live.lpEndedM !== undefined ? "bad" : ending && "warn",
          note: live.lpEndedM !== undefined ? "Stopped by investors" : ending ? `${r.deeds.length} building${r.deeds.length === 1 ? "" : "s"} to sell` : `${buying || game.month > live.investEndM ? "" : "No cash left. "}Ends ${monthLabel(lastM)}` },
      ]} />
      {/* what costs you if missed: the pace its investors vote on, and what you owe or are owed */}
      {atRisk && <div className="cap-note neg">Buying ends at the vote in {monthLabel(d.nextReviewM)} at this pace: {Math.round(d.behindM)} mo behind, max {FUND_LP_REVIEW_M}.</div>}
      {limits.some(([, now, most]) => now > most) && <div className="cap-note neg">Over limit: {limits.filter(([, now, most]) => now > most).map(([k, now, most]) => `${LIMIT[k]} ${pc(now)}, max ${pc(most)}`).join(". ")}.</div>}
      <div className="btn-row"><span className="controls-end"><ColumnsMenu of={cols} /></span></div>
      <div className="tb-scroll"><table className="tb fund-top">
        <thead><tr><th />{c("cash", <th className="n">Cash</th>)}{c("uncalled", <th className="n">Uncalled</th>)}{c("value", <th className="n">Value</th>)}{c("debt", <th className="n">Debt</th>)}{c("buys", <th className="n">Buys until</th>)}{c("ends", <th className="n">Ends</th>)}{c("irr", <th className="n"><Gloss term="IRR" /></th>)}{c("tvpi", <th className="n"><Gloss term="TVPI" /></th>)}{c("dpi", <th className="n"><Gloss term="DPI" /></th>)}{c("fees", <th className="n">Fees to you</th>)}{c("promote", <th className="n"><Gloss term="promote">Promote</Gloss> to you</th>)}</tr></thead>
        <tbody>
          <tr><td><OwnerShape kind="fund" /> {name}, {usd(live.size)}</td>{c("cash", <td className="n">{usd(live.cash)}</td>)}{c("uncalled", <td className="n">{usd(live.uncalled)}</td>)}{c("value", <td className="n">{usd(r.value)}</td>)}{c("debt", <td className="n">{usd(r.debt)}</td>)}
            {c("buys", <td className={"n" + (live.lpEndedM !== undefined ? " neg" : "")}>{live.lpEndedM !== undefined ? `Stopped ${monthLabel(live.lpEndedM)}` : game.month > live.investEndM ? `Ended ${monthLabel(live.investEndM)}` : buying ? monthLabel(live.investEndM) : `${monthLabel(live.investEndM)}, no cash left`}</td>)}
            {c("ends", <td className="n">{monthLabel(lastM)}</td>)}
            {c("irr", <td className="n">{r.irr === null ? "" : `${(r.irr * 100).toFixed(1)}%`}</td>)}{c("tvpi", <td className={"n" + (r.moic < 1 ? " neg" : "")}>{mult(r.moic)}</td>)}{c("dpi", <td className="n">{mult(r.dpi)}</td>)}
            {c("fees", <td className="n">{usd(live.feesPaid ?? 0)}</td>)}{c("promote", <td className="n">{usd(live.promotePaid)}</td>)}</tr>
          <tr><td><OwnerShape kind="you" /> Your own</td>{c("cash", <td className="n">{usd(game.cash)}</td>)}{c("uncalled", <td className="n">Line {usd(sp.line)}</td>)}{c("value", <td className="n">{usd(myV)}</td>)}{c("debt", <td className="n">{usd(myD)}</td>)}
            {COLS.slice(4).map((x) => <Fragment key={x.id}>{c(x.id, <td />)}</Fragment>)}</tr>
        </tbody>
      </table></div>
      <div className="fund-cols">
        <div>
          {ending && r.deeds.length > 0 && (
            <table className="tb">
              <thead><tr><th>Ends {monthLabel(live.extendedTo ?? live.lifeEndM)}</th><th className="n">Appraisal</th><th className="n">Debt</th><th className="n">Best bid</th><th /></tr></thead>
              <tbody>{r.deeds.map((x) => { const q = fs?.end.find((y) => y.bbl === x.h.bbl); return (
                <tr key={x.h.bbl}><td>{x.addr}{x.share < 1 ? `, ${pc(x.share)}` : ""}</td><td className="n">{usd(q?.price ?? x.v)}</td><td className="n">{usd(x.debt)}</td>
                  <td className="n">{x.h.offered ? x.h.offered.best > 0 ? usd(x.h.offered.best) : "None" : ""}</td>
                  <td className="n"><div className="btn-row">
                    <button type="button" className="btn btn-sm" onClick={() => openProperty(x.h.bbl, "deal")}>{x.h.sale ? "For sale" : "Sell"}</button>
                    {q?.offer ? <button type="button" className="btn btn-sm" disabled={!!q.offeredM} title={q.offeredM ? `Offered to buyers. You can buy from ${monthLabel(q.offeredM)}` : undefined}
                      onClick={() => act.listSale(x.h.bbl, Math.round(q.price), "marketed")}>{q.offeredM ? `Buy from ${monthLabel(q.offeredM)}` : "Offer to buyers first"}</button>
                      : q && <AskTwice sm label={`Buy, ${usd(q.equity + q.cost + q.tax)}`} sure={`Buy at ${usd(q.price)}`} off={q.why} go={() => act.buyFromFund(x.h.bbl)} />}
                  </div></td></tr>); })}</tbody>
            </table>
          )}
          {r.deeds.length > 0 && (
            <table className="tb tb-pick">
              <thead><tr><th>Buildings, {name}'s part</th><th className="n">Value</th><th className="n">Debt</th><th className="n">Equity</th><th className="n">Cash flow</th></tr></thead>
              <tbody>{r.deeds.map((x) => (
                <tr key={x.h.bbl} onClick={() => openProperty(x.h.bbl, "summary")}>
                  <td><OwnerMark game={game} bbl={x.h.bbl} /> {x.addr}{x.share < 1 ? `, ${pc(x.share)}` : ""}{x.h.sale ? ", for sale" : ""}</td>
                  <td className="n">{usd(x.v * x.share)}</td><td className="n">{usd(x.debt * x.share)}</td><td className={"n" + (x.eq < 0 ? " neg" : "")}>{usd(x.eq)}</td><td className="n">{usd((deedMark(game, parcels, x.h.bbl).noi - deedDebtService(game, parcels, x.h.bbl).dsMo * 12) * x.share)}/yr</td>
                </tr>))}</tbody>
            </table>
          )}
          <div className="fund-acts">
            <div>
              <div className="tb-h">Call capital</div>
              {live.uncalled <= 0 && <div className="pf-buy-small">Fully called.</div>}
              {live.uncalled > 0 && <div className="btn-row">{[Math.round(live.uncalled * 0.5), live.uncalled].map((x, i) => (
                <button key={i} type="button" className="btn" onClick={() => callFundCapital(x)}>Call {usd(x)}, {usd(x * live.pref)}/yr pref</button>))}</div>}
            </div>
            <div>
              <div className="tb-h">Distribute</div>
              {(game.month > live.investEndM || live.cash <= 0) && <div className="pf-buy-small">{game.month > live.investEndM ? `Quarterly, cash above ${usd(fundReserve(game))}.` : "No cash."}</div>}
              {live.cash > 0 && <div className="btn-row">{[Math.round(live.cash * 0.5), live.cash].slice(live.cash < 100_000 ? 1 : 0).map((x) => (
                <button key={x} type="button" className="btn" onClick={() => distributeFund(x)}>Distribute {usd(x)}, {usd(payout(x))} to you</button>))}</div>}
            </div>
          </div>
        </div>
        <div>
          <Table head="What investors watch" rows={[
            ["Invested", live.deployUnmeasured ? "Not recorded in this save" : `${usd(d.deployed)} of ${usd(live.size)}`],
            ...(reviewing ? [["Vote ends buying at", `${FUND_LP_REVIEW_M} mo behind`, atRisk] as [string, string, boolean]] : []),
            ["Deals you kept", String(conflicts), conflicts > 0],
          ]} />
          {limits.length > 0 && (
            <table className="tb">
              <thead><tr><th>Limits</th><th className="n">Now</th><th className="n">Most</th></tr></thead>
              <tbody>{limits.map(([k, now, most]) => <tr key={k}><td>{LIMIT[k]}</td><td className={"n" + (now > most ? " neg" : "")}>{pc(now)}</td><td className="n">{pc(most)}</td></tr>)}</tbody>
            </table>
          )}
          <div>
            <div className="tb-h">Lend when it is short</div>
            <div className="seg" role="group" aria-label="Lend when it is short">{[true, false].map((on) => (
              <button key={String(on)} type="button" className={"seg-btn" + (!!live.lend === on ? " on" : "")} aria-pressed={!!live.lend === on} onClick={() => act.lendToFund(on)}>{on ? "Yes" : "No"}</button>))}</div>
          </div>
          {owed > 0 && <Table head="Your loan to it" rows={[["Owed to you", `${usd(owed)} at ${locRate(game).toFixed(2)}%`], [`Limit, ${pc(FUND_BORROW_CAP)} of size`, usd(fundAdvanceCap(live)), owed > fundAdvanceCap(live) * 0.7], ["Past the limit", "Investors take the buildings", true]]} />}
        </div>
      </div>
    </div>
  );
}

function PastFunds({ game }: { game: GameState }) {
  const h = game.fundHistory ?? [];
  if (!h.length) return null;
  return (
    <table className="tb">
      <thead><tr><th>Past funds</th><th className="n">Size</th><th className="n">Called</th><th className="n">Distributed</th><th className="n"><Gloss term="DPI" />, investors</th></tr></thead>
      <tbody>{h.map((x, i) => { const back = investorMultiple(x); return <tr key={i}><td>{monthLabel(x.raisedM)} to {monthLabel(x.closedM)}</td><td className="n">{usd(x.size)}</td><td className="n">{usd(x.called)}</td><td className="n">{usd(x.distributed)}</td><td className={"n" + (back !== undefined && back < 1 ? " neg" : "")}>{back === undefined ? "" : mult(back)}</td></tr>; })}</tbody>
    </table>
  );
}

/** The day a fund closes: its size, its cash, its terms, and where to start. Shown once, when it happens. */
export function FundClosedCard() {
  useNativeReads();
  const game = useStore((s) => s.game), open = useStore((s) => s.fundCard);
  const f = game?.fund;
  if (!open || !game || !f || f.settled) return null;
  const close = () => useStore.setState({ fundCard: false });
  const rows: [ReactNode, string][] = [
    ["Size", usd(f.size)], ["Your own money", usd(f.gpCommit)], ["Cash now", usd(f.cash)], ["Uncalled", usd(f.uncalled)],
    ["Management fee to you", `${((f.mgmtFee ?? 0) * 100).toFixed(2)}%/yr`], [<Gloss key="p" term="preferred return">Pref to investors</Gloss>, `${pc(f.pref)}/yr`], [<Gloss key="q" term="promote">Promote to you</Gloss>, `${pc(f.promote)} of profit after pref`],
    ["Buys until", monthLabel(f.investEndM)], ["Ends", monthLabel(f.lifeEndM)],
  ];
  return (
    <div className="delivery-ceremony year-review" role="dialog" aria-modal="true" aria-labelledby="fund-title" onClick={close}>
      <div className="delivery-stamp year-review-card" onClick={(e) => e.stopPropagation()}>
        <div className="delivery-title" id="fund-title">{fundName(game)} closed at {usd(f.size)}</div>
        <Facts rows={rows} />
        <div className="btn-row" style={{ marginTop: 16, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" onClick={() => { useStore.getState().setPage("market"); close(); }}>Find a deal</button>
          <button type="button" className="btn" onClick={() => { useStore.getState().setPage("investors", "Funds"); close(); }}>Funds page</button>
          <button type="button" className="btn" data-esc onClick={close}>Close</button>
        </div>
      </div>
    </div>
  );
}
