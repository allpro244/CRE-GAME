import { useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import { takePrivateQuote, takePrivateTerms } from "@/iface/gen/takeprivate";
import type { TakePrivateTerms } from "@/shared/types/engine/takeprivate";
import { productById } from "@/iface/gen/debt";
import { usd, sf } from "@/ui/format";
import { SECTOR_LABEL } from "@/shared/market";
import { Gloss } from "@/ui/Glossary";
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
  distressed: "In default",
  strained: "Under pressure",
  healthy: "Healthy",
} as const;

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
    <div onClick={(e) => e.stopPropagation()}>
      <button type="button" className="tb-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>Take private</span>
        <span>{q.available ? `${approached ? "Offered to you, " : ""}${usd(q.ask)}` : "Not available"}. <u>{open ? "Hide" : "Show"}</u></span>
      </button>
      {!q.available && <div className="neg" style={{ marginTop: 4 }}>{plain(q.why ?? "")}</div>}
      {open && (
        <div className="tb-group" style={{ marginTop: 12 }}>
          <table className="tb">
            <tbody>
              <tr><td>Situation</td><td className={"n" + (q.situation === "distressed" ? " neg" : "")}>{SIT_WORD[q.situation]}</td></tr>
              <tr><td>Appraised value, {q.deeds.length} propert{q.deeds.length === 1 ? "y" : "ies"}</td><td className="n">{usd(q.gross)}</td></tr>
              <tr><td><Gloss term="NOI">NOI</Gloss></td><td className="n">{usd(q.noi)}{q.gross > 0 ? `, ${((q.noi / q.gross) * 100).toFixed(1)}% cap` : ""}</td></tr>
              <tr><td>Debt, repaid at closing</td><td className="n">{usd(q.debt)}</td></tr>
              <tr><td>Cash, transfers to you</td><td className={"n" + (q.cash < 0 ? " neg" : "")}>{usd(q.cash)}</td></tr>
              <tr className="on"><td>Net worth</td><td className={"n" + (q.nav <= 0 ? " neg" : "")}>{usd(q.nav)}</td></tr>
              {q.keep > q.nav && <tr><td>Hold value to the firm</td><td className="n">{usd(q.keep)}</td></tr>}
              <tr className="on"><td>Asking price{q.keep > q.nav ? ", at hold value" : ", at net worth"}</td><td className="n">{usd(q.ask)}</td></tr>
              <tr><td>Premium over value less debt</td><td className="n">{overWord(q.premium)}</td></tr>
            </tbody>
          </table>
          {Math.abs(q.bookMark - q.gross) > q.gross * 0.01 && <div className="tb-note">Appraised building by building. The balance sheet uses averages, so the two differ.</div>}

          <div className="tb-scroll"><table className="tb">
            <thead>
              <tr><th>Building</th><th>Type</th><th className="n">Area</th><th className="n">Leased</th><th className="n">NOI</th><th className="n">Value</th></tr>
            </thead>
            <tbody>
              {q.deeds.slice(0, 12).map((d) => (
                <tr key={d.bbl}>
                  <td><button type="button" className="tb-link" onClick={() => focus(d.bbl, true)}>{d.address}</button></td>
                  <td>{d.land ? "Land" : SECTOR_LABEL[d.cls as keyof typeof SECTOR_LABEL] ?? d.cls}</td>
                  <td className="n">{d.land ? "" : sf(d.sf)}</td>
                  <td className="n">{d.land ? "" : `${(d.occ * 100).toFixed(0)}%`}</td>
                  <td className="n">{d.land ? "" : usd(d.noi)}</td>
                  <td className="n">{usd(d.value)}</td>
                </tr>
              ))}
              {q.deeds.length > 12 && (
                <tr><td colSpan={5}>{q.deeds.length - 12} more</td><td className="n">{usd(q.deeds.slice(12).reduce((a, d) => a + d.value, 0))}</td></tr>
              )}
            </tbody>
          </table></div>

          {q.available && (
            <>
              <div>
                <div className="btn-row" style={{ alignItems: "center", margin: 0 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    Your price
                    <input className="input" type="number" min={0} step={10000} value={price}
                      onChange={(e) => setOffer(Number(e.target.value))} style={{ width: 140 }} />
                  </label>
                  <select aria-label="Financing" value={financing} onChange={(e) => setFinancing(e.target.value as "cash" | "debt")}>
                    <option value="debt">New loan on each building</option>
                    <option value="cash">All cash and available credit</option>
                  </select>
                  <button className="btn" onClick={() => setTerms({ key, t: takePrivateTerms(game, parcels, q, price, financing) })}>
                    Calculate terms
                  </button>
                </div>
                <div className="tb-more">{usd(q.ask)} or more is accepted. Below it, no talks for 1 yr. Below {usd(q.ask * 0.9)}, 2 yr.</div>
              </div>
              {t && <TermsSheet game={game} t={t} asksLoans={financing === "debt"} />}
              {t && (
                <div className="btn-row" style={{ margin: 0, alignItems: "center" }}>
                  <button className="btn btn-buy" disabled={t.short > 0}
                    onClick={() => takePrivate(firmId, price, financing)}>
                    {price < q.ask ? `Offer ${usd(price)}` : `Buy for ${usd(price)}`}
                  </button>
                  {t.short > 0
                    ? <span className="neg">Short {usd(t.short)}</span>
                    : price < q.ask ? <span className="neg">Below asking, will be refused</span> : null}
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
    <table className="tb">
      <thead><tr><th>Terms, {monthLabel(game.month)}</th><th /></tr></thead>
      <tbody>
        <tr><td>Price, plus debt, less cash</td><td className="n">{usd(t.realEstatePrice)}</td></tr>
        <tr><td>Closing costs, 2%</td><td className="n">{usd(t.closingCosts)}</td></tr>
        <tr><td>Transfer tax, paid by buyer</td><td className="n">{usd(t.transferTax)}</td></tr>
        <tr><td>New mortgages</td><td className="n">{t.loans > 0 ? usd(t.loans) : asksLoans && t.short > 0 ? (withLoan > 0 ? `Counted on ${withLoan} of ${t.legs.length}, rest all cash` : "None while short") : "None"}</td></tr>
        {[...desks.entries()].map(([id, amt]) => (
          <tr key={id}><td className="i">{productById(id).lender}</td><td className="n">{usd(amt)}</td></tr>
        ))}
        {fees > 0 && <tr><td>Loan fees and rate caps</td><td className="n">{usd(fees)}</td></tr>}
        <tr><td>Premium over value less debt</td><td className="n">{overWord(t.premium, 1)}</td></tr>
        <tr className="on"><td>Cash and credit needed</td><td className={"n" + (t.short > 0 ? " neg" : "")}>{usd(t.need)}</td></tr>
        <tr><td>Cash and credit available</td><td className={"n" + (t.short > 0 ? " neg" : "")}>{usd(t.purse)}</td></tr>
        <tr><td>Tenant deposits assumed, repaid when they leave</td><td className="n">{usd(t.deposits)}</td></tr>
      </tbody>
    </table>
  );
}

/** The firms you have bought whole. */
export function TakenPrivateRecord() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const done = game.takePrivate?.done ?? [];
  if (!done.length) return null;
  return (
    <div className="tb-scroll"><table className="tb" style={{ margin: "12px 0" }}>
      <thead>
        <tr>
          <th>Firms you acquired</th><th>Situation</th><th className="n">Closed</th><th className="n">Properties</th><th className="n">Value</th>
          <th className="n">Debt repaid</th><th className="n">Cash acquired</th><th className="n">Price</th>
          <th className="n">Premium over value less debt</th><th className="n">Closing costs</th><th className="n">New loans</th>
        </tr>
      </thead>
      <tbody>
        {[...done].reverse().map((d) => (
          <tr key={d.firmId + d.m}>
            <td>{d.name}</td>
            <td>{SIT_WORD[d.situation as keyof typeof SIT_WORD] ?? d.situation}</td>
            <td className="n">{monthLabel(d.m)}</td>
            <td className="n">{d.deeds}</td>
            <td className="n">{usd(d.gross)}</td>
            <td className="n">{usd(d.debtRetired)}</td>
            <td className="n">{usd(d.cashAcquired)}</td>
            <td className="n">{usd(d.equityPrice)}</td>
            <td className={"n" + (d.premium > 1 ? "" : " pos")}>{overWord(d.premium)}</td>
            <td className="n">{usd(d.closingCosts + d.transferTax)}</td>
            <td className="n">{usd(d.newLoans)}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}
