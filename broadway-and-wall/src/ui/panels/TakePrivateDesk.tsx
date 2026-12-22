import { useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import { takePrivateQuote, takePrivateTerms } from "@/iface/gen/takeprivate";
import type { TakePrivateQuote, TakePrivateTerms } from "@/shared/types/engine/takeprivate";
import { productById } from "@/iface/gen/debt";
import { usd, sf } from "@/ui/format";
import { SECTOR_LABEL } from "@/shared/market";
import { Row } from "@/ui/panels/shared";
import { plain } from "@/ui/panels/markets/Today";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

// THE ENTITY DESK. Buying a competitor whole — their book, their tenants and
// their cash, their paper paid off at the table. Everything on this card is
// engine output: the quote is `takePrivateQuote` (pure) and the closing terms
// are `takePrivateTerms`, which runs the closing on a copy — so the number
// under "cash you need" is the number the closing will draw, not an estimate
// of it. That run is a few hundred milliseconds on a big book, which is why it
// happens when you ask for it rather than on every keystroke.

const SIT_WORD = {
  distressed: "Behind on its loans",
  strained: "Under pressure to sell",
  healthy: "Healthy, with no need to sell",
} as const;

/** The two things the ask can be (the higher of them, takeprivate.rs), said as one. */
const askReason = (q: TakePrivateQuote) => (q.keep > q.nav
  ? "The price is what the buildings are worth to the firm if it keeps them, which is more than its net worth."
  : `The price is the firm's net worth.${q.situation === "healthy" ? "" : " It is in trouble, so it asks for nothing on top."}`);

/** What is paid on top of the buildings' value less the debt: "+4%", "−3%", "0%". */
const overWord = (premium: number, digits = 0) => {
  const v = Number(((premium - 1) * 100).toFixed(digits));
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}%`;
};

/** How many of the firm's buildings the terms count with no loan. */
const asCash = (t: TakePrivateTerms) => t.legs.filter((l) => l.product === "cash").length;

export function TakePrivateDesk({ firmId }: { firmId: string }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const focus = useStore((s) => s.focus);
  const takePrivate = useStore((s) => s.takePrivate);
  const q = useMemo(() => takePrivateQuote(game, parcels, firmId), [nativeReadsVersion(), game, parcels, firmId]);
  const [open, setOpen] = useState(false);
  const [financing, setFinancing] = useState<"cash" | "debt">("debt");
  const [offer, setOffer] = useState<number | null>(null);
  const [terms, setTerms] = useState<{ key: string; t: TakePrivateTerms } | null>(null);
  if (!q) return null;
  const price = Math.min(offer ?? q.ask, q.ask);
  const key = `${game.month}:${firmId}:${financing}:${price}:${Math.round(game.cash)}`;
  const t = terms?.key === key ? terms.t : null;
  const approached = game.takePrivate?.offer?.firmId === firmId && game.month <= game.takePrivate.offer.expiresM;

  return (
    <div style={{ margin: "8px 0", padding: "8px 10px", border: "1px solid rgba(43,37,26,0.15)", borderRadius: 4 }}>
      <div className="page-section" style={{ marginTop: 0, cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>
        {open ? "▾" : "▸"} Buy all of {q.name} (take it private){approached ? " · it has offered itself to you" : ""}
      </div>
      {!open ? (
        <div className="hint" style={{ margin: 0 }}>
          {q.available
            ? `Price ${usd(q.ask)} for ${q.deeds.length} building${q.deeds.length === 1 ? "" : "s"} and lots, its tenants and its cash. You also pay off its ${usd(q.debt)} of debt at the closing.`
            : plain(q.why ?? "")}
        </div>
      ) : (
        <div onClick={(e) => e.stopPropagation()}>
          <div className="grid" style={{ margin: "6px 0" }}>
            <Row k="Situation" v={SIT_WORD[q.situation]} bad={q.situation === "distressed"}
              title={plain(q.situationWhy)} />
            <Row k="Buildings and lots" v={`${q.deeds.length} · worth ${usd(q.gross)}`}
              title="The appraised value of each one, on its own leases and condition. The list is below." />
            <Row k="Net operating income" v={`${usd(q.noi)} a year${q.gross > 0 ? ` · ${((q.noi / q.gross) * 100).toFixed(1)}% yield` : ""}`}
              title="Rent collected, less running costs and property tax. The yield is that income as a share of what the buildings are worth." />
            <Row k="Debt, paid off at the closing" v={usd(q.debt)} title="Its lenders must be repaid when the firm changes hands. You take new loans, or pay cash." />
            <Row k="Its cash" v={usd(q.cash)} title={q.cash < 0 ? "Below zero: the firm has overdrawn, and you take that on" : "It becomes yours"} />
            <Row k="Net worth" v={usd(q.nav)} strong bad={q.nav <= 0} title="What the buildings are worth, less the debt, plus the cash (net asset value)" />
            {q.keep > q.nav && <Row k="Worth to them if they keep it" v={usd(q.keep)}
              title="The least the firm would take for each building on its own terms, less the debt, plus the cash" />}
            <Row k="Their price" v={usd(q.ask)} strong title="The least they accept for the whole firm" />
            <Row k="Price over the buildings less debt" v={overWord(q.premium)}
              title="The premium: what you pay on top of the buildings' value less the debt, with the cash counted dollar for dollar" />
          </div>
          <div className="hint">
            {askReason(q)}
            {Math.abs(q.bookMark - q.gross) > q.gross * 0.01 && " Each building is valued on its own here. The firm's balance sheet above uses averages, so the two can differ."}
          </div>

          <table className="tbl" style={{ margin: "6px 0" }}>
            <thead>
              <tr><th>Building</th><th>Type</th><th className="num">Area</th><th className="num">Let</th><th className="num">Net income a year</th><th className="num">Value</th></tr>
            </thead>
            <tbody>
              {q.deeds.slice(0, 12).map((d) => (
                <tr key={d.bbl} style={{ cursor: "pointer" }} onClick={() => focus(d.bbl, true)}>
                  <td>{d.address}</td>
                  <td className="dim">{d.land ? "Land" : SECTOR_LABEL[d.cls as keyof typeof SECTOR_LABEL] ?? d.cls}</td>
                  <td className="num">{d.land ? "—" : sf(d.sf)}</td>
                  <td className="num">{d.land ? "—" : `${(d.occ * 100).toFixed(0)}%`}</td>
                  <td className="num">{d.land ? "—" : usd(d.noi)}</td>
                  <td className="num">{usd(d.value)}</td>
                </tr>
              ))}
              {q.deeds.length > 12 && (
                <tr><td colSpan={6} className="dim">and {q.deeds.length - 12} more, worth {usd(q.deeds.slice(12).reduce((a, d) => a + d.value, 0))}</td></tr>
              )}
            </tbody>
          </table>

          {!q.available ? (
            <div className="hint" style={{ color: "var(--neg, #9b2c2c)" }}>{plain(q.why ?? "")}</div>
          ) : (
            <>
              <div className="btn-row" style={{ flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                <label className="dim" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  Your price
                  <input type="number" min={0} step={10000} value={price}
                    onChange={(e) => setOffer(Number(e.target.value))} style={{ width: 140 }} />
                </label>
                <label className="dim" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <select value={financing} onChange={(e) => setFinancing(e.target.value as "cash" | "debt")}>
                    <option value="debt">A new loan on each building, from its best lender</option>
                    <option value="cash">All cash, and your line of credit</option>
                  </select>
                </label>
                <button className="btn" onClick={() => setTerms({ key, t: takePrivateTerms(game, parcels, q, price, financing) })}>
                  Work out the cost
                </button>
              </div>
              <div className="hint">
                They accept {usd(q.ask)} or more. Offer less and they will not talk for a year, or for two years if you offer less than 90% of it.
              </div>
              {t && <TermsSheet game={game} t={t} asksLoans={financing === "debt"} />}
              {t && (
                <div className="btn-row" style={{ marginTop: 8, alignItems: "center" }}>
                  <button className="btn btn-buy" disabled={t.short > 0}
                    onClick={() => takePrivate(firmId, price, financing)}>
                    {price < q.ask ? `Offer ${usd(price)} for ${q.name}` : `Buy ${q.name} for ${usd(price)}`}
                  </button>
                  {t.short > 0
                    ? <span className="neg">Short {usd(t.short)}: you need {usd(t.need)}{financing === "debt" && asCash(t) > 0 ? `, with ${asCash(t)} of its ${t.legs.length} building${t.legs.length === 1 ? "" : "s"} counted as all cash,` : ""} and can raise {usd(t.purse)}.</span>
                    : price < q.ask ? <span className="neg">Below their price: they will refuse.</span> : null}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function TermsSheet({ game, t, asksLoans }: { game: GameState; t: TakePrivateTerms; asksLoans: boolean }) {
  useNativeReads();
  const desks = new Map<string, number>();
  // short, the engine counts the first deed the money does not reach with its loan, and the ones after it as cash
  const withLoan = t.legs.length - asCash(t);
  // what the closing draws beyond the price, the costs and the tax, net of the loans; short, the engine only estimates the need
  const fees = t.short > 0 || t.loans <= 0 ? 0 : Math.round(t.need - (t.realEstatePrice + t.closingCosts + t.transferTax - t.loans));
  for (const l of t.legs) if (l.principal > 0) desks.set(l.product, (desks.get(l.product) ?? 0) + l.principal);
  return (
    <div className="grid" style={{ margin: "8px 0" }}>
      <Row k="Price, plus its debt, less its cash" v={usd(t.realEstatePrice)}
        title="What the buildings cost you in all. It is split between them by value." />
      <Row k="Closing costs (2%)" v={usd(t.closingCosts)} />
      <Row k="Transfer tax" v={usd(t.transferTax)}
        title="The seller pays it when a building is sold. When a whole firm is sold, the buyer does." />
      <Row k="New mortgages" v={t.loans > 0 ? usd(t.loans) : asksLoans && t.short > 0 ? (withLoan > 0 ? `counted on ${withLoan} of ${t.legs.length} building${t.legs.length === 1 ? "" : "s"}` : "none counted while you are short") : "none, all cash"}
        title={asksLoans && t.short > 0 ? "The buildings close one at a time, each with its loan. The first one you cannot pay for is counted with its loan too, and the ones after it as all cash." : undefined} />
      {[...desks.entries()].map(([id, amt]) => (
        <Row key={id} k={`Loan from ${productById(id).lender}`} v={usd(amt)} />
      ))}
      {fees > 0 && <Row k="Loan fees" v={usd(fees)} title="What the lenders charge to make the new loans, with the rate cap a floating loan needs" />}
      <Row k="Price over the buildings less debt" v={overWord(t.premium, 1)} />
      <Row k="Cash and line of credit you need" v={usd(t.need)} strong bad={t.short > 0} />
      <Row k="Tenants' deposits you take over" v={usd(t.deposits)} title="You receive the money, and owe it back when each tenant leaves" />
      <Row k="You can raise today" v={usd(t.purse)} bad={t.short > 0} title="Your cash and what is left on your line of credit" />
      {t.short > 0 && <Row k="Short" v={usd(t.short)} bad strong />}
      <Row k="Worked out in" v={monthLabel(game.month)} />
    </div>
  );
}

/** The firms you have bought whole. */
export function TakenPrivateRecord() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const done = game.takePrivate?.done ?? [];
  if (!done.length) return null;
  return (
    <>
      <div className="page-section">Firms you have bought · {done.length}</div>
      <table className="tbl" style={{ marginBottom: 10 }}>
        <thead>
          <tr>
            <th>Firm</th><th>Bought</th><th className="num">Buildings</th><th className="num">Worth</th>
            <th className="num">Debt you paid off</th><th className="num">Cash you got</th><th className="num">Price</th>
            <th className="num" title="What you paid over the buildings' value less the debt">Over value less debt</th><th className="num">Closing costs</th><th className="num">New loans</th>
          </tr>
        </thead>
        <tbody>
          {[...done].reverse().map((d) => (
            <tr key={d.firmId + d.m}>
              <td>{d.name} <span className="dim">· {(SIT_WORD[d.situation as keyof typeof SIT_WORD] ?? d.situation).toLowerCase()}</span></td>
              <td className="dim">{monthLabel(d.m)}</td>
              <td className="num">{d.deeds}</td>
              <td className="num">{usd(d.gross)}</td>
              <td className="num">{usd(d.debtRetired)}</td>
              <td className="num">{usd(d.cashAcquired)}</td>
              <td className="num">{usd(d.equityPrice)}</td>
              <td className={"num" + (d.premium > 1 ? "" : " pos")}>{overWord(d.premium)}</td>
              <td className="num">{usd(d.closingCosts + d.transferTax)}</td>
              <td className="num">{usd(d.newLoans)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
