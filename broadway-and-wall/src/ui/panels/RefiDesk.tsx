// Permanent debt desk for a single deed — refinance / mezz / payoff.
// Extracted from ParcelDesk; also embedded from Portfolio and Debt pages.
import { purseWords } from "@/ui/kit/Owner";
import { consentFor } from "@/iface/gen/vehicles";
import { useState, type ReactNode } from "react";
import Slider from "@/ui/Slider";
import { useStore } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import type { GameState, Holding, PrivateBorrowQuote } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import { resolveRec, isVacantLandLoanCollateral, physicalOcc } from "@/iface/gen/value";
import { refiQuotes, prepayPenalty, mezzQuote, rateCapCost, deskAdvice, capStrikeFor } from "@/iface/gen/debt";
import { fundableNow } from "@/iface/gen/credit";
import { capPremiumOn, coverageKept, PRODUCTS } from "@/shared/debt";
import { usd, pct, cover } from "@/ui/format";
import { annualPayment, Row, Verdict } from "@/ui/panels/shared";
import { WhyButton } from "@/ui/WhyChain";
import { loanWhy, loanLead } from "@/ui/whyLinks";
import { useNativeReads } from "@/state/nativeReads";
import { Gloss } from "@/ui/Glossary";

/** Both liens' prepayment penalties at today's rates — what `refinance` adds to the fee. */
function breakCost(game: GameState, h: Holding | undefined): number {
  if (!h) return 0;
  return (h.loan ? prepayPenalty(h.loan, game.month, game.econ) : 0)
    + (h.mezz && h.mezz.balance > 0 ? prepayPenalty(h.mezz, game.month, game.econ) : 0);
}

/** A lender's label without its trade codes: "5 yr, 25-yr am" is "5 years, paid down over 25". */
export const plainTerms = (label: string): string => label
  .replace(/(\d+)-yr am\b/, "paid down over $1")
  .replace(/(\d+) yr IO\b/, "interest-only for $1")
  .replace("floating IO", "floating, interest-only")
  .replace(" · −25bps", ", 0.25 points cheaper")
  .replace(" ARM", "")
  // the lender's own name, as its file and the advice line print it
  .replace("Meridian Street conduit", "Meridian Street Capital")
  .replace(/^Keystone agency( fixed)?/, "Keystone Agency Finance")
  .replace(/(\d+) yr\b/g, "$1 years")
  .replace("years floating", "years, floating");
/** What the lender can come after, in the loan's own terms. */
export const atRisk = (recourse: boolean | undefined) => recourse ? "You guarantee this loan" : "Only the buildings are at risk";
/** What stopped the lender's cheque from being bigger (the engine's `binding`). */
const LIMIT: Record<string, string> = {
  value: "the building's value", income: "the building's income", "value once let": "the building's value once it is let",
  "advance rate": "the building's value", coverage: "the building's income", "debt yield": "the building's income",
  "your guarantee": "what you are worth, since you guarantee it", "their hold size": "the most this lender puts in one building",
  "stabilised plan": "the income expected once the space is let", "their risk model": "the lender's own view of the risk",
};
const limitWord = (binding: string) => LIMIT[binding] ?? binding;
const MEZZ = PRODUCTS.find((p) => p.mezz);
export const yearsWord = (m: number) => m % 12 ? `${m} months` : m === 12 ? "1 year" : `${m / 12} years`;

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
  const no = game.facility?.bbls.includes(q.bbl) ? "This building is pledged to the portfolio facility. Release it first."
    : net < 0 && purse < -net ? `You need ${usd(-net)}. ${purseWords(game, q.bbl)}: ${usd(purse)}.` : null;
  return (
    <div className="hint refi-offer">
      <div>
        {where}<strong>{q.lenderName}</strong> offers a private loan of <b className="mono">{usd(q.principal)}</b> at{" "}
        <b className="mono">{q.ratePct.toFixed(2)}%</b> floating, due in {q.termM} months. Fee {usd(fee)}.
      </div>
      <div className="dim" style={{ marginTop: 4 }}>{q.why}</div>
      <div style={{ marginTop: 4 }}>
        {owed > 0 ? `After paying off ${usd(owed)} on today's loan, you` : "You"} {net >= 0 ? "receive" : "pay in"}{" "}
        <b className={net >= 0 ? "mono" : "mono neg"}>{usd(Math.abs(net))}</b>. You then pay{" "}
        <b className="mono">{usd(Math.round((q.principal * q.ratePct) / 100 / 12))}</b> a month, interest only. The offer ends {monthLabel(q.expiresM)}.
      </div>
      <div className="btn-row" style={{ marginTop: 6 }}>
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
  const { refi, placeMezz } = useStore.getState();
  const holding = game.holdings[bbl];
  const privateQuotes = (game.privateBorrowQuotes ?? []).filter((q) => q.bbl === bbl);
  const mq = mezzQuote(game, parcels, bbl);
  // A leased fee with a ground rent is income paper, not vacant dirt — open
  // on an income desk even when the resolved class is still "land".
  const refiRec = resolveRec(parcels, game, bbl);
  const vacantDirt = !!holding && !!refiRec && isVacantLandLoanCollateral(game, holding, refiRec);
  const [product, setProduct] = useState<string>(vacantDirt ? "land" : "savings");
  const [lev, setLev] = useState(1);
  const [showAllQuotes, setShowAllQuotes] = useState(false);
  const { quotes, value, payoff } = refiQuotes(game, parcels, bbl);
  const fundableQuotes = quotes.filter((x) => x.available && x.maxProceeds > 0);
  const deskQuotes = showAllQuotes ? quotes : fundableQuotes;
  const cur = game.holdings[bbl]?.loan;
  // Breaking the stack costs both liens' penalties — `refinance` charges both.
  const existing = breakCost(game, holding);
  const mezzBal = holding?.mezz?.balance ?? 0;
  if (!quotes.length && !privateQuotes.length) {
    return (
      <div className="refi">
        <div className="deal-head">Refinance</div>
        <div className="hint">
          No lender offers a loan on this building today. It is appraised at {usd(value)}{payoff > 0 ? ` and owes ${usd(payoff)}` : ""}. It earns too little, or lenders are not lending this month.
        </div>
      </div>
    );
  }
  if (!quotes.length) {
    return (
      <div className="refi">
        <div className="deal-head">Refinance</div>
        <div className="hint">Appraised value {usd(value)} · to pay off {usd(payoff)}. No bank offers a loan, only a private lender.</div>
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
  const q = fundableQuotes.find((x) => x.id === product)
    ?? fundableQuotes[0]
    ?? quotes.find((x) => x.id === product)
    ?? quotes[0];
  const picked = q.id;
  const proceeds = Math.round(q.maxProceeds * lev);
  const capPremium = q.floating ? capPremiumOn(proceeds) : 0;
  const fee = Math.round(Math.max(proceeds, payoff) * 0.01) + Math.round(proceeds * q.points) + existing + capPremium;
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
      {cur && (cur.floating ?? cur.product === "float") && !cur.cap && (
        <div className="hint" style={{ marginBottom: 8 }}>
          Floating rate: your payment rises when interest rates rise.
          <button type="button" className="btn-mini" style={{ marginLeft: 8 }}
            title={`Your rate cannot go above ${(capStrikeFor(game, cur) + cur.spread).toFixed(2)}% for 3 years.`}
            disabled={canPay < rateCapCost(cur)}
            onClick={() => useStore.getState().rateCap(bbl)}>
            Buy rate cap · {usd(rateCapCost(cur))}
          </button>
          {canPay < rateCapCost(cur) && <> You have {usd(canPay)}, your line of credit included.</>}
        </div>
      )}
      {quotes.length > fundableQuotes.length && (
        <div className="hint" style={{ marginBottom: 6 }}>
          {fundableQuotes.length} of {quotes.length} lenders {fundableQuotes.length === 1 ? "offers" : "offer"} a loan
          {!showAllQuotes && (
            <> <button type="button" className="btn-mini" onClick={() => setShowAllQuotes(true)}>Show all</button></>
          )}
          {showAllQuotes && (
            <> <button type="button" className="btn-mini" onClick={() => setShowAllQuotes(false)}>Only offers</button></>
          )}
        </div>
      )}
      <div className="hint">
        New appraisal {usd(value)} · to pay off {usd(payoff)}{mezzBal > 0 ? `, the mezzanine loan's ${usd(mezzBal)} included` : ""}
        {existing > 0 ? ` · prepayment penalty ${usd(existing)}` : ""}
      </div>
      </div>
      <div className="refi-pick">
      {privateQuotes.map((pq) => <PrivateOffer key={pq.id} q={pq} owed={payoff + existing} />)}
      {mq.available && (
        <div className="hint" style={{ marginBottom: 8, borderLeft: "3px solid #7a6a45", paddingLeft: 8 }}>
          <div>
            <Gloss term="mezzanine"><strong>Mezzanine loan</strong></Gloss> from Cordage Debt Partners:{" "}
            <b className="mono">{usd(mq.principal)}</b> at <b className="mono">{mq.ratePct.toFixed(2)}%</b>. Your mortgage stays as it is.
          </div>
          <div style={{ marginTop: 4 }}>
            You receive <b className="mono">{usd(mq.principal - Math.round(mq.principal * mq.points))}</b> after a {usd(Math.round(mq.principal * mq.points))} fee.
            {" "}You pay <b className="mono">{usd(Math.round((mq.principal * mq.ratePct) / 100 / 12))}</b> a month, interest only, and repay {usd(mq.principal)} by {monthLabel(game.month + mq.termM)}.
            {MEZZ && MEZZ.prepayM > 0 ? ` Paying it off before ${monthLabel(game.month + MEZZ.prepayM)} costs a penalty.` : ""}
            {" "}Both loans together: {(100 * mq.ltvCombined).toFixed(0)}% of the building's value.
          </div>
          <div className="btn-row" style={{ marginTop: 6 }}>
            <button className="btn" disabled={!!consentFor(game, holding, "debt")}
              title={consentFor(game, holding, "debt") ?? undefined}
              onClick={() => placeMezz(bbl)}>Borrow {usd(mq.principal)}</button>
          </div>
        </div>
      )}

      {/* EVERY DESK AT ONCE, AND WHAT STOPPED EACH ONE.
          The complaint that started this was a $700M building with $130M of
          debt where every refinance option asked for money instead of giving
          it. The capital was there the whole time — the reason was not. Four
          desks quoted small for FOUR DIFFERENT reasons (a hold size, a minimum
          check, a shut securitisation window, a sponsor mark), and all four
          presented identically as "pay money in", so the screen read as one
          wall instead of four different ones with four different ways round.
          Reading them one at a time by clicking each button is not a market;
          this is the market. Sorted by what actually reaches your account. */}
      <div className="page-section" style={{ marginTop: 8 }}>What lenders offer</div>
        <table className="tbl">
          <thead>
            <tr><th>Lender</th><th className="num">Rate</th><th className="num" title="The rate with every fee spread over the life of the loan, so offers can be compared.">All-in rate</th><th className="num">LTV</th><th className="num">Loan</th><th className="num" title="What reaches your account after today's loan, its penalty and the fees are paid. A minus is money you pay in.">Net to you</th></tr>
          </thead>
          <tbody>
            {[...deskQuotes]
              .map((x) => {
                const px = Math.round(x.maxProceeds);
                const cap = x.floating ? capPremiumOn(px) : 0;
                const f = Math.round(Math.max(px, payoff) * 0.01) + Math.round(px * x.points) + existing + cap;
                return { x, px, net: px - payoff - f };
              })
              .sort((a, b) => b.net - a.net)
              .map(({ x, px, net }) => (
                <tr
                  key={x.id}
                  className={x.id === picked ? "" : "dim"}
                  style={{
                    cursor: x.available && x.maxProceeds > 0 ? "pointer" : "not-allowed",
                    opacity: x.available && x.maxProceeds > 0 ? undefined : 0.5,
                    // The selected desk was distinguished only by NOT being
                    // dimmed, which on a four-row table reads as nothing at
                    // all. This is the row whose terms the rest of the card is
                    // describing, and it says so.
                    background: x.id === picked ? "rgba(120,160,255,0.14)" : undefined,
                    fontWeight: x.id === picked ? 600 : undefined,
                  }}
                  onClick={() => x.available && x.maxProceeds > 0 && setProduct(x.id)}
                  // The table is the picker (a row of buttons above it said the
                  // same thing twice), so it takes the keyboard too.
                  tabIndex={x.available && x.maxProceeds > 0 ? 0 : -1}
                  aria-selected={x.id === picked}
                  onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && x.available && x.maxProceeds > 0) { e.preventDefault(); setProduct(x.id); } }}
                >
                  <td>
                    {x.id === picked ? "▸ " : ""}{plainTerms(x.label)}
                    <div className="dim" style={{ fontSize: 11, fontWeight: 400 }}>
                      {x.why ?? (px > 0 ? `Limited by ${limitWord(x.binding)}${x.bindingWhy ? `. ${x.bindingWhy}` : ""}` : "No loan")}
                    </div>
                    {/* A desk whose `why` already names the rent-roll haircut
                        was dropping the other half of the story — the credit
                        window or its own appetite cutting the stated advance.
                        Both reasons, or the player fixes the wrong one. */}
                    {x.why && px > 0 && x.advanceWhy && !x.why.includes(x.advanceWhy) && (
                      <div className="dim" style={{ fontSize: 11, fontWeight: 400 }}>· {x.advanceWhy}</div>
                    )}
                  </td>
                  <td className="num">{x.available ? pct(x.ratePct) : "—"}</td>
                  <td className="num">{x.available && px > 0 ? pct(x.allInPct) : "—"}</td>
                  <td
                    className="num"
                    // The advance the desk SIZED AT today, not the one on the
                    // term sheet. A 65% column beside a 25%-of-value cheque is
                    // the screen contradicting itself.
                    title={px > 0 && Math.abs(x.advanceToday - x.advanceLtv) > 0.02
                      ? `It lends up to ${(x.advanceLtv * 100).toFixed(0)}% of value today${x.sheetWhy ? ` (${x.sheetWhy})` : ""}. Here it stops at ${(x.advanceToday * 100).toFixed(0)}%.`
                      : x.sheetWhy ? `It lends up to ${(x.advanceLtv * 100).toFixed(0)}% of value today: ${x.sheetWhy}` : undefined}
                  >
                    {px > 0 ? `${(x.advanceToday * 100).toFixed(0)}%` : `${((x.advanceLtv ?? x.maxLTV) * 100).toFixed(0)}%`}
                  </td>
                  <td className="num">{px > 0 ? usd(px) : "—"}</td>
                  <td className="num" style={{ color: net > 0 ? undefined : "#a8402e" }}>
                    {px > 0 ? usd(net) : "—"}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {(() => {
          // THE DESK'S OWN ADVICE. The table sorts by what reaches your
          // account, which puts the desk that advances most — and costs most
          // — on top of every list. This line names the cheapest money that
          // clears the payoff, and says what taking the most money costs.
          const stabilised = !!refiRec && !!holding && physicalOcc(refiRec, holding) >= 0.85;
          const adv = deskAdvice(quotes, payoff, stabilised);
          return adv ? <div className="hint" style={{ marginTop: 6 }}>{adv}</div> : null;
        })()}
      <div className="grid" style={{ marginTop: 12 }}>
        <Row k="Lender" v={`${plainTerms(q.label)} · ${pct(q.ratePct)}${q.sheetPct !== undefined && q.sheetPct > q.ratePct + 0.005 ? `, cut from ${pct(q.sheetPct)} to match another lender` : ""}`} strong
          why={<WhyButton id={loanWhy(game, q.lender)} lead={loanLead(game, q.lender, q.ratePct)} />} />
        <Row k="Most it lends" v={q.maxProceeds > 0 ? `${usd(q.maxProceeds)}, limited by ${limitWord(q.binding)}` : "No loan"} bad={q.maxProceeds <= 0} />
        {/* THE THREE NUMBERS THE COVERAGE RATIO IS MADE OF, at the amount the
            dial is actually set to.
            This row printed `dscrAtMax` — the coverage at the LENDER'S maximum
            — and never moved, so a player halving the draw watched the ratio
            they were halving it to fix sit perfectly still. And the two inputs
            were nowhere on the screen at all: a borrower cannot check a
            coverage ratio they cannot see the numerator of. `noiUw` is the
            income the desk sized against, which inside a lease-up is
            stabilised-less-holdback rather than what the building earns today,
            and that distinction belongs in front of the person signing. */}
        <Row
          k="Income it counts (NOI)"
          title="The yearly income the lender sizes the loan on. While a building is still being let, that is the income expected later, less a safety margin."
          v={q.noiUw !== 0 ? `${usd(Math.round(q.noiUw))} a year` : "—"}
          bad={q.noiUw < 0}
        />
        <Row
          k="Payments"
          v={proceeds > 0 ? `${usd(Math.round(annualDs))} a year${amortises && q.ioM > 0 ? ` · ${usd(Math.round(annualDsIo))} while interest-only, for the first ${yearsWord(q.ioM).replace(/^1 /, "")}` : ""}` : "—"}
        />
        <Row
          k="DSCR"
          v={proceeds > 0 && annualDs > 0 && q.noiUw !== 0
            ? `${cover(q.noiUw / annualDs)} · the lender wants at least ${q.minDSCR.toFixed(2)}×`
            : "—"}
          bad={proceeds > 0 && annualDs > 0 && q.noiUw !== 0 && q.noiUw / annualDs < q.minDSCR}
        />
        {q.maxProceeds > 0 && q.bindingWhy && (
          // a sentence, not a value: across both columns, never as a cell in
          // the label column (which sizes to its widest cell, and squeezed
          // every figure on the desk into a one-word-wide strip)
          <div className="dim" style={{ fontSize: 11, margin: "-2px 0 6px", gridColumn: "1 / -1" }}>{q.bindingWhy}</div>
        )}
        <Row
          k="Terms"
          v={`${q.floating ? "Floating" : "Fixed"} rate · due in ${yearsWord(q.termM)} · `
            + (!amortises ? "interest-only throughout" : q.ioM > 0 ? `interest-only for ${yearsWord(q.ioM)}, then paid down over ${q.amortYears}` : `paid down over ${q.amortYears} years`)}
        />
        <Row k="LTV" title="The loan over the building's appraised value. Break the limit and the lender takes the building's spare cash to pay the loan down."
          v={`Up to ${((q.advanceLtv ?? q.maxLTV) * 100).toFixed(0)}% when you sign · ${q.ltvMaintenance === false ? "not tested again" : `must stay under ${Math.round(q.maxLTV * 100)}%`}`} />
        <Row k="Fees" title={`The lender's fee (${(q.points * 100).toFixed(1)} points), 1% closing costs${capPremium > 0 ? `, ${usd(capPremium)} for a rate cap` : ""}${existing > 0 ? ` and today's loan's ${usd(existing)} prepayment penalty` : ""}.`} v={usd(fee)} />
        <Row
          k="Prepayment penalty"
          v={q.prepay === "open" ? "None"
            : q.prepay === "stepdown" ? (() => {
              const top = Math.min(5, Math.ceil(q.prepayM / 12));
              return top > 1 ? `${top}% of the loan in year 1, one point less each year, none after ${yearsWord(q.prepayM)}` : `${top}% of the loan for ${yearsWord(q.prepayM)}`;
            })()
            : `Yield maintenance for ${yearsWord(q.prepayM)}`}
          bad={q.prepay === "yieldmaint"}
        />
        <Row k="Recourse" v={atRisk(q.recourse)} bad={q.recourse} />
        {q.kicker !== undefined && <Row k="Lender's share of sale profit" v={`${(q.kicker * 100).toFixed(0)}%`} bad />}
      </div>
      </div>
      <div className="refi-terms">
      <Slider
        label="Loan amount"
        value={lev}
        min={0}
        max={1}
        step={0.02}
        onChange={setLev}
        format={() => `${usd(proceeds)} · ${((proceeds / Math.max(1, value)) * 100).toFixed(0)}% LTV`
          + (proceeds > 0 && annualDs > 0 && q.noiUw > 0 ? ` · DSCR ${(q.noiUw / annualDs).toFixed(2)}` : "")}
        marks={[{ at: 0.5, label: "half" }, { at: 0.8, label: "80%" }, { at: 1, label: "most" }]}
        hint={`Payments ${usd(annualDs)} a year · ${toYou >= 0 ? `you receive ${usd(toYou)}` : `you pay in ${usd(-toYou)}`} after ${usd(fee)} of fees`}
      />
      {/* THE ANSWER, AT THE AMOUNT ON THE DIAL. Coverage after the refinance
          is what a lender tests and what a borrower loses sleep over; the
          all-in cost is what the money costs. Both were rows in a grid of
          twelve. */}
      {(() => {
        if (proceeds <= 0) return null;
        const dscrAfter = annualDs > 0 && q.noiUw > 0 ? q.noiUw / annualDs : null;
        const cfAfter = q.noiUw - annualDs;
        const keeps = coverageKept(q, dscrAfter);
        const tone = cfAfter < 0 || (dscrAfter !== null && dscrAfter < keeps) ? "bad"
          : dscrAfter !== null && dscrAfter < keeps * 1.15 ? "warn" : "good";
        const room = dscrAfter === null ? "" : keeps > 0 ? `, the loan must keep ${keeps.toFixed(2)}×` : ", and this lender never tests coverage again";
        return (
          <Verdict
            label={`${plainTerms(q.label)} · ${usd(proceeds)}`}
            value={dscrAfter !== null ? `Coverage ${dscrAfter.toFixed(2)}× · ${pct(q.allInPct)} all-in` : `${pct(q.allInPct)} all-in`}
            tone={shortBy > 0 ? "bad" : tone}
            note={shortBy > 0 ? `You must pay in ${usd(-toYou)} and have ${usd(canPay)} in cash and on the line of credit.`
              : (cfAfter < 0
                ? `The building would fall ${usd(Math.abs(Math.round(cfAfter / 12)))} a month short of its payments`
                : dscrAfter !== null && dscrAfter < keeps
                  ? `${dscrAfter.toFixed(2) === keeps.toFixed(2) ? "Just under" : "Under"} the ${keeps.toFixed(2)}× the lender tests for after 12 months`
                  : dscrAfter !== null && dscrAfter < keeps * 1.15
                    ? `Little room to spare${room}`
                    : `Room to spare${room}`)
                + ` · ${toYou >= 0 ? `you receive ${usd(toYou)}` : `you pay in ${usd(-toYou)}`}`}
          />
        );
      })()}
      {/* THE WHOLE DEAL AT WHATEVER THE DIAL SAYS, SIDE BY SIDE WITH THE ONE
          YOU HAVE.
          A refinance is not a question about proceeds, it is a question about
          what the building looks like AFTERWARDS — and the panel answered the
          first one on a slider and the second one nowhere. Every number here
          recomputes as the dial moves, and each is paired with what it is
          today, because the only useful form of "your coverage would be 1.34x"
          is "your coverage would be 1.34x, against 1.71x now".
          The cash flow line is the one that decides it. A cash-out refinance
          that leaves the building running at a deficit is a loan you service
          out of your other buildings, and that is the single most common way a
          good portfolio is lost — so it is on the screen in dollars, before
          you sign, with the sign it will actually have. */}
      {(() => {
        // both loans: a refinance pays off the mortgage and the mezzanine loan behind it
        const liens = [game.holdings[bbl]?.loan, game.holdings[bbl]?.mezz].filter((l) => !!l && l.balance > 0) as NonNullable<Holding["loan"]>[];
        const curBal = liens.reduce((a, l) => a + l.balance, 0);
        const curDs = liens.reduce((a, l) => a + (game.month < l.ioUntilM ? (l.balance * l.ratePct) / 100 : l.monthlyPmt * 12), 0);
        const noi = q.noiUw;
        const cfNow = noi - curDs;
        const cfAfter = noi - annualDs;
        const ltvNow = value > 0 ? curBal / value : 0;
        const dscrNow = curDs > 0 ? noi / curDs : null;
        const dscrAfter = annualDs > 0 ? noi / annualDs : null;
        const dyAfter = proceeds > 0 ? noi / proceeds : null;
        const cell = (k: string, now: string, after: string, bad?: boolean, title?: string) => (
          <tr>
            <td>{title ? <span className="has-gloss" title={title}>{k}</span> : k}</td>
            <td className="num dim">{now}</td>
            <td className={"num" + (bad ? " neg" : "")}><strong>{after}</strong></td>
          </tr>
        );
        return (
          <div style={{ marginTop: 6 }}>
            <table className="tbl">
              <thead>
                <tr><th>At {usd(proceeds)}</th><th className="num">Today</th><th className="num">After</th></tr>
              </thead>
              <tbody>
                {cell(mezzBal > 0 ? "Both loans" : "Loan", curBal > 0 ? usd(curBal) : "None", usd(proceeds))}
                {cell("LTV, new appraisal", `${(ltvNow * 100).toFixed(0)}%`,
                  `${((proceeds / Math.max(1, value)) * 100).toFixed(0)}%`,
                  q.ltvMaintenance !== false && proceeds / Math.max(1, value) > q.maxLTV)}
                {cell("Coverage (DSCR)", cover(dscrNow), cover(dscrAfter),
                  dscrAfter !== null && dscrAfter < coverageKept(q, dscrAfter),
                  `Both columns use the income a new lender counts today, ${usd(Math.round(noi))} a year.${curBal > 0 ? " The test on the loan you have uses the income of the last 12 months, so it can show another figure." : ""}`)}
                {cell("Debt yield", curBal > 0 ? `${((noi / curBal) * 100).toFixed(1)}%` : "—",
                  dyAfter !== null ? `${(dyAfter * 100).toFixed(1)}%` : "—",
                  dyAfter !== null && dyAfter < 0.08)}
                {cell("Payments, a year", curBal > 0 ? `−${usd(Math.round(curDs))}` : "—", `−${usd(Math.round(annualDs))}`)}
                {cell("Income left after payments, a year", `${cfNow < 0 ? "−" : ""}${usd(Math.abs(Math.round(cfNow)))}`,
                  `${cfAfter < 0 ? "−" : ""}${usd(Math.abs(Math.round(cfAfter)))}`, cfAfter < 0)}
                {cell("The same, a month", `${cfNow < 0 ? "−" : ""}${usd(Math.abs(Math.round(cfNow / 12)))}`,
                  `${cfAfter < 0 ? "−" : ""}${usd(Math.abs(Math.round(cfAfter / 12)))}`, cfAfter < 0)}
              </tbody>
            </table>
          </div>
        );
      })()}
      {proceeds < 100_000 && q.available && <div className="hint">{q.maxProceeds < 100_000 ? `The most it lends here is ${usd(q.maxProceeds)}, and a new loan must be at least $100K.` : "A new loan must be at least $100K. Move the slider up."}</div>}
      <div className="btn-row">
        <button
          className="btn btn-buy"
          disabled={proceeds < 100_000 || !q.available || shortBy > 0}
          onClick={() => refi(bbl, picked, lev)}
        >
          {toYou >= 0 ? `Refinance · receive ${usd(toYou)}` : `Refinance · pay in ${usd(-toYou)}`}
        </button>
        {shortBy > 0 && <span className="hint neg">You need {usd(-toYou)}. Cash and line of credit: {usd(canPay)}.</span>}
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
 * room. "Best" is the desk's own advice line where it has one; failing that
 * the cheapest money that clears the payoff, and failing that the desk that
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
          No bank offers a loan today{privateN ? `, but ${privateN} private lender${privateN === 1 ? " does" : "s do"}` : ""}.
          {" "}Appraised at {usd(value)}{payoff > 0 ? `, owes ${usd(payoff)}` : ""}.
        </div>
        <div className="btn-row"><button className="btn btn-sm" onClick={open}>Refinance →</button></div>
      </div>
    );
  }
  const net = (x: (typeof live)[number]) => {
    const px = Math.round(x.maxProceeds);
    const cap = x.floating ? capPremiumOn(px) : 0;
    const f = Math.round(Math.max(px, payoff) * 0.01) + Math.round(px * x.points) + cap + breakCost(game, holding);
    return px - payoff - f;
  };
  const clears = live.filter((x) => net(x) >= 0).sort((a, b) => a.allInPct - b.allInPct);
  const best = clears[0] ?? [...live].sort((a, b) => b.maxProceeds - a.maxProceeds)[0];
  const toYou = net(best);
  const refiRec = resolveRec(parcels, game, bbl);
  const stabilised = !!refiRec && !!holding && physicalOcc(refiRec, holding) >= 0.85;
  const advice = deskAdvice(quotes, payoff, stabilised);
  const tone = best.dscrAtMax < best.minDSCR ? "bad" : best.dscrAtMax < best.minDSCR * 1.15 ? "warn" : "good";
  return (
    <div className="refi">
      <div className="deal-head">Refinance</div>
      <Verdict
        label={`Best offer · ${plainTerms(best.label)}`}
        value={`${usd(Math.round(best.maxProceeds))} at ${pct(best.allInPct)} all-in`}
        tone={tone}
        note={`${toYou >= 0 ? `You receive ${usd(toYou)}` : `You pay in ${usd(-toYou)}`} after the old loan and fees · coverage ${best.dscrAtMax.toFixed(2)}× · ${(best.ltvAtMax * 100).toFixed(0)}% of its value · ${live.length} of ${quotes.length} lenders offer a loan`}
      />
      {advice && <div className="hint">{advice}</div>}
      <div className="btn-row">
        <button className="btn btn-sm" onClick={open}>Refinance →</button>
      </div>
    </div>
  );
}
