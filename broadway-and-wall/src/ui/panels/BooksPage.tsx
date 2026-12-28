import { OwnerMark, fundName, fundPart } from "@/ui/kit/Owner";
import { useEffect, useMemo, useState } from "react";
import { derive, nwOf } from "@/ui/derive";
import { useStore } from "@/state/store";
import Fold from "@/ui/Fold";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import type { BooksYear, GameState } from "@/shared/engineTypes";
import { MILESTONES } from "@/shared/sim";
import { depositsHeld } from "@/iface/gen/leasing";
import { resolveRec } from "@/iface/gen/value";
import { deedSheet, jobMoney, signedUnder, othersDebt } from "@/ui/deedMarks";
import { balanceSnapshotView, buildBalanceSheet, booksMonthAsYear, pnlView } from "@/iface/gen/books";
import type { BalanceSheetView, PnlView } from "@/shared/types/engine/books";
import { taxAppealQuote } from "@/iface/gen/tax";
import { NOL_SHELTER_CAP } from "@/shared/tax";
import { compFlows } from "@/iface/gen/comps";
import { usd, pct } from "@/ui/format";
import { Gloss } from "@/ui/Glossary";
import { syndicateView } from "@/iface/gen/syndicate";
import { CompsSheet } from "@/ui/panels/CompsSheet";
import { buildModel } from "@/ui/vitals/Waterfall";
import NetWorthWhy from "@/ui/why/NetWorthWhy";
import { classWord, Facts, times } from "@/ui/panels/BankProfile";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

/** What the account really did over a period, and the parts the ledger has no line for: the credit line and
 *  the tenants' deposits. The rest is what no line names (the player's money into a fund, one-off fees). */
interface CashMove { change: number; line: number; deposits: number }
/** A ledger year's, from the figures kept at each December close, or today's for the year under way.
 *  Null when the game kept no figure for one end of it. */
function yearMove(game: GameState, yr: number): CashMove | null {
  const at = (y: number) => (game.balanceHistory ?? []).find((b) => Math.floor(b.m / 12) === y);
  const end = yr === Math.floor(game.month / 12)
    ? { cash: game.cash, locBal: game.loc?.balance ?? 0, deposits: depositsHeld(game) } : at(yr);
  const start = yr > 0 ? at(yr - 1) : game.setup?.cash0 !== undefined ? { cash: game.setup.cash0, locBal: 0, deposits: 0 } : undefined;
  return end && start ? { change: end.cash - start.cash, line: end.locBal - start.locBal, deposits: end.deposits - start.deposits } : null;
}
const opCf = (b: BooksYear) => b.noi - b.leasing - b.capex - b.ga;
/** Purchase deposits lost: the ledger has them in the G&A, and the statement on a line of their own. */
const lost = (b: BooksYear) => b.deposits ?? 0;
const afterDebt = (b: BooksYear) => opCf(b) - b.debtSvc + (b.interest ?? 0) + (b.borrowed ?? 0);
/** Every line the ledger does have. A fund's calls and payouts move the fund's own account, not this one. */
const named = (game: GameState, b: BooksYear) => afterDebt(b) + b.sold - b.bought - b.dev - b.taxes + partners(game, b);
const addYear = (a: BooksYear, b: BooksYear) =>
  Object.fromEntries(Object.keys({ ...a, ...b }).map((k) => [k, ((a as never)[k] ?? 0) + ((b as never)[k] ?? 0)])) as unknown as BooksYear;
const partners = (game: GameState, b: BooksYear) => game.fund ? 0 : (b.lpCalled ?? 0) + (b.fees ?? 0) - (b.lpDistributed ?? 0);

type BooksTab = "balance" | "pnl" | "cash";
const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
/** A statement figure: blank at zero, brackets for a loss or a cost. */
const amount = (v: number) => Math.abs(v) < 0.5 ? "" : v < 0 ? `(${usd(-v)})` : usd(v);

export function BooksPage() {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const game = useStore((s) => s.game)!;
  const focus = useStore((s) => s.focus);
  const setPage = useStore((s) => s.setPage);
  // Portfolio's link still asks for the tax section by its old name.
  const pageJump = useStore((s) => s.pageJump);
  useEffect(() => { if (pageJump === "Property-tax desk") useStore.setState({ pageJump: "Property tax appeals" }); }, [pageJump]);
  const select = useStore((s) => s.select);
  const [tab, setTab] = useState<BooksTab>("balance");
  // THE SAME NET WORTH THE TOP BAR PRINTS. This read `nwHistory`, the figure
  // stamped at the last tick — so for the rest of any month in which you
  // bought or sold, the tile disagreed with the bar above it ($2.54M against
  // $2.15M on the owner's screen, after a levered purchase). Live, one
  // function, one answer.
  const nw = nwOf(game, parcels);
  // e.gain is the taxable gain, on the depreciated cost; the tile says price less cost.
  const realized = game.exits.reduce((a, e) => a + e.price - e.basis, 0);
  const yearLoss = (game.salesTax ?? []).reduce((a, r) => a + r.loss, 0);
  const exits = game.exits ?? [];
  const achieved = MILESTONES.filter((m) => game.milestones?.[m.id] !== undefined);
  const holdings = Object.values(game.holdings).filter((h) => !game.merged?.[h.bbl]);
  const pendingAppeals = holdings.flatMap((h) => {
    const rec = resolveRec(parcels, game, h.bbl);
    return h.taxAppeal && rec ? [{ bbl: h.bbl, address: rec.address, appeal: h.taxAppeal }] : [];
  });
  const appealable = holdings.flatMap((h) => {
    const q = taxAppealQuote(game, parcels, h.bbl);
    const rec = resolveRec(parcels, game, h.bbl);
    return q && q.worth > 0 && rec ? [{ bbl: h.bbl, address: rec.address, ...q }] : [];
  }).sort((a, b) => b.worth - a.worth);
  const goProperty = (bbl: string) => { select(bbl); focus(bbl); setPage("property"); };
  return (
    <div>
      {/* The page opens with the change attributed: where the move came from,
          before the totals that only say how big it was. */}
      <NetWorthWhy />
      <div className="cap-cols">
        <Facts rows={[
          ["Cash", usd(game.cash), game.cash < 0 ? "neg" : ""],
        ]} />
        <Facts rows={[
          ["Properties sold", String(game.exits.length)],
          ["Gain on sales, all time", usd(realized), realized < 0 ? "neg" : ""],
          ["Taxes paid, all time", usd(game.taxesPaid ?? 0)],
          yearLoss > 0 && ["Losses on sales, off January's tax", usd(yearLoss)],
          (game.taxLossCarry ?? 0) > 0 && [`Tax loss carryforward, max ${(NOL_SHELTER_CAP * 100).toFixed(0)}% of a year's income`, usd(game.taxLossCarry ?? 0)],
        ]} />
      </div>

      <div className="btn-row" style={{ marginBottom: 12 }}>
        <button className={"btn" + (tab === "balance" ? " btn-on" : "")} onClick={() => setTab("balance")}>
          Balance sheet
        </button>
        <button className={"btn" + (tab === "pnl" ? " btn-on" : "")} onClick={() => setTab("pnl")}>
          Income statement
        </button>
        <button className={"btn" + (tab === "cash" ? " btn-on" : "")} onClick={() => setTab("cash")}>
          Cash flow
        </button>
      </div>

      {tab === "balance" ? <BalanceSheet /> : tab === "pnl" ? <ProfitAndLoss /> : <IncomeStatementTab />}

      {(pendingAppeals.length > 0 || appealable.length > 0) && (
        <div className="page-section">
          <div className="page-section-head">Property tax appeals</div>
          {pendingAppeals.length > 0 && (
            <table className="tb tb-pick">
              <thead><tr><th>Pending appeals</th><th className="n">Decision</th></tr></thead>
              <tbody>
                {pendingAppeals.map(({ bbl, address, appeal }) => (
                  <tr key={bbl} onClick={() => goProperty(bbl)}><td>{address}</td><td className="n">{monthLabel(appeal.decideM)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          {appealable.length > 0 && (
            <table className={"tb tb-pick" + (pendingAppeals.length ? " cap-gap" : "")}>
              <thead><tr><th>Over-assessed</th><th className="n">You save/yr if won</th><th className="n">Savings end</th><th className="n">Appeal cost</th></tr></thead>
              <tbody>
                {appealable.map((a) => (
                  <tr key={a.bbl} onClick={() => goProperty(a.bbl)}><td>{a.address}</td><td className="n">{usd(a.yours)}</td><td className="n">{monthLabel(a.untilM)}</td><td className="n">{usd(a.fee)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {(() => {
        const peak = Math.max(0, ...(game.nwHistory ?? [0]));
        const peakAt = (game.nwHistory ?? []).lastIndexOf(peak);
        const flows = compFlows(game, 120).slice(0, 5);
        const failed = (game.rivals ?? [])
          .filter((r) => r.failedM !== undefined)
          .sort((a, b) => (b.failedM ?? 0) - (a.failedM ?? 0))
          .slice(0, 4);
        const decadePrints = [...(game.comps ?? [])]
          .filter((c) => c.sf > 0)
          .sort((a, b) => b.price - a.price)
          .slice(0, 3);
        if (!flows.length && !failed.length && !decadePrints.length && peak <= 0) return null;
        return (
          <Fold id="books:census" title="Market activity">
            <div className="cap-cols">
              {peak > 0 && <Facts head="Your net worth" rows={[
                [`Peak${peakAt >= 0 ? `, ${monthLabel(peakAt)}` : ""}`, usd(peak)],
                ["Now", usd(nw), nw < peak * 0.7 ? "neg" : ""],
              ]} />}
              {failed.length > 0 && <Facts head="Failed firms" rows={failed.map((r) => [r.name, monthLabel(r.failedM!)])} />}
              {decadePrints.length > 0 && (
                <table className="tb">
                  <thead><tr><th>Largest sales</th><th>Buyer</th><th className="n">Date</th><th className="n">Price</th></tr></thead>
                  <tbody>{decadePrints.map((c) => (
                    <tr key={`${c.m}:${c.bbl}`}><td>{c.address}</td><td>{c.buyer}</td><td className="n">{monthLabel(c.m)}</td><td className="n">{usd(c.price)}</td></tr>
                  ))}</tbody>
                </table>
              )}
              {flows.length > 0 && (
                <table className="tb">
                  <thead><tr><th>Top buyers, 10 yr</th><th className="n">Bought</th><th className="n">Sold</th><th className="n">Net</th></tr></thead>
                  <tbody>{flows.map((f) => (
                    <tr key={f.name}><td>{f.name}</td><td className="n">{usd(f.bought)}</td><td className="n">{usd(f.sold)}</td><td className="n">{f.net >= 0 ? "+" : "−"}{usd(Math.abs(f.net))}</td></tr>
                  ))}</tbody>
                </table>
              )}
            </div>
          </Fold>
        );
      })()}

      {/* EVERY CLOSED SALE. The Tape page (headlines and a front page) was
          removed on the owner's word (2026-12-12); the prints it carried are
          the town's price evidence, so they live here now. */}
      <Fold id="books:sales" title="All sales">
        <CompsSheet />
      </Fold>

      {/* Dispositions and milestones were second copies: every exit is on
          Portfolio's realized record and every milestone on The Record's
          strip. The ledger points at them rather than repeating them. */}
      <div className="btn-row">
        <button type="button" className="linkish" onClick={() => setPage("portfolio")}>{exits.length ? `Your ${exits.length} sale${exits.length === 1 ? "" : "s"}` : "Your sales"}</button>
        <button type="button" className="linkish" onClick={() => setPage("firm")}>Milestones, {achieved.length} of {MILESTONES.length}</button>
      </div>
    </div>
  );
}

/** One statement line: label and amount. */
function Row({ k, v, sub, strong, bad }: { k: string; v: number; sub?: boolean; strong?: boolean; bad?: boolean }) {
  return (
    <tr className={strong ? "on" : undefined}>
      <td className={sub ? "cap-indent" : undefined}>{k}</td>
      <td className={"n" + (bad ?? v < 0 ? " neg" : "")}>{amount(v)}</td>
    </tr>
  );
}

/**
 * BALANCE SHEET — what you own, what you owe, what is left.
 *
 * Built from the same `netWorth` / `holdingValue` the rest of the engine reads,
 * so the Books page cannot disagree with the TopBar or the lender's sizing.
 * December of each year is frozen so you can reopen last year's close.
 */
function BalanceSheet() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const focus = useStore((s) => s.focus);
  const history = game.balanceHistory ?? [];
  // Prior calendar year only — the December you just closed while still in
  // that December is "today", not last year.
  const curYr = Math.floor(game.month / 12);
  const lastYear = [...history].reverse().find((b) => Math.floor(b.m / 12) < curYr) ?? null;
  const [view, setView] = useState<"today" | "yearEnd">("today");

  const live = derive(game, "books.balanceSheet", () => buildBalanceSheet(game, parcels), [parcels]);
  const sheet: BalanceSheetView = view === "yearEnd" && lastYear
    ? balanceSnapshotView(lastYear)
    : live;
  const holdings = Object.values(game.holdings);
  const showingHistory = sheet.historical;
  // a building you share is on the sheet whole: the part of its loans that is not yours is said under them
  const others = othersDebt(game, parcels);
  const fundOnly = holdings.reduce((a, h) => a + (fundPart(game, h) >= 1 ? deedSheet(game, parcels, h.bbl).debt : 0), 0);

  return (
    <div>
      <div className="page-section">
        <div className="page-section-head">
          Balance sheet · {monthLabel(showingHistory ? sheet.m : game.month)}
        </div>
        <div className="btn-row" style={{ marginBottom: 10 }}>
          <button
            type="button"
            className={"btn btn-sm" + (view === "today" ? " btn-on" : "")}
            onClick={() => setView("today")}
          >
            Today
          </button>
          <button
            type="button"
            className={"btn btn-sm" + (view === "yearEnd" ? " btn-on" : "")}
            disabled={!lastYear}
            title={lastYear ? undefined : "Available after the first December"}
            onClick={() => lastYear && setView("yearEnd")}
          >
            {lastYear ? `Year end ${monthLabel(lastYear.m)}` : "Year end"}
          </button>
        </div>
        <BalanceSheetTables sheet={sheet} theirs={showingHistory ? null : [
          [`${fundName(game)}'s part`, others.fund - fundOnly], ["Partners' part", others.partner],
        ]} />
      </div>

      {!showingHistory && sheet.cipN > 0 && (
        <div className="page-section">
          <div className="page-section-head">Under construction</div>
          <table className="tb tb-pick">
            <thead>
              <tr>
                <th>Site</th><th>Use</th><th className="n">Opens</th><th className="n">Spent</th><th className="n">Budget</th><th className="n">Loan drawn</th><th className="n">Commitment</th><th className="n">Loan balance</th>
              </tr>
            </thead>
            <tbody>
              {Object.values(game.developments ?? {}).map((d) => {
                const rec = resolveRec(parcels, game, d.bbl);
                const sunk = jobMoney(game, d.bbl).spent;
                return (
                  <tr key={d.bbl} onClick={() => focus(d.bbl, true)}>
                    <td><OwnerMark game={game} bbl={d.bbl} />{rec?.address ?? d.bbl}</td>
                    <td>{capital(classWord(d.use))}</td>
                    <td className="n">{monthLabel(d.deliverM)}</td>
                    <td className="n">{usd(sunk)}</td>
                    <td className="n">{usd(d.costTotal)}</td>
                    <td className="n">{d.commitment > 0 ? usd(d.drawn) : ""}</td>
                    <td className="n">{d.commitment > 0 ? usd(d.commitment) : ""}</td>
                    <td className="n">{d.loanBalance ? usd(d.loanBalance) : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!showingHistory && (
        <div className="page-section">
          <div className="page-section-head">By property · {holdings.length}</div>
          <div className="tb-scroll">
            {/* ONE EQUITY, ONE ANSWER. The rows used to read value less the senior
                loan at 100% for every deed, fund and partner deeds included, and
                summed to a number the balance sheet above never shows. Rows now
                carry the whole stack (mezz too) and a "your share" column that
                consolidates the way the sheet does: a JV partner owns its slice;
                a fund deed is the LPs' until the waterfall says otherwise, so the
                vehicle is one line — your interest in it — not the sum of its
                deeds. */}
            <table className="tb tb-pick">
              <thead>
                <tr>
                  <th>Property</th><th>Type</th><th className="n">Cost</th><th className="n">Value</th><th className="n">Debt</th><th className="n"><Gloss term="LTV" /></th><th className="n">Equity</th><th className="n">Your share</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const liveFund = !!game.fund && !game.fund.settled;
                  const groups: { key: string; label: string; rows: typeof holdings }[] = [
                    { key: "own", label: "Yours", rows: holdings.filter((h) => !(liveFund && h.fundOwned)) },
                    { key: "fund", label: fundName(game), rows: liveFund ? holdings.filter((h) => h.fundOwned) : [] },
                  ].filter((g) => g.rows.length);
                  return groups.flatMap((g) => {
                    let totEq = 0, totMine = 0;
                    const rows = g.rows.map((h) => {
                      const rec = resolveRec(parcels, game, h.bbl);
                      if (!rec) return null;
                      const { value, debt, equity, cost } = deedSheet(game, parcels, h.bbl);
                      // a sale signed for less than the appraisal: the sheet above counts what the buyer will pay
                      const cut = signedUnder(game, parcels, h.bbl), v = value - cut, eq = equity - cut;
                      const ltv = v > 0 ? debt / v : 0;
                      // A co-owned deed: the fund's share counts through the fund interest.
                      const jv = h.jv?.share ?? (h.fundShare && liveFund ? h.fundShare : 0);
                      const syn = syndicateView(game, parcels, h.bbl);
                      const mine = g.key === "fund" ? null : syn ? syn.yours : eq * (1 - jv);
                      totEq += eq;
                      if (mine !== null) totMine += mine;
                      return (
                        <tr key={h.bbl} onClick={() => focus(h.bbl, true)}>
                          <td><OwnerMark game={game} bbl={h.bbl} />{rec.address ?? h.bbl}{jv > 0 && <div className="debt-sub">{h.jv ? `Partner ${Math.round(jv * 100)}%` : `${fundName(game)} ${Math.round(jv * 100)}%, you ${100 - Math.round(jv * 100)}%`}</div>}{cut > 0 && <div className="debt-sub">Sale signed at {usd(v)}, appraised at {usd(value)}</div>}</td>
                          <td>{capital(classWord(rec.class))}</td>
                          <td className="n">{usd(cost)}</td>
                          <td className="n">{usd(v)}</td>
                          <td className="n">{debt ? usd(debt) : ""}</td>
                          <td className={"n" + (ltv > 0.75 ? " neg" : "")}>{debt ? `${(ltv * 100).toFixed(0)}%` : ""}</td>
                          <td className={"n" + (eq < 0 ? " neg" : "")}>{usd(eq)}</td>
                          <td className={"n" + ((mine ?? 0) < 0 ? " neg" : "")}>{mine === null ? "Via fund" : usd(mine)}</td>
                        </tr>
                      );
                    });
                    const fundMine = g.key === "fund" ? (sheet.fundInterest ?? 0) : totMine;
                    return [
                      <tr key={`h-${g.key}`} className="cap-static on"><td colSpan={8}>{g.label}, {g.rows.length}</td></tr>,
                      ...rows,
                      <tr key={`t-${g.key}`} className="cap-static on">
                        <td colSpan={6}>{g.key === "fund" ? "Total, your fund interest" : "Total"}</td>
                        <td className={"n" + (totEq < 0 ? " neg" : "")}>{usd(totEq)}</td>
                        <td className={"n" + (fundMine < 0 ? " neg" : "")}>{usd(fundMine)}</td>
                      </tr>,
                    ];
                  });
                })()}
                {!holdings.length && (
                  <tr className="cap-static"><td colSpan={8} className="dim">None</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function BalanceSheetTables({ sheet, theirs }: { sheet: BalanceSheetView; theirs: [string, number][] | null }) {
  const debt = sheet.mortgages + (sheet.mezz ?? 0) + sheet.facility + sheet.cipDebt + sheet.locBal;
  const property = sheet.propGross + sheet.cip;
  return (
    <div className="cap-cols cap-wide">
      <table className="tb">
        <thead><tr><th>Assets</th><th className="n">Amount</th></tr></thead>
        <tbody>
          <Row k={sheet.cash < 0 ? "Cash, overdrawn" : "Cash"} v={sheet.cash} />
          <Row k="Property" v={sheet.propGross} />
          {Object.entries(sheet.byClass).sort((a, b) => b[1].gross - a[1].gross).map(([cls, x]) => (
            <Row key={cls} k={`${capital(classWord(cls))}, ${x.n}`} v={x.gross} sub />
          ))}
          {sheet.cipN > 0 && <Row k={`Construction in progress, ${sheet.cipN}`} v={sheet.cip} />}
          {sheet.noteCount > 0 && <Row k={`Loans owned, ${sheet.noteCount}`} v={sheet.notesVal} />}
          {(sheet.fundInterest ?? 0) > 0 && <Row k="Fund interest" v={sheet.fundInterest!} />}
          <Row k="Total assets" v={sheet.totalAssets} strong />
        </tbody>
      </table>
      <table className="tb">
        <thead><tr><th>Liabilities</th><th className="n">Amount</th></tr></thead>
        <tbody>
          <Row k="Mortgages" v={sheet.mortgages} bad={sheet.mortgages > sheet.propGross * 0.85} />
          {(sheet.mezz ?? 0) > 0 && <Row k="Mezzanine loans" v={sheet.mezz!} />}
          {sheet.cipDebt > 0 && <Row k="Construction loans" v={sheet.cipDebt} />}
          {sheet.facility > 0 && <Row k="Portfolio facility" v={sheet.facility} />}
          {theirs?.map(([k, v]) => v >= 1 && <Row key={k} k={`${k} of these loans`} v={v} sub />)}
          <Row k={`Line of credit, ${pct(sheet.rate)}, limit ${usd(sheet.locLim)}`} v={sheet.locBal} />
          {sheet.deposits > 0 && <Row k="Tenant deposits" v={sheet.deposits} />}
          {(sheet.partners ?? 0) !== 0 && <Row k="Partners' share" v={sheet.partners!} />}
          <Row k="Total liabilities" v={sheet.totalLiab} strong />
          <Row k="Equity" v={sheet.equity} strong />
          {property > 0 && <tr><td>Total debt to property value</td><td className="n">{((debt / property) * 100).toFixed(0)}%</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function IncomeStatementTab() {
  const game = useStore((s) => s.game)!;
  const years = [...(game.books ?? [])].reverse().slice(0, 15), dead = years.some((b) => lost(b) > 0);
  return (
    <div>
      <IncomeStatement />
      <div className="page-section">
        <div className="page-section-head">Cash flow by year</div>
        <div className="tb-scroll">
          <table className="tb">
            <thead>
              <tr>
                <th>Year</th><th className="n">NOI</th><th className="n">Interest income</th><th className="n">Net new loans</th><th className="n">Debt service</th>
                <th className="n">TI and LC</th><th className="n">Capex</th><th className="n">G&A</th>{dead && <th className="n">Lost deposits</th>}<th className="n">Construction</th><th className="n">Taxes</th>
                <th className="n">Bought</th><th className="n">Sold</th><th className="n">Change in cash</th>
              </tr>
            </thead>
            <tbody>
              {years.map((b) => {
                const net = yearMove(game, b.yr)?.change ?? named(game, b);
                const cells = [b.noi, b.interest ?? 0, b.borrowed ?? 0, -b.debtSvc, -(b.leasing ?? 0), -(b.capex ?? 0), lost(b) - (b.ga ?? 0), ...(dead ? [-lost(b)] : []), -(b.dev ?? 0), -(b.taxes ?? 0), -b.bought, b.sold];
                return (
                  <tr key={b.yr}>
                    <td>{START_YEAR + b.yr}</td>
                    {cells.map((v, i) => <td key={i} className="n">{amount(v)}</td>)}
                    <td className={"n" + (net < 0 ? " neg" : "")}><b>{amount(net)}</b></td>
                  </tr>
                );
              })}
              {!years.length && <tr><td colSpan={dead ? 14 : 13} className="dim">None</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/**
 * THE INCOME STATEMENT.
 *
 * The ledger below this is a fine spreadsheet and a bad statement: twelve
 * columns wide, operating flows sitting next to investing flows, no subtotals,
 * and no way to answer the two questions anybody actually asks — did the
 * BUILDINGS make money this year, and did the FIRM?
 *
 * Period toggle: yearly is the firm year; monthly is the same buckets for one
 * month, so a loud December does not hide inside a quiet year.
 */
export function IncomeStatement() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const prevGame = useStore((s) => s.prevForDigest);
  const books = game.books ?? [];
  const months = game.booksMonthly ?? [];
  const [period, setPeriod] = useState<"year" | "month">("year");
  const [yr, setYr] = useState<number | null>(null);
  const [mo, setMo] = useState<number | null>(null);

  if (!books.length && !months.length) {
    return (
      <div className="page-section">
        <div className="page-section-head">Cash flow</div>
        <div className="dim">No activity yet</div>
      </div>
    );
  }

  const thisYr = Math.floor(game.month / 12);
  const yearCur = books.find((b) => b.yr === yr) ?? books[books.length - 1];
  const monthCur = months.find((b) => b.m === mo) ?? months[months.length - 1];
  const usingMonth = period === "month" && !!monthCur;
  // A year under way is measured against the same months of last year, or against nothing.
  const partial = !usingMonth && yearCur?.yr === thisYr && game.month % 12 !== 11;
  const samePart = partial ? months.filter((b) => b.m >= (thisYr - 1) * 12 && b.m <= game.month - 12) : [];
  const priorMonth = monthCur ? [...months].reverse().find((b) => b.m < monthCur.m) : undefined;

  const cur: BooksYear | undefined = usingMonth ? booksMonthAsYear(monthCur) : yearCur;
  const prior: BooksYear | undefined = usingMonth ? (priorMonth && booksMonthAsYear(priorMonth))
    : partial ? (samePart.length === game.month % 12 + 1 ? samePart.map(booksMonthAsYear).reduce(addYear) : undefined)
    : yearCur && books.find((b) => b.yr === yearCur.yr - 1);
  // The month's own move is known for the month just played (Waterfall keeps the state before it), a year's from
  // the December closes. Older months have none, and their last line says what it leaves out.
  const model = parcels ? derive(game, "waterfall", () => buildModel(game, prevGame, parcels), [prevGame, parcels]) : null;
  const wf = (k: string) => model!.cashRows.find((r) => r.key === k)?.amount ?? 0;
  const move: CashMove | null = !cur ? null : !usingMonth ? yearMove(game, cur.yr)
    : model?.hasPrev && model.months === 1 && monthCur.m === game.month ? { change: model.cashNet, line: wf("loc"), deposits: wf("tenantDeposits") } : null;
  const priorMove = !usingMonth && !partial && prior ? yearMove(game, prior.yr) : null;

  const headLabel = usingMonth ? monthLabel(monthCur.m) : yearCur ? `${START_YEAR + yearCur.yr}${partial ? " YTD" : ""}` : "";
  const vsLabel = !prior ? null : usingMonth ? monthLabel(priorMonth!.m) : partial ? `${START_YEAR + thisYr - 1} YTD` : String(START_YEAR + prior.yr);

  const L = ({ k, of, sub, strong }: {
    k: string; of: (b: BooksYear, m: CashMove | null) => number | null; sub?: boolean; strong?: boolean;
  }) => {
    const v = of(cur!, move) ?? 0;
    const pv = prior ? of(prior, priorMove) : null;
    // a cost is compared by its size; a total that was a loss has no percentage worth printing
    const vs = pv === null || (Math.abs(v) < 1 && Math.abs(pv) < 1) ? ""
      : Math.abs(pv) < 1 ? "New"
      : v < 0 !== pv < 0 || (pv < 0 && !sub) ? ""
      : ((p) => `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}%`)(Math.round((Math.abs(v) / Math.abs(pv) - 1) * 100));
    return (
      <tr className={strong ? "on" : undefined}>
        <td className={sub ? "cap-indent" : undefined}>{k}</td>
        <td className={"n" + (v < 0 ? " neg" : "")}>{Math.abs(v) < 1 ? "" : amount(v)}</td>
        <td className="n">{vs}</td>
      </tr>
    );
  };

  const recentMonths = months.slice(-12);

  return (
    <div className="page-section">
      <div className="page-section-head">Cash flow · {headLabel}</div>
      <div className="btn-row" style={{ marginBottom: 10 }}>
        <button
          type="button"
          className={"btn btn-sm" + (period === "year" ? " btn-on" : "")}
          onClick={() => setPeriod("year")}
        >
          Yearly
        </button>
        <button
          type="button"
          className={"btn btn-sm" + (period === "month" ? " btn-on" : "")}
          disabled={!months.length}
          title={months.length ? undefined : "No months yet"}
          onClick={() => months.length && setPeriod("month")}
        >
          Monthly
        </button>
      </div>
      <div className="btn-row">
        {period === "year"
          ? books.slice(-8).map((b) => (
            <button key={b.yr} className={"btn btn-sm" + (yearCur && b.yr === yearCur.yr ? " btn-on" : "")} onClick={() => setYr(b.yr)}>
              {START_YEAR + b.yr}
            </button>
          ))
          : recentMonths.map((b) => (
            <button
              key={b.m}
              className={"btn btn-sm" + (monthCur && b.m === monthCur.m ? " btn-on" : "")}
              onClick={() => setMo(b.m)}
            >
              {monthLabel(b.m)}
            </button>
          ))}
      </div>
      {!cur ? (
        <div className="dim">None</div>
      ) : (
        <>
          <table className="tb cap-gap">
            <thead>
              <tr><th></th><th className="n">{headLabel}</th><th className="n">{vsLabel ? `vs ${vsLabel}` : ""}</th></tr>
            </thead>
            <tbody>
              <L k="NOI" of={(b) => b.noi} />
              <L k="TI and LC" of={(b) => -b.leasing} sub />
              <L k="Capex" of={(b) => -b.capex} sub />
              <L k="G&A" of={(b) => lost(b) - b.ga} sub />
              {(lost(cur) > 0 || (prior && lost(prior) > 0)) && <L k="Lost deposits" of={(b) => -lost(b)} sub />}
              <L k="Cash flow before debt" of={opCf} strong />
              <L k="Debt service" of={(b) => -b.debtSvc} sub />
              <L k="Interest income" of={(b) => b.interest ?? 0} sub />
              <L k="New loans, net of payoffs" of={(b) => b.borrowed ?? 0} sub />
              <L k="Cash flow after debt" of={afterDebt} strong />
              <L k="Construction" of={(b) => -b.dev} sub />
              <L k="Acquisitions" of={(b) => -b.bought} sub />
              <L k="Sale proceeds, net of debt" of={(b) => b.sold} sub />
              <L k="Taxes" of={(b) => -b.taxes} sub />
              {partners(game, cur) !== 0 && <L k="Partner capital and fees, net" of={(b) => partners(game, b)} sub />}
              {move ? <>
                <L k="Line of credit" of={(_, m) => m && m.line} sub />
                <L k="Tenant deposits" of={(_, m) => m && m.deposits} sub />
                <L k={game.fund ? "Your fund and other" : "Other"} of={(b, m) => m && m.change - m.line - m.deposits - named(game, b)} sub />
                <L k="Change in cash" of={(_, m) => m && m.change} strong />
              </> : (
                <L k={`Change in cash, excl. line of credit${game.fund ? ", deposits and fund" : " and deposits"}`} of={(b) => named(game, b)} strong />
              )}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

/**
 * THE PROFIT AND LOSS — the firm's accrual income statement, years side by
 * side the way a company report lays them out.
 *
 * The cash-flow statement next to it answers "where did the money go"; this
 * answers "did the firm make money". They differ for honest reasons and the
 * page says which: principal repaid, buildings bought, loans drawn and sale
 * proceeds are cash but not profit; depreciation and interest accrued on a
 * file in foreclosure are profit-and-loss but not cash. Leasing and routine
 * work are expensed as incurred. A gut renovation adds to the deed’s basis
 * when the work is complete.
 */
function ProfitAndLoss() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const years = useMemo(
    () => [...(game.pnl ?? [])].sort((a, b) => b.yr - a.yr).slice(0, 4).map((e) => pnlView(game, e)),
    [nativeReadsVersion(), game],
  );
  if (!years.length) {
    return (
      <div className="page-section">
        <div className="page-section-head">Income statement</div>
        <div className="dim">No activity yet</div>
      </div>
    );
  }
  type Key = keyof Omit<PnlView, "yr" | "label" | "months" | "deprFinal">;
  const line = (k: React.ReactNode, key: Key, opts: { sign?: 1 | -1; sub?: boolean; strong?: boolean } = {}) => (
    <tr className={opts.strong ? "on" : undefined}>
      <td className={opts.sub ? "cap-indent" : undefined}>{k}</td>
      {years.map((y) => {
        const v = (opts.sign ?? 1) * y[key];
        return <td key={y.yr} className={"n" + (Math.round(v) < 0 ? " neg" : "")}>{amount(Math.round(v))}</td>;
      })}
    </tr>
  );
  const ratio = (k: React.ReactNode, of: (y: PnlView) => string) => (
    <tr><td>{k}</td>{years.map((y) => <td key={y.yr} className="n">{of(y)}</td>)}</tr>
  );
  return (
    <div className="page-section">
      <div className="page-section-head">Income statement{game.fund ? ", excl. fund" : ""}</div>
      <table className="tb">
        <thead>
          <tr>
            <th></th>
            {years.map((y) => <th key={y.yr} className="n">{y.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {line("Rent and recoveries", "rev", { sub: true })}
          {line("Interest income", "intInc", { sub: true })}
          {years.some((y) => y.fees) && line("Partner fees", "fees", { sub: true })}
          {line("Total revenue", "totalRev", { strong: true })}
          {line("Property OpEx and taxes", "propOpex", { sign: -1, sub: true })}
          {line("TI and LC", "leasing", { sign: -1, sub: true })}
          {line("Repairs, improvements, tenant buyouts", "capex", { sign: -1, sub: true })}
          {line("G&A", "ga", { sign: -1, sub: true })}
          {years.some((y) => y.deposits) && line("Lost deposits", "deposits", { sign: -1, sub: true })}
          {line("Total expenses", "totalOpex", { sign: -1, strong: true })}
          {line(<Gloss term="EBITDA">EBITDA</Gloss>, "ebitda", { strong: true })}
          {line("Depreciation", "depr", { sign: -1, sub: true })}
          {line("Operating income", "ebit", { strong: true })}
          {line("Interest expense", "intExp", { sign: -1, sub: true })}
          {line("Gain on sales and resales, depreciated basis", "gains", { sub: true })}
          {line("Partners' share", "jv", { sign: -1, sub: true })}
          {line("Income before tax", "pretax", { strong: true })}
          {line("Taxes", "taxes", { sign: -1, sub: true })}
          {line("Net income", "net", { strong: true })}
          {ratio("Net margin", (y) => y.totalRev > 0 ? `${((y.net / y.totalRev) * 100).toFixed(0)}%` : "")}
          {ratio(<Gloss term="interest coverage">Interest coverage</Gloss>, (y) => y.intExp > 0 ? times(y.ebitda / y.intExp) : "")}
        </tbody>
      </table>
    </div>
  );
}
