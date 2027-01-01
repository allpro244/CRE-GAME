/**
 * THE PACKAGE'S SELL DESK (owner, 2027-01-01: selling a portfolio should have the same details and options as selling one
 * building). The same two columns as file/Sale.tsx, on the package's own figures: on the left the price on a ruler and what it
 * leaves you as one bar; on the right the price to list at or the bid to answer, and everything behind it in closed rows that
 * say their answer in their head. Under both, what is in it (PackageBook.tsx).
 *
 * Every dollar is the engine's: `portfolioQuote` for what buyers pay, `portfolioSettlement` for what closing leaves, and each
 * building's own reads added up where the single desk reads one.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";
import { monthLabel } from "@/shared/types";
import type { GameState, PortfolioQuote, PortfolioSettlement } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { portfolioSettlement } from "@/iface/gen/portfolio";
import { holdVsSell } from "@/iface/gen/holdSell";
import { quietFeeRate } from "@/iface/gen/actions";
import { capRateFor, resolveRec } from "@/iface/gen/value";
import { FACILITY_MIN_ASSETS } from "@/shared/facility";
import { nicePriceStep } from "@/ui/priceBounds";
import { buyerNoiYr, deedMark, deedSheet } from "@/ui/deedMarks";
import { appraisal, useLabel } from "@/ui/panels/shared";
import { CounterOrder } from "@/ui/panels/CounterOrder";
import { appraisalParts, appraisedJan } from "@/ui/panels/PropertyOverview";
import { fundName } from "@/ui/kit/Owner";
import { endStop, pctSigned, usd, usdExact, usdSigned } from "@/ui/format";
import { soldFor } from "@/ui/soldAt";
import { FundPayout } from "@/ui/panels/FundPayout";
import { Gloss } from "@/ui/Glossary";
import { packageNet, packageNetWords as netWords, packageSplit as splitOf, packageTaxLine as taxLine, signedUsd as signed } from "@/ui/packageMoney";
import { Acts, Choice } from "@/ui/panels/file/Bench";
import { Kv, type KvRow } from "@/ui/panels/file/Debt";
import { useRows, type Row } from "@/ui/panels/file/rows";
import { PriceInput, Ruler, useInstructions, type Mark } from "@/ui/panels/file/Sale";
import { PackageBids } from "@/ui/panels/PackageBids";
import { PackageBook, deedsOf, packageLeased, stands, type Deed } from "@/ui/panels/PackageBook";
import "@/ui/panels/file/file.css";

type Sale = NonNullable<GameState["portfolioSale"]>;
type Mode = "marketed" | "quiet";
const pc0 = (x: number) => `${Math.round(x * 100)}%`;
/** A price against another, in words: "12% under appraisals". */
const against = (v: number, of: number, name: string) => (of > 0 ? Math.abs(v / of - 1) < 0.005 ? `at ${name}` : `${Math.abs((v / of - 1) * 100).toFixed(0)}% ${v < of ? "under" : "over"} ${name}` : "");

/** The cap rate the market would put on these buildings together: each one's own, weighed by what it is worth on its income. */
export function packageMarketCap(game: GameState, deeds: Deed[], at: (d: Deed) => number): number | null {
  let noi = 0, worth = 0;
  for (const d of deeds) {
    if (!stands(d)) continue;
    const n = buyerNoiYr(game, d.rec, d.h, at(d)), c = capRateFor(d.rec, game.econ, d.h.condition, d.h.condIdx);
    if (n > 0 && c > 0) { noi += n; worth += n / (c / 100); }
  }
  return worth > 0 ? (noi / worth) * 100 : null;
}

/** WHAT THE PRICE IN HAND LEAVES: one bar, you first, then who else takes from it, and one line on tax. */
function Keep({ game, book, from }: { game: GameState; book: PortfolioSettlement; from: string }) {
  const s = splitOf(book), parts = ([
    book.toFund ? ["fund", fundName(game), s.keeps] : ["you", "You, before tax", s.keeps], ["partners", "Investors", s.investors],
    ["fund", `${fundName(game)}'s share`, book.toFund ? 0 : s.fund], ["partners", "Partner's share", s.partner],
    ["loan", "Loans", s.loan], ["costs", s.owed >= 1 ? "Costs, deposits" : "Costs", s.costs + s.owed],
  ] as [string, string, number][]).filter(([, , v]) => v >= 1);
  const sum = parts.reduce((n, [, , v]) => n + v, 0);
  return (
    <div className="pf-keep">
      <div className="pf-ans-h"><b>{s.keeps < 0 ? "What you owe" : "What you keep"} at {usd(book.price)}</b><span>{from}</span></div>
      <div className="pf-keep-bar">{parts.map(([k, name, v]) => <i key={k} className={k} style={{ width: `${(v / Math.max(1, sum)) * 100}%` }} title={`${name} ${usdExact(v)}`} />)}</div>
      <div className="pf-keep-parts">
        {s.keeps < 0 && <div className="owe"><b className="pf-bad">{usd(-s.keeps)}</b><span>{book.toFund ? `${fundName(game)} pays in` : "You pay in"}</span></div>}
        {parts.map(([k, name, v]) => <div key={k} className={k}><b>{usd(v)}</b><span>{name}</span></div>)}
      </div>
      <div className="pf-keep-tax">{taxLine(book)}</div>
    </div>
  );
}

/** Everything the desk reads about the buildings, worked once for the month and the package. */
function useDeeds(game: GameState, parcels: ParcelTable, bbls: string[]) {
  const ver = nativeReadsVersion(), key = bbls.join();
  return useMemo(() => {
    const deeds = deedsOf(game, parcels, bbls), mark = new Map(deeds.map((d) => [d.bbl, deedMark(game, parcels, d.bbl).v]));
    const of = (d: Deed) => mark.get(d.bbl) ?? 0;
    return {
      deeds, of, cost: bbls.reduce((n, b) => n + (game.holdings[b] ? deedSheet(game, parcels, b).cost : 0), 0),
      mkt: packageMarketCap(game, deeds, of), leased: packageLeased(game, deeds),
      // the range each building's own desk gives its appraisal, added up
      lo: deeds.reduce((n, d) => n + appraisal(d.bbl, of(d)).lo, 0), hi: deeds.reduce((n, d) => n + appraisal(d.bbl, of(d)).hi, 0),
    };
  }, [ver, game, parcels, key]);   // eslint-disable-line react-hooks/exhaustive-deps
}
type Read = ReturnType<typeof useDeeds>;

/** The closed rows, listed or not, at the price in hand. */
function PackageRows({ row, game, parcels, q, r, book, ask }: { row: Row; game: GameState; parcels: ParcelTable; q: PortfolioQuote; r: Read; book: PortfolioSettlement; ask: number }) {
  useNativeReads();
  const price = book.price, at = ` at ${usd(price)}`, s = splitOf(book), leg = new Map(book.legs.map((l) => [l.bbl, l]));
  // what January's appraisals changed, building by building
  const jan = r.deeds.filter((d) => stands(d) && appraisedJan(d.h) !== null && d.h.yrWhy).map((d) => ({ d, by: (d.h.yrApprV ?? 0) - d.h.yrWhy!.from, most: appraisalParts(d.h.yrWhy!)[0] }));
  const moved = jan.reduce((n, x) => n + x.by, 0), when = jan.length ? monthLabel(appraisedJan(jan[0].d.h)!) : "";
  // every building kept, on the read its own Sell desk gives, against the package's closing
  const hold = useMemo(() => {
    try {
      const all = r.deeds.map((d) => ({ d, v: holdVsSell(game, parcels, d.rec, d.h, leg.get(d.bbl)?.price ?? r.of(d)) }));
      return all.every((x) => !stands(x.d) || x.v.keep > 0) ? all : null;
    } catch { return null; }
  }, [nativeReadsVersion(), game, parcels, r, price]);   // eslint-disable-line react-hooks/exhaustive-deps
  const sum = (f: (v: ReturnType<typeof holdVsSell>) => number) => (hold ?? []).reduce((n, x) => n + f(x.v), 0);
  const shared = !!hold && (book.toFund || book.investors > 0 || s.partner + s.fund > 0 || hold.some((x) => x.v.shared));
  // the rest of a portfolio loan this sale repays is owed on the buildings you keep: it is paid either way. The charge for paying early is not
  const rest = book.toFund ? 0 : book.facilityDue - book.facilityPen, kept = sum((v) => v.keepEquity) - rest;
  const sell = packageNet(book), edge = kept - sell;
  // what comes back of what went in, building by building on its own part of the closing; only where every one has its full record
  const back = useMemo(() => {
    const all = book.legs.map((l) => { const h = game.holdings[l.bbl]; return h ? soldFor(game, parcels, h, l.net - l.loanPayoff - l.kick - l.breakFee - l.release - l.bills) : null; });
    const put = all.reduce((n, x) => n + (x?.put ?? 0), 0);
    return put > 0 && all.every((x) => x !== null) ? { put, mult: all.reduce((n, x) => n + x!.put * x!.mult, 0) / put } : null;
  }, [nativeReadsVersion(), game, parcels, r, price]);   // eslint-disable-line react-hooks/exhaustive-deps
  const mult = back && <Kv rows={[["Equity invested", usd(back.put)], [<><Gloss term="equity multiple">Equity multiple</Gloss>, before tax</>, `${back.mult.toFixed(2)}x`, back.mult < 1 ? "pf-bad" : ""]]} />;
  const cap = q.capAtAsk(price), capAsk = q.capAtAsk(ask), asks = usd(ask) !== usd(price);
  const capWords = (c: number) => `${c > 0 ? `${c.toFixed(2)}%` : "None"}${r.mkt !== null ? `, market ${r.mkt.toFixed(2)}%` : ""}`;
  return (
    <>
      {jan.length > 0 && row("appraisal", `${when} appraisals`, Math.abs(moved) < 1000 ? "Unchanged" : usdSigned(moved), () => (
        <table className="tb">
          <thead><tr><th>Property</th><th className="n">Appraisal</th><th className="n">Change</th><th>Mostly</th></tr></thead>
          <tbody>{jan.map(({ d, by, most }) => <tr key={d.bbl}><td>{d.rec.address}</td><td className="n">{usd(d.h.yrApprV ?? 0)}</td><td className={"n" + (by < 0 ? " neg" : "")}>{usdSigned(by)}</td><td>{most && Math.abs(most[1]) >= 1000 ? most[0].toLowerCase() : ""}</td></tr>)}</tbody>
        </table>
      ))}
      {hold && row("hold", "Sell or hold", shared ? "" : `${edge >= 0 ? "Hold" : "Selling"} is ${usd(Math.abs(edge))} ahead${at}`, () => (
        <>
          <table className="tb">
            <thead><tr><th /><th className="n">Sell</th><th className="n">Hold</th></tr></thead>
            <tbody>
              <tr><td>Price, hold value</td><td className="n">{usd(price)}</td><td className="n">{usd(sum((v) => v.keep))}</td></tr>
              <tr><td>Selling costs</td><td className="n">{signed(-s.costs)}</td><td /></tr>
              {(s.loan >= 1 || sum((v) => v.debt) + rest >= 1) && <tr><td>Loans, with any penalty to repay them</td><td className="n">{signed(-s.loan)}</td><td className="n">{signed(-sum((v) => v.debt) - rest)}</td></tr>}
              {s.owed >= 1 && <tr><td>Deposits and bills</td><td className="n">{signed(-s.owed)}</td><td className="n">{signed(-sum((v) => v.owed))}</td></tr>}
              {s.investors >= 1 && <tr><td>Investors</td><td className="n">{signed(-s.investors)}</td><td /></tr>}
              {s.partner + s.fund >= 1 && <tr><td>Your partner's share</td><td className="n">{signed(-s.partner - s.fund)}</td><td /></tr>}
              {s.tax >= 1 && !s.deferred && !book.toFund && <tr><td>Tax</td><td className="n">{signed(-s.tax)}</td><td /></tr>}
            </tbody>
            <tfoot><tr><td>{book.toFund ? fundName(game) : "Yours"}</td><td className={"n" + (sell < 0 ? " pf-bad" : "")}>{signed(sell)}</td><td className={"n" + (kept < 0 ? " pf-bad" : "")}>{signed(kept)}</td></tr></tfoot>
          </table>
          {shared && <div className="pf-fx-note">Sell is {book.toFund ? "the fund's" : "your"} share. Hold is the whole of every building.</div>}
          {mult}
        </>
      ))}
      {!hold && mult && row("hold", "Return on your equity", `${back!.mult.toFixed(2)}x${at}`, () => mult)}
      {row("costs", s.loan >= 1 ? "Loans, costs and tax" : "Costs and tax", usd(s.costs + s.loan + s.owed + (s.deferred ? 0 : s.tax)) + at, () => <CostLines game={game} book={book} />)}
      {row("buyers", "What buyers pay", cap > 0 ? `${cap.toFixed(2)}% cap${r.mkt !== null ? `, market ${r.mkt.toFixed(2)}%` : ""}` : "No income", () => (
        <Kv rows={[
          [<><Gloss term="going-in cap">Going-in cap</Gloss> at {usd(price)}</>, capWords(cap)],
          ...(asks && capAsk > 0 ? [[`At your asking price of ${usd(ask)}`, `${capAsk.toFixed(2)}%`] as KvRow] : []),
          ["NOI, taxes reset at sale", usd((cap / 100) * price)],
          ...(r.leased ? [["Leased", pc0(r.leased.leased / r.leased.all)] as KvRow] : []),
          ["Appraised one at a time", usd(q.sumOfParts)],
          ...q.why.map((w): KvRow => [w.label, pctSigned(w.pct, 1), w.pct < 0 ? "pf-bad" : ""]),
          ["Likely package price", `${usd(q.indicative)}, ${against(q.indicative, q.sumOfParts, "appraisals")}`],
          ["Buyers who can pay it", String(q.depth), q.depth <= 1 ? "pf-bad" : ""],
          ...(r.cost > 0 ? [["Your cost", `${usd(r.cost)}, ${against(price, r.cost, "cost")}${at}`, price < r.cost ? "pf-bad" : ""] as KvRow] : []),
        ]} />
      ))}
      <LeaseRow row={row} game={game} deeds={r.deeds} />
    </>
  );
}

/** Costs and tax, line by line, down to what reaches you, and the same for each building. */
export function CostLines({ game, book: b }: { game: GameState; book: PortfolioSettlement }) {
  const s = splitOf(b), net = packageNet(b), forgiven = b.legs.reduce((n, l) => n + l.forgiven, 0);
  const rows = ([
    ["Price", b.price], ["Selling costs", -s.costs], ["Loan payoffs", -b.loanPayoff], ["Prepayment penalties", -b.breakFee - b.facilityPen], ["Lenders' profit share", -b.kick],
    ["Portfolio loan release premium", -b.release], ["Portfolio loan repaid in full", b.facilityPen - b.facilityDue], ["Tenant deposits", -b.deposits], ["Unpaid leasing bills", -b.bills],
    ["Investors' share", -b.investors], [`${fundName(game)}'s share`, -s.fund], ["Partner's share", -s.partner], [`Tax on ${usd(s.gain)} gain`, s.deferred || b.toFund ? 0 : -s.tax],
  ] as [string, number][]).filter(([, v]) => Math.abs(v) >= 1);
  return (
    <>
      <table className="tb">
        <tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td className="n">{signed(v)}</td></tr>)}</tbody>
        <tfoot><tr><td>{net < 0 ? "Owed at closing" : `Net to ${b.toFund ? fundName(game) : "you"}`}</td><td className={"n" + (net < 0 ? " pf-bad" : "")}>{usd(Math.abs(net))}</td></tr></tfoot>
      </table>
      {(s.deferred || b.toFund) && s.tax >= 1 && <div className="pf-fx-note">{taxLine(b)}.</div>}
      {b.facilityDue > 0 && <div className="pf-fx-note">Leaves fewer than {FACILITY_MIN_ASSETS} buildings in the portfolio loan, so it is repaid in full at closing.</div>}
      {forgiven >= 1 && <div className="pf-fx-note">Lender writes off {usd(forgiven)}.</div>}
      {b.toFund && <FundPayout game={game} sale={b.netToYou} />}
      <LegList book={b} />
    </>
  );
}

/**
 * WHICH BUILDINGS ARE BEING BOUGHT, AND WHAT EACH ONE PAYS YOU.
 *
 * A bundle used to be a count — "6 buildings, one ticket" — on both the card
 * that stops the screen and the desk behind it, so the one thing a seller has
 * to know before signing (which deeds leave, and what each returns after its
 * own mortgage, release and tax) could not be read anywhere. Every number here
 * comes off `portfolioSettlement`, which is the schedule the close itself
 * runs: there is no second waterfall on this page.
 */
function LegList({ book }: { book: PortfolioSettlement }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const all: { k: string; f: (l: PortfolioSettlement["legs"][number]) => number }[] = [
    { k: "Selling costs", f: (l) => l.price - l.net },
    { k: "Loan payoff", f: (l) => l.loanPayoff },
    { k: "Facility release", f: (l) => l.release },
    { k: "Loan charges", f: (l) => l.kick + l.breakFee },
    { k: "Investors", f: (l) => l.investors },
    { k: "Partners", f: (l) => l.partner + l.coFund },
    { k: "Deposits, bills", f: (l) => l.deposits + l.bills },
  ];
  // only the deductions this package has
  const cols = all.filter((c) => book.legs.some((l) => c.f(l) > 0));
  return (
    <div className="tb-scroll" style={{ marginTop: 12 }}>
      <table className="tb">
        <thead><tr><th>Property</th><th>Type</th><th className="n">Price</th>{cols.map((c) => <th key={c.k} className="n">{c.k}</th>)}<th className="n">Net to {book.toFund ? "fund" : "you"}</th></tr></thead>
        <tbody>
          {book.legs.map((l) => {
            const rec = resolveRec(parcels, game, l.bbl);
            const net = l.toSeller - l.investors - l.coFund - l.deposits - l.bills;
            return (
              <tr key={l.bbl}>
                <td><button type="button" className="tb-link" onClick={() => useStore.getState().focus(l.bbl, true)}>{l.address}</button></td>
                <td>{rec ? useLabel(rec) : l.cls}</td>
                <td className="n">{usd(l.price)}</td>
                {cols.map((c) => <td key={c.k} className="n">{c.f(l) ? usd(c.f(l)) : ""}</td>)}
                <td className={"n" + (net < 0 ? " neg" : "")}>{usd(net)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const ROLL = 12;
function LeaseRow({ row, game, deeds }: { row: Row; game: GameState; deeds: Deed[] }) {
  const [all, setAll] = useState(false);
  const roll = deeds.flatMap((d) => d.h.tenants.map((t, i) => ({ t, d, key: `${d.bbl}:${i}` }))).sort((a, b) => b.t.rentPsf * b.t.sf - a.t.rentPsf * a.t.sf);
  if (!roll.length) return null;
  return row("roll", "Rent roll", `${roll.length} lease${roll.length === 1 ? "" : "s"}, ${usd(roll.reduce((n, x) => n + x.t.rentPsf * x.t.sf, 0))} a year`, () => (
    <>
      <table className="tb">
        <thead><tr><th>Tenant</th><th>Building</th><th className="n">sf</th><th className="n">$/sf</th><th className="n">Ends</th></tr></thead>
        <tbody>
          {(all ? roll : roll.slice(0, ROLL)).map(({ t, d, key }) => (
            <tr key={key}><td>{t.name}</td><td>{d.rec.address}</td><td className="n">{t.sf.toLocaleString("en-US")}</td><td className="n">${t.rentPsf.toFixed(2)}</td>
              <td className={"n" + (t.endM - game.month <= 12 ? " warn" : "")}>{monthLabel(t.endM)}</td></tr>
          ))}
        </tbody>
      </table>
      {roll.length > ROLL && <Acts><button type="button" className="btn btn-sm" onClick={() => setAll(!all)}>{all ? `Show the largest ${ROLL}` : `Show all ${roll.length}`}</button></Acts>}
    </>
  ));
}

/** The price on a ruler: the appraisals added up under it, the asking price, what a broker expects and any bid over it. */
function PriceRuler({ q, r, ask, setAsk, marks = [], limits, others, book, says }: {
  q: PortfolioQuote; r: Read; ask: number; setAsk?: (n: number) => void; marks?: Mark[]; limits?: Parameters<typeof Ruler>[0]["limits"];
  others?: Parameters<typeof Ruler>[0]["others"]; book: PortfolioSettlement; /** more lines under the asking price */ says?: string[];
}) {
  const mid = q.sumOfParts, step = nicePriceStep(mid), top = Math.max(0, ...marks.map((m) => m.v), ...(others ?? []).map((o) => o.v));
  const hi = Math.round(Math.max(mid * 2, q.indicative * 2, ask * 1.1, top * 1.12)), lo = Math.round(Math.min(mid * 0.6, q.indicative * 0.6, ...(ask > 0 ? [ask * 0.9] : []), ...marks.map((m) => m.v * 0.95)));
  // under this you pay in at closing: what the lenders and tenants are owed, over the share of a price that costs leave
  const s = splitOf(book), owe = (book.loanPayoff + book.breakFee + book.release + book.facilityDue + s.owed) / Math.max(0.01, 1 - s.costs / Math.max(1, book.price));
  const near = Math.abs(q.indicative - ask) / Math.max(1, hi - lo) < 0.03;
  return (
    <Ruler min={lo} max={hi} step={step} band={{ lo: r.lo, mid, hi: r.hi }} word="Appraisal" cheque={Math.round(owe)} limits={limits} others={others}
      marks={[
        ...(ask > 0 ? [{ id: "ask", v: ask, name: "Asking", kind: "ask" as const, set: setAsk, says }] : []),
        ...(near || marks.length ? [] : [{ id: "est", v: q.indicative, name: "Broker expects", kind: "est" as const }]),
        ...marks,
      ]}
      picks={setAsk && [{ at: q.indicative, k: "Broker expects" }, { at: mid * 0.92, k: "−8%" }, { at: mid, k: "Appraisal" }, { at: mid * 1.15, k: "+15%" }]} />
  );
}

/** The two columns, and what is in the package under them. */
const Desk = ({ bbls, left, right }: { bbls: string[]; left: ReactNode; right: ReactNode }) => (
  <>
    <div className="pf"><div className="pkg-desk"><div className="pkg-price">{left}</div><div className="pkg-side">{right}</div></div></div>
    <PackageBook bbls={bbls} />
  </>
);

/** A bid on the card that stops the screen: what its price leaves you, its cap rate, and each building in it. */
export function PackageCard({ live, q, price, book }: { live: Sale; q: PortfolioQuote; price: number; book: PortfolioSettlement }) {
  useNativeReads();
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels)!, r = useDeeds(game, parcels, live.bbls), cap = q.capAtAsk(price);
  return (
    <div className="pf pkg-card">
      <Kv rows={[
        ["Appraised value", `${usd(q.sumOfParts)}, this is ${against(price, q.sumOfParts, "it")}`],
        ...(cap > 0 ? [["Cap rate", `${cap.toFixed(2)}%${r.mkt !== null ? `, market ${r.mkt.toFixed(2)}%` : ""}`] as KvRow] : []),
      ]} />
      <CostLines game={game} book={book} />
    </div>
  );
}

/** Why nobody buys it: a firm buys the types it buys, so a package of several finds few that take every building. */
const nobody = (game: GameState, parcels: ParcelTable, bbls: string[]) =>
  new Set(bbls.map((b) => resolveRec(parcels, game, b)?.class)).size > 1
    ? "No firm buys the whole package today. Most buy one or two types of building, so one type finds more buyers."
    : "No firm can buy the whole package today. Fewer buildings bring more buyers.";

// ---------------------------------------------------------------- price it and list it

export function PackageList({ bbls, q, barred, notes, onListed }: {
  bbls: string[]; q: PortfolioQuote; /** it cannot be listed as it stands */ barred: boolean; /** what listing it does to your other sales, what stands in the way */ notes: ReactNode; onListed: () => void;
}) {
  useNativeReads();
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels)!;
  const row = useRows(`package:${bbls.join()}`), r = useDeeds(game, parcels, bbls);
  const mid = q.sumOfParts, step = nicePriceStep(mid);
  const [named, setAsk] = useState<number | null>(null), [mode, setMode] = useState<Mode>("marketed");
  const ask = named ?? Math.max(step, Math.round(q.indicative / step) * step);
  const I = useInstructions(undefined, ask, mid, ask);
  const book = portfolioSettlement(game, parcels, bbls, ask, mode), cap = q.capAtAsk(ask), qf = quietFeeRate(game);
  const fee = (m: Mode) => usd(Math.round(ask * (m === "marketed" ? 0.025 : qf)));
  return (
    <Desk bbls={bbls}
      left={<>
        <PriceRuler q={q} r={r} ask={ask} setAsk={setAsk} limits={I.limits} book={book} says={[cap > 0 ? `${cap.toFixed(2)}% cap rate` : "No income", netWords(game, book)]} />
        <Keep game={game} book={book} from="Asking price" />
      </>}
      right={<>
        <div className="pf-ans">
          <div className="pf-ans-h"><b>Asking price</b><span>{against(ask, mid, "appraisals")}</span></div>
          <PriceInput label="Asking price" value={ask} onChange={setAsk} min={step} max={Infinity} step={step} />
          <div className="pf-ans-h pf-ask-cap"><b>{cap > 0 ? <>{cap.toFixed(2)}% <Gloss term="cap rate">cap rate</Gloss></> : "No income"}</b><span>At the asking price{r.mkt !== null ? `, market ${r.mkt.toFixed(2)}%` : ""}</span></div>
          <div className={"pf-ans-note" + (q.indicative < mid * 0.95 ? " pf-warn" : "")}>Broker expects {usd(q.indicative)}, {against(q.indicative, mid, "appraisals")}</div>
          {r.cost > 0 && <div className="pf-ans-note">Your cost {usd(r.cost)}, asking {pctSigned(ask / r.cost - 1, 1)}</div>}
          <div className="pf-choices pf-two">
            <Choice on={mode === "marketed"} now={false} label="Marketed" right={`${fee("marketed")} fee`} blurb="Shown to every buyer." onPick={() => setMode("marketed")} />
            <Choice on={mode === "quiet"} now={false} label="Off market" right={qf <= 0.0001 ? "No fee" : `${fee("quiet")} fee`} blurb="One buyer at a time." onPick={() => setMode("quiet")} />
          </div>
          {q.depth <= 0 && <div className="pf-ans-note">{nobody(game, parcels, bbls)} It can stay for sale until one does.</div>}
          {notes}
          <Acts>
            <button type="button" className="btn btn-buy" disabled={barred || I.bad} onClick={async () => {
              await useStore.getState().sellPortfolio(bbls, ask, mode, I.ins ?? undefined);
              // (the picks survive a refusal)
              if (useStore.getState().game?.portfolioSale) onListed();
            }}>List {bbls.length} buildings at {usd(ask)}</button>
          </Acts>
        </div>
        <PackageRows row={row} game={game} parcels={parcels} q={q} r={r} book={book} ask={ask} />
        {row("limits", "Broker limits", I.says, () => I.body)}
      </>} />
  );
}

// ---------------------------------------------------------------- listed

/** A package for sale, with its bids if it has any. A buyer's own approach (`unsolicited`) has no asking price and no limits. */
export function PackageListed({ live, q, clear, order }: { live: Sale; q: PortfolioQuote; clear: () => void; /** show the counter order here: the page has none of its own */ order?: boolean }) {
  useNativeReads();
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels)!, st = useStore.getState();
  const row = useRows(`package:${live.bbls.join()}`), r = useDeeds(game, parcels, live.bbls);
  const mid = q.sumOfParts, step = nicePriceStep(mid), mode: Mode = live.mode ?? "marketed", inbound = !!live.unsolicited;
  const I = useInstructions(live.instructions, live.ask, mid, live.ask);
  const [box, setBox] = useState<number | null>(null);
  const settle = (px: number) => portfolioSettlement(game, parcels, live.bbls, px, live.mode);
  const ask = box ?? live.ask, cap = q.capAtAsk(ask), forMo = game.month - live.listedM, bids = live.bids ?? [];
  const signed1 = bids.find((b) => b.signedM !== undefined);
  const drop = () => { st.pullPortfolio(); clear(); };
  const price = box !== null ? (
    <div className="pf-askbox">
      <div className="pf-askbox-h"><b>New asking price</b><span className="pf-dim">{against(box, mid, "appraisals")}</span></div>
      <PriceInput label="New asking price" value={box} onChange={setBox} min={step} max={Infinity} step={step} />
      <div className="pf-amt-marks">
        {[{ k: "Broker expects", v: q.indicative }, { k: "−5%", v: live.ask * 0.95 }, { k: "−10%", v: live.ask * 0.9 }, { k: "+5%", v: live.ask * 1.05 }].map((m) => (
          <button key={m.k} type="button" className="pf-amt-mark" onClick={() => setBox(Math.round(m.v / step) * step)}>{m.k}</button>
        ))}
      </div>
      {/* (the engine's own 2%: actions/portfolio.rs reprice_portfolio) */}
      {box !== live.ask && (bids.length > 0 && box > live.ask * 1.02
        ? <div className="pf-fx-note pf-warn">{bids.length === 1 ? "Withdraws the open bid." : `Withdraws all ${bids.length} open bids.`}</div>
        : <div className="pf-fx-note">{box < live.ask ? "Draws offers, and signals a motivated seller." : "A higher ask loses buyers."}</div>)}
      <Acts>
        <button type="button" className="btn btn-sm btn-buy" disabled={box === live.ask} onClick={() => { st.repricePortfolioSale(box); setBox(null); }}>{box === live.ask ? "New price" : `${box < live.ask ? "Cut" : "Raise"} the price to ${usd(box)}`}</button>
        <button type="button" className="btn btn-sm" onClick={() => setBox(null)}>Cancel</button>
      </Acts>
    </div>
  ) : (
    <>
      <Acts>
        <button type="button" className="btn btn-sm" onClick={() => setBox(live.ask)}>Change price</button>
        <button type="button" className="btn btn-sm btn-sell" onClick={drop}>Delist</button>
      </Acts>
      {bids.length > 0 && <div className="pf-fx-note">{bids.length === 1 ? "Delisting loses the bid." : `Delisting loses the ${bids.length} bids.`}</div>}
    </>
  );
  const askRead = !inbound && <>
    <div className="pf-ans-h pf-ask-cap"><b>{cap > 0 ? `${cap.toFixed(2)}% cap rate` : "No income"}</b><span>At the asking price{r.mkt !== null ? `, market ${r.mkt.toFixed(2)}%` : ""}</span></div>
    <div className="pf-ans-note">{netWords(game, settle(ask))}, after loans, costs and tax</div>
    {!signed1 && price}
    {!signed1 && order && <CounterOrder />}
  </>;
  // (outside the row: a limit dragged on the ruler is not the broker's until it is saved)
  const limits = !inbound && !signed1 && <>
    {row("limits", "Broker limits", <>{I.says}{!I.same && <span className="pf-warn">, not saved</span>}</>, () => I.body)}
    {!I.same && <Acts><button type="button" className="btn btn-sm btn-buy" disabled={I.bad} onClick={() => st.setPackageInstructions(I.ins)}>{I.ins ? "Save limits" : "Remove limits"}</button></Acts>}
  </>;
  const head = (
    <div className="page-section-head">
      {signed1 ? `Package under contract, ${live.bbls.length} buildings` : inbound ? `Bid from ${bids[0]?.name ?? "a buyer"} for ${live.bbls.length} buildings`
        : `Package for sale, ${live.bbls.length} buildings, ${mode === "quiet" ? "off market" : "marketed"}, ${forMo < 1 ? "since this month" : `${forMo} mo`}`}
    </div>
  );
  if (signed1) {
    const book = settle(signed1.price);
    return (
      <div className="page-section">{head}
        <Desk bbls={live.bbls}
          left={<><PriceRuler q={q} r={r} ask={inbound ? 0 : live.ask} book={book} marks={[{ id: "hand", v: signed1.price, name: "Contract", kind: "offer", on: true }]} /><Keep game={game} book={book} from="Contract price" /></>}
          right={<>
            <div className="pf-ans">
              <div className="pf-ans-h"><b className={signed1.held ? "pf-bad" : ""}>{signed1.held ? "Closing failed" : "Under contract"}</b><span>{signed1.held ? `Buyer waits until ${monthLabel(signed1.signedM!)}` : `Closes ${monthLabel(signed1.signedM!)}`}</span></div>
              <div className="pf-ans-v" title={usdExact(signed1.price)}>{usd(signed1.price)}</div>
              {signed1.held && <div className="pf-ans-note pf-warn">{endStop(signed1.heldWhy ?? "It did not close on its date.")} If it fails again the sale ends.</div>}
              <div className="pf-ans-note">{signed1.name}, {against(signed1.price, mid, "appraisals")}. {netWords(game, book)} at closing.</div>
            </div>
            <PackageRows row={row} game={game} parcels={parcels} q={q} r={r} book={book} ask={live.ask} />
          </>} />
      </div>
    );
  }
  if (bids.length) return (
    <div className="page-section">{head}
      <PackageBids live={live} q={q} onDone={clear} trailing={inbound ? <button type="button" className="btn btn-sm" onClick={drop}>Decline</button> : null}>
        {({ price: px, name, book, pick }) => (
          <Desk bbls={live.bbls}
            left={<>
              <PriceRuler q={q} r={r} ask={inbound ? 0 : ask} limits={inbound ? [] : I.limits} book={book}
                marks={[{ id: "hand", v: px, name: name.startsWith("counter") ? "Counter" : "Bid", kind: name.startsWith("counter") ? "counter" : "bid", on: true }]}
                others={bids.filter((b) => b.price !== px).map((b) => ({ id: b.name, v: b.price, name: b.name, onPick: () => pick(b.name) }))} />
              <Keep game={game} book={book} from={name.charAt(0).toUpperCase() + name.slice(1)} />
            </>}
            right={<>{askRead && <div className="pf-ans">{askRead}</div>}
              <PackageRows row={row} game={game} parcels={parcels} q={q} r={r} book={book} ask={live.ask} />{limits}</>} />
        )}
      </PackageBids>
    </div>
  );
  const book = settle(ask);
  return (
    <div className="page-section">{head}
      <Desk bbls={live.bbls}
        left={<><PriceRuler q={q} r={r} ask={ask} limits={inbound ? [] : I.limits} book={book} /><Keep game={game} book={book} from={box !== null ? "New asking price" : "Asking price"} /></>}
        right={<>
          <div className="pf-ans">
            <div className="pf-ans-h"><b>{inbound ? "Bid expired" : "No bids yet"}</b><span>{inbound ? "" : `Asking ${usd(live.ask)}`}</span></div>
            {!inbound && <div className="pf-ans-note">{q.depth <= 0 ? `${nobody(game, parcels, live.bbls)} ` : live.ask > q.indicative * 1.05 ? "Asking price is above what the broker expects. " : ""}Broker expects {usd(q.indicative)}, {against(q.indicative, mid, "appraisals")}.</div>}
            {inbound ? <Acts><button type="button" className="btn btn-sm" onClick={drop}>Close</button></Acts> : askRead}
          </div>
          <PackageRows row={row} game={game} parcels={parcels} q={q} r={r} book={book} ask={live.ask} />
          {limits}
        </>} />
    </div>
  );
}
