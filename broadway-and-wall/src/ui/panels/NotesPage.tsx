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
import { appraisedAt } from "@/ui/panels/broker";
import { assetGrade } from "@/iface/gen/rivals";
import { usd } from "@/ui/format";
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
      bbl: x.bbl, borrower: r?.name ?? "—", yours: false, dev: false,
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
      status: x.status === "default" ? `${x.arrearsMs} month${x.arrearsMs === 1 ? "" : "s"} behind` : x.status, bad: x.status !== "current",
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
        klass: "construction", district: rec ? districtLabel(rec) : "—",
        balance: d.loanBalance, rate: d.ratePct ?? 0, matM: d.deliverM ?? game.month,
        origLtv: d.costTotal > 0 ? d.commitment / d.costTotal : null, curLtv: null,
        status: "construction", bad: false,
      });
    }
  }
  return rows.sort((a, b) => (a.yours !== b.yours ? (a.yours ? -1 : 1) : b.balance - a.balance));
}

/** Fifty years of capital ratio against the target, four numbers wide. */
export function CapSpark({ hist, target }: { hist?: number[]; target: number }) {
  if (!hist || hist.length < 2) return null;
  const w = 180, hgt = 34;
  const n = hist.length;
  const max = Math.max(target * 1.8, ...hist);
  const pts = hist.map((v, i) => `${((i / (n - 1)) * w).toFixed(1)},${(hgt - Math.min(1, v / max) * hgt).toFixed(1)}`).join(" ");
  const ty = hgt - Math.min(1, target / max) * hgt;
  return (
    <svg width={w} height={hgt} style={{ verticalAlign: "middle", overflow: "visible" }}>
      <line x1={0} y1={ty} x2={w} y2={ty} stroke="rgba(190,130,60,0.55)" strokeDasharray="3 2" />
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={1.2} opacity={0.85} />
    </svg>
  );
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
  const lenders = [...(game.lenders ?? [])]
    .map((l) => ({ l, p: lenderPressure(l), cap: capitalRatio(l) }))
    .sort((a, b) => b.p - a.p);
  if (!lenders.length) return null;
  return (
    <div>
      <div className="page-section">Banks that may sell loans</div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Bank</th>
            <th className="num" title="The bank's own money as a share of what it has lent. Low means it must raise cash">Capital</th>
            <th className="num" title="The higher this is, the sooner and cheaper it sells">Need to sell</th>
          </tr>
        </thead>
        <tbody>
          {lenders.map(({ l, p, cap }) => (
            <tr key={l.name}>
              <td>
                <div>{l.name}{l.failedM !== undefined ? <span className="neg"> · failed</span> : ""}</div>
                <div className="dim" style={{ fontSize: 11 }}>
                  {l.failedM !== undefined
                    ? "Its loans are being sold off"
                    : p > 0.7 ? "Short of capital, likely to sell cheaply"
                      : p > 0.35 ? "Under pressure, sells its weakest loans first"
                        : p > 0.1 ? "Comfortable, asks a high price"
                          : "Not selling"}
                </div>
              </td>
              <td className={"num " + (l.book > 0 ? "mono" : "dim")}>{l.book > 0 ? `${(100 * cap).toFixed(1)}%` : "no loans"}</td>
              <td className={"num mono" + (p > 0.5 ? " neg" : "")}>{(100 * p).toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The most of your net worth the engine lets you lend to one borrower (privatecredit.rs PRIVATE_OBLIGOR_NW). */
const ONE_BORROWER = 0.15;
/** Legal fee to foreclose, and what a borrower pays down when you ease its loan, as shares of what is owed (paper.rs). */
const FILE_COST = 0.02, EASE_PAYDOWN = 0.05;

export function NotesPage() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const focus = useStore((s) => s.focus);
  const { takeNote, restructureNote, fileNote, offloadNote, fundPrivateAsk, declinePrivateAsk } = useStore.getState();
  const offers = game.noteOffers ?? [];
  const asks = game.privateAsks ?? [];
  const notes = game.notes ?? [];
  const privateNotes = notes.filter((n) => n.privateOriginated);
  const sleeve = privateSleeveCapacity(game, parcels);
  const bookFace = privateBookFace(game);
  const cash = Math.max(0, game.cash);
  const purse = fundableNow(game, parcels), loanRoom = creditBookRoom(game, parcels);
  const packages = (game.portfolios ?? []).filter((p) => !p.player).length;
  // the button that needs a second press, by loan
  const [asking, setAsking] = useState<{ id: string; what: "ease" | "foreclose" } | null>(null);
  /** Why a request cannot be funded, in the engine's own order; empty when it can. */
  const lendBlock = (a: NonNullable<typeof game.privateAsks>[number]): string => {
    if (game.cityLoans?.[a.bbl] || notes.some((n) => n.bbl === a.bbl)) return "This building already has a loan on it.";
    if (cash < a.face + PRIVATE_CASH_RESERVE) return `Needs ${usd(a.face + PRIVATE_CASH_RESERVE)}: the loan, and the ${usd(PRIVATE_CASH_RESERVE)} you must keep. You have ${usd(cash)} in cash.`;
    if (a.face > sleeve) return `Your limit is ${usd(sleeve)}.`;
    const lent = notes.filter((n) => n.privateOriginated && n.obligorId === a.rivalId).reduce((x, n) => x + n.face, 0);
    const room = Math.max(0, netWorth(game, parcels) * ONE_BORROWER - lent);
    return a.face > room ? `Your limit for one borrower is ${usd(room)}.` : "";
  };

  const sleeveBlock = (
    <>
        <div className="page-section">Private lending requests</div>
        <div className="hint" style={{ marginBottom: 8 }}>
          You can lend up to <b className="mono">{usd(sleeve)}</b> more, from cash only, and must keep {usd(PRIVATE_CASH_RESERVE)} in the bank.
          {bookFace > 0 ? ` You have lent ${usd(bookFace)}.` : ""}
        </div>
        {asks.length === 0 && (
          <div className="hint" style={{ marginBottom: 10 }}>No requests this month. When a competitor asks to borrow, you have 2 months to answer.</div>
        )}
        {asks.map((a) => {
          const block = lendBlock(a), worth = appraisedAt(game, parcels, a.bbl);
          return (
            <div key={a.id} className="hint" style={{ marginBottom: 10 }}>
              <div style={{ cursor: "pointer" }} title="Show on map" onClick={() => focus(a.bbl, true)}>
                <strong>{a.address}</strong> · {a.rivalName} wants to borrow <b className="mono">{usd(a.face)}</b> for {a.termM} months at{" "}
                <b className="mono">{a.ratePct.toFixed(2)}%</b>, with a {(a.points * 100).toFixed(1).replace(/\.0$/, "")}% fee
              </div>
              <div className="dim" style={{ marginTop: 4 }}>{a.why}</div>
              <div style={{ marginTop: 4 }}>
                You lend {usd(a.face)}: <b className="mono">{usd(a.face * a.points)}</b> fee now, about <b className="mono">{usd((a.face * a.ratePct) / 1200)}</b> a month,
                and the {usd(a.face)} back after {a.termM} months.
              </div>
              <div className="dim" style={{ marginTop: 4 }}>
                {worth > 0 && <>The loan is {((100 * a.face) / worth).toFixed(0)}% of the building's appraised value, {usd(worth)}. </>}If they do not repay, you can foreclose on it.
              </div>
              <div className="btn-row" style={{ marginTop: 6, alignItems: "center" }}>
                <button className="btn" disabled={!!block} onClick={() => fundPrivateAsk(a.id)}>
                  Lend · {usd(a.face)}
                </button>
                <button className="btn" title="They do not ask you again for a year" onClick={() => declinePrivateAsk(a.id)}>Decline</button>
                {block && <span className="neg">{block}</span>}
                <span className="dim">Answer before {monthLabel(a.expiresM)}</span>
              </div>
            </div>
          );
        })}
        {privateNotes.length > 0 && (
          <div className="hint" style={{ marginBottom: 10 }}>
            Loans you made: {privateNotes.map((n) => `${n.address} (${usd(n.face)})`).join(" · ")}.
          </div>
        )}

    </>
  );

  /** The three things you can do about a loan you own, each with what it costs or brings. */
  const noteActions = (n: Note) => {
    const bid = noteBid(game, parcels, n);
    const r = game.rivals?.find((x) => x.id === n.obligorId);
    const down = Math.round(n.face * EASE_PAYDOWN), legal = Math.round(n.face * FILE_COST);
    const late = n.perf === "nonperforming";
    // the engine uses up the one try before it looks at the borrower's cash
    const cannotEase = !late || n.mods >= 1 ? "" : !r || r.failedM !== undefined ? "The borrower has failed"
      : r.cash <= down ? `Borrower needs ${usd(down)}, has ${usd(Math.max(0, r.cash))}` : "";
    const cannotFile = late && purse < legal ? `Needs ${usd(legal)}, you have ${usd(purse)}` : "";
    const ask = (what: "ease" | "foreclose") => setAsking((a) => (a?.id === n.id && a.what === what ? null : { id: n.id, what }));
    return (
      <>
        <span className="btn-row">
          {late && n.mods < 1 && <button className="btn-mini" disabled={!!cannotEase} onClick={() => ask("ease")}>Restructure</button>}
          {late && <button className="btn-mini" disabled={!!cannotFile} onClick={() => ask("foreclose")}>Foreclose · {usd(legal)} legal</button>}
          <button className="btn-mini" disabled={!bid.buyer}
            title={bid.buyer ? `${bid.buyer} pays you ${usd(bid.px)} now and takes over the loan` : "No firm wants this loan this month"}
            onClick={() => offloadNote(n.id)}>
            {bid.buyer ? `Sell · ${usd(bid.px)}` : "No buyer"}
          </button>
        </span>
        {(cannotEase || cannotFile) && <div className="dim" style={{ fontSize: 11 }}>{[cannotEase, cannotFile].filter(Boolean).join(". ")}</div>}
      </>
    );
  };
  const confirmRow = (n: Note) => {
    if (!asking || asking.id !== n.id || n.filedM !== undefined || n.perf !== "nonperforming") return null;
    const down = Math.round(n.face * EASE_PAYDOWN), legal = Math.round(n.face * FILE_COST);
    const ease = asking.what === "ease";
    return (
      <tr>
        <td colSpan={8} style={{ whiteSpace: "normal" }}>
          {ease
            ? <>The borrower pays you {usd(down)} now (5% of the loan). Its rate drops from {n.ratePct.toFixed(2)}% to {Math.max(1, n.ratePct - 1.5).toFixed(2)}%, and it has 24 to 36 more months to repay. You can do this once for a loan.</>
            : <>You pay {usd(legal)} in legal fees now, and the loan pays nothing while you wait. The building is sold at a July sale, 4 to 23 months away. If somebody bids more than you are owed, you are repaid; if not, you get the building. The borrower can still pay and keep it.</>}
          <div className="btn-row" style={{ marginTop: 6 }}>
            <button className="btn" onClick={() => { setAsking(null); (ease ? restructureNote : fileNote)(n.id); }}>
              {ease ? "Restructure the loan" : `Foreclose · pay ${usd(legal)}`}
            </button>
            <button className="btn" onClick={() => setAsking(null)}>Cancel</button>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div>
      <div className="hint" style={{ marginBottom: 8 }}>
        Buy loans from banks, or lend your own cash.
        {packages > 0 && <>{" "}
          <button className="news-link" onClick={() => useStore.getState().setPage("market")}>
            {packages} building package{packages === 1 ? "" : "s"} for sale →
          </button></>}
      </div>

      {/* WHAT THE BADGE COUNTED, FIRST. An offer on the block was the last
          thing on the page — under an empty "Private asks" section and the
          table of which banks are under pressure. Asks lead when there are
          any; empty, they follow the paper for sale. */}
      {asks.length > 0 && sleeveBlock}
      <div className="page-section">Loans for sale</div>
      {offers.length === 0 && (
        <div className="hint">None this month. Banks sell loans that have stopped paying, or any loan when they are short of capital.</div>
      )}
      {/* WHO IS LIKELY TO SELL, ON THE DESK WHERE YOU WOULD BUY IT.
          The page used to say "watch the capital ratios on Research" and leave
          you to it — which is a fine sentence and a bad market. Nothing here is
          generated for the player's benefit and offers are episodic by design,
          so on most months this room is empty; a market that is empty and
          silent is indistinguishable from a market that is broken. This is the
          pressure the offer generator itself reads, so the player is watching
          the same gauge the engine is. */}
      {offers.map((o) => {
        const r = game.rivals?.find((x) => x.id === o.obligorId);
        const px = Math.round(o.face * o.askPct);
        const rec = resolveRec(parcels, game, o.bbl);
        const late = o.perf === "nonperforming";
        const worth = appraisedAt(game, parcels, o.bbl);
        const asIs = rec ? collateralAsIs(rec, game.econ, r?.occ ?? 0.5) : 0;
        const block = purse < px ? `Needs ${usd(px)}, you have ${usd(purse)}.` : loanRoom < px ? `Your limit for buying loans is ${usd(loanRoom)}.` : "";
        return (
          <div key={o.id} className="hint" style={{ marginBottom: 10 }}>
            <div style={{ cursor: "pointer" }} title="Show on map" onClick={() => focus(o.bbl, true)}>
              <strong>{o.address}</strong> · {late ? <span className="neg">Not paying</span> : "Paying"} · owes {usd(o.face)}, for sale at{" "}
              <b className="mono">{usd(px)}</b> ({(100 * o.askPct).toFixed(0)}%)
            </div>
            <div className="dim" style={{ marginTop: 4 }}>{o.why}</div>
            {worth > 0 && <div style={{ marginTop: 4 }}>This loan is <b className="mono">{((100 * o.face) / worth).toFixed(0)}%</b> of the building's appraised value.</div>}
            <div style={{ marginTop: 4 }}>
              {late
                ? <>If repaid you get <b className="mono">{usd(o.face)}</b>.</>
                : <>It pays you <b className="mono">{usd((o.face * o.ratePct) / 1200)}</b> a month, then <b className="mono">{usd(o.face)}</b> in {monthLabel(o.maturityM)}.</>}
              {" "}If not, you can foreclose on a building appraised at <b className="mono">{usd(worth)}</b>.
            </div>
            {r && (
              <div style={{ marginTop: 4 }}>
                Borrower overall: <strong>{o.obligor}</strong>
                {(r.aum ?? 0) > 0 && <> owes {(100 * r.debt / r.aum!).toFixed(0)}% of what it owns</>}, has {usd(Math.max(0, r.cash))} in cash
                {(r.stressMs ?? 0) > 0 && <span className="neg">, {r.stressMs} month{r.stressMs === 1 ? "" : "s"} behind</span>}
                {r.occ !== undefined && <>, buildings {(r.occ * 100).toFixed(0)}% occupied</>}.
              </div>
            )}
            <div style={{ marginTop: 4 }} className={o.cure > 0.4 ? "" : "dim"}>
              Chance it is repaid: <b className="mono">{(100 * o.cure).toFixed(0)}%</b>
              {o.cure < 0.15 ? ". You would most likely end up with the building." : ""}
            </div>
            {rec && (
              <div className="dim" style={{ marginTop: 4 }}>
                {asIs < worth && <>If it is worn and only as full as this owner's other buildings, it is worth {usd(asIs)}.{" "}</>}
                Foreclosure ends at a July sale, 4 to 23 months after you file, and pays nothing until then.
              </div>
            )}
            <div className="btn-row" style={{ marginTop: 6, alignItems: "center" }}>
              <button className="btn" disabled={!!block} onClick={() => takeNote(o.id)}>
                Buy loan · {usd(px)}
              </button>
              {block && <span className="neg">{block}</span>}
              <span className="dim">Answer before {monthLabel(o.expiresM)}</span>
            </div>
          </div>
        );
      })}

      <NoteSellers />
      {asks.length === 0 && sleeveBlock}

      <div className="page-section">Loans you own</div>
      {notes.length === 0 && <div className="hint">None.</div>}
      {notes.length > 0 && (
        <table className="tbl">
          <thead>
            <tr>
              <th title="The building you can take if the loan is not repaid">Building</th><th>Borrower</th><th className="num">Owed</th><th className="num">You paid</th>
              <th className="num" title="Interest, a year">Rate</th><th className="num" title="Interest and fees so far">Received</th><th>Status</th><th></th>
            </tr>
          </thead>
          <tbody>
            {notes.map((n) => (
              <Fragment key={n.id}>
                <tr>
                  <td style={{ cursor: "pointer" }} title="Show on map" onClick={() => focus(n.bbl, true)}>{n.address}</td>
                  <td>{n.obligor}</td>
                  <td className="num">{usd(n.face)}</td>
                  <td className="num">{usd(n.basis)}</td>
                  <td className="num">{n.ratePct.toFixed(2)}%</td>
                  <td className="num">{n.collected > 0 ? usd(n.collected) : "—"}</td>
                  <td className={n.perf === "nonperforming" ? "neg" : "dim"}>
                    {n.filedM !== undefined
                      ? n.saleM !== undefined ? `Foreclosing, sale in ${monthLabel(n.saleM)}` : "Foreclosing"
                      : n.perf === "nonperforming"
                        ? "Not paying"
                        : `Paying, due ${monthLabel(n.maturityM)}`}
                  </td>
                  <td>{n.filedM === undefined && noteActions(n)}</td>
                </tr>
                {confirmRow(n)}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
      {(game.rivalNotes?.length ?? 0) > 0 && (
        <>
          <div className="page-section">Loans another firm bought</div>
          {game.rivalNotes!.map((rn) => (
            <div key={rn.bbl} className="hint" style={{ cursor: "pointer" }} title="Show on map" onClick={() => focus(rn.bbl, true)}>
              {resolveRec(parcels, game, rn.bbl)?.address ?? rn.bbl} · {rn.firm} {rn.takeM != null ? <>forecloses in {monthLabel(rn.takeM)}</> : <>is being paid</>}, owed {usd(rn.face)}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

