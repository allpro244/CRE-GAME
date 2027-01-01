// Permanent debt desk for a single deed — refinance / mezz / payoff.
// Extracted from ParcelDesk; also embedded from Portfolio and Debt pages.
import { useClosingCheck } from "@/ui/closingCheck";
import { chargeWords, fileDueOn } from "@/ui/loanCharges";
import { closingDscrWords, lentOn, opensUnder } from "@/ui/panels/loanBasis";
import { purseWords } from "@/ui/kit/Owner";
import { consentFor } from "@/iface/gen/vehicles";
import { useState, type ReactNode } from "react";
import Slider from "@/ui/Slider";
import { useStore } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import type { GameState, Holding, PrivateBorrowQuote } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import { resolveRec, isVacantLandLoanCollateral } from "@/iface/gen/value";
import { refiQuotes, payOffDue, mezzQuote, rateCapCost, capStrikeFor } from "@/iface/gen/debt";
import { fundableNow } from "@/iface/gen/credit";
import { capRuns, takesCap, coverageKept, PRODUCTS, prepayWords, yearsWord } from "@/shared/debt";
import type { RefiQuote } from "@/shared/types/engine/debt";
import { loanWords, overWords } from "@/ui/panels/purchaseTerms";
import { usd, pct, cover } from "@/ui/format";
import { annualPayment, Row, Verdict } from "@/ui/panels/shared";
import { WhyButton } from "@/ui/WhyChain";
import { loanWhy, loanLead } from "@/ui/whyLinks";
import { useNativeReads } from "@/state/nativeReads";
import { dscrMortgageLabel, dscrNow } from "@/ui/dscrNow";
import { Gloss } from "@/ui/Glossary";

/** What both liens charge to be repaid today, an open default file's charges included: what `refinance` adds to the fee. */
function breakCost(game: GameState, h: Holding | undefined): number {
  if (!h) return 0;
  return (h.loan ? payOffDue(h.loan, game.month, game.econ).penalty : 0)
    + (h.mezz && h.mezz.balance > 0 ? payOffDue(h.mezz, game.month, game.econ).penalty : 0);
}

/** A lender's label in trade shorthand: "Lender · 5 yr, 25 yr amort". */
export const plainTerms = (label: string): string => label
  .replace(/(\d+)-yr am\b/, "$1 yr amort")
  .replace(/paid down over (\d+)( years)?/, "$1 yr amort")
  .replace(/interest-only for (\d+)( years)?/, "$1 yr IO")
  .replace("interest-only", "IO")
  // (a loan signed with an old label: the lower rate it names was never charged)
  .replace(/ · −25bps|, rate 0\.25 points lower/, "")
  .replace("you guarantee it", "recourse")
  .replace("paid after the first loan", "subordinate")
  .replace(" (sold to bond buyers)", " CMBS")
  .replace(" ARM", "")
  .replace("Meridian Street conduit", "Meridian Street Capital")
  .replace(/^Keystone agency( fixed)?/, "Keystone Agency Finance")
  .replace(/(\d+) years?\b/g, "$1 yr")
  .replace("yr floating", "yr, floating");
export const atRisk = (recourse: boolean | undefined) => recourse ? "Full recourse" : "Non-recourse";
/** What stopped the loan from being bigger (the engine's `binding`). */
const LIMIT: Record<string, string> = {
  value: "LTV", income: "NOI", "value once let": "stabilized value", "advance rate": "LTV", coverage: "DSCR",
  "your guarantee": "firm net worth", "their hold size": "lender's loan limit",
  "stabilised plan": "stabilized NOI", "their risk model": "lender's risk model",
  "your net worth": "firm net worth", "this lender's limit on one loan": "lender's loan limit", "this lender's risk model": "lender's risk model",
  "what this lender has left to lend you": "lender's limit for one borrower",
};
export const limitWord = (binding: string) => LIMIT[binding] ?? binding;
/** The DSCR covenant after closing, at the DSCR the loan is written to. */
export const dscrTest = (q: RefiQuote, dscr: number | null): string => {
  const at = coverageKept(q, dscr);
  return !(at > 0) ? "None"
    : `min ${at.toFixed(2)}x, tested ${q.id === "conduit" ? "quarterly. A breach sweeps cash, no default" : q.testM ? "each December" : "quarterly"}`;
};
const MEZZ = PRODUCTS.find((p) => p.mezz);
export { prepayWords, yearsWord };
const x2 = (x: number | null) => (x === null ? "None" : cover(x, "x"));
const net$ = (toYou: number) => (toYou >= 0 ? `net ${usd(toYou)}` : `you owe ${usd(-toYou)}`);

/** A competitor's short, costly loan: what it lends, what reaches you, Sign or Decline. */
export function PrivateOffer({ q, owed, where }: { q: PrivateBorrowQuote; owed: number; where?: ReactNode }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const { acceptPrivateBorrowQuote, declinePrivateBorrowQuote } = useStore.getState();
  const fee = Math.round(q.principal * q.points);
  const net = q.principal - owed - fee;
  const purse = net < 0 ? Math.max(0, fundableNow(game, parcels, { bbl: q.bbl })) : 0;
  // the two refusals the engine gives an offer still open: a pledged building, and too little to pay in
  const check = useClosingCheck(game, parcels, "acceptPrivateBorrowQuote", [q.id]);
  const no = game.facility?.bbls.includes(q.bbl) ? "Pledged to the portfolio facility. Release it first."
    : net < 0 && purse < -net ? `Need ${usd(-net)}. ${purseWords(game, q.bbl)} ${usd(purse)}.` : check.err;
  return (
    <div className="hint refi-offer">
      <table className="tb">
        <thead><tr><th>{where}{q.lenderName}, private loan</th><th className="n">{usd(q.principal)}</th></tr></thead>
        <tbody>
          <tr><td>Terms</td><td className="n">{q.ratePct.toFixed(2)}% floating, IO, {yearsWord(q.termM)}</td></tr>
          <tr><td>Debt service</td><td className="n">{usd(Math.round((q.principal * q.ratePct) / 100 / 12))}/mo</td></tr>
          <tr><td>Fee</td><td className="n">{usd(fee)}</td></tr>
          {owed > 0 && <tr><td>Loan payoff</td><td className="n">{usd(owed)}</td></tr>}
          <tr><td>{net >= 0 ? "Net to you" : "You owe"}</td><td className={"n" + (net >= 0 ? "" : " neg")}>{usd(Math.abs(net))}</td></tr>
          <tr><td>Open</td><td className="n">While the loan is due</td></tr>
        </tbody>
      </table>
      <div className="dim" style={{ marginTop: 4 }}>{q.why}</div>
      <div className="btn-row" style={{ marginTop: 8 }}>
        <button className="btn" disabled={!!no} onClick={() => acceptPrivateBorrowQuote(q.id)}>Borrow {usd(q.principal)}</button>
        <button className="btn-mini" onClick={() => declinePrivateBorrowQuote(q.id)}>Decline</button>
        {no && <span className="hint neg">{no}</span>}
      </div>
    </div>
  );
}

export function RefiSection({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const { placeMezz } = useStore.getState();
  const holding = game.holdings[bbl];
  const privateQuotes = (game.privateBorrowQuotes ?? []).filter((q) => q.bbl === bbl);
  const mq = mezzQuote(game, parcels, bbl);
  const mezzCheck = useClosingCheck(game, parcels, "placeMezz", mq.available ? [bbl] : null);
  const mezzNo = holding ? consentFor(game, holding, "debt") ?? mezzCheck.err : null;
  // A leased fee with a ground rent is income paper, not vacant dirt — open
  // on an income desk even when the resolved class is still "land".
  const refiRec = resolveRec(parcels, game, bbl);
  const vacantDirt = !!holding && !!refiRec && isVacantLandLoanCollateral(game, holding, refiRec);
  const [product, setProduct] = useState<string>(vacantDirt ? "land" : "savings");
  const [lev, setLev] = useState(1);
  // ONE PRESS, ONE LOAN: the button stays off from the press until a lender is picked again (file/Debt.tsx)
  const [press, setPress] = useState<"no" | "closing" | "done">("no");
  const [showAllQuotes, setShowAllQuotes] = useState(false);
  const { quotes, value, payoff } = refiQuotes(game, parcels, bbl);
  const fundableQuotes = quotes.filter((x) => x.available && x.maxProceeds > 0);
  const deskQuotes = showAllQuotes ? quotes : fundableQuotes;
  // (which lender is read: the reasons are below, where the card is drawn)
  const most = fundableQuotes.find((x) => x.id === product) ?? fundableQuotes[0] ?? quotes.find((x) => x.id === product) ?? quotes[0];
  const check = useClosingCheck(game, parcels, "refinance", most?.available ? [bbl, most.id, lev] : null);
  const cur = game.holdings[bbl]?.loan;
  // Breaking the stack costs both liens' penalties — `refinance` charges both.
  const existing = breakCost(game, holding);
  const mezzBal = holding?.mezz?.balance ?? 0;
  if (!quotes.length && !privateQuotes.length) {
    return (
      <div className="refi">
        <div className="deal-head">Refinance</div>
        <div className="hint">
          No lender will quote. Lender's appraisal, today {usd(value)}{payoff > 0 ? `, payoff ${usd(payoff)}` : ""}.
        </div>
      </div>
    );
  }
  if (!quotes.length) {
    return (
      <div className="refi">
        <div className="deal-head">Refinance</div>
        <div className="hint">Lender's appraisal, today {usd(value)}, payoff {usd(payoff)}. No bank quotes.</div>
        {privateQuotes.map((pq) => <PrivateOffer key={pq.id} q={pq} owed={payoff + existing} />)}
      </div>
    );
  }
  // WHICH DESK YOU ARE ACTUALLY LOOKING AT.
  //
  // `product` opened at "savings" whether or not the savings bank quoted this
  // building, and every highlight on the screen was drawn off `product` while
  // every number was drawn off `quotes[0]`. So on any building the regional
  // did not quote — which since their $2.5M minimum is a great many — nothing
  // was lit up, the table had no selected row, and the panel was reporting one
  // desk's terms with another desk's name nowhere. The selection is whatever
  // quote is being read, and everything on the card keys off that.
  // ...and the fallback is a desk that will actually write, not merely the
  // first one in the list. Falling through to quotes[0] could land the card on
  // a lender quoting nothing, which is the same "describing a desk you are not
  // using" fault one step further along.
  // The opening desk ("savings") is a default, not a choice — when it writes
  // $0 the desk opened on a lender who will not lend, with the one who would
  // a click away. A desk you can only pick if it writes is picked the same way.
  // (the rate at this amount: the other lenders beat it by more on a smaller loan)
  const q = { ...most, ratePct: check.ratePct ?? most.ratePct, allInPct: check.allInPct ?? most.allInPct, over: check.over ?? most.over };
  const picked = q.id;
  const choose = (id: string) => { setProduct(id); setPress((s) => (s === "done" ? "no" : s)); };
  const sign = async () => { setPress("closing"); setPress(await useStore.getState().refi(bbl, picked, lev) ? "done" : "no"); };
  const proceeds = Math.round(q.maxProceeds * lev);
  const capPremium = Math.round(proceeds * q.capShare);
  const fee = Math.round(proceeds * 0.01) + Math.round(proceeds * q.points) + existing + capPremium;
  const toYou = proceeds - payoff - fee;
  // what the click must find when the new loan does not cover the old one
  const canPay = Math.max(0, fundableNow(game, parcels, { bbl }));
  const shortBy = proceeds >= 100_000 ? Math.max(0, -toYou - canPay) : 0;
  // real annuity, not "coupon times 1.28" — the old shortcut overstated a
  // 30-yr amort by a full point of proceeds at today's rates
  // The desk sizes on the amortising payment wherever the paper amortises
  // inside its term; the IO year is a holiday and is shown as one below.
  const amortises = q.amortYears > 0 && q.ioM < q.termM;
  const annualDsIo = (proceeds * q.ratePct) / 100;
  const annualDs = amortises ? annualPayment(proceeds, q.ratePct, q.amortYears) : annualDsIo;
  // A ROOM, NOT A COLUMN. The desk ran as one 540px strip down half the
  // property page — lenders, table, terms, dial, before/after — with the other
  // half of the screen blank beside it. It is a master/detail desk, so it
  // reads like one: the market and the chosen desk's terms on the left, the
  // dial, the verdict, the before/after and the button on the right.
  return (
    <div className="refi refi-split">
      <div className="deal-head">Refinance</div>
      <div className="refi-intro">
      {cur && takesCap(cur, game.month) && (
        <div className="hint" style={{ marginBottom: 8 }}>
          Floating, uncapped. A cap holds the rate to {(capStrikeFor(game, cur) + cur.spread).toFixed(2)}% for {capRuns(cur, game.month)}.
          <button type="button" className="btn-mini" style={{ marginLeft: 8 }}
            disabled={canPay < rateCapCost(game, cur)}
            onClick={() => useStore.getState().rateCap(bbl)}>
            Buy cap, {usd(rateCapCost(game, cur))}
          </button>
          {canPay < rateCapCost(game, cur) && <> Cash and credit {usd(canPay)}.</>}
        </div>
      )}
      {quotes.length > fundableQuotes.length && (
        <div className="hint" style={{ marginBottom: 8 }}>
          {fundableQuotes.length} of {quotes.length} loans offered{" "}
          <button type="button" className="btn-mini" onClick={() => setShowAllQuotes(!showAllQuotes)}>{showAllQuotes ? "Hide declined" : "Show declined"}</button>
        </div>
      )}
      <div className="hint">
        Lender's appraisal, today {usd(value)}. Payoff {usd(payoff)}{mezzBal > 0 ? `, incl. ${usd(mezzBal)} mezzanine` : ""}{existing > 0 ? `, plus ${usd(existing)} ${chargeWords(existing, fileDueOn(holding))}` : ""}.
      </div>
      </div>
      <div className="refi-pick">
      {privateQuotes.map((pq) => <PrivateOffer key={pq.id} q={pq} owed={payoff + existing} />)}
      {mq.available && (
        <div style={{ marginBottom: 8 }}>
          <table className="tb">
            <thead><tr><th><Gloss term="mezzanine">Mezzanine</Gloss>, Cordage Debt Partners</th><th className="n">{usd(mq.principal)}</th></tr></thead>
            <tbody>
              <tr><td>Terms</td><td className="n">{mq.ratePct.toFixed(2)}%, IO, matures {monthLabel(game.month + mq.termM)}</td></tr>
              <tr><td>Debt service</td><td className="n">{usd(Math.round((mq.principal * mq.ratePct) / 100 / 12))}/mo</td></tr>
              <tr><td>Net after {usd(Math.round(mq.principal * mq.points))} fee</td><td className="n">{usd(mq.principal - Math.round(mq.principal * mq.points))}</td></tr>
              {MEZZ && MEZZ.prepayM > 0 && <tr><td>Prepayment penalty until</td><td className="n">{monthLabel(game.month + MEZZ.prepayM)}</td></tr>}
              <tr><td>Combined LTV, mortgage stays</td><td className="n">{(100 * mq.ltvCombined).toFixed(0)}%</td></tr>
            </tbody>
          </table>
          <div className="btn-row" style={{ marginTop: 8 }}>
            <button className="btn" disabled={!!mezzNo}
              onClick={() => placeMezz(bbl)}>Borrow {usd(mq.principal)}</button>
            {mezzNo && <span className="hint neg">{mezzNo}</span>}
          </div>
        </div>
      )}

      {/* Every lender at once, with what stopped each one, sorted by what reaches you. */}
        <table className="tb tb-pick">
          <thead>
            <tr><th>Lender</th><th className="n">Rate</th><th className="n"><Gloss term="all-in rate">All-in</Gloss></th><th className="n"><Gloss term="LTV" /></th><th className="n">Loan</th><th className="n">Net to you</th></tr>
          </thead>
          <tbody>
            {[...deskQuotes]
              .map((x) => {
                const px = Math.round(x.maxProceeds);
                const cap = Math.round(px * x.capShare);
                const f = Math.round(px * 0.01) + Math.round(px * x.points) + existing + cap;
                return { x, px, net: px - payoff - f };
              })
              .sort((a, b) => b.net - a.net)
              .map(({ x, px, net }) => (
                <tr
                  key={x.id}
                  aria-disabled={!(x.available && x.maxProceeds > 0) || undefined}
                  className={x.id === picked ? "cap-on" : undefined}
                  onClick={() => { if (x.available && x.maxProceeds > 0) choose(x.id); }}
                  // The table is the picker (a row of buttons above it said the
                  // same thing twice), so it takes the keyboard too.
                  tabIndex={x.available && x.maxProceeds > 0 ? 0 : -1}
                  aria-selected={x.id === picked}
                  onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && x.available && x.maxProceeds > 0) { e.preventDefault(); choose(x.id); } }}
                >
                  <td className="cap-wrap">
                    {x.lender}, {loanWords(x)}
                    {/* what sized it: on the lender being read, and on one that says no */}
                    {x.id === picked && px > 0 && overWords(q.over) && <div className="debt-sub">{pct(q.allInPct)} all-in{overWords(q.over)}</div>}
                    {(x.id === picked || !x.available || !(px > 0)) && <>
                    <div className="debt-sub">
                      {x.why ?? (px > 0 ? `Limited by ${limitWord(x.binding)}${x.bindingWhy ? `. ${x.bindingWhy}` : ""}` : "Declined")}
                    </div>
                    {/* A desk whose `why` already names the rent-roll haircut
                        was dropping the other half of the story — the credit
                        window or its own appetite cutting the stated advance.
                        Both reasons, or the player fixes the wrong one. */}
                    {x.why && px > 0 && x.advanceWhy && !x.why.includes(x.advanceWhy) && (
                      <div className="debt-sub">{x.advanceWhy}</div>
                    )}
                    {x.available && (x.sheetWhy || (px > 0 && Math.abs(x.advanceToday - x.advanceLtv) > 0.02)) && (
                      <div className="debt-sub">Max LTV {(x.advanceLtv * 100).toFixed(0)}%{x.sheetWhy ? `: ${x.sheetWhy}` : ""}</div>
                    )}
                    </>}
                  </td>
                  <td className="n">{x.available ? pct(x.ratePct) : ""}</td>
                  <td className="n">{x.available && px > 0 ? pct(x.allInPct) : ""}</td>
                  {/* the advance sized today, not the term sheet's */}
                  <td className="n">{px > 0 ? `${((100 * px) / Math.max(1, lentOn(game, game.holdings[bbl], x, value))).toFixed(0)}%` : ""}</td>
                  <td className="n">{px > 0 ? usd(px) : ""}</td>
                  <td className={"n" + (px > 0 && net < 0 ? " neg" : "")}>
                    {px > 0 ? usd(net) : ""}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      <div className="grid" style={{ marginTop: 12 }}>
        <Row k="Rate" v={`${pct(q.ratePct)}${q.sheetPct !== undefined && q.sheetPct > q.ratePct + 0.005 ? `, matched from ${pct(q.sheetPct)}` : ""}`} strong
          why={<WhyButton id={loanWhy(game, q.lender)} lead={loanLead(game, q.lender, q.ratePct)} />} />
        <Row k="Underwritten NOI" v={q.noiUw !== 0 ? `${usd(Math.round(q.noiUw))}/yr` : "None"} bad={q.noiUw < 0} />
        {amortises && q.ioM > 0 && <Row k={`Debt service, ${yearsWord(q.ioM)} IO`} v={`${usd(Math.round(annualDsIo))}/yr`} />}
        <Row k="DSCR at closing" v={closingDscrWords(game, q, game.holdings[bbl])} />
        <Row k="DSCR covenant" v={dscrTest(q, annualDs > 0 && q.noiUw > 0 ? q.noiUw / annualDs : null)} />
        <Row k="LTV covenant" v={q.ltvMaintenance === false ? "None" : `max ${Math.round(q.maxLTV * 100)}%, a breach sweeps cash`} />
        <Row k="Matures" v={monthLabel(game.month + q.termM)} />
        <Row k="Fees" v={`${usd(fee)}: ${(q.points * 100).toFixed(1)} points, 1% closing${capPremium > 0 ? `, ${usd(capPremium)} rate cap` : ""}${existing > 0 ? `, ${usd(existing)} ${chargeWords(existing, fileDueOn(holding))}` : ""}`} />
        <Row k="Prepayment" v={prepayWords(q)} bad={q.prepay === "yieldmaint"} />
        <Row k="Recourse" v={q.recourse ? "Full, firm owes any shortfall" : "None"} bad={q.recourse} />
        {q.kicker !== undefined && <Row k="Lender profit share" v={`${(q.kicker * 100).toFixed(0)}%`} bad />}
      </div>
      </div>
      <div className="refi-terms">
      <Slider
        label="Loan"
        value={lev}
        min={0}
        max={1}
        step={0.02}
        onChange={setLev}
        format={() => usd(proceeds)}
        marks={[...(payoff > 0 && payoff <= q.maxProceeds ? [{ at: payoff / q.maxProceeds, label: `Same balance, ${usd(payoff)}` }] : []), { at: 0.5, label: "50%" }, { at: 0.8, label: "80%" }, { at: 1, label: "Max" }]}
      />
      {/* The building before and after, at the amount on the slider. */}
      {(() => {
        // both loans: a refinance pays off the mortgage and the mezzanine loan behind it
        const liens = [game.holdings[bbl]?.loan, game.holdings[bbl]?.mezz].filter((l) => !!l && l.balance > 0) as NonNullable<Holding["loan"]>[];
        const curBal = liens.reduce((a, l) => a + l.balance, 0);
        const curDs = liens.reduce((a, l) => a + (game.month < l.ioUntilM ? (l.balance * l.ratePct) / 100 : l.monthlyPmt * 12), 0);
        const noi = q.noiUw;
        const cfNow = noi - curDs;
        const cfAfter = noi - annualDs;
        const lentV = Math.max(1, lentOn(game, game.holdings[bbl], q, value));
        const ltvNow = value > 0 ? curBal / value : 0;
        const own = game.holdings[bbl], last = own && refiRec ? dscrNow(refiRec, game, own) : null;
        const dscrAfter = annualDs > 0 ? noi / annualDs : null;
        const dyAfter = proceeds > 0 ? noi / proceeds : null;
        const cell = (k: string, now: string, after: string, bad?: boolean) => (
          <tr>
            <td>{k}</td>
            <td className="n">{now}</td>
            <td className={"n" + (bad ? " neg" : "")}><strong>{after}</strong></td>
          </tr>
        );
        return (
          <div style={{ marginTop: 8 }}>
            <table className="tb">
              <thead>
                <tr><th>On underwritten NOI</th><th className="n">Today</th><th className="n">After</th></tr>
              </thead>
              <tbody>
                {cell(mezzBal > 0 ? "Total debt" : "Loan", usd(curBal), usd(proceeds))}
                {cell("LTV", `${(ltvNow * 100).toFixed(0)}%`,
                  `${((proceeds / lentV) * 100).toFixed(0)}%`,
                  q.ltvMaintenance !== false && proceeds / lentV > q.maxLTV)}
                {last !== null && cell(dscrMortgageLabel(own), x2(last), "")}
                {cell("DSCR, new loan", "", x2(dscrAfter), dscrAfter !== null && dscrAfter < coverageKept(q, dscrAfter))}
                {cell("Debt yield", curBal > 0 ? `${((noi / curBal) * 100).toFixed(1)}%` : "None",
                  dyAfter !== null ? `${(dyAfter * 100).toFixed(1)}%` : "None",
                  dyAfter !== null && dyAfter < 0.08)}
                {cell("Debt service/yr", usd(Math.round(curDs)), usd(Math.round(annualDs)))}
                {cell("Cash flow/yr", `${cfNow < 0 ? "−" : ""}${usd(Math.abs(Math.round(cfNow)))}`,
                  `${cfAfter < 0 ? "−" : ""}${usd(Math.abs(Math.round(cfAfter)))}`, cfAfter < 0)}
              </tbody>
            </table>
          </div>
        );
      })()}
      {proceeds < 100_000 && q.available && <div className="hint">{q.maxProceeds < 100_000 ? `Max loan ${usd(q.maxProceeds)}, below the $100K minimum.` : "Minimum loan $100K."}</div>}
      <div className="btn-row">
        <button
          className="btn btn-buy"
          disabled={press !== "no" || proceeds < 100_000 || !q.available || shortBy > 0 || !!check.err}
          onClick={() => void sign()}
        >
          Refinance, {net$(toYou)}
        </button>
        {press === "no" && opensUnder(game, q, q.noiUw, annualDs, annualDsIo) && <span className="hint neg">{opensUnder(game, q, q.noiUw, annualDs, annualDsIo)}</span>}
        {press === "done" && <span className="hint">Loan closed. Choose a lender to refinance again.</span>}
        {press !== "done" && shortBy > 0 && <span className="hint neg">Need {usd(-toYou)}. Cash and credit {usd(canPay)}.</span>}
        {press !== "done" && shortBy <= 0 && proceeds >= 100_000 && check.err && <span className="hint neg">{check.err}</span>}
      </div>
      </div>
    </div>
  );
}

/**
 * THE REFINANCE DESK, FROM THE MAP CARD: the answer and a door.
 *
 * The full desk is four lenders, a dial and a before/after sheet — a room's
 * worth of reading that used to render inside a card a third of the screen
 * wide. The card now says what the best desk would write today and opens the
 * room. "Best" is the cheapest money that clears the payoff, and failing that the desk that
 * advances most.
 */
export function RefiGlance({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const holding = game.holdings[bbl];
  const { quotes, value, payoff } = refiQuotes(game, parcels, bbl);
  const privateN = (game.privateBorrowQuotes ?? []).filter((q) => q.bbl === bbl).length;
  const open = () => useStore.getState().openProperty(bbl, "money");
  const live = quotes.filter((x) => x.available && x.maxProceeds > 0);
  if (!live.length) {
    return (
      <div className="refi">
        <div className="deal-head">Refinance</div>
        <div className="hint">
          No bank quotes{privateN ? `, ${privateN} private` : ""}. Lender's appraisal, today {usd(value)}{payoff > 0 ? `, payoff ${usd(payoff)}` : ""}.
        </div>
        <div className="btn-row"><button className="btn btn-sm" onClick={open}>Refinance</button></div>
      </div>
    );
  }
  const net = (x: (typeof live)[number]) => {
    const px = Math.round(x.maxProceeds);
    const cap = Math.round(px * x.capShare);
    const f = Math.round(px * 0.01) + Math.round(px * x.points) + cap + breakCost(game, holding);
    return px - payoff - f;
  };
  const clears = live.filter((x) => net(x) >= 0).sort((a, b) => a.allInPct - b.allInPct);
  const best = clears[0] ?? [...live].sort((a, b) => b.maxProceeds - a.maxProceeds)[0];
  const toYou = net(best);
  const tone = best.dscrAtMax < best.minDSCR ? "bad" : best.dscrAtMax < best.minDSCR * 1.15 ? "warn" : "good";
  return (
    <div className="refi">
      <div className="deal-head">Refinance</div>
      <Verdict
        label={`Best quote, ${best.lender}`}
        value={`${usd(Math.round(best.maxProceeds))} at ${pct(best.allInPct)} all-in`}
        tone={tone}
        note={`${toYou >= 0 ? "Net" : "You owe"} ${usd(Math.abs(toYou))}. DSCR ${best.dscrAtMax.toFixed(2)}x, LTV ${(best.ltvAtMax * 100).toFixed(0)}%. ${live.length} of ${quotes.length} loans offered.`}
      />
      <div className="btn-row">
        <button className="btn btn-sm" onClick={open}>Refinance</button>
      </div>
    </div>
  );
}
