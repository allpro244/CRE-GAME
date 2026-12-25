import { useStore } from "@/state/store";
import { useCardWait, useNativeReads } from "@/state/nativeReads";
import { cardHolds, type MoneyCard } from "@/state/moneyCards";
import { loanName, POOL, ratioOf } from "@/state/moneyAhead";
import { loanLender } from "@/iface/gen/debt";
import { monthLabel } from "@/shared/types";
import { Facts, type Fact } from "@/ui/Facts";
import { placeName } from "@/ui/placeName";
import { usd } from "@/ui/format";

/**
 * THE PLAYER'S MONEY, SAID IN TIME (state/moneyCards.ts finds them). Not on the Offer cards switch, as the lender's
 * notice is not: a deposit or a paydown is gone whether or not anyone was told.
 */
export default function MoneyCards() {
  const c = useStore((s) => (s.game && !s.game.gameOver ? s.moneyCards.find((x) => cardHolds(x, s.game!)) : undefined));
  const waiting = useStore((s) => (s.game && !s.game.gameOver ? s.moneyCards.filter((x) => cardHolds(x, s.game!)).length : 0));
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
  const lender = pool ? pool.lender : loan ? loanLender(game.holdings[c.bbl].loan!) : "";
  const left = (m: number) => (m <= game.month ? "this month" : `${m - game.month} mo`);
  let kicker = monthLabel(c.m), title = "", sub = "", rows: Fact[] = [], acts: [string, () => void][] = [];
  if (c.kind === "signed" || c.kind === "last") {
    title = c.kind === "signed" ? `Offer accepted, ${at}` : `Last month to close, ${at}`;
    kicker = `${c.seller}, ${kicker}`;
    sub = `Close by ${monthLabel(c.closeM)} or lose the deposit.`;
    rows = [["Price", usd(c.price)], ["Deposit paid", usd(c.deposit), c.kind === "last" ? "neg" : ""], ["Close by", `${monthLabel(c.closeM)}, ${left(c.closeM)}`, c.closeM <= game.month ? "neg" : ""]];
    acts = [["Choose financing", () => open("summary")]];
  } else if (c.kind === "expired") {
    title = `Contract expired, ${at}`;
    kicker = `${c.seller}, ${kicker}`;
    sub = "You did not close in time. The seller keeps the deposit.";
    rows = [["Price", usd(c.price)], ["Deposit lost", usd(c.deposit), "neg"]];
  } else if (c.kind === "test") {
    const t = c.test, short = t.need > t.have;
    title = `${c.next ? "Loan test next month" : "Loan failing its test"}, ${at}`;
    if (loan) kicker = `${lender}, ${kicker}`;
    sub = short ? `The paydown is more than your cash. If short, nothing is paid and the lender sweeps ${pool ? "every pledged building's" : "the building's"} cash flow.`
      : "The paydown comes out of your cash unless income or value recovers first. You can pay down, refinance or sell before then.";
    rows = [
      ["Test", `${monthLabel(t.testM)}, ${left(t.testM)}`],
      [t.kind, `${ratioOf(t.kind, t.at)}, ${t.kind === "DSCR" ? "min" : "max"} ${ratioOf(t.kind, t.limit)}`, "neg"],
      [t.rough ? "Paydown, rough estimate" : "Paydown, about", usd(t.need), "neg"],
      ["Cash", usd(t.have)],
      loan && ["Loan balance", usd(loan.balance)],
      loan && ["Recourse", loan.recourse ? "Yes" : "None"],
      ["If automatic paydown is off", "Cash sweep instead, on every loan"],
    ];
    acts = [["Pay down or refinance", () => open("money")], ["Turn off automatic paydown", () => { done(); st.setAutoCure(false); }]];
  } else if (c.kind === "outbid") {
    title = `Outbid, ${at}`;
    sub = `Sold to ${c.firm}.`;
    rows = [["Sold at", usd(c.price)], c.yours > 0 && ["Your last price", usd(c.yours)]];
    acts = [["Find another", () => { done(); st.setPage("market"); }]];
  } else if (c.kind === "swap") {
    title = "1031 exchange closed, tax paid";
    if (c.what) kicker = `Sale of ${c.what}, ${kicker}`;
    sub = c.bought > 0 ? "You bought less than you sold, so tax was due on the rest." : "Nothing was bought in its place, so the deferred tax was due.";
    rows = [["Tax paid", usd(c.tax), "neg"], ["Replacement bought", c.bought > 0 ? usd(c.bought) : "None"], ["Replacement needed", usd(c.needed)], ["Cash", usd(game.cash)]];
  } else if (c.kind === "fund") {
    title = c.wound ? "Your fund has ended" : "Investors ended your fund's buying";
    sub = c.why === "review" ? `At the yearly review too little of the fund had been invested.${c.wound ? " It owned nothing, so it was wound up." : " It buys nothing more, and spare cash goes back to the investors each quarter."}`
      : c.why === "default" ? "It could not pay its bills, and its investors took over." : "It reached the end of its life with nothing left to sell.";
    rows = [["Fund size", usd(c.size)], ["Called from investors and you", usd(c.called)], ["Paid back, all owners", usd(c.paid)], c.wound && ["Paid back to investors", usd(c.lp)], c.marked && ["Investor record", "Marked down"]];
    acts = [["Open funds", () => { done(); st.setPage("investors", "Funds"); }]];
  } else {
    title = `Loan paid down, ${at}`;
    if (loan) kicker = `${lender}, ${kicker}`;
    sub = "The loan failed a test. The paydown came out of your cash.";
    rows = [["Paid", usd(c.paid), "neg"], loan && ["Loan balance", usd(loan.balance)], ["Cash", usd(game.cash)]];
    acts = [["Open loan", () => open("money")]];
  }
  return (
    <div className="modal-backdrop modal-layer-default" data-queue={waiting} data-waiting={waits(c.key)}>
      <div className="modal money-card" role="dialog" aria-modal="true" style={{ maxWidth: 520 }}>
        <div className="modal-kicker">{kicker}</div>
        <div className="modal-title">{title}</div>
        <div className="modal-sub">{sub}</div>
        <Facts rows={rows} />
        <div className="btn-row" style={{ marginTop: 12, flexWrap: "wrap" }}>
          {acts.map(([label, go], i) => <button key={label} type="button" className={"btn" + (i ? "" : " btn-primary")} onClick={go}>{label}</button>)}
          <button type="button" className="btn" data-esc onClick={done}>{acts.length ? "Close" : "OK"}</button>
        </div>
      </div>
    </div>
  );
}
