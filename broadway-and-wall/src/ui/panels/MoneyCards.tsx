import type { ReactNode } from "react";
import { inPlace } from "@/iface/gen/value";
import { useStore } from "@/state/store";
import { useCardWait, useNativeReads } from "@/state/nativeReads";
import { cardHolds, takenSums, testHolds, type MoneyCard } from "@/state/moneyCards";
import { loanName, POOL, readOf } from "@/state/moneyAhead";
import { loanLender } from "@/iface/gen/debt";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import { Facts, type Fact } from "@/ui/Facts";
import { ownerOf } from "@/ui/kit/Owner";
import { placeName } from "@/ui/placeName";
import { capFirst, endStop, usd, usdSigned } from "@/ui/format";

/**
 * THE PLAYER'S MONEY, SAID IN TIME (state/moneyCards.ts finds them). Not on the Offer cards switch, as the lender's
 * notice is not: a deposit or a paydown is gone whether or not anyone was told.
 */
export default function MoneyCards({ tests = false }: { tests?: boolean }) {
  const mine = (x: MoneyCard, g: GameState) => (x.kind === "test" || x.kind === "tests") === tests && cardHolds(x, g);
  const c = useStore((s) => (s.game && !s.game.gameOver ? s.moneyCards.find((x) => mine(x, s.game!)) : undefined));
  const waiting = useStore((s) => (s.game && !s.game.gameOver ? s.moneyCards.filter((x) => mine(x, s.game!)).length : 0));
  return c ? <Card key={c.key} c={c} waiting={waiting} /> : null;
}

function Card({ c, waiting }: { c: MoneyCard; waiting: number }) {
  useNativeReads();
  const waits = useCardWait();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const st = useStore.getState();
  const done = () => st.dismissMoneyCard(c.key);
  const pool = c.bbl === POOL ? game.facility : undefined;
  const open = (tab: "summary" | "money") => { done(); if (pool) void st.openAttention(`loan-test:${POOL}`); else st.openProperty(c.bbl, tab); };
  const at = loanName(c.bbl, (b) => placeName(parcels?.[b]?.address, b));
  const loan = pool ?? game.holdings[c.bbl]?.loan;
  const owner = pool ? null : ownerOf(game, game.holdings[c.bbl]), fund = owner?.kind === "fund" ? game.fund : undefined;
  const whose = fund ? `${owner!.label}'s money` : owner?.kind === "both" && (game.holdings[c.bbl]?.fundShare ?? 0) > 0 ? "the fund's money and yours" : "your cash";
  const purse = fund ? `${owner!.label}, cash and uncalled` : "Cash";
  const lender = pool ? pool.lender : loan ? loanLender(game.holdings[c.bbl].loan!) : "";
  const left = (m: number) => (m <= game.month ? "this month" : `${m - game.month} mo`);
  // whose money several loans' paydowns come from: a fund's own building is paid for by the fund
  const purses = (bbls: string[]): Fact[] => {
    const own = bbls.map((b) => (b === POOL ? null : ownerOf(game, game.holdings[b]))), byFund = own.find((o) => o?.kind === "fund");
    return [own.some((o) => o?.kind !== "fund") && ["Cash", usd(game.cash)], byFund && game.fund && [`${byFund.label}, cash and uncalled`, usd(Math.max(0, game.fund.cash) + game.fund.uncalled)]];
  };
  // a building under contract as it is today, and as it was when the price was agreed (not kept on a contract from an old save)
  const incomeOf = (bbl: string, price: number): { noi: string; occ: string } => {
    const rec = parcels?.[bbl], was = game.talks?.[bbl]?.incomeThen;
    if (!rec?.bldgArea) return { noi: "", occ: "" };
    const now = inPlace(rec, game, bbl, price), pc = (x: number) => `${Math.round(x * 100)}%`, then = (a: string, b?: string) => (b === undefined || a === b ? a : `${a}, was ${b}`);
    return { noi: then(usd(now.noi), was && Math.abs(now.noi - was.noi) > 0.005 * Math.abs(was.noi) ? usd(was.noi) : undefined), occ: then(pc(now.occ), was && pc(was.occ)) };
  };
  let table: ReactNode = null;
  let kicker = monthLabel(c.m), title = "", sub = "", rows: Fact[] = [], acts: [string, () => void][] = [];
  if (c.kind === "signed" || c.kind === "last") {
    title = c.kind === "signed" ? `Offer accepted, ${at}` : `Last month to close, ${at}`;
    kicker = `${capFirst(c.seller)}, ${kicker}`;
    sub = `Close by ${monthLabel(c.closeM)} or lose the deposit.`;
    rows = [["Price", usd(c.price)], ["Deposit paid", usd(c.deposit), c.kind === "last" ? "neg" : ""], c.fund > 0 && ["Paid by your fund", usd(c.fund)], ["Close by", `${monthLabel(c.closeM)}, ${left(c.closeM)}`, c.closeM <= game.month ? "neg" : ""],
      ...(c.kind === "last" ? [["NOI", incomeOf(c.bbl, c.price).noi], ["Occupancy", incomeOf(c.bbl, c.price).occ]] as Fact[] : [])];
    acts = [["Choose financing", () => open("summary")]];
  } else if (c.kind === "lasts") {
    const deals = c.deals.filter((d) => game.talks?.[d.bbl]?.agreed);
    title = `Last month to close ${deals.length} purchase${deals.length === 1 ? "" : "s"}`;
    sub = `Close by ${monthLabel(deals[0]?.closeM ?? game.month)} or lose the deposits.`;
    table = (
      <table className="tb">
        <thead><tr><th>Property</th><th className="n">Price</th><th className="n">Deposit</th><th className="n">NOI</th><th className="n">Occupancy</th><th /></tr></thead>
        <tbody>{deals.map((d) => { const now = incomeOf(d.bbl, d.price); return (
          <tr key={d.bbl}>
            <td>{placeName(parcels?.[d.bbl]?.address, d.bbl)}</td><td className="n">{usd(d.price)}</td><td className="n neg">{usd(d.deposit)}</td>{[now.noi, now.occ].map((x, i) => { const [a, b] = x.split(", "); return <td key={i} className="n">{a}{b && <div className="dim">{b}</div>}</td>; })}
            <td className="n"><button type="button" className="btn btn-sm" onClick={() => { done(); st.openProperty(d.bbl, "summary"); }}>Choose financing</button></td>
          </tr>); })}</tbody>
      </table>
    );
  } else if (c.kind === "expired") {
    title = `Contract expired, ${at}`;
    kicker = `${capFirst(c.seller)}, ${kicker}`;
    sub = "You did not close in time. The seller keeps the deposit.";
    rows = [["Price", usd(c.price)], ["Deposit lost", usd(c.deposit), "neg"], c.fund > 0 && ["Paid by your fund", usd(c.fund)]];
  } else if (c.kind === "test") {
    const t = c.test, short = t.need > t.have, from = t.cash === undefined ? whose : `${whose} and credit line`;
    title = `${c.next ? "Loan test next month" : "Loan forecast to fail its test"}, ${at}`;
    if (loan) kicker = `${lender}, ${kicker}`;
    // (a fund's own building is paid for by the fund, and your cash is not in it)
    sub = short ? `The paydown is more than ${from}. If short, nothing is paid and the lender sweeps ${pool ? "every pledged building's" : "the building's"} cash flow.`
      : `The paydown comes out of ${from}: more if a tenant leaves or value falls before the test, less if they recover.${t.rateUp === undefined ? "" : " The rate floats and can rise before then."} You can pay down, refinance or sell before then.`;
    rows = [
      ["Test", `${monthLabel(t.testM)}, ${left(t.testM)}`],
      [t.kind, readOf(t), "neg"],
      t.also && [t.also.kind, readOf(t.also), "neg"],
      [`Paydown${t.also ? " to pass both" : ""}, ${t.rough ? "rough estimate" : "about"}`, usd(t.need), "neg"],
      t.rateUp !== undefined && ["Paydown if the rate rises 0.25 points", usd(t.rateUp), "neg"],
      [purse, usd(t.cash ?? t.have)],
      t.cash !== undefined && ["Credit line", usd(t.have - t.cash)],
      t.cash !== undefined && !short && t.need > t.cash && ["Paid with", `${usd(t.cash)} cash, ${usd(t.need - t.cash)} credit line`],
      loan && ["Loan balance", usd(loan.balance)],
      loan && ["Recourse", loan.recourse ? "Yes" : "None"],
      ["If automatic paydown is off", "Cash sweep instead, on every loan"],
    ];
    acts = [["Pay down or refinance", () => open("money")], ["Turn off automatic paydown", () => { done(); st.setAutoCure(false); }]];
  } else if (c.kind === "tests") {
    const due = c.tests.filter((t) => testHolds(t.bbl, game)), months = new Set(due.map((t) => t.testM)), all = due.reduce((n, t) => n + t.need, 0);
    title = `${due.length} ${c.next ? "loan tests next month" : `loan${due.length === 1 ? "" : "s"} forecast to fail a test`}`;
    sub = "Each paydown is automatic: more if a tenant leaves or value falls before the test, less if they recover." + (due.some((t) => t.rateUp !== undefined) ? " Floating rates can rise before then." : "") + " If cash is short, nothing is paid and the lender sweeps cash flow.";
    // a dozen rows is a screen; the rest are on the Debt page the button opens
    rows = [
      ...due.slice(0, 12).map((t): Fact => [loanName(t.bbl, (b) => placeName(parcels?.[b]?.address, b)),
        `${[t, ...(t.also ? [t.also] : [])].map((x) => `${x.kind} ${readOf(x)}`).join(" and ")}${months.size > 1 ? `, ${monthLabel(t.testM)}` : ""}, ${usd(t.need)}${t.need > t.have ? `, ${usd(t.have)} available` : ""}`, t.need > t.have ? "neg" : ""]),
      due.length > 12 && [`${due.length - 12} more`, usd(due.slice(12).reduce((n, t) => n + t.need, 0))],
      [due.some((t) => t.rough) ? "Paydowns, rough estimate" : "Paydowns, about", usd(all), "neg"],
      ...purses(due.map((t) => t.bbl)),
      ["If automatic paydown is off", "Cash sweep instead, on every loan"],
    ];
    acts = [["Open debt", () => { done(); st.setPage("debt"); }], ["Turn off automatic paydown", () => { done(); st.setAutoCure(false); }]];
  } else if (c.kind === "paids") {
    title = `${c.loans.length} loans paid down`;
    sub = "The loans failed a test.";
    rows = [...c.loans.map((x): Fact => [placeName(parcels?.[x.bbl]?.address, x.bbl), usd(x.paid), "neg"]), ["Total", usd(c.loans.reduce((n, x) => n + x.paid, 0)), "neg"], ...purses(c.loans.map((x) => x.bbl))];
    acts = [["Open debt", () => { done(); st.setPage("debt"); }]];
  } else if (c.kind === "taken") {
    const one = c.lost.length === 1 ? c.lost[0] : null, creditors = c.by === "creditors";
    // nobody outbid them, so they hold it: what it resells for over this price comes to you (insolvency.rs)
    const held = !!one && creditors && game.listings.some((l) => l.bbl === one.bbl && l.reoSurplus?.kept);
    // what a guarantee was billed: the unpaid interest and the sale's costs, over what the price paid of the loan
    const { sale, off, bills } = takenSums(c, (address) => game.sponsor.events.filter((e) => e.kind === "deficiency" && e.m === c.m && e.address === address).reduce((n, e) => n + e.amount, 0));
    const owes = game.listings.some((l) => l.reoSurplus?.owner === "player" && c.lost.some((x) => x.bbl === l.bbl));
    title = `${creditors ? "Taken by your creditors" : "Foreclosed"}, ${one ? one.address : `${c.lost.length} buildings`}`;
    if (!creditors) kicker = `${c.by}, ${kicker}`;
    sub = creditors ? "Your cash was below zero for 6 months or more." : "The loan was in default and was not paid off before the auction." + (owes ? " If the lender resells for more than it was owed and its selling costs, the rest is yours." : "");
    rows = [
      ...(one ? [[held ? "Taken for" : "Sold at", usd(one.price)] as Fact, one.owed > 0 && (["Loans on it", usd(one.owed)] as Fact)]
        : c.lost.map((x): Fact => [x.address, `${usd(x.price)}${x.owed > 0 ? `, loans on it ${usd(x.owed)}` : ""}`])),
      c.pool !== undefined && ["Owed on the portfolio facility", usd(c.pool)],
      // (what the sale cost, or the card's own figures do not add up: $4.50M less $1.58M was $2.44M)
      sale >= 1000 && [creditors ? "Tax and selling costs" : c.pool !== undefined ? "Default interest and receiver's costs" : "Unpaid interest, transfer tax, sale costs", usdSigned(-sale)],
      off >= 1000 && ["Written off by the lender", usdSigned(off)],
      bills >= 1000 && ["Tax, tenant deposits and open bills", usdSigned(-bills)],
      c.cash < 0 ? ["Cost to you", usd(-c.cash), "neg"] : ["Left to you", c.cash > 0 ? usd(c.cash) : "None"],
      held && ["If they resell it for more", "The rest is yours, less tax"],
      ["Cash", usd(game.cash), game.cash < 0 ? "neg" : ""],
    ];
    acts = game.cash < 0 && Object.keys(game.holdings).length > 0 ? [["Open portfolio", () => { done(); st.setPage("portfolio"); }]] : [["Open debt", () => { done(); st.setPage("debt"); }]];
  } else if (c.kind === "resold") {
    title = `Resold, ${c.address}`;
    if (c.by && c.by !== "creditors") kicker = `${c.by}, ${kicker}`;
    sub = "It sold for more than the debt it was taken for. The rest is yours.";
    rows = [["Paid to you", usd(c.paid)], c.tax > 0 && ["Tax on the gain", usd(c.tax), "neg"], c.tax > 0 && ["After tax", usd(c.paid - c.tax)], ["Cash", usd(game.cash), game.cash < 0 ? "neg" : ""]];
    acts = [["Open books", () => { done(); st.setPage("books"); }]];
  } else if (c.kind === "outbid") {
    title = `Outbid, ${at}`;
    sub = `Sold to ${endStop(c.firm)}`;
    rows = [["Sold at", usd(c.price)], c.yours > 0 && ["Your last price", usd(c.yours)]];
    acts = [["Find another", () => { done(); st.setPage("market"); }]];
  } else if (c.kind === "swap") {
    title = "1031 exchange closed, tax paid";
    if (c.what) kicker = `Sale of ${c.what}, ${kicker}`;
    sub = c.bought > 0 ? "You bought less than you sold, so tax was due on the rest." : "Nothing was bought in its place, so the deferred tax was due.";
    rows = [["Tax paid", usd(c.tax), "neg"], ["Replacement bought", c.bought > 0 ? usd(c.bought) : "None"], ["Replacement needed", usd(c.needed)], ["Cash", usd(game.cash)]];
  } else if (c.kind === "fund") {
    const left = c.inKind > 0 ? `${c.inKind} unsold building${c.inKind === 1 ? "" : "s"} went to its investors.` : "";
    title = c.wound ? "Your fund has ended" : "Investors ended your fund's buying";
    sub = c.why === "review" ? `At the yearly review too little of the fund had been invested.${c.wound ? " It owned nothing, so it was wound up." : " It buys nothing more, and spare cash goes back to the investors each quarter."}`
      : c.why === "default" ? `It could not pay its bills, and its investors took over.${left ? ` ${left}` : ""}`
      : c.inKind > 0 ? `Its extension ran out. ${left}` : "Its last building is sold and its cash is paid out.";
    rows = [["Fund size", usd(c.size)], ["Called from investors and you", usd(c.called)], [`Paid back, all owners${c.inKind > 0 ? ", unsold buildings included" : ""}`, usd(c.paid)], c.wound && ["Paid back to investors", usd(c.lp)],
      c.mult !== undefined && ["Investors' multiple", `${c.mult.toFixed(2)}x`, c.mult < 1 ? "neg" : ""], c.irr != null && ["Investors' IRR", `${(c.irr * 100).toFixed(1).replace("-", "−")}%`, c.irr < 0 ? "neg" : ""],
      c.wound && ["Management fees to you", usd(c.fees ?? 0)], c.wound && ["Promote to you", usd(c.promote ?? 0)],
      c.trust > 0 && ["Owed to you for your part", `${usd(c.trust)}, ${usd(c.trustMo)}/mo`], c.marked && ["Investor record", "Marked down"]];
    acts = [["Open funds", () => { done(); st.setPage("investors", "Funds"); }]];
  } else if (c.kind === "noFund") {
    title = "Your fund raise failed";
    sub = c.why;
    rows = [["Target", usd(c.target)], c.legal !== undefined && ["Lawyers, not refunded", usd(c.legal), "neg"]];
    acts = [["Open funds", () => { done(); st.setPage("investors", "Funds"); }]];
  } else {
    title = `Loan paid down, ${at}`;
    if (loan) kicker = `${lender}, ${kicker}`;
    sub = `The loan failed a test. The paydown came out of ${whose}.`;
    rows = [["Paid", usd(c.paid), "neg"], loan && ["Loan balance", usd(loan.balance)], fund ? [purse, usd(Math.max(0, fund.cash) + fund.uncalled)] : ["Cash", usd(game.cash)]];
    acts = [["Open loan", () => open("money")]];
  }
  return (
    <div className="modal-backdrop modal-layer-default" data-queue={waiting} data-waiting={waits(c.key)}>
      <div className="modal money-card" role="dialog" aria-modal="true" style={table ? { width: "min(760px, 100%)" } : { maxWidth: 520 }}>
        <div className="modal-kicker">{kicker}</div>
        <div className="modal-title">{title}</div>
        <div className="modal-sub">{sub}</div>
        {table ?? <Facts rows={rows} />}
        <div className="btn-row" style={{ marginTop: 12, flexWrap: "wrap" }}>
          {acts.map(([label, go], i) => <button key={label} type="button" className={"btn" + (i ? "" : " btn-primary")} onClick={go}>{label}</button>)}
          <button type="button" className="btn" data-esc onClick={done}>{acts.length ? "Close" : "OK"}</button>
        </div>
      </div>
    </div>
  );
}
