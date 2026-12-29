import { Fragment, useState } from "react";
import { fundableNow } from "@/iface/gen/credit";
import { useStore } from "@/state/store";
import { districtLabel } from "@/iface/gen/mix";
import type { ParcelTable } from "@/data/types";
import { monthLabel, CONSTRUCTION_LENDER } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import { assetValue, netWorth, ownedHoldingValue, resolveRec, collateralAsIs } from "@/iface/gen/value";
import { PRODUCTS } from "@/shared/debt";
import { capitalRatio, lenderPressure } from "@/iface/gen/lenders";
import { noteBid } from "@/iface/gen/notes";
import { creditBookRoom } from "@/iface/gen/privateCredit";
import { privateBookFace, privateSleeveCapacity } from "@/iface/gen/privateCredit";
import { PRIVATE_CASH_RESERVE } from "@/shared/privateCredit";
import { firmShort } from "@/iface/gen/firm";
import { worthToday } from "@/ui/panels/broker";
import { assetGrade } from "@/iface/gen/rivals";
import { Gloss } from "@/ui/Glossary";
import { usd } from "@/ui/format";
import { ColumnsMenu, useColumns, type Choice } from "@/ui/kit/Columns";
import { useNativeReads } from "@/state/nativeReads";

type Note = NonNullable<GameState["notes"]>[number];

export type StatementRow = {
  bbl: string; borrower: string; yours: boolean; dev: boolean;
  klass: string; district: string;
  balance: number; rate: number; matM: number;
  origLtv: number | null; curLtv: number | null;
  status: string; bad: boolean;
};

export function bankStatement(game: GameState, parcels: ParcelTable, lenderName: string): StatementRow[] {
  const rows: StatementRow[] = [];
  for (const h of Object.values(game.holdings)) {
    if (!h.loan) continue;
    const holder = h.loan.holder ?? PRODUCTS.find((p) => p.id === h.loan!.product)?.lender;
    if (holder !== lenderName) continue;
    const rec = resolveRec(parcels, game, h.bbl);
    if (!rec) continue;
    const v = ownedHoldingValue(game, parcels, h);
    const w = game.workouts?.[h.bbl];
    rows.push({
      bbl: h.bbl, borrower: firmShort(game), yours: true, dev: false,
      klass: rec.class, district: districtLabel(rec),
      balance: h.loan.balance, rate: h.loan.ratePct, matM: h.loan.maturityM,
      origLtv: h.loan.origValue ? h.loan.principal / h.loan.origValue : null,
      curLtv: v > 0 ? h.loan.balance / v : null,
      status: w ? "workout" : h.loan.sweep ? "cash sweep" : game.month >= h.loan.maturityM ? "due" : "current",
      bad: !!w || !!h.loan.sweep,
    });
  }
  for (const x of Object.values(game.cityLoans ?? {})) {
    if (x.lender !== lenderName) continue;
    const rec = resolveRec(parcels, game, x.bbl);
    if (!rec) continue;
    const r = game.rivals?.find((z) => z.id === x.obligorId);
    const v = r ? assetValue(rec, game.econ, assetGrade(r, rec)) : 0;
    rows.push({
      bbl: x.bbl, borrower: r?.name ?? "", yours: false, dev: false,
      klass: x.klass, district: districtLabel(rec),
      // the share this lender keeps; the rest of a big loan was sold to banks out of town
      balance: x.balance * (x.share ?? 1), rate: x.ratePct, matM: x.maturityM,
      // the loan's own first balance is not kept: today's over the first value read below today's own figure
      origLtv: null,
      curLtv: v > 0 ? x.balance / v : null,
      status: x.status, bad: x.status !== "current",
    });
  }
  // The private owners' mortgages (streetLoans.ts) — a named family or
  // partnership, its building, its coupon, its balloon.
  for (const x of Object.values(game.streetLoans ?? {})) {
    if (x.lender !== lenderName) continue;
    const rec = resolveRec(parcels, game, x.bbl);
    if (!rec) continue;
    rows.push({
      bbl: x.bbl, borrower: x.holder, yours: false, dev: false,
      klass: x.klass, district: districtLabel(rec),
      // the share this lender keeps; the rest of a big loan was sold to banks out of town
      balance: x.balance * (x.share ?? 1), rate: x.ratePct, matM: x.maturityM,
      origLtv: null, curLtv: x.value > 0 ? x.balance / x.value : null,
      status: x.status === "default" ? `${x.arrearsMs} mo behind` : x.status, bad: x.status !== "current",
    });
  }
  {
    // Construction paper sits with whichever desk the developer picked at
    // groundbreak; older jobs and takeovers fall back to the regional.
    for (const d of Object.values(game.developments ?? {})) {
      if ((d.lender ?? CONSTRUCTION_LENDER) !== lenderName || d.loanBalance <= 0) continue;
      const rec = resolveRec(parcels, game, d.bbl);
      rows.push({
        bbl: d.bbl, borrower: firmShort(game), yours: true, dev: true,
        klass: "construction", district: rec ? districtLabel(rec) : "",
        balance: d.loanBalance, rate: d.ratePct ?? 0, matM: d.deliverM ?? game.month,
        origLtv: d.costTotal > 0 ? d.commitment / d.costTotal : null, curLtv: null,
        status: "construction", bad: false,
      });
    }
  }
  return rows.sort((a, b) => (a.yours !== b.yours ? (a.yours ? -1 : 1) : b.balance - a.balance));
}

/**
 * THE NOTE DESK.
 *
 * Everything that decides the price is on this screen: whose loan it is, how
 * levered they are, how much cash they have against the face, how long they
 * have been in trouble, and which desk is selling and why. The player is not
 * being asked to trust a percentage — they are being asked to disagree with
 * one, which is the only way a price can be a decision.
 */
/**
 * WHICH DESKS ARE CLOSE TO SELLING PAPER.
 *
 * `lenderPressure` is the exact quantity `tickNoteOffers` reads when it decides
 * whether a desk is a forced seller — impaired capital against the target its
 * own kind of institution runs at, or a receiver, which is a forced seller by
 * definition. Reading it here is the engine's own number, not a second copy of
 * it: a desk at the top of this table is where the next offer comes from.
 */
export function NoteSellers() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const all = [...(game.lenders ?? [])]
    .map((l) => ({ l, p: lenderPressure(l), cap: capitalRatio(l) }))
    .sort((a, b) => b.p - a.p);
  const [every, setEvery] = useState(false);
  if (!all.length) return null;
  const onSale = (name: string) => (game.noteOffers ?? []).filter((o) => o.lender === name).length;
  // a lender under no pressure sells nothing: those that may, then the rest on a click
  const near = all.filter(({ l, p }) => l.failedM !== undefined || p > 0.1 || onSale(l.name) > 0);
  const lenders = every ? all : near;
  return (
    <div>
      <div className="page-section">Likely sellers</div>
      {!lenders.length ? <div className="dim">None under pressure to sell</div> :
      <table className="tb">
        <thead><tr><th>Lender</th><th className="n">Capital ratio</th><th className="n">Pressure to sell, of 100</th><th>Outlook</th></tr></thead>
        <tbody>
          {lenders.map(({ l, p, cap }) => (
            <tr key={l.name}>
              <td>{l.name}</td>
              <td className="n">{l.book > 0 ? `${(100 * cap).toFixed(1)}%` : "No loans"}</td>
              <td className={"n" + (p > 0.5 ? " neg" : "")}>{(100 * p).toFixed(0)}</td>
              <td className={l.failedM !== undefined ? "neg" : ""}>{l.failedM !== undefined ? "Failed, loans being sold"
                : p > 0.7 ? "Likely, at a discount"
                  : p > 0.35 ? "Weakest loans first"
                    : p > 0.1 ? "At high prices only"
                      : "No forced sales"}{onSale(l.name) > 0 && l.failedM === undefined ? `, ${onSale(l.name)} for sale now` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>}
      {near.length < all.length && <button type="button" className="tb-link tb-more" onClick={() => setEvery(!every)}>{every ? "Show likely sellers" : `Show all ${all.length} lenders`}</button>}
    </div>
  );
}

/** The most of your net worth the engine lets you lend to one borrower (privatecredit.rs PRIVATE_OBLIGOR_NW). */
const ONE_BORROWER = 0.15;
/** Legal fee to foreclose, and what a borrower pays down when you ease its loan, as shares of what is owed (paper.rs). */
const FILE_COST = 0.02, EASE_PAYDOWN = 0.05;

const ASK_COLS: Choice[] = [{ id: "points", label: "Points", off: true }, { id: "worth", label: "Appraised today", off: true }, { id: "fee", label: "Fee", off: true }, { id: "int", label: "Interest/mo", off: true }];
const OFFER_COLS: Choice[] = [{ id: "of", label: "Of face", off: true }, { id: "rate", label: "Rate", off: true }, { id: "int", label: "Interest/mo", off: true },
  { id: "due", label: "Matures", off: true }, { id: "worth", label: "Appraised today", off: true }, { id: "asis", label: "As-is value", off: true }];

export function NotesPage() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const focus = useStore((s) => s.focus);
  const { takeNote, restructureNote, fileNote, offloadNote, fundPrivateAsk, declinePrivateAsk } = useStore.getState();
  const cols = useColumns("loan-requests", ASK_COLS), ocols = useColumns("loans-for-sale", OFFER_COLS);
  const offers = game.noteOffers ?? [];
  const asks = game.privateAsks ?? [];
  const notes = game.notes ?? [];
  const sleeve = privateSleeveCapacity(game, parcels);
  const bookFace = privateBookFace(game);
  const cash = Math.max(0, game.cash);
  const purse = fundableNow(game, parcels), loanRoom = creditBookRoom(game, parcels);
  const packages = (game.portfolios ?? []).filter((p) => !p.player).length;
  // the button that needs a second press, by loan
  const [asking, setAsking] = useState<{ id: string; what: "ease" | "foreclose" } | null>(null);
  /** Why a request cannot be funded, in the engine's own order; empty when it can. */
  const lendBlock = (a: NonNullable<typeof game.privateAsks>[number]): string => {
    if (game.cityLoans?.[a.bbl] || notes.some((n) => n.bbl === a.bbl)) return "Building already has a loan.";
    if (cash < a.face + PRIVATE_CASH_RESERVE) return `Needs ${usd(a.face + PRIVATE_CASH_RESERVE)} cash incl. reserve, have ${usd(cash)}.`;
    if (a.face > sleeve) return `Over your ${usd(sleeve)} limit.`;
    const lent = notes.filter((n) => n.privateOriginated && n.obligorId === a.rivalId).reduce((x, n) => x + n.face, 0);
    const room = Math.max(0, netWorth(game, parcels) * ONE_BORROWER - lent);
    return a.face > room ? `Over your ${usd(room)} limit for this borrower.` : "";
  };

  const place = (bbl: string, address: string) => <button type="button" className="tb-link" onClick={() => focus(bbl, true)}>{address}</button>;
  const sleeveBlock = (
    <>
      <div className="page-section">Loan requests</div>
      <div className="cap-note">Lending limit {usd(sleeve)}, cash only, {usd(PRIVATE_CASH_RESERVE)} reserve required.{bookFace > 0 ? ` Lent ${usd(bookFace)}.` : ""}</div>
      {asks.length === 0 ? <div className="dim">None</div> : (
        <>
          <div className="controls-row"><span className="controls-end"><ColumnsMenu of={cols} /></span></div>
          <div className="tb-scroll">
            <table className="tb">
              <thead><tr>
                <th>Building</th><th>Borrower</th><th className="n">Loan</th><th className="n">Rate</th>{cols.has("points") && <th className="n"><Gloss term="loan points">Points</Gloss></th>}<th className="n">Term</th>
                <th className="n"><Gloss term="LTV" /></th>{cols.has("worth") && <th className="n" title="Lender's appraisal, today">Appraised today</th>}{cols.has("fee") && <th className="n">Fee</th>}{cols.has("int") && <th className="n">Interest/mo</th>}<th>Answer by</th><th></th>
              </tr></thead>
              <tbody>
                {asks.map((a) => {
                  const block = lendBlock(a), worth = worthToday(game, parcels, a.bbl);
                  return (
                    <Fragment key={a.id}>
                      <tr className="cap-top">
                        <td>{place(a.bbl, a.address)}</td>
                        <td>{a.rivalName}</td>
                        <td className="n">{usd(a.face)}</td>
                        <td className="n">{a.ratePct.toFixed(2)}%</td>
                        {cols.has("points") && <td className="n">{(a.points * 100).toFixed(1).replace(/\.0$/, "")}</td>}
                        <td className="n">{a.termM} mo</td>
                        <td className="n">{worth > 0 ? `${((100 * a.face) / worth).toFixed(0)}%` : ""}</td>
                        {cols.has("worth") && <td className="n">{worth > 0 ? usd(worth) : ""}</td>}
                        {cols.has("fee") && <td className="n">{usd(a.face * a.points)}</td>}
                        {cols.has("int") && <td className="n">{usd((a.face * a.ratePct) / 1200)}</td>}
                        <td>{monthLabel(a.expiresM - 1)}</td>
                        <td><div className="btn-row">
                          <button className="btn btn-sm btn-buy" disabled={!!block} onClick={() => fundPrivateAsk(a.id)}>Lend {usd(a.face)}</button>
                          <button className="btn btn-sm" onClick={() => declinePrivateAsk(a.id)}>Decline</button>
                        </div></td>
                      </tr>
                      <tr className="cap-sub"><td colSpan={cols.n + 8}>{a.why}{block && <div className="neg">{block}</div>}</td></tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="cap-note">You can foreclose on a default. A borrower you decline will not ask again for 1 yr.</div>
        </>
      )}
    </>
  );

  /** The three things you can do about a loan you own, each with what it costs or brings. */
  const noteActions = (n: Note) => {
    const bid = noteBid(game, parcels, n);
    const r = game.rivals?.find((x) => x.id === n.obligorId);
    const down = Math.round(n.face * EASE_PAYDOWN), legal = Math.round(n.face * FILE_COST);
    const late = n.perf === "nonperforming";
    // the engine says no while the borrower is short of the 5%, so the button waits until they have it
    const cannotEase = !late || n.mods >= 1 ? "" : !r || r.failedM !== undefined ? "Borrower has failed"
      : r.cash <= down ? `Restructuring needs ${usd(down)} from the borrower, who has ${usd(Math.max(0, r.cash))}` : "";
    const cannotFile = late && purse < legal ? `Foreclosing costs ${usd(legal)}, you have ${usd(purse)}` : "";
    const ask = (what: "ease" | "foreclose") => setAsking((a) => (a?.id === n.id && a.what === what ? null : { id: n.id, what }));
    return (
      <>
        <div className="btn-row">
          {late && n.mods < 1 && <button className="btn btn-sm" disabled={!!cannotEase} onClick={() => ask("ease")}>Restructure</button>}
          {late && <button className="btn btn-sm" disabled={!!cannotFile} onClick={() => ask("foreclose")}>Foreclose</button>}
          <button className="btn btn-sm" disabled={!bid.buyer} onClick={() => offloadNote(n.id)}>{bid.buyer ? `Sell ${usd(bid.px)}` : "No buyer"}</button>
        </div>
        {(cannotEase || cannotFile) && <div className="debt-sub">{[cannotEase, cannotFile].filter(Boolean).join(". ")}</div>}
      </>
    );
  };
  const confirmRow = (n: Note) => {
    if (!asking || asking.id !== n.id || n.filedM !== undefined || n.perf !== "nonperforming") return null;
    const down = Math.round(n.face * EASE_PAYDOWN), legal = Math.round(n.face * FILE_COST);
    const ease = asking.what === "ease";
    return (
      <tr className="cap-static">
        <td colSpan={8}>
          {ease
            ? `Borrower pays ${usd(down)} now. Rate ${n.ratePct.toFixed(2)}% to ${Math.max(1, n.ratePct - 1.5).toFixed(2)}%, term extended 24 to 36 mo. Once per loan.`
            : `Legal fees ${usd(legal)} now. No income until a July sale, 4 to 23 mo out. You are repaid if a bid clears the debt, otherwise you take the building. The borrower can cure before the sale.`}
          <div className="btn-row" style={{ marginTop: 8, justifyContent: "flex-start" }}>
            <button className="btn btn-sm btn-buy" onClick={() => { setAsking(null); (ease ? restructureNote : fileNote)(n.id); }}>
              {ease ? "Restructure" : `Foreclose, pay ${usd(legal)}`}
            </button>
            <button className="btn btn-sm" onClick={() => setAsking(null)}>Cancel</button>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div>
      {packages > 0 && <div className="cap-note">
        <button className="linkish" onClick={() => useStore.getState().setPage("market")}>{packages} building portfolio{packages === 1 ? "" : "s"} for sale</button>
      </div>}

      {/* WHAT THE BADGE COUNTED, FIRST. An offer on the block was the last
          thing on the page — under an empty "Private asks" section and the
          table of which banks are under pressure. Asks lead when there are
          any; empty, they follow the paper for sale. */}
      {asks.length > 0 && sleeveBlock}
      <div className="page-section">Loans for sale</div>
      {offers.length === 0 && <div className="dim">None</div>}
      {/* WHO IS LIKELY TO SELL, ON THE DESK WHERE YOU WOULD BUY IT.
          The page used to say "watch the capital ratios on Research" and leave
          you to it — which is a fine sentence and a bad market. Nothing here is
          generated for the player's benefit and offers are episodic by design,
          so on most months this room is empty; a market that is empty and
          silent is indistinguishable from a market that is broken. This is the
          pressure the offer generator itself reads, so the player is watching
          the same gauge the engine is. */}
      {offers.length > 0 && <div className="controls-row"><span className="controls-end"><ColumnsMenu of={ocols} /></span></div>}
      {offers.length > 0 && <div className="tb-scroll">
        <table className="tb">
          <thead><tr>
            <th>Building</th><th>Status</th><th className="n">Owed</th><th className="n">Price</th>{ocols.has("of") && <th className="n">Of face</th>}{ocols.has("rate") && <th className="n">Rate</th>}{ocols.has("int") && <th className="n">Interest/mo</th>}{ocols.has("due") && <th className="n">Matures</th>}
            <th className="n"><Gloss term="LTV" /></th>{ocols.has("worth") && <th className="n" title="Lender's appraisal, today">Appraised today</th>}{ocols.has("asis") && <th className="n">As-is value</th>}<th className="n">Repayment odds</th><th>Answer by</th><th></th>
          </tr></thead>
          <tbody>
            {offers.map((o) => {
              const r = game.rivals?.find((x) => x.id === o.obligorId);
              const px = Math.round(o.face * o.askPct);
              const rec = resolveRec(parcels, game, o.bbl);
              const late = o.perf === "nonperforming";
              const worth = worthToday(game, parcels, o.bbl);
              // worn, and only as full as this owner's other buildings
              const asIs = rec ? collateralAsIs(rec, game.econ, r?.occ ?? 0.5) : 0;
              const block = purse < px ? `Needs ${usd(px)}, you have ${usd(purse)}.` : loanRoom < px ? `Over your ${usd(loanRoom)} limit for buying loans.` : "";
              const borrower = r && [
                (r.aum ?? 0) > 0 && `LTV ${(100 * r.debt / r.aum!).toFixed(0)}%`,
                `cash ${usd(Math.max(0, r.cash))}`,
                r.occ !== undefined && `${(r.occ * 100).toFixed(0)}% occupied`,
              ].filter(Boolean).join(", ");
              return (
                <Fragment key={o.id}>
                  <tr className="cap-top">
                    <td>{place(o.bbl, o.address)}</td>
                    <td className={late ? "neg" : ""}>{late ? "Not paying" : "Current"}</td>
                    <td className="n">{usd(o.face)}</td>
                    <td className="n"><b>{usd(px)}</b></td>
                    {ocols.has("of") && <td className="n">{(100 * o.askPct).toFixed(0)}%</td>}
                    {ocols.has("rate") && <td className="n">{o.ratePct.toFixed(2)}%</td>}
                    {ocols.has("int") && <td className="n">{late ? "" : usd((o.face * o.ratePct) / 1200)}</td>}
                    {ocols.has("due") && <td className="n">{late ? "" : monthLabel(o.maturityM)}</td>}
                    <td className="n">{worth > 0 ? `${((100 * o.face) / worth).toFixed(0)}%` : ""}</td>
                    {ocols.has("worth") && <td className="n">{usd(worth)}</td>}
                    {ocols.has("asis") && <td className="n">{rec && asIs < worth ? usd(asIs) : ""}</td>}
                    <td className={"n" + (o.cure < 0.15 ? " neg" : "")}>{(100 * o.cure).toFixed(0)}%</td>
                    <td>{monthLabel(o.expiresM - 1)}</td>
                    <td><div className="btn-row"><button className="btn btn-sm btn-buy" disabled={!!block} onClick={() => takeNote(o.id)}>Buy {usd(px)}</button></div></td>
                  </tr>
                  <tr className="cap-sub"><td colSpan={ocols.n + 8}>
                    {r && <div>Borrower {o.obligor}: {borrower}{(r.stressMs ?? 0) > 0 && <span className="neg">, {r.stressMs} mo behind</span>}</div>}
                    {o.why}
                    {block && <div className="neg">{block}</div>}
                  </td></tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
        <div className="cap-note">Foreclosure ends at a July sale, 4 to 23 mo after filing. No income until then.</div>
      </div>}

      <NoteSellers />
      {asks.length === 0 && sleeveBlock}

      <div className="page-section">Loans you own</div>
      {notes.length === 0 && <div className="dim">None</div>}
      {notes.length > 0 && (
        <div className="tb-scroll"><table className="tb">
          <thead>
            <tr>
              <th>Building</th><th>Borrower</th><th className="n">Owed</th><th className="n">You paid</th>
              <th className="n">Rate</th><th className="n">Received to date</th><th>Status</th><th></th>
            </tr>
          </thead>
          <tbody>
            {notes.map((n) => (
              <Fragment key={n.id}>
                <tr>
                  <td>{place(n.bbl, n.address)}{n.privateOriginated && <div className="debt-sub">Originated by you</div>}</td>
                  <td>{n.obligor}</td>
                  <td className="n">{usd(n.face)}</td>
                  <td className="n">{usd(n.basis)}</td>
                  <td className="n">{n.ratePct.toFixed(2)}%</td>
                  <td className="n">{n.collected > 0 ? usd(n.collected) : ""}</td>
                  <td className={n.perf === "nonperforming" ? "neg" : ""}>
                    {n.filedM !== undefined
                      ? n.saleM !== undefined ? `In foreclosure, sale ${monthLabel(n.saleM)}` : "In foreclosure"
                      : n.perf === "nonperforming"
                        ? "Not paying"
                        : `Current, matures ${monthLabel(n.maturityM)}`}
                  </td>
                  <td>{n.filedM === undefined && noteActions(n)}</td>
                </tr>
                {confirmRow(n)}
              </Fragment>
            ))}
          </tbody>
        </table></div>
      )}
      {(game.rivalNotes?.length ?? 0) > 0 && (
        <>
          <div className="page-section">Loans bought by competitors</div>
          <table className="tb">
            <thead><tr><th>Building</th><th>Lender</th><th className="n">Owed</th><th className="n">Forecloses</th></tr></thead>
            <tbody>
              {game.rivalNotes!.map((rn) => (
                <tr key={rn.bbl}>
                  <td>{place(rn.bbl, resolveRec(parcels, game, rn.bbl)?.address ?? rn.bbl)}</td>
                  <td>{rn.firm}</td><td className="n">{usd(rn.face)}</td><td className="n">{monthLabel(rn.takeM)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
