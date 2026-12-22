import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { fundRaiseQuote, fundCanBuy, successorBar, gpInterestInFund, waterfall, fundReserve, fundDeployment, lpWouldEndPeriod, fundAdvanceCap, fundSplitOf } from "@/iface/gen/fund";
import { FUND_PREF, FUND_PROMOTE, FUND_MGMT_FEE, FUND_LP_REVIEW_M, FUND_BORROW_CAP } from "@/shared/fund";
import { fundShareOf } from "@/iface/gen/vehicles";
import { locRate } from "@/iface/gen/credit";
import { RAISE_M } from "@/shared/rivals";
import { ownedHoldingValue, resolveRec } from "@/iface/gen/value";
import { usd } from "@/ui/format";
import { Big, Row } from "@/ui/panels/shared";
import { useNativeReads } from "@/state/nativeReads";

/**
 * THE FUND — optional second cash account. Balance-sheet path stays default;
 * this panel is how you raise, call, distribute, and choose which purse buys.
 */
export function FundDesk() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const { raiseFund, callFundCapital, distributeFund } = useStore.getState();
  const q = fundRaiseQuote(game);
  const f = game.fund;
  const live = f && !f.settled;
  const fundDeeds = Object.values(game.holdings).filter((h) => fundShareOf(game, h) > 0).length;
  const road = game.fundRaise;
  /** What of a payout reaches the player: the fund's debt to them first, then their share of the split. */
  const payout = (amount: number) => {
    const back = Math.min(amount, Math.round(f!.gpAdvance ?? 0));
    const w = waterfall(f!, amount - back);
    return back + w.toGpCoinvest + w.promote;
  };
  // THE ROAD (fund.ts raiseFund): a raise in flight, where it stands and when it closes.
  const roadRow = road ? (
    <div className="grid">
      <Row k="Raising a fund" v={`${usd(road.target)} target · started ${monthLabel(road.m)} · closes ${monthLabel(road.m + RAISE_M)}${live && f ? " once the current fund is wound up" : ""}`}
        title={`Raising takes ${RAISE_M} months, as it does for competitors. The fund gets what investors can commit then, up to the target. If investors stop backing real estate before then, the raise is dropped.`} />
    </div>
  ) : null;
  if (!live && !road && !q.ok && !(game.fundHistory ?? []).length) {
    // Not raisable yet — say what it takes in one line rather than vanish, so
    // the Capital menu's "Fund" door lands on something and the Manager goal
    // has a visible first rung.
    return (
      <div className="page-section">
        <div className="page-section-head has-gloss"
          title={`Investors give you money to buy buildings with, for ten years. It pays you a ${(FUND_MGMT_FEE * 100).toFixed(2)}% fee a year. Investors get their money back and ${Math.round(FUND_PREF * 100)}% a year first, then you take ${Math.round(FUND_PROMOTE * 100)}% of the profit left.`}>
          The fund
        </div>
        <div className="grid">
          <div className="k">Status</div>
          <div className="v">Not open</div>
        </div>
        <div className="hint">{q.reason}</div>
        <div className="hint">Profitable sales raise your record with investors. Reputation, above, lists what counts.</div>
      </div>
    );
  }
  return (
    <div className="page-section">
      <div className="page-section-head">The fund</div>
      {game.fundFailedM !== undefined && (
        <div className="hint" style={{ color: "var(--neg, #a33)" }}>
          {f?.defaultM !== undefined
            ? <>Your last fund defaulted in {monthLabel(f.defaultM)}. It owed you more than {Math.round(FUND_BORROW_CAP * 100)}% of its size, the most its agreement allows, so its investors removed you and took the buildings. </>
            : <>Your last fund did not give investors their money back ({monthLabel(game.fundFailedM)}). </>}
          Every investor can see it on your record.
        </div>
      )}
      {live && f ? (
        <>
          <div className="stat-strip">
            <Big label="Fund cash" title="The fund's own money, apart from yours. Income and sale proceeds of its buildings land here." value={usd(f.cash)} />
            <Big label="Paid in" title="What you and the investors have put into the fund so far." value={usd(f.called)} />
            <Big label="Left to call" title="What investors have promised and you have not asked for yet." value={usd(f.uncalled)} />
            <Big label="Paid out" title="What the fund has paid to its investors and to you as one of them." value={usd(f.distributed)} />
            <Big label="Your profit share" title={`Your ${Math.round(f.promote * 100)}% of the profit, paid so far. It starts once investors have their money back and ${(FUND_PREF * 100).toFixed(0)}% a year.`} value={usd(f.promotePaid)} />
            <Big label="Owed investors first" title={`The ${(FUND_PREF * 100).toFixed(0)}% a year promised on money paid in and not paid yet. It grows every month and comes out before your profit share.`} value={usd(f.prefAccrued)} bad={f.prefAccrued > 0} />
          </div>
          {(() => {
            // WHAT THE VEHICLE IS WORTH, AND WHAT WINDING IT DOWN TODAY PAYS.
            // NAV is the same equity portfolioMark counts (vehicle cash plus
            // each deed's mark less its debt); the sponsor's line is the one
            // already inside the top bar's net worth; the LP line is the
            // waterfall after repaying advances. Fund DPI includes both partners.
            // The investor track record compares only LP proceeds and LP calls.
            // Whole fund deeds and deeds it co-owns, each at the fund's share.
            const deeds = Object.values(game.holdings).filter((h) => fundShareOf(game, h) > 0).map((h) => {
              const share = fundShareOf(game, h);
              const v = ownedHoldingValue(game, parcels, h);
              const debt = (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0);
              return { h, v, debt, share, eq: (v - debt) * share, addr: resolveRec(parcels, game, h.bbl)?.address ?? h.bbl };
            });
            const nav = f.cash + deeds.reduce((a, d) => a + d.eq, 0);
            const gp = gpInterestInFund(f, nav);
            const w = waterfall(f, Math.max(0, Math.round(nav) - Math.round(f.gpAdvance ?? 0)));
            const dpi = f.called > 0 ? f.distributed / f.called : 0;
            const tvpi = f.called > 0 ? (f.distributed + Math.max(0, nav)) / f.called : 0;
            const lpCalled = f.called - f.gpCommit;
            const lpPaid = f.lpDistributed ?? (f.called > 0 ? f.distributed - Math.round(f.distributed * (f.gpCommit / f.called)) : 0);
            const endDpi = lpCalled > 0 ? (lpPaid + w.toLp) / lpCalled : 0;
            const short = Math.round(lpPaid + w.toLp - lpCalled) < 0;
            return (
              <>
                <div className="stat-strip">
                  <Big label="Fund value" title="Its cash and its buildings at appraised value, less its loans (net asset value)." value={usd(nav)} bad={nav < 0} />
                  <Big label="Your part" title="What you would get if the fund were sold today: the money you put in and your profit share. It counts in your net worth." value={usd(gp)} />
                  <Big label="Paid back per $1" title="Money paid out for each dollar put in so far (DPI)." value={`$${dpi.toFixed(2)}`} />
                  <Big label="Worth per $1" title="Money paid out, plus what the fund is worth today, for each dollar put in (TVPI). Under $1 the fund has lost money." value={`$${tvpi.toFixed(2)}`} bad={tvpi < 1} />
                </div>
                <div className="grid">
                  <div className="k has-gloss"
                    title={`If the fund were sold at today's values, investors would get ${Math.round(endDpi * 100)} cents in all for each dollar they paid in${short ? ". Ending like this would hurt your record" : ""}.${f.extendedTo !== undefined
                      ? ` You must buy any building unsold by ${monthLabel(f.extendedTo)} at its appraised value.`
                      : ` The fund ends ${monthLabel(f.lifeEndM)}. Unsold buildings get two more years, then you must buy them at appraised value.`}`}>
                    Investors would get back
                  </div>
                  <div className={"v mono" + (short ? " v-bad" : "")}>{Math.round(endDpi * 100)} cents per $1, if sold today</div>
                </div>
                {deeds.length > 0 && (
                  <table className="tbl" style={{ marginTop: 8 }}>
                    <thead><tr><th>The fund's buildings</th><th className="num">Fund share</th><th className="num">Value</th><th className="num">Debt</th><th className="num" title="Value less debt, for the fund's share">Fund's equity</th></tr></thead>
                    <tbody>
                      {deeds.map((d) => (
                        <tr key={d.h.bbl} onClick={() => useStore.getState().openProperty(d.h.bbl, "summary")}>
                          <td>{d.addr}{d.h.sale ? " · for sale" : ""}</td>
                          <td className="num" title={d.share < 1 ? "You and the fund own it together, on the same terms." : "The fund owns all of it."}>{d.share < 1 ? `${Math.round(d.share * 100)}% · you ${100 - Math.round(d.share * 100)}%` : "100%"}</td>
                          <td className="num">{usd(d.v)}</td>
                          <td className="num">{usd(d.debt)}</td>
                          <td className={"num" + (d.eq < 0 ? " neg" : "")}>{usd(d.eq)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            );
          })()}
          <div className="grid">
            <Row k="Raised" v={`${usd(f.size)} in ${monthLabel(f.raisedM)}`} />
            {f.lpEndedM !== undefined ? (
              <Row k="Can buy" v={`No: investors voted to stop in ${monthLabel(f.lpEndedM)}, because the fund was not buying`} bad
                title="The fund makes no new deals. Your fee now runs only on the money still invested, and spare cash goes back to investors each quarter." />
            ) : (() => {
              const d = fundDeployment(f, game.month);
              // A fund from an old save whose draws were never recorded (fund.ts deployUnmeasured): no figure, no review.
              const reviewing = !f.deployUnmeasured && game.month < f.investEndM && d.nextReviewM < f.investEndM;
              return (
                <Row k="Can buy until"
                  v={`${monthLabel(f.investEndM)}${fundCanBuy(game) ? "" : ", now over"} · `
                    + (f.deployUnmeasured ? "this older save did not record how much it has invested" : `${usd(d.deployed)} of ${usd(f.size)} invested`)
                    + (reviewing ? ` · investors check in ${monthLabel(d.nextReviewM)}` : "")
                    + (reviewing && d.behindM > 0 ? ` · ${Math.round(d.behindM)} month${Math.round(d.behindM) === 1 ? "" : "s"} behind` : "")}
                  bad={reviewing && lpWouldEndPeriod(f, d.nextReviewM)}
                  title={`Investors check once a year that the fund is buying at an even pace. If it is ${FUND_LP_REVIEW_M} months or more behind, they vote to stop it buying.`} />
              );
            })()}
            <Row k="Fund ends" v={monthLabel(f.lifeEndM)} />
            <Row k="Who gets what" v={`Investors: their money back and ${(FUND_PREF * 100).toFixed(0)}% a year. Then you take ${(FUND_PROMOTE * 100).toFixed(0)}% of the rest`} />
            {f.mgmtFee ? <Row k="Management fee" v={`${(f.mgmtFee * 100).toFixed(2)}% a year · ${usd(f.feesPaid ?? 0)} paid to you so far`} title="Charged on the whole fund while it can buy, then on the money still invested. It is your income." /> : null}
            <Row k="Buildings" v={`${fundDeeds}`} />
            <Row k="Automatic payouts" v={game.month > f.investEndM
              ? `Every quarter, all cash above ${usd(fundReserve(game))}${f.lastDistM !== undefined ? ` · last ${monthLabel(f.lastDistM)}` : ""}`
              : `None until ${monthLabel(f.investEndM)}, then every quarter`} />
            {(f.gpAdvance ?? 0) > 0 && (
              <Row k="The fund owes you"
                v={`${usd(f.gpAdvance ?? 0)} at ${locRate(game).toFixed(2)}% · above ${usd(fundAdvanceCap(f))} the fund defaults and investors take its buildings`} bad
                title={`The fund ran out of cash, so you paid its bills. It pays you back first, with interest at your line of credit's rate (${usd(f.advInterest ?? 0)} so far). Its agreement lets it owe you up to ${Math.round(FUND_BORROW_CAP * 100)}% of its size.`} />
            )}
          </div>
          <div className="btn-row">
            {f.uncalled <= 0 ? <button className="btn" disabled>Nothing left to call</button> : [Math.round(f.uncalled * 0.5), f.uncalled].map((x, i) => (
              <button key={i} className="btn" onClick={() => callFundCapital(x)}
                title={`Investors pay ${usd(x)} into the fund's cash now. From then on the fund owes them ${(FUND_PREF * 100).toFixed(0)}% a year on it, so call it when you have something to buy.`}>
                Call {i ? "all " : ""}{usd(x)}
              </button>
            ))}
            {f.cash <= 0 ? <button className="btn" disabled>No cash to pay out</button> : [Math.round(f.cash * 0.5), f.cash].slice(f.cash < 100_000 ? 1 : 0).map((x) => {
              const yours = payout(x);
              return (
                <button key={x} className="btn" onClick={() => distributeFund(x)}
                  title={`The fund pays out ${usd(x)}: ${usd(x - yours)} to investors and ${usd(yours)} to your cash.`}>
                  Pay out {x === f.cash ? "all " : ""}{usd(x)} · {usd(yours)} yours
                </button>
              );
            })}
          </div>
          <div className="hint">
            {fundCanBuy(game)
              ? `Of each new deal the fund pays ${Math.round(fundSplitOf(game) * 100)}% and you pay ${100 - Math.round(fundSplitOf(game) * 100)}%. Change it when you buy or build.`
              : "The fund has stopped buying. New deals are yours alone."}
            {(game.fundConflicts?.length ?? 0) > 0 && ` Investors have seen you keep ${game.fundConflicts!.length} deal${game.fundConflicts!.length === 1 ? "" : "s"} the fund could have bought.`}
          </div>
          {roadRow}
          {!road && (
            <div className="hint">{successorBar(f, game.month) ?? q.reason}</div>
          )}
          {q.ok && (
            <div className="btn-row">
              <button className="btn btn-buy" onClick={() => raiseFund()}>
                Raise the next fund · {usd(q.size)}
              </button>
            </div>
          )}

        </>
      ) : (
        <>
          {roadRow}
          {!road && <div className="hint">{q.reason}</div>}
          {/* A greyed "Cannot raise" said nothing the line above did not;
              the button appears when there is a raise to press. */}
          {q.ok && (
            <div className="btn-row">
              <button className="btn btn-buy" onClick={() => raiseFund()}>
                Raise a fund · {usd(q.size)}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
