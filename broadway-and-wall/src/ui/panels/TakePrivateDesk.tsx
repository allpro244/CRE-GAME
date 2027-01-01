import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import { takePrivateParts, takePrivateQuote, takePrivateTerms } from "@/iface/gen/takeprivate";
import type { TakePrivateQuote, TakePrivateTerms } from "@/shared/types/engine/takeprivate";
import { productById } from "@/iface/gen/debt";
import { spendable } from "@/iface/gen/credit";
import { PRODUCTS } from "@/shared/debt";
import { usd, usdExact, sf } from "@/ui/format";
import { jobBuilt } from "@/shared/cityJobs";
import { standsAs } from "@/ui/panels/shared";
import { Gloss } from "@/ui/Glossary";
import { plain } from "@/ui/panels/markets/Today";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion, withReadStatus } from "@/iface/runtime";
import { settleReads } from "@/state/nativeReads";
import { labelOf } from "@/iface/gen/storyline";
import { DataTable, type Col } from "@/ui/kit/DataTable";
import { Facts } from "@/ui/Facts";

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

/** The firm whose desk opens unfolded, and how the list priced it: the one picked off the For sale list. */
let wanted: { id: string; how: "cash" | "debt" } | null = null;
/** Open a firm's page on the desk that buys it. */
export function openFirmToBuy(id: string): void { wanted = { id, how: "debt" }; useStore.getState().openFirm(id); }

export function TakePrivateDesk({ firmId }: { firmId: string }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const focus = useStore((s) => s.focus);
  const takePrivate = useStore((s) => s.takePrivate);
  const { value: q, pending: quoting } = useMemo(() => withReadStatus(() => takePrivateQuote(game, parcels, firmId)), [nativeReadsVersion(), game, parcels, firmId]);
  const [open, setOpen] = useState(() => wanted?.id === firmId);
  const [financing, setFinancing] = useState<"cash" | "debt">(() => (wanted?.id === firmId ? wanted.how : "debt"));
  const [offer, setOffer] = useState<number | null>(null);
  // WHAT WAS ASKED, NOT WHAT CAME BACK: the engine answers a moment after the click, and the answer kept from the click
  // itself was an empty one (price $0, nothing short, Buy live). So the terms are read again until they are this month's.
  const [asked, setAsked] = useState<string | null>(null);
  const [partsAsked, setPartsAsked] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const room = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (wanted?.id !== firmId) return;
    setFinancing(wanted.how);
    wanted = null;
    setOpen(true);
    const at = window.setTimeout(() => room.current?.scrollIntoView({ block: "start" }), 160);   // after the firm's own card is in view
    return () => window.clearTimeout(at);
  }, [firmId]);
  // a board that turned you down hears nothing less than its price for a while
  const shutM = q?.available && q.coolM ? q.coolM : null;
  const price = !q ? 0 : shutM ? q.ask : Math.min(offer ?? q.ask, q.ask);
  const keyOf = (how: "cash" | "debt") => `${game.month}:${firmId}:${how}:${price}`;
  const key = keyOf(financing);
  const wants = !!q && asked === key;
  const { value: read, pending } = useMemo(() => withReadStatus(() => (wants ? takePrivateTerms(game, parcels, q!, price, financing) : null)),
    [nativeReadsVersion(), game, parcels, key, wants]);
  const t = wants && !pending && !quoting ? read : null;
  // loans use up room on the line of credit, so all cash can close where they do not: say when it does
  const { value: inCash, pending: inCashLate } = useMemo(() => withReadStatus(() => (t && t.short > 0 && financing === "debt" ? takePrivateTerms(game, parcels, q!, price, "cash") : null)),
    [nativeReadsVersion(), game, parcels, t, price, financing]);
  // (a closing and a round of bids for each building, seconds on a large firm, so only when asked, like the terms)
  const wantsParts = !!q?.available && partsAsked === `${game.month}:${firmId}`;
  const { value: parts, pending: partsLate } = useMemo(() => withReadStatus(() => (wantsParts ? takePrivateParts(game, parcels, firmId) : null)),
    [nativeReadsVersion(), game, parcels, firmId, wantsParts]);
  const offers = wantsParts && !partsLate && parts && !parts.why ? parts : null;
  const bidOn = (bbl: string) => offers?.bids.find((b) => b.bbl === bbl)?.bid ?? 0;
  const unsold = offers && q ? q.deeds.filter((d) => !(bidOn(d.bbl) > 0)) : [];
  const cashCloses = !!inCash && !inCashLate && inCash.short <= 0;
  if (!q) return null;
  const bid = game.takePrivate?.bids?.find((b) => b.firmId === firmId);
  const lapsed = game.takePrivate?.lapsed?.find((b) => b.firmId === firmId);
  const built = (bbl: string) => { const j = game.cityJobs?.find((x) => x.bbl === bbl); return j ? Math.round(jobBuilt(j, game.month) * 100) : 0; };
  const approached = game.takePrivate?.offer?.firmId === firmId && game.month <= game.takePrivate.offer.expiresM;

  return (
    <div ref={room} onClick={(e) => e.stopPropagation()}>
      <button type="button" className="tb-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>Take private</span>
        <span>{q.available ? `${approached ? "Offered to you, " : ""}${usd(q.ask)}` : "Not available"}. <u>{open ? "Hide" : "Show"}</u></span>
      </button>
      {!q.available && <div className="neg" style={{ marginTop: 4 }}>{plain(q.why ?? "")}</div>}
      {bid && <div className="neg" style={{ marginTop: 4 }}>{bid.by} bid ${bid.price.toLocaleString("en-US")}. It closes next month unless you offer more.</div>}
      {lapsed && <div style={{ marginTop: 4 }}>{lapsed.by} withdrew its {usdExact(lapsed.price)} bid, {monthLabel(lapsed.m)}: {lapsed.why}.</div>}
      {open && (
        <div className="tb-group" style={{ marginTop: 12 }}>
          <table className="tb">
            <tbody>
              <tr><td>Situation</td><td className={"n" + (q.situation === "distressed" ? " neg" : "")}>{SIT_WORD[q.situation]}</td></tr>
              {q.situation !== "healthy" && <tr><td className="i" colSpan={2}>{plain(q.situationWhy)}</td></tr>}
              <tr><td>Value today, {q.deeds.length} propert{q.deeds.length === 1 ? "y" : "ies"}</td><td className="n">{usd(q.gross)}</td></tr>
              {q.deeds.some((d) => d.work) && <tr><td className="i">Its projects, counted at land and cost to date</td><td className="n">{usd(q.deeds.reduce((a, d) => a + (d.work ? d.value : 0), 0))}</td></tr>}
              {q.deeds.some((d) => d.work) && <tr><td className="i">What builders would pay for them now</td><td className="n">{usd(q.deeds.reduce((a, d) => a + (d.work?.sells ?? 0), 0))}</td></tr>}
              <tr><td><Gloss term="NOI">NOI</Gloss></td><td className="n">{usd(q.noi)}{q.gross > 0 ? `, ${((q.noi / q.gross) * 100).toFixed(1)}% cap` : ""}</td></tr>
              <tr><td>Debt, repaid at closing</td><td className="n">{usd(q.debt)}</td></tr>
              <tr><td>Cash, transfers to you</td><td className={"n" + (q.cash < 0 ? " neg" : "")}>{usd(q.cash)}</td></tr>
              <tr className="on"><td>Net worth at today's values</td><td className={"n" + (q.nav <= 0 ? " neg" : "")}>{usd(q.nav)}</td></tr>
              <tr className="on"><td>Asking price{q.ask > q.nav + 1000 ? ", above net worth" : q.ask < q.nav - 1000 ? ", below net worth" : ", at net worth"}</td><td className="n">{usd(q.ask)}</td></tr>
              <tr><td>Premium over value less debt</td><td className="n">{overWord(q.premium)}</td></tr>
              <tr><td>Asking price plus debt, less cash</td><td className="n">{usd(q.ask + q.debt - q.cash)}</td></tr>
              {q.listed > 0 && <tr><td className="i">Listed separately, {q.listed} of {q.deeds.length} properties</td><td className="n">{usd(q.listedAsk)}</td></tr>}
              {q.available && <tr><td>Net to its owners, sold individually at likely offers</td><td className="n">
                {offers ? usd(offers.net) : parts?.why && wantsParts ? <span className="neg">{plain(parts.why)}</span>
                  : <button type="button" className="tb-link" disabled={wantsParts} onClick={() => setPartsAsked(`${game.month}:${firmId}`)}>{wantsParts ? "Calculating" : "Calculate"}</button>}
              </td></tr>}
              {/* (a building nobody can buy today is not worth nothing: it is kept, so the line above leaves it out) */}
              {unsold.length > 0 && <tr><td className="i">Not counted, {unsold.length} building{unsold.length === 1 ? "" : "s"} with no buyer today, value</td><td className="n">{usd(unsold.reduce((a, d) => a + d.value, 0))}</td></tr>}
              {q.partsDue > 0 && <tr><td>Parts due</td><td className="n neg">{usd(q.partsDue)}</td></tr>}
            </tbody>
          </table>
          {Math.abs(q.bookMark - q.gross) > q.gross * 0.01 && <div className="tb-note">Valued building by building, today. The balance sheet uses January's appraisals, so the two differ.</div>}

          <div className="tb-scroll"><table className="tb">
            <thead>
              <tr><th>Building</th><th>Type</th><th className="n">Area</th><th className="n">Leased</th><th className="n">NOI</th><th className="n">Value</th>{offers && <th className="n">Likely offer</th>}</tr>
            </thead>
            <tbody>
              {q.deeds.slice(0, 12).map((d) => (
                <tr key={d.bbl}>
                  <td><button type="button" className="tb-link" onClick={() => focus(d.bbl, true)}>{d.address}</button></td>
                  <td>{d.work ? (d.work.stopped ? `Stopped, ${built(d.bbl)}% built` : `${built(d.bbl)}% built, opens ${monthLabel(d.work.opensM)}`) : standsAs(game, parcels, d.bbl)}</td>
                  <td className="n">{d.land ? "" : sf(d.sf)}</td>
                  <td className="n">{d.land ? "" : `${(d.occ * 100).toFixed(0)}%`}</td>
                  <td className="n">{d.land ? "" : usd(d.noi)}</td>
                  <td className="n">{usd(d.value)}</td>
                  {offers && <td className="n">{bidOn(d.bbl) > 0 ? usd(bidOn(d.bbl)) : "None"}</td>}
                </tr>
              ))}
              {q.deeds.length > 12 && (
                <tr><td colSpan={5}>{q.deeds.length - 12} more</td><td className="n">{usd(q.deeds.slice(12).reduce((a, d) => a + d.value, 0))}</td>{offers && <td className="n">{usd(q.deeds.slice(12).reduce((a, d) => a + bidOn(d.bbl), 0))}</td>}</tr>
              )}
            </tbody>
          </table></div>

          {q.available && (
            <>
              <div>
                <div className="btn-row" style={{ alignItems: "center", margin: 0 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    Your price
                    <input className="input" inputMode="numeric" disabled={!!shutM} value={`$${price.toLocaleString("en-US")}`}
                      onChange={(e) => setOffer(Number(e.target.value.replace(/\D/g, "")))} style={{ width: 140 }} />
                  </label>
                  <select aria-label="Financing" value={financing} onChange={(e) => setFinancing(e.target.value as "cash" | "debt")}>
                    <option value="debt">New loan on each building</option>
                    <option value="cash">All cash and available credit</option>
                  </select>
                  <button className="btn" disabled={quoting || (wants && !t)} onClick={() => setAsked(key)}>
                    {wants && !t ? "Calculating" : "Calculate terms"}
                  </button>
                </div>
                <div className="tb-more">{usd(q.ask)} is accepted. {shutM ? `The board turned you down: no lower offers before ${monthLabel(shutM)}.` : `On a lower offer a competitor may bid more, or the board may refuse: no lower offers for 1 yr, 2 yr below ${usd(q.ask * 0.9)}.`}</div>
              </div>
              {t && <TermsSheet game={game} t={t} asksLoans={financing === "debt"} />}
              {t && (game.exchanges ?? []).length > 0 && <div className="tb-note">Buying a firm does not count toward your 1031 exchange. Buildings bought one by one do.</div>}
              {t && (
                <div className="btn-row" style={{ margin: 0, alignItems: "center" }}>
                  <button className="btn btn-buy" disabled={t.short > 0 || !!t.blocked || busy} onClick={() => setConfirming(true)}>
                    {price < q.ask ? `Offer ${usd(price)}` : `Buy for ${usd(price)}`}
                  </button>
                  {t.blocked ? <span className="neg">{plain(t.blocked)}</span> : t.short > 0
                    ? cashCloses
                      ? <><span>Loans leave you short. All cash and credit needs {usd(inCash.need)}.</span>
                        <button type="button" className="btn" onClick={() => { setFinancing("cash"); setAsked(keyOf("cash")); }}>Use all cash</button></>
                      : <span className="neg">Short {usd(t.short)}</span>
                    : price < q.ask ? <span className="neg">Below asking, may be refused</span> : null}
                </div>
              )}
              {t && confirming && t.short <= 0 && !t.blocked && (
                <BuyFirmConfirm name={q.name} price={price} buildings={q.deeds.length} t={t} under={price < q.ask}
                  onCancel={() => setConfirming(false)}
                  onConfirm={() => { setConfirming(false); setBusy(true); void Promise.resolve(takePrivate(firmId, price, financing)).finally(() => setBusy(false)); }} />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** The last look before a whole firm is bought: what it takes and what it leaves you. */
function BuyFirmConfirm({ name, price, buildings, t, under, onConfirm, onCancel }: {
  name: string; price: number; buildings: number; t: TakePrivateTerms; under: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <div className="modal-backdrop modal-layer-decision">
      <div className="modal" role="dialog" aria-modal="true">
        <div className="modal-title">{under ? "Offer" : "Buy firm for"} {usd(price)}</div>
        <div className="modal-sub">
          {name}, {buildings} propert{buildings === 1 ? "y" : "ies"}. {under ? "Below asking. Accepted, it cannot be undone. Refused, no lower offers for at least 1 yr. A competitor may bid more." : "This cannot be undone."}
        </div>
        <Facts rows={[
          ["Cash and credit needed", usd(t.need)],
          t.after && ["Your cash after closing", usd(t.after.cash), t.after.cash < 0.05 * t.purse ? "warn" : ""],
          t.after && t.after.line > 0 && ["Drawn on your line of credit", usd(t.after.line)],
          t.after && ["Cash and credit left", usd(t.after.left), t.after.left < 0.05 * t.purse ? "warn" : ""],
          t.loans > 0 && ["New mortgages", usd(t.loans)],
          t.jobs > 0 && [`Equity to finish ${t.jobs === 1 ? "1 project" : `${t.jobs} projects`}, due as built`, usd(t.toBuild)],
        ]} />
        <div className="modal-actions">
          <button className="btn btn-buy" onClick={onConfirm}>{under ? "Send offer" : "Buy firm"}</button>
          <button className="btn" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

interface SaleRow { id: string; name: string; kind: string; n: number; gross: number; debt: number; cash: number; ask: number; premium: number; need: number | null; /** Out of reach: the least it could take. */ least: number | null; short: boolean; how: "cash" | "debt" }

/** What each firm's closing takes, asked one firm at a time: each is a closing run on a copy, and a month waits behind it. */
const closings = new WeakMap<GameState, Map<string, { t: TakePrivateTerms; how: "cash" | "debt" }>>();

export const MOST_LENT = Math.max(...PRODUCTS.filter((p) => !p.mezz).map((p) => p.maxLTV));
/**
 * The least cash a firm could take: its price with the largest loan anyone writes on every building. A CLOSING IS RUN ONE BUILDING AT A TIME, so a firm of 100 buildings took a minute to answer, and asking all 104 of
 * a Great City froze the page for minutes and held the next month behind it. One plainly out of reach is not asked: its own page still does.
 */
export const leastNeed = (q: TakePrivateQuote) => (1 - MOST_LENT) * Math.max(0, q.ask - q.cash + q.debt);

/** Every firm whose owners would sell it whole today, the ones you can pay for first. */
export function FirmsForSale({ q: search = "", onOpen }: { q?: string; onOpen: (id: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const [, drawAgain] = useState(0);
  const { value: quotes, pending } = useMemo(() => withReadStatus(() => (game.rivals ?? []).filter((r) => r.failedM === undefined)
    .flatMap((r) => { const q = takePrivateQuote(game, parcels, r.id); return q?.available ? [{ q, kind: labelOf(game, r) }] : []; })),
  [nativeReadsVersion(), game, parcels]);
  const purse = spendable(game, parcels).total;
  let got = closings.get(game);
  if (!got) closings.set(game, got = new Map());
  const have = got;
  useEffect(() => {
    if (pending) return;
    let on = true;
    const live = () => on && useStore.getState().game === game;
    void (async () => {
      // the smallest first: what they need decides which are within reach
      for (const { q } of quotes.slice().sort((a, b) => a.q.ask - b.q.ask)) {
        if (have.has(q.firmId) || leastNeed(q) > purse) continue;
        const t = await settleReads(() => takePrivateTerms(game, parcels, q, q.ask, "debt"), live);
        if (!t) return;
        // (loans use up room on the line of credit: all cash may still go through)
        const c = t.short > 0 ? await settleReads(() => takePrivateTerms(game, parcels, q, q.ask, "cash"), live) : null;
        if (c === undefined) return;
        have.set(q.firmId, c && c.short <= 0 ? { t: c, how: "cash" } : { t, how: "debt" });
        if (on) drawAgain((n) => n + 1);
        await new Promise((r) => setTimeout(r));   // a click or a month between two firms is not kept waiting for them all
        if (!live()) return;
      }
    })();
    return () => { on = false; };
  }, [pending, game, parcels]);   // eslint-disable-line react-hooks/exhaustive-deps
  const needle = search.trim().toLowerCase();
  const rows: SaleRow[] = quotes.filter(({ q }) => !needle || q.name.toLowerCase().includes(needle)).map(({ q, kind }) => {
    const got = have.get(q.firmId), t = got?.t;
    return { id: q.firmId, name: q.name, kind, n: q.deeds.length, gross: q.gross, debt: q.debt, cash: q.cash, ask: q.ask, premium: Math.round((q.premium - 1) * 1000) / 1000 || 0, need: t ? t.need : null, least: t ? null : leastNeed(q) > purse ? leastNeed(q) : null, short: !!t && (t.short > 0 || !!t.blocked), how: got?.how ?? "debt" };
  });
  return (
    <DataTable id="firms-for-sale" cols={SALE_COLS} rows={rows} rowKey={(r) => r.id} initialSort={{ col: "need", dir: 1 }}
      empty={pending ? "Loading" : needle ? "No firm by that name" : "None"} onRow={(r) => { wanted = { id: r.id, how: r.how }; onOpen(r.id); }} />
  );
}
const SALE_COLS: Col<SaleRow>[] = [
  { id: "name", label: "Firm", get: (r) => r.name },
  { id: "kind", label: "Type", get: (r) => r.kind },
  { id: "n", label: "Properties", get: (r) => r.n, fmt: "n" },
  { id: "ask", label: "Asking", get: (r) => r.ask, fmt: "usd" },
  { id: "need", label: "Cash needed", title: "Cash and credit, with new loans where lenders offer them. Red: more than you have", get: (r) => r.need ?? r.least, fmt: "usd",
    cell: (r) => (r.need !== null ? usd(r.need) : r.least !== null ? "More than you have" : ""), tone: (r) => (r.short || r.least !== null ? "neg" : undefined) },
  { id: "gross", label: "Value today", title: "Value of its properties at today's market", get: (r) => r.gross, fmt: "usd" },
  { hidden: true, id: "debt", label: "Debt", title: "Repaid at closing", get: (r) => r.debt, fmt: "usd" },
  { hidden: true, id: "cash", label: "Its cash", title: "Transfers to you", get: (r) => r.cash, fmt: "usd" },
  { id: "premium", label: "Premium", title: "Asking price over value today less debt", get: (r) => r.premium, fmt: "pctd", hidden: true },
];

function TermsSheet({ game, t, asksLoans }: { game: GameState; t: TakePrivateTerms; asksLoans: boolean }) {
  useNativeReads();
  const desks = new Map<string, number>();
  const allCash = asksLoans ? t.legs.filter((l) => l.product === "cash").length : 0;
  // what the closing draws beyond the price, the costs and the tax, net of the loans and the deposits that come with the buildings
  const fees = t.blocked || t.loans <= 0 ? 0 : Math.round(t.need - t.toBuild + t.deposits - (t.realEstatePrice + t.closingCosts + t.transferTax + t.prepay - t.loans));
  for (const l of t.legs) if (l.principal > 0) desks.set(l.product, (desks.get(l.product) ?? 0) + l.principal);
  return (
    <table className="tb">
      <thead><tr><th>Terms, {monthLabel(game.month)}</th><th /></tr></thead>
      <tbody>
        <tr><td>Price, plus debt, less cash</td><td className="n">{usd(t.realEstatePrice)}</td></tr>
        <tr><td>Closing costs, 2%</td><td className="n">{usd(t.closingCosts)}</td></tr>
        <tr><td>Transfer tax, paid by buyer</td><td className="n">{usd(t.transferTax)}</td></tr>
        {t.prepay > 0 && <tr><td>Prepayment penalties on its loans</td><td className="n">{usd(t.prepay)}</td></tr>}
        <tr><td>New mortgages</td><td className="n">{t.loans > 0 ? usd(t.loans) : "None"}</td></tr>
        {[...desks.entries()].map(([id, amt]) => (
          <tr key={id}><td className="i">{productById(id).lender}</td><td className="n">{usd(amt)}</td></tr>
        ))}
        {t.loans > 0 && allCash > 0 && <tr><td className="i">No loan, paid in cash</td><td className="n">{allCash} of {t.legs.length} buildings</td></tr>}
        {fees > 0 && <tr><td>Loan fees and rate caps</td><td className="n">{usd(fees)}</td></tr>}
        {t.deposits > 0 && <tr><td>Tenant deposits received, repaid when they leave</td><td className="n">−{usd(t.deposits)}</td></tr>}
        <tr><td>Premium over value less debt</td><td className="n">{overWord(t.premium, 1)}</td></tr>
        {t.jobs > 0 && <tr><td>Equity to finish its {t.jobs === 1 ? "project" : `${t.jobs} projects`}, due as built</td><td className="n">{usd(t.toBuild)}</td></tr>}
        <tr className="on"><td>Cash and credit needed</td><td className={"n" + (t.short > 0 ? " neg" : "")}>{usd(t.need)}</td></tr>
        <tr><td>Cash and credit available</td><td className={"n" + (t.short > 0 ? " neg" : "")}>{usd(t.purse)}</td></tr>
        {t.after && t.after.left + t.need - t.toBuild - t.purse > 1000 && <tr><td className="i">Credit added by its buildings</td><td className="n">{usd(t.after.left + t.need - t.toBuild - t.purse)}</td></tr>}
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
