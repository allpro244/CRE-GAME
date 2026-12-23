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
      <Row k="Raising a fund" v={`${usd(road.target)} target, started ${monthLabel(road.m)}, closes ${monthLabel(road.m + RAISE_M)}${live && f ? " after the current fund winds up" : ""}`}
        title="Closes on commitments available then, up to the target. Cancelled if investors stop backing real estate." />
    </div>
  ) : null;
  if (!live && !road && !q.ok && !(game.fundHistory ?? []).length) {
    // Not raisable yet — say what it takes in one line rather than vanish, so
    // the Capital menu's "Fund" door lands on something and the Manager goal
    // has a visible first rung.
    return (
      <div className="page-section">
        <div className="page-section-head has-gloss"
          title={`10-year fund. ${(FUND_MGMT_FEE * 100).toFixed(2)}% management fee, ${Math.round(FUND_PREF * 100)}% pref, ${Math.round(FUND_PROMOTE * 100)}% promote.`}>
          The fund
        </div>
        <div className="grid">
          <div className="k">Status</div>
          <div className="v">Not open</div>
        </div>
        <div className="hint">{q.reason}</div>
        <div className="hint">Requires a stronger investor record.</div>
      </div>
    );
  }
  return (
    <div className="page-section">
      <div className="page-section-head">The fund</div>
      {game.fundFailedM !== undefined && (
        <div className="hint" style={{ color: "var(--neg, #a33)" }}>
          {f?.defaultM !== undefined
            ? <>Your last fund defaulted in {monthLabel(f.defaultM)}. Advances from you passed {Math.round(FUND_BORROW_CAP * 100)}% of fund size. Investors removed you and took the buildings. </>
            : <>Your last fund returned less than invested capital ({monthLabel(game.fundFailedM)}). </>}
          Every investor can see it on your record.
        </div>
      )}
      {live && f ? (
        <>
          <div className="stat-strip">
            <Big label="Fund cash" value={usd(f.cash)} />
            <Big label="Called"  value={usd(f.called)} />
            <Big label="Uncalled"  value={usd(f.uncalled)} />
            <Big label="Distributed"  value={usd(f.distributed)} />
            <Big label="Promote paid" title={`${Math.round(f.promote * 100)}% of profit after capital is returned with a ${(FUND_PREF * 100).toFixed(0)}% pref.`} value={usd(f.promotePaid)} />
            <Big label="Pref owed" title={`${(FUND_PREF * 100).toFixed(0)}% a year on called capital, paid before promote.`} value={usd(f.prefAccrued)} bad={f.prefAccrued > 0} />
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
                  <Big label="NAV" title="Net Asset Value. Cash and appraised property less debt." value={usd(nav)} bad={nav < 0} />
                  <Big label="Your share" title="Your capital plus promote if liquidated today." value={usd(gp)} />
                  <Big label="DPI" title="Distributions to Paid-In. Cash returned / capital called." value={`${dpi.toFixed(2)}x`} />
                  <Big label="TVPI" title="Total Value to Paid-In. Cash returned plus remaining value / capital called." value={`${tvpi.toFixed(2)}x`} bad={tvpi < 1} />
                </div>
                <div className="grid">
                  <div className="k has-gloss"
                    title={`${short ? "Below 1.00x hurts your record. " : ""}${f.extendedTo !== undefined ? `Unsold buildings must be bought at appraisal by ${monthLabel(f.extendedTo)}.` : `Fund ends ${monthLabel(f.lifeEndM)}, plus 2 yr for unsold buildings. Then you must buy them at appraisal.`}`}>
                    Investors would get back
                  </div>
                  <div className={"v mono" + (short ? " v-bad" : "")}>{endDpi.toFixed(2)}x if liquidated today</div>
                </div>
                {deeds.length > 0 && (
                  <table className="tbl" style={{ marginTop: 8 }}>
                    <thead><tr><th>Fund property</th><th className="num">Fund share</th><th className="num">Value</th><th className="num">Debt</th><th className="num">Fund equity</th></tr></thead>
                    <tbody>
                      {deeds.map((d) => (
                        <tr key={d.h.bbl} onClick={() => useStore.getState().openProperty(d.h.bbl, "summary")}>
                          <td>{d.addr}{d.h.sale ? ", for sale" : ""}</td>
                          <td className="num">{d.share < 1 ? `${Math.round(d.share * 100)}%, you ${100 - Math.round(d.share * 100)}%` : "100%"}</td>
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
            <Row k="Raised" v={`${usd(f.size)}, ${monthLabel(f.raisedM)}`} />
            {f.lpEndedM !== undefined ? (
              <Row k="Investment period" v={`Ended by investor vote ${monthLabel(f.lpEndedM)}, slow deployment`} bad title="Fee on invested capital only. Spare cash is distributed quarterly." />
            ) : (() => {
              const d = fundDeployment(f, game.month);
              // A fund from an old save whose draws were never recorded (fund.ts deployUnmeasured): no figure, no review.
              const reviewing = !f.deployUnmeasured && game.month < f.investEndM && d.nextReviewM < f.investEndM;
              return (
                <Row k="Investment period"
                  v={`${fundCanBuy(game) ? "To" : "Ended"} ${monthLabel(f.investEndM)}, `
                    + (f.deployUnmeasured ? "invested amount not recorded" : `${usd(d.deployed)} of ${usd(f.size)} invested`)
                    + (reviewing ? `, review ${monthLabel(d.nextReviewM)}` : "")
                    + (reviewing && d.behindM > 0 ? `, ${Math.round(d.behindM)} mo behind` : "")}
                  bad={reviewing && lpWouldEndPeriod(f, d.nextReviewM)}
                  title={`Reviewed yearly. ${FUND_LP_REVIEW_M} mo or more behind schedule ends the investment period.`} />
              );
            })()}
            <Row k="Fund ends" v={monthLabel(f.lifeEndM)} />
            <Row k="Waterfall" v={`Return of capital, ${(FUND_PREF * 100).toFixed(0)}% pref, then ${(FUND_PROMOTE * 100).toFixed(0)}% promote to you`} />
            {f.mgmtFee ? <Row k="Management fee" v={`${(f.mgmtFee * 100).toFixed(2)}%/yr, ${usd(f.feesPaid ?? 0)} earned to date`} title="On fund size during the investment period, then on invested capital." /> : null}
            <Row k="Buildings" v={`${fundDeeds}`} />
            <Row k="Distributions" v={game.month > f.investEndM
              ? `Quarterly, cash above ${usd(fundReserve(game))}${f.lastDistM !== undefined ? `, last ${monthLabel(f.lastDistM)}` : ""}`
              : `Quarterly from ${monthLabel(f.investEndM)}`} />
            {(f.gpAdvance ?? 0) > 0 && (
              <Row k="Sponsor advances"
                v={`${usd(f.gpAdvance ?? 0)} at ${locRate(game).toFixed(2)}%. Above ${usd(fundAdvanceCap(f))} the fund defaults and investors take the buildings`} bad
                title={`Repaid first, with interest (${usd(f.advInterest ?? 0)} to date). Limit ${Math.round(FUND_BORROW_CAP * 100)}% of fund size.`} />
            )}
          </div>
          <div className="btn-row">
            {f.uncalled <= 0 ? <button className="btn" disabled>Fully called</button> : [Math.round(f.uncalled * 0.5), f.uncalled].map((x, i) => (
              <button key={i} className="btn" onClick={() => callFundCapital(x)}
                title={`${(FUND_PREF * 100).toFixed(0)}% pref accrues from the call.`}>
                Call {i ? "all " : ""}{usd(x)}
              </button>
            ))}
            {f.cash <= 0 ? <button className="btn" disabled>No cash to distribute</button> : [Math.round(f.cash * 0.5), f.cash].slice(f.cash < 100_000 ? 1 : 0).map((x) => {
              const yours = payout(x);
              return (
                <button key={x} className="btn" onClick={() => distributeFund(x)}
                  title={`${usd(x - yours)} to investors, ${usd(yours)} to you.`}>
                  Distribute {x === f.cash ? "all " : ""}{usd(x)}, {usd(yours)} yours
                </button>
              );
            })}
          </div>
          <div className="hint">
            {fundCanBuy(game)
              ? `New deals: fund ${Math.round(fundSplitOf(game) * 100)}%, you ${100 - Math.round(fundSplitOf(game) * 100)}%. Set per deal.`
              : "Investment period over. New deals are 100% yours."}
            {(game.fundConflicts?.length ?? 0) > 0 && ` Fund-eligible deals you kept, seen by investors: ${game.fundConflicts!.length}.`}
          </div>
          {roadRow}
          {!road && (
            <div className="hint">{successorBar(f, game.month) ?? q.reason}</div>
          )}
          {q.ok && (
            <div className="btn-row">
              <button className="btn btn-buy" onClick={() => raiseFund()}>
                Raise next fund, {usd(q.size)}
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
                Raise fund, {usd(q.size)}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
