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
  // THE ROAD (fund.ts raiseFund): a raise in flight, where it stands and when it closes.
  const roadRow = road ? (
    <div className="grid">
      <Row k="On the road" v={`a ${usd(road.target)} target · launched ${monthLabel(road.m)} · closes ${monthLabel(road.m + RAISE_M)}${live && f ? " once the current fund is wound up" : ""}`}
        title={`A fund spends ${RAISE_M} months on the road, as every competitor's does, and closes at what the investors your record opens have to commit then, up to the target. If the street stops backing real estate funds before then, the raise is shelved.`} />
    </div>
  ) : null;
  if (!live && !road && !q.ok && !(game.fundHistory ?? []).length) {
    // Not raisable yet — say what it takes in one line rather than vanish, so
    // the Capital menu's "Fund" door lands on something and the Manager goal
    // has a visible first rung.
    return (
      <div className="page-section">
        <div className="page-section-head has-gloss"
          title={`A fund raises LP money against your record, sized by what the city's investors have to put to work this year; it pays you a ${(FUND_MGMT_FEE * 100).toFixed(2)}% management fee and a promote over an ${Math.round(FUND_PREF * 100)}% preferred return, and must hand the capital back.`}>
          The fund
        </div>
        <div className="grid">
          <div className="k">Status</div>
          <div className="v">Not open</div>
        </div>
        <div className="hint">{q.reason}</div>
      </div>
    );
  }
  return (
    <div className="page-section">
      <div className="page-section-head">The fund</div>
      {game.fundFailedM !== undefined && (
        <div className="hint" style={{ color: "var(--neg, #a33)" }}>
          {f?.defaultM !== undefined
            ? <>The last vehicle defaulted ({monthLabel(f.defaultM)}): what it owed you passed the {Math.round(FUND_BORROW_CAP * 100)}% of commitments its LPA allows, and its LPs removed you and wound it up in kind. </>
            : <>The last vehicle did not return its capital ({monthLabel(game.fundFailedM)}). </>}
          It is on your record with every
          investor — the band you are read as says who will take the meeting now.
        </div>
      )}
      {live && f ? (
        <>
          <div className="stat-strip">
            <Big label="Vehicle cash" value={usd(f.cash)} />
            <Big label="Called" value={usd(f.called)} />
            <Big label="Uncalled" value={usd(f.uncalled)} />
            <Big label="Distributed" value={usd(f.distributed)} />
            <Big label="Promote paid" value={usd(f.promotePaid)} />
            <Big label="Pref accrued" value={usd(f.prefAccrued)} bad={f.prefAccrued > 0} />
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
                  <Big label="Vehicle NAV" value={usd(nav)} bad={nav < 0} />
                  <Big label="Your interest" value={usd(gp)} />
                  <Big label="Fund DPI · TVPI" value={`${dpi.toFixed(2)}× · ${tvpi.toFixed(2)}×`} bad={tvpi < 1} />
                </div>
                <div className="grid">
                  <div className="k has-gloss"
                    title={`At today's marks, LPs would receive a total of ${Math.round(endDpi * 100)}¢ on each dollar called: ${short ? "short of capital on your investor record" : "capital back"}.${f.extendedTo !== undefined
                      ? ` In extension: anything unsold by ${monthLabel(f.extendedTo)} you buy in at NAV.`
                      : ` Life ends ${monthLabel(f.lifeEndM)}; unsold buildings then get a two-year extension, then a buy-in at NAV.`}`}>
                    LP return at wind-down today
                  </div>
                  <div className={"v mono" + (short ? " v-bad" : "")}>{Math.round(endDpi * 100)}¢ per $ called</div>
                </div>
                {deeds.length > 0 && (
                  <table className="tbl" style={{ marginTop: 8 }}>
                    <thead><tr><th>Vehicle deed</th><th className="num">Fund share</th><th className="num">Mark</th><th className="num">Debt</th><th className="num">Fund's equity</th></tr></thead>
                    <tbody>
                      {deeds.map((d) => (
                        <tr key={d.h.bbl} onClick={() => useStore.getState().openProperty(d.h.bbl, "summary")}>
                          <td>{d.addr}{d.h.sale ? " · listed" : ""}</td>
                          <td className="num" title={d.share < 1 ? "Co-owned: the fund and you hold the equity pari passu, same price, same debt." : "Wholly the fund's."}>{d.share < 1 ? `${Math.round(d.share * 100)}% · you ${100 - Math.round(d.share * 100)}%` : "100%"}</td>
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
            <Row k="Vintage" v={`${monthLabel(f.raisedM)} · $${(f.size / 1e6).toFixed(0)}M`} />
            {f.lpEndedM !== undefined ? (
              <Row k="Investment period" v={`ended ${monthLabel(f.lpEndedM)} by LP vote: the fund was not investing`} bad
                title="A majority of the LPs ended the investment period early (ILPA's no-fault right). The fund makes no new deals; the fee runs on the capital still invested, and spare cash goes back each quarter." />
            ) : (() => {
              const d = fundDeployment(f, game.month);
              // A fund from an old save whose draws were never recorded (fund.ts deployUnmeasured): no figure, no review.
              const reviewing = !f.deployUnmeasured && game.month < f.investEndM && d.nextReviewM < f.investEndM;
              return (
                <Row k="Investment period"
                  v={`ends ${monthLabel(f.investEndM)}${fundCanBuy(game) ? "" : " · closed"} · `
                    + (f.deployUnmeasured ? "invested to date not on record (saved before the fund kept it) · no LP pace review" : `${usd(d.deployed)} of ${usd(f.size)} invested`)
                    + (reviewing ? ` · LPs review ${monthLabel(d.nextReviewM)}` : "")
                    + (reviewing && d.behindM > 0 ? ` · ${Math.round(d.behindM)} months behind an even pace` : "")}
                  bad={reviewing && lpWouldEndPeriod(f, d.nextReviewM)}
                  title={`Each year the LPs check the fund is putting its money to work. ${FUND_LP_REVIEW_M} months or more behind an even pace through the investment period at a review, and a majority ends the period (ILPA's no-fault right).`} />
              );
            })()}
            <Row k="Fund life" v={`ends ${monthLabel(f.lifeEndM)}`} />
            <Row k="Waterfall" v={`${(FUND_PREF * 100).toFixed(0)}% pref · ${(FUND_PROMOTE * 100).toFixed(0)}% promote`} />
            {f.mgmtFee ? <Row k="Management fee" v={`${(f.mgmtFee * 100).toFixed(2)}% a year · ${usd(f.feesPaid ?? 0)} paid to you so far`} title="On commitments through the investment period, then on the capital still invested. Your income; the LPs pay it." /> : null}
            <Row k="Vehicle deeds" v={`${fundDeeds}`} />
            <Row k="Distributions" v={game.month > f.investEndM
              ? `quarterly, cash over a ${usd(fundReserve(game))} reserve${f.lastDistM !== undefined ? ` · last ${monthLabel(f.lastDistM)}` : ""}`
              : `recycled until ${monthLabel(f.investEndM)}, then quarterly`} />
            {(f.gpAdvance ?? 0) > 0 && (
              <Row k="Your advances to the vehicle"
                v={`${usd(f.gpAdvance ?? 0)} of ${usd(fundAdvanceCap(f))} the LPA allows (${Math.round(FUND_BORROW_CAP * 100)}% of commitments) at ${locRate(game).toFixed(2)}% (your line rate) · ${usd(f.advInterest ?? 0)} of it interest unpaid · past it the fund defaults and its LPs take the buildings`} bad
                title="The vehicle had no cash and nothing left to call, so you paid its bills. It owes you back, with interest at your own cost of money, ahead of any distribution. The fund's agreement caps what it may owe you, interest included: past the cap the fund has defaulted, its LPs remove you as manager and wind it up, and its buildings go to their liquidating trust." />
            )}
          </div>
          <div className="btn-row">
            <button className="btn" disabled={f.uncalled <= 0} title={f.uncalled <= 0 ? "Every committed dollar is already called" : undefined}
              onClick={() => callFundCapital(Math.round(f.uncalled * 0.5))}>
              Call half uncalled
            </button>
            <button className="btn" disabled={f.uncalled <= 0} title={f.uncalled <= 0 ? "Every committed dollar is already called" : undefined}
              onClick={() => callFundCapital(f.uncalled)}>
              Call remainder
            </button>
            <button className="btn" disabled={f.cash < 100_000} title={f.cash < 100_000 ? `The fund holds ${usd(f.cash)} — too little to be worth a distribution` : undefined}
              onClick={() => distributeFund(Math.round(f.cash * 0.5))}>
              Distribute half cash
            </button>
            <button className="btn" disabled={f.cash <= 0} title={f.cash <= 0 ? "The fund holds no cash" : undefined}
              onClick={() => distributeFund(f.cash)}>
              Distribute all cash
            </button>
          </div>
          <div className="hint" title="Vehicle cash is not yours. NOI and sale proceeds on fund deeds stay in the vehicle; the promote only crystallises once the pref is current. Miss returning capital and the street closes.">
            {fundCanBuy(game)
              ? `New deals: fund ${Math.round(fundSplitOf(game) * 100)}% · you ${100 - Math.round(fundSplitOf(game) * 100)}% — set the split per deal on the buy and build desks.`
              : "The fund is not investing: new deals are yours alone."}
            {(game.fundConflicts?.length ?? 0) > 0 && ` ${game.fundConflicts!.length} allocation conflict${game.fundConflicts!.length === 1 ? "" : "s"} on the LPs' record.`}
          </div>
          {roadRow}
          {!road && (
            <div className="hint">{successorBar(f, game.month) ?? q.reason}</div>
          )}
          {q.ok && (
            <div className="btn-row">
              <button className="btn btn-buy" onClick={() => raiseFund()}>
                Raise a successor fund · {usd(q.size)} target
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
                Go on the road · ${(q.size / 1e6).toFixed(0)}M target
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
