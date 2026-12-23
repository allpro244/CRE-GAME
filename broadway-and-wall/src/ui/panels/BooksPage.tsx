import { OwnerMark, fundName } from "@/ui/kit/Owner";
import { useEffect, useMemo, useState } from "react";
import { derive, nwOf } from "@/ui/derive";
import { useStore } from "@/state/store";
import Fold from "@/ui/Fold";
import { sweepApy } from "@/iface/gen/types";
import { monthLabel } from "@/shared/types";
import { START_YEAR, MMF_EXPENSE_PCT } from "@/shared/types";
import type { BooksYear, GameState } from "@/shared/engineTypes";
import { MILESTONES } from "@/shared/sim";
import { depositsHeld } from "@/iface/gen/leasing";
import { resolveRec } from "@/iface/gen/value";
import { deedMark } from "@/ui/deedMarks";
import { balanceSnapshotView, buildBalanceSheet, booksMonthAsYear, pnlView } from "@/iface/gen/books";
import type { BalanceSheetView, PnlView } from "@/shared/types/engine/books";
import { taxAppealQuote } from "@/iface/gen/tax";
import { INCOME_TAX_RATE, NOL_SHELTER_CAP } from "@/shared/tax";
import { compFlows } from "@/iface/gen/comps";
import { usd, pct } from "@/ui/format";
import { syndicateView } from "@/iface/gen/syndicate";
import { NWChart, Big } from "@/ui/panels/shared";
import { CompsSheet } from "@/ui/panels/CompsSheet";
import Waterfall, { buildModel } from "@/ui/vitals/Waterfall";
import { classWord } from "@/ui/panels/BankProfile";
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
const afterDebt = (b: BooksYear) => opCf(b) - b.debtSvc + (b.interest ?? 0) + (b.borrowed ?? 0);
/** Every line the ledger does have. A fund's calls and payouts move the fund's own account, not this one. */
const named = (game: GameState, b: BooksYear) => afterDebt(b) + b.sold - b.bought - b.dev - b.taxes + partners(game, b);
const addYear = (a: BooksYear, b: BooksYear) =>
  Object.fromEntries(Object.keys(a).map((k) => [k, ((a as never)[k] ?? 0) + ((b as never)[k] ?? 0)])) as unknown as BooksYear;
const partners = (game: GameState, b: BooksYear) => game.fund ? 0 : (b.lpCalled ?? 0) + (b.fees ?? 0) - (b.lpDistributed ?? 0);

type BooksTab = "balance" | "pnl" | "cash";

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
    return q && rec ? [{ bbl: h.bbl, address: rec.address, ...q }] : [];
  }).sort((a, b) => b.annualSavings - a.annualSavings);
  const goProperty = (bbl: string) => { select(bbl); focus(bbl); setPage("property"); };
  return (
    <div>
      {/* The page opens with the month attributed — where the move came from,
          before the totals that only say how big it was. */}
      <Waterfall />
      <div className="stat-strip" style={{ marginTop: 14 }}>
        <Big label="Net worth" value={usd(nw)} bad={nw < 0} />
        <Big label="Cash" value={usd(game.cash)} bad={game.cash < 0} />
        {depositsHeld(game) > 0 && (
          <Big label="Tenant deposits" value={usd(depositsHeld(game))}
            title="Counted in your cash, but owed back to tenants when they leave." />
        )}
        <Big label="Profit on sales" title="Sale prices less what the buildings cost you, since the start of the game." value={usd(realized)} bad={realized < 0} />
        <Big label="Taxes paid" title="Since the start of the game." value={usd(game.taxesPaid ?? 0)} />
        {(game.taxLossCarry ?? 0) > 0 && (
          <Big label="Tax losses saved" title={`Losses from earlier years. They cancel up to ${(NOL_SHELTER_CAP * 100).toFixed(0)}% of a later year's taxable income and never expire.`} value={usd(game.taxLossCarry ?? 0)} />
        )}
        <Big label="Buildings sold" value={String(game.exits.length)} />
      </div>
      <NWChart data={game.nwHistory} />

      <div className="btn-row" style={{ marginBottom: 12 }}>
        <button className={"btn" + (tab === "balance" ? " btn-on" : "")} onClick={() => setTab("balance")}>
          Balance sheet
        </button>
        <button className={"btn" + (tab === "pnl" ? " btn-on" : "")} onClick={() => setTab("pnl")}
          title="Did your firm make a profit? Counts wear on buildings, leaves out loans drawn and buildings bought.">
          Income statement
        </button>
        <button className={"btn" + (tab === "cash" ? " btn-on" : "")} onClick={() => setTab("cash")}
          title="Where did the money go? Every dollar in and out of your account.">
          Cash flow
        </button>
      </div>

      {tab === "balance" ? <BalanceSheet /> : tab === "pnl" ? <ProfitAndLoss /> : <IncomeStatementTab />}

      {(pendingAppeals.length > 0 || appealable.length > 0) && (
        <div className="page-section">
          <div className="page-section-head">Property tax appeals</div>
          {pendingAppeals.length > 0 && (
            <div className="mini-list" style={{ marginBottom: 10 }}>
              {pendingAppeals.map(({ bbl, address, appeal }) => (
                <button key={bbl} className="neighbor" onClick={() => goProperty(bbl)}>
                  <span className="neighbor-addr">{address}</span>
                  <span className="neighbor-meta mono">
                    Decided {monthLabel(appeal.decideM)} · {(appeal.odds * 100).toFixed(0)}% chance
                  </span>
                </button>
              ))}
            </div>
          )}
          {appealable.length > 0 && (
            <>
              <div className="hint">
                The city taxes {appealable.length === 1 ? "one building" : `${appealable.length} buildings`} as if worth more than {appealable.length === 1 ? "it is" : "they are"}. Open one to appeal.
              </div>
              <div className="mini-list">
                {appealable.map((a) => (
                  <button key={a.bbl} className="neighbor" onClick={() => goProperty(a.bbl)}>
                    <span className="neighbor-addr">{a.address}</span>
                    <span className="neighbor-meta mono">
                      Saves {usd(a.annualSavings)} a year if you win · costs {usd(a.fee)}
                    </span>
                  </button>
                ))}
              </div>
            </>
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
          <Fold id="books:census" title="Around town" summary="largest sales, busiest buyers, firms that failed">
            {/* Four unlabelled lists in a row read as one list of unrelated
                rows; each gets the caption the Waterfall above uses. */}
            {peak > 0 && <div className="wf-kicker">Your firm</div>}
            {peak > 0 && (
              <div className="mini-list" style={{ marginBottom: 8 }}>
                <div className="mini-row" style={{ cursor: "default" }}>
                  <span>Highest net worth</span>
                  <span className="mono">{usd(peak)}{peakAt >= 0 ? ` · ${monthLabel(peakAt)}` : ""}</span>
                </div>
                <div className="mini-row" style={{ cursor: "default" }}>
                  <span>Now</span>
                  <span className={"mono" + (nw < peak * 0.7 ? " neg" : "")}>{usd(nw)}</span>
                </div>
              </div>
            )}
            {decadePrints.length > 0 && <div className="wf-kicker">Largest sales</div>}
            {decadePrints.length > 0 && (
              <div className="mini-list" style={{ marginBottom: 8 }}>
                {decadePrints.map((c) => (
                  <div key={`${c.m}:${c.bbl}`} className="mini-row" style={{ cursor: "default" }}>
                    <span>{c.address} · {c.buyer}</span>
                    <span className="mono">{usd(c.price)} · {monthLabel(c.m)}</span>
                  </div>
                ))}
              </div>
            )}
            {flows.length > 0 && <div className="wf-kicker">Busiest buyers · last 10 years</div>}
            {flows.length > 0 && (
              <div className="mini-list" style={{ marginBottom: 8 }}>
                {flows.map((f) => (
                  <div key={f.name} className="mini-row" style={{ cursor: "default" }}>
                    <span>{f.name}</span>
                    <span className="mono">
                      bought {usd(f.bought)} · sold {usd(f.sold)} · net {f.net >= 0 ? "+" : "−"}{usd(Math.abs(f.net))}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {failed.length > 0 && <div className="wf-kicker">Failed firms</div>}
            {failed.length > 0 && (
              <div className="mini-list">
                {failed.map((r) => (
                  <div key={r.id} className="mini-row" style={{ cursor: "default" }}>
                    <span>{r.name}</span>
                    <span className="mono">{monthLabel(r.failedM!)}</span>
                  </div>
                ))}
              </div>
            )}
          </Fold>
        );
      })()}

      {/* EVERY CLOSED SALE. The Tape page (headlines and a front page) was
          removed on the owner's word (2026-12-12); the prints it carried are
          the town's price evidence, so they live here now. */}
      <Fold id="books:sales" title="All sales" summary="every building sold in town: the price, the cap rate, who sold and who bought">
        <CompsSheet />
      </Fold>

      {/* Dispositions and milestones were second copies: every exit is on
          Portfolio's realized record and every milestone on The Record's
          strip. The ledger points at them rather than repeating them. */}
      <div className="hint" style={{ marginTop: 18 }}>
        {exits.length ? `${exits.length} building${exits.length === 1 ? "" : "s"} sold · ` : ""}
        <button type="button" className="linkish" onClick={() => setPage("portfolio")}>Your sales →</button>
        {" · "}{achieved.length} of {MILESTONES.length} milestones ·{" "}
        <button type="button" className="linkish" onClick={() => setPage("firm")}>The Record →</button>
      </div>
    </div>
  );
}

/** One statement line: label, amount, optional note. */
function Row({ k, v, sub, strong, rule, note, bad }: {
  k: string; v: number; sub?: boolean; strong?: boolean; rule?: boolean; note?: string; bad?: boolean;
}) {
  const neg = bad ?? v < 0;
  return (
    <tr className={rule ? "is-rule" : undefined}>
      <td style={{ paddingLeft: sub ? 30 : 12, fontWeight: strong ? 600 : undefined }} title={note}>
        {note ? <span className="has-gloss">{k}</span> : k}
      </td>
      <td className={"num" + (neg ? " neg" : "") + (strong ? " is-strong" : "")}>
        {v === 0 ? "—" : (v < 0 ? "(" : "") + usd(Math.abs(v)) + (v < 0 ? ")" : "")}
      </td>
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

  return (
    <div>
      <div className="page-section">
        <div className="page-section-head">
          Balance sheet · {showingHistory ? `year-end ${monthLabel(sheet.m)}` : monthLabel(game.month)}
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
            title={lastYear
              ? `As it stood in ${monthLabel(lastYear.m)}`
              : "Ready after your first December"}
            onClick={() => lastYear && setView("yearEnd")}
          >
            {lastYear ? `Last year-end · ${monthLabel(lastYear.m)}` : "Last year-end"}
          </button>
        </div>
        <div className="hint">
          {showingHistory
            ? "As it stood that December."
            : `Net worth ${usd(sheet.nwEngine)}`}
        </div>
        <BalanceSheetTables sheet={sheet} />
        {sheet.propGross > 0 && (
          <div className="hint">
            All debt is {(((sheet.mortgages + (sheet.mezz ?? 0) + sheet.facility + sheet.cipDebt + sheet.locBal) / sheet.propGross) * 100).toFixed(0)}% of what your buildings are worth (LTV).
            {sheet.locBal > 0 ? ` You have drawn ${((sheet.locBal / Math.max(1, sheet.locLim)) * 100).toFixed(0)}% of your line of credit.` : ""}
          </div>
        )}
      </div>

      {!showingHistory && sheet.cipN > 0 && (
        <div className="page-section">
          <div className="page-section-head">Under construction · {sheet.cipN} job{sheet.cipN === 1 ? "" : "s"}</div>
          <div>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Site</th>
                  <th className="num">Spent so far</th>
                  <th className="num">Loan</th>
                  <th className="num">Full cost</th>
                </tr>
              </thead>
              <tbody>
                {Object.values(game.developments ?? {}).map((d) => {
                  const rec = resolveRec(parcels, game, d.bbl);
                  const sunk = Math.max(0, (d.equitySpent ?? 0) + (d.drawn ?? 0) - (d.reserveUsed ?? 0));
                  return (
                    <tr key={d.bbl} style={{ cursor: "pointer" }} onClick={() => focus(d.bbl, true)}>
                      <td>
                        <div><OwnerMark game={game} bbl={d.bbl} />{rec?.address ?? d.bbl}</div>
                        <div className="dim" style={{ fontSize: 11 }}>{classWord(d.use)} · opens {monthLabel(d.deliverM)}</div>
                      </td>
                      <td className="num">{usd(sunk)}</td>
                      <td className="num">{d.loanBalance ? usd(d.loanBalance) : "—"}</td>
                      <td className="num dim">
                        {usd(d.costTotal)}
                        <div className="dim" style={{ fontSize: 11 }}>{d.commitment > 0 ? `${usd(d.drawn)} drawn of a ${usd(d.commitment)} loan` : "no loan"}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!showingHistory && (
        <div className="page-section">
          <div className="page-section-head">Building by building · {holdings.length}</div>
          <div>
            {/* ONE EQUITY, ONE ANSWER. The rows used to read value less the senior
                loan at 100% for every deed, fund and partner deeds included, and
                summed to a number the balance sheet above never shows. Rows now
                carry the whole stack (mezz too) and a "your share" column that
                consolidates the way the sheet does: a JV partner owns its slice;
                a fund deed is the LPs' until the waterfall says otherwise, so the
                vehicle is one line — your interest in it — not the sum of its
                deeds. */}
            <table className="tbl">
              <thead>
                <tr>
                  <th>Address</th>
                  <th className="num">Value</th>
                  <th className="num">Debt</th>
                  <th className="num" title="Value less debt">Equity</th>
                  <th className="num" title="Your part of the equity, after partners. A fund's buildings count through your share of the fund.">Your share</th>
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
                      const v = deedMark(game, parcels, h.bbl).v;
                      const debt = (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0);
                      const eq = v - debt;
                      const ltv = v > 0 ? debt / v : 0;
                      // A co-owned deed: the fund's share counts through the fund interest.
                      const jv = h.jv?.share ?? (h.fundShare && liveFund ? h.fundShare : 0);
                      const syn = syndicateView(game, parcels, h.bbl);
                      const mine = g.key === "fund" ? null : syn ? syn.yours : eq * (1 - jv);
                      totEq += eq;
                      if (mine !== null) totMine += mine;
                      return (
                        <tr key={h.bbl} style={{ cursor: "pointer" }} onClick={() => focus(h.bbl, true)}>
                          <td>
                            <div><OwnerMark game={game} bbl={h.bbl} />{rec.address ?? h.bbl}</div>
                            <div className="dim" style={{ fontSize: 11 }}>{classWord(rec.class)} · cost {usd(h.costBasis ?? 0)}{h.jv ? ` · your partner owns ${Math.round(jv * 100)}%` : jv > 0 ? ` · ${fundName(game)} ${Math.round(jv * 100)}% · You ${100 - Math.round(jv * 100)}%` : ""}</div>
                          </td>
                          <td className="num">{usd(v)}</td>
                          <td className={"num" + (ltv > 0.75 ? " neg" : "")}>
                            {debt ? usd(debt) : "—"}
                            {debt ? <div className="dim" style={{ fontSize: 11 }}>{(ltv * 100).toFixed(0)}% LTV{h.mezz ? ", both loans" : ""}</div> : null}
                          </td>
                          <td className={"num" + (eq < 0 ? " neg" : "")}>{usd(eq)}</td>
                          <td className={"num" + ((mine ?? 0) < 0 ? " neg" : "")}>{mine === null ? <span className="dim">via fund</span> : usd(mine)}</td>
                        </tr>
                      );
                    });
                    const fundMine = g.key === "fund" ? (sheet.fundInterest ?? 0) : totMine;
                    return [
                      <tr key={`h-${g.key}`}><td colSpan={5} className="dim" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em", paddingTop: 10 }}>{g.label} · {g.rows.length}</td></tr>,
                      ...rows,
                      <tr key={`t-${g.key}`} style={{ fontWeight: 600 }}>
                        <td>{g.key === "fund" ? "Your share of the fund" : "Total"}</td>
                        <td /><td />
                        <td className={"num" + (totEq < 0 ? " neg" : "")}>{usd(totEq)}</td>
                        <td className={"num" + (fundMine < 0 ? " neg" : "")} title={g.key === "fund" ? "The money you put in and your profit share, if the fund were sold today" : undefined}>{usd(fundMine)}</td>
                      </tr>,
                    ];
                  });
                })()}
                {!holdings.length && (
                  <tr><td colSpan={5} className="dim">No buildings yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function BalanceSheetTables({ sheet }: { sheet: BalanceSheetView }) {
  return (
    <>
      <table className="tbl tbl-stmt">
        <thead>
          <tr><th>What you own</th><th className="num">Amount</th></tr>
        </thead>
        <tbody>
          <Row k="Cash" v={sheet.cash} note={sheet.cash < 0 ? "Overdrawn" : "In the bank and in Treasury bills"} bad={sheet.cash < 0} />
          <Row k="Buildings and land" v={sheet.propGross} note={`${sheet.bldgCount} building${sheet.bldgCount === 1 ? "" : "s"}, ${sheet.landCount} land parcel${sheet.landCount === 1 ? "" : "s"}`} />
          {Object.entries(sheet.byClass).sort((a, b) => b[1].gross - a[1].gross).map(([cls, x]) => (
            <Row key={cls} k={cls === "land" ? "Land" : classWord(cls).replace(/^./, (c) => c.toUpperCase())} v={x.gross} sub note={`${x.n} owned · ${usd(x.debt)} of mortgages`} />
          ))}
          {sheet.cipN > 0 && (
            <Row k="Under construction" v={sheet.cip} note={`What ${sheet.cipN} job${sheet.cipN === 1 ? " has" : "s have"} cost so far`} />
          )}
          {sheet.noteCount > 0 && (
            <Row k="Loans you own" v={sheet.notesVal} note={`${sheet.noteCount} loan${sheet.noteCount === 1 ? "" : "s"}, at what you paid or what the building behind it is worth, whichever is less`} />
          )}
          {(sheet.fundInterest ?? 0) > 0 && (
            <Row k="Your share of the fund" v={sheet.fundInterest!} note={`The money you put in and your profit share, if the fund's ${sheet.fundDeeds ?? 0} building${sheet.fundDeeds === 1 ? " was" : "s were"} sold today`} />
          )}
          <Row k="Everything you own" v={sheet.totalAssets} strong rule />
        </tbody>
      </table>
      <table className="tbl tbl-stmt" style={{ marginTop: 16 }}>
        <thead>
          <tr><th>What you owe</th><th className="num">Amount</th></tr>
        </thead>
        <tbody>
          <Row k="Mortgages" v={sheet.mortgages} note="Loans on single buildings" bad={sheet.mortgages > sheet.propGross * 0.85} />
          {(sheet.mezz ?? 0) > 0 && <Row k="Mezzanine loans" v={sheet.mezz!} note="Smaller, costlier loans, paid after the mortgage" bad />}
          {sheet.cipDebt > 0 && <Row k="Construction loans" v={sheet.cipDebt} sub />}
          {sheet.facility > 0 && <Row k="Portfolio facility" v={sheet.facility} note="One loan over several buildings" bad />}
          <Row k="Line of credit" v={sheet.locBal} note={`Drawn at ${pct(sheet.rate)}, limit ${usd(sheet.locLim)}`} bad={sheet.locBal > 0} />
          {sheet.deposits > 0 && (
            <Row k="Tenant deposits" v={sheet.deposits} note="Owed back to tenants when they leave" />
          )}
          {(sheet.partners ?? 0) !== 0 && <Row k="Partners' share" v={sheet.partners!} note="The part of your buildings that belongs to partners" />}
          <Row k="Everything you owe" v={sheet.totalLiab} strong rule />
          <Row k="What is left (equity)" v={sheet.equity} strong rule bad={sheet.equity < 0} />
        </tbody>
      </table>
    </>
  );
}

function IncomeStatementTab() {
  const game = useStore((s) => s.game)!;
  const years = [...(game.books ?? [])].reverse().slice(0, 15);
  return (
    <div>
      <IncomeStatement />
      <div className="page-section">
        <div className="page-section-head">Year by year</div>
        <div>
          <table className="tbl books-years">
            <thead>
              <tr>
                <th>Year</th>
                <th className="num">Building income (NOI)</th>
                <th className="num">Loan payments</th>
                <th className="num">Spent</th>
                <th className="num">Bought and sold</th>
                <th className="num">Change in cash</th>
              </tr>
            </thead>
            <tbody>
              {years.map((b) => {
                const net = yearMove(game, b.yr)?.change ?? named(game, b);
                return (
                  <tr key={b.yr} style={{ cursor: "default" }}>
                    <td className="mono">{START_YEAR + b.yr}</td>
                    <td className="num">
                      {usd(b.noi)}
                      {(b.interest || b.borrowed) ? (
                        <div className="dim" style={{ fontSize: 11 }}>
                          {[
                            b.interest ? `interest on cash ${usd(b.interest)}` : null,
                            b.borrowed ? (b.borrowed > 0 ? `borrowed ${usd(b.borrowed)}` : `loans repaid ${usd(-b.borrowed)}`) : null,
                          ].filter(Boolean).join(" · ")}
                        </div>
                      ) : null}
                    </td>
                    <td className="num">{b.debtSvc ? usd(-b.debtSvc) : "—"}</td>
                    <td className="num">
                      {usd((b.leasing ?? 0) + (b.capex ?? 0) + (b.ga ?? 0) + (b.dev ?? 0) + (b.taxes ?? 0))}
                      <div className="dim" style={{ fontSize: 11 }}>
                        {[
                          b.leasing ? `leasing ${usd(b.leasing)}` : null,
                          b.capex ? `building work ${usd(b.capex)}` : null,
                          b.ga ? `overhead ${usd(b.ga)}` : null,
                          b.dev ? `new construction ${usd(b.dev)}` : null,
                          b.taxes ? `taxes ${usd(b.taxes)}` : null,
                        ].filter(Boolean).join(" · ") || "—"}
                      </div>
                    </td>
                    <td className="num">
                      {b.bought || b.sold ? (
                        <>
                          {b.bought ? usd(-b.bought) : "—"}
                          {b.sold ? <div className="dim" style={{ fontSize: 11 }}>sold {usd(b.sold)}</div> : null}
                        </>
                      ) : "—"}
                    </td>
                    <td className={"num" + (net < 0 ? " neg" : "")}>{usd(net)}</td>
                  </tr>
                );
              })}
              {!years.length && <tr><td colSpan={6} className="dim">Nothing yet.</td></tr>}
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
        <div className="hint">Nothing yet. Press Advance to play a month.</div>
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
    : model?.hasPrev && model.months === 1 && monthCur.m === game.month ? { change: model.cashNet, line: wf("loc"), deposits: wf("deposits") } : null;
  const priorMove = !usingMonth && !partial && prior ? yearMove(game, prior.yr) : null;

  const headLabel = usingMonth ? monthLabel(monthCur.m) : yearCur ? `${START_YEAR + yearCur.yr}${partial ? " so far" : ""}` : "—";
  const vsLabel = !prior ? null : usingMonth ? monthLabel(priorMonth!.m) : partial ? `same months of ${START_YEAR + thisYr - 1}` : String(START_YEAR + prior.yr);

  const L = ({ k, of, sub, strong, rule, note }: {
    k: string; of: (b: BooksYear, m: CashMove | null) => number | null; sub?: boolean; strong?: boolean; rule?: boolean; note?: string;
  }) => {
    const v = of(cur!, move) ?? 0;
    const pv = prior ? of(prior, priorMove) : null;
    // a cost is compared by its size; a total that was a loss has no percentage worth printing
    const vs = pv === null || (Math.abs(v) < 1 && Math.abs(pv) < 1) ? ""
      : Math.abs(pv) < 1 ? "new"
      : v < 0 !== pv < 0 || (pv < 0 && !sub) ? ""
      : ((p) => `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}%`)(Math.round((Math.abs(v) / Math.abs(pv) - 1) * 100));
    return (
      <tr className={rule ? "is-rule" : undefined}>
        <td style={{ paddingLeft: sub ? 30 : 12, fontWeight: strong ? 600 : undefined }} title={note}>
          {note ? <span className="has-gloss">{k}</span> : k}
        </td>
        <td className={"num" + (v < 0 ? " neg" : "") + (strong ? " is-strong" : "")}>
          {Math.abs(v) < 1 ? "—" : (v < 0 ? "(" : "") + usd(Math.abs(v)) + (v < 0 ? ")" : "")}
        </td>
        <td className="num dim">{vs}</td>
      </tr>
    );
  };

  const recentMonths = months.slice(-12);

  return (
    <div className="page-section">
      <div className="page-section-head has-gloss" title="Every dollar in and out of your account: first what the buildings brought in, then loans, then buying, selling and tax.">Cash flow · {headLabel}</div>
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
          title={months.length ? undefined : "No month played yet."}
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
        <div className="hint">Nothing recorded for this period.</div>
      ) : (
        <>
          <table className="tbl tbl-stmt">
            <thead>
              <tr><th>{headLabel}</th><th className="num">Amount</th><th className="num">{vsLabel ? `Against ${vsLabel}` : ""}</th></tr>
            </thead>
            <tbody>
              <L k="Building income (NOI)" of={(b) => b.noi} note="Rent collected less running costs and property tax" />
              <L k="Leasing costs" of={(b) => -b.leasing} sub note="Fit-out for tenants and broker commissions" />
              <L k="Building work" of={(b) => -b.capex} sub note="Repairs and improvements: roofs, systems, empty space made ready" />
              <L k="Firm overhead" of={(b) => -b.ga} sub note="The cost of running your firm" />
              <L k="Cash before loans" of={opCf} strong rule />
              <L k="Loan payments" of={(b) => -b.debtSvc} sub note="Interest, scheduled principal and loan fees" />
              <L k="Interest on cash" of={(b) => b.interest ?? 0} sub note={`Treasury bills pay ${(sweepApy(game.econ) * 100).toFixed(2)}% today, after the money fund's ${MMF_EXPENSE_PCT}% fee`} />
              <L k="New loans less early payoffs" of={(b) => b.borrowed ?? 0} sub note="Borrowed cash, owed back: it is not income" />
              <L k="Cash after loans" of={afterDebt} strong rule />
              <L k="New construction" of={(b) => -b.dev} sub note="Your cash into jobs on site" />
              <L k="Buildings bought" of={(b) => -b.bought} sub note="Your cash at closing" />
              <L k="Sale proceeds" of={(b) => b.sold} sub note="Cash from sales after their loans were repaid" />
              <L k="Taxes" of={(b) => -b.taxes} sub note={`Income tax of ${(INCOME_TAX_RATE * 100).toFixed(0)}%, and tax on sale profits`} />
              {partners(game, cur) !== 0 && (
                <L k="Partners and fees" of={(b) => partners(game, b)} sub note="Money partners put in, less what you paid out to them, plus the fees they pay you" />
              )}
              {move ? <>
                <L k="Line of credit" of={(_, m) => m && m.line} sub note="Drawn (plus) or repaid (minus): borrowed cash, owed back" />
                <L k="Tenant deposits" of={(_, m) => m && m.deposits} sub note="Held for tenants and owed back to them" />
                <L k={game.fund ? "Your fund and other" : "Other"} of={(b, m) => m && m.change - m.line - m.deposits - named(game, b)} sub
                  note="The rest of what moved in your account. In a finished year, also what you did in December after the books closed." />
                <L k="Change in cash" of={(_, m) => m && m.change} strong rule />
              </> : (
                <L k="Change before the line of credit" of={(b) => named(game, b)} strong rule
                  note={`Your account also moved with the line of credit, tenant deposits${game.fund ? " and your fund" : ""}. The books keep those by the year: see Yearly.`} />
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
        <div className="hint">Nothing yet. Press Advance to play a month.</div>
      </div>
    );
  }
  const cur = years[0];
  type Key = keyof Omit<PnlView, "yr" | "label" | "months" | "deprFinal">;
  const line = (k: string, key: Key, opts: { sign?: 1 | -1; sub?: boolean; strong?: boolean; rule?: boolean; note?: string } = {}) => (
    <tr className={opts.rule ? "is-rule" : undefined}>
      <td style={{ paddingLeft: opts.sub ? 30 : 12, fontWeight: opts.strong ? 600 : undefined }} title={opts.note}>
        {opts.note ? <span className="has-gloss">{k}</span> : k}
      </td>
      {years.map((y) => {
        const v = (opts.sign ?? 1) * y[key];
        const r = Math.round(v);
        return (
          <td key={y.yr} className={"num" + (r < 0 ? " neg" : "") + (opts.strong ? " is-strong" : "")}>
            {r === 0 ? "—" : (r < 0 ? "(" : "") + usd(Math.abs(r)) + (r < 0 ? ")" : "")}
          </td>
        );
      })}
    </tr>
  );
  const yearName = (y: PnlView) => y.label.replace(" YTD", " so far");
  const margin = cur.totalRev > 0 ? cur.net / cur.totalRev : null;
  const cover = cur.intExp > 0 ? cur.ebitda / cur.intExp : null;
  return (
    <div className="page-section">
      <div className="page-section-head has-gloss"
        title="Profit, not cash. Loans drawn or repaid and buildings bought are on Cash flow. A fund's buildings report through the fund.">
        Income statement
      </div>
      <table className="tbl tbl-stmt">
        <thead>
          <tr>
            <th></th>
            {years.map((y) => (
              <th key={y.yr} className="num" title={y.months < 12 ? `${y.months} month${y.months === 1 ? "" : "s"} so far` : "Full year"}>
                {yearName(y)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {line("Rent", "rev", { sub: true, note: "Rent, costs tenants pay back to you, and other building income" })}
          {line("Interest on cash", "intInc", { sub: true, note: "Interest on your cash, and on money you lent your fund once it repays you" })}
          {years.some((y) => y.fees) && line("Fees from partners", "fees", { sub: true, note: "For developing and managing buildings you share" })}
          {line("Total income", "totalRev", { strong: true, rule: true })}
          {line("Building running costs", "propOpex", { sign: -1, sub: true, note: "Upkeep, management, property tax and ground rent" })}
          {line("Leasing costs", "leasing", { sign: -1, sub: true, note: "Fit-out for tenants and broker commissions" })}
          {line("Building work", "capex", { sign: -1, sub: true, note: "Repairs, improvements and tenants paid to leave. A full renovation is added to the building's cost instead." })}
          {line("Firm overhead", "ga", { sign: -1, sub: true, note: "The cost of running your firm" })}
          {line("Total costs", "totalOpex", { sign: -1, strong: true, rule: true })}
          {line("Operating profit before depreciation", "ebitda", { strong: true, rule: true })}
          {line("Depreciation", "depr", { sign: -1, sub: true, note: "Wear on your buildings, counted as a cost for tax. No cash leaves." })}
          {line("Operating profit", "ebit", { strong: true, rule: true })}
          {line("Interest paid", "intExp", { sign: -1, sub: true, note: "On mortgages, mezzanine loans, the portfolio facility and the line of credit" })}
          {line("Profit on sales", "gains", { sub: true, note: "Sale proceeds less the building's cost after depreciation, so higher than price less cost" })}
          {line("Partners' share", "jv", { sign: -1, sub: true })}
          {line("Profit before tax", "pretax", { strong: true, rule: true })}
          {line("Taxes", "taxes", { sign: -1, sub: true, note: "Income tax and tax on sale profits, paid in the year" })}
          {line("Net profit", "net", { strong: true, rule: true })}
        </tbody>
      </table>
      <div className="dim cap-note">
        {[
          margin !== null ? `${yearName(cur)}: ${margin >= 0 ? `you kept ${(margin * 100).toFixed(0)} cents` : `you lost ${(-margin * 100).toFixed(0)} cents`} of every dollar of income.` : null,
          cover !== null ? `Interest coverage ${cover.toFixed(2)}×: profit before depreciation and interest, over interest.` : null,
          cur.leasing + cur.capex > Math.max(0, cur.ebitda + cur.leasing + cur.capex) * 0.5
            ? "Leasing and building work took more than half of what the buildings made."
            : null,
          cur.net < 0 && cur.depr > -cur.net
            ? "The loss is on paper: without depreciation, which costs no cash, you made a profit."
            : null,
        ].filter(Boolean).join(" ")}
      </div>
    </div>
  );
}
