/**
 * THE BIDS ON A PACKAGE, answered where they are listed, as on a single building's Sale panel (file/Sale.tsx): every
 * bidder with its price, what it nets you and when it lapses. Pick one to accept or counter it.
 *
 * The desk (PortfolioPage, Deals) and the card that stops the screen (modals.tsx) both draw this. What they print below
 * it follows the price under study: the counter being written, else the picked bid.
 */
import { useState, type ReactNode } from "react";
import { useStore } from "@/state/store";
import { useCardWait, useNativeReads } from "@/state/nativeReads";
import { monthLabel } from "@/shared/types";
import type { GameState, PortfolioQuote, PortfolioSettlement } from "@/shared/engineTypes";
import { portfolioSettlement } from "@/iface/gen/portfolio";
import { counterPriceBounds } from "@/ui/priceBounds";
import { overUnder } from "@/ui/advisor";
import { fundName } from "@/ui/kit/Owner";
import { FirmLink } from "@/ui/FirmLink";
import { usd } from "@/ui/format";
import { SaleAcceptConfirm } from "@/ui/panels/SaleConfirm";
import { CounterBox } from "@/ui/panels/file/Sale";

type Sale = NonNullable<GameState["portfolioSale"]>;

/** What a price leaves you, or the fund, once every deed has settled. */
const netWords = (b: PortfolioSettlement) => (b.netToYou < 0 ? `you pay ${usd(-b.netToYou)}` : `net ${usd(b.netToYou)}${b.toFund ? " to the fund" : ""}`);

export function PackageBids({ live, q, trailing, onDone, children }: {
  live: Sale;
  q: PortfolioQuote;
  /** The answer to all of them at once: off the market, decline, decide later. */
  trailing: ReactNode;
  onDone?: () => void;
  /** The package at the price under study, and what to call that price. */
  children: (at: { price: number; name: string; book: PortfolioSettlement }) => ReactNode;
}) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const { counterPortfolioBid, acceptPortfolio } = useStore.getState();
  const [who, setWho] = useState<string | null>(null);
  // several buildings go for good: asked once more, as one building's sale is
  const [taking, setTaking] = useState<string | null>(null);
  const waits = useCardWait();
  // the counter being written, and to whom: if that buyer goes, so does the counter
  const [counter, setCounter] = useState<{ to: string; px: number } | null>(null);
  const bids = live.bids ?? [];
  // the bidder picked, by name (a raise reorders the list); the best one until you pick, or once yours has gone
  const picked = bids.find((b) => b.name === who) ?? bids[0];
  if (!picked) return null;
  const inbound = !!live.unsolicited;
  const settle = (price: number) => portfolioSettlement(game, parcels, live.bbls, price);
  const bounds = (() => {
    const b = counterPriceBounds(picked.price, q.sumOfParts);
    return { ...b, min: Math.max(b.min, picked.price + b.step) };
  })();
  const counterPx = counter?.to === picked.name && !picked.countered ? Math.max(bounds.min, counter.px) : null;
  const price = counterPx ?? picked.price;
  const book = settle(price);
  const write = (px: number) => { setWho(picked.name); setCounter({ to: picked.name, px }); };
  const start = () => write(Math.max(bounds.min, Math.round((picked.price * 1.05) / bounds.step) * bounds.step));
  const taken = bids.find((b) => b.name === taking);
  return (
    <>
      {taken && (() => {
        const s = settle(taken.price);
        return (
          <SaleAcceptConfirm address={`To ${taken.name}`} buildings={live.bbls.length} closeM={taken.closeM} price={taken.price} waiting={waits(`${taken.name}=${taken.price}`)}
            close={s.toFund ? { you: -s.tax, fund: s.netToYou, share: 1, name: fundName(game), tax: s.tax } : { you: s.netToYou, fund: 0, share: 0, name: "", tax: s.tax, deferred: true }}
            against={overUnder(taken.price, q.sumOfParts)}
            onCancel={() => setTaking(null)} onConfirm={() => { setTaking(null); acceptPortfolio(taken.name); onDone?.(); }} />
        );
      })()}
      <div className={"pf pkg-bids" + (inbound ? " pkg-in" : "")}>
        <div className="pkg-row pkg-cols">
          <span>Buyer</span><span>Bid</span>
          {!inbound && <span>Against asking</span>}
          <span className={inbound ? undefined : "pkg-wide"}>Against appraisal</span>
          <span>{book.toFund ? "Net to fund" : "Net proceeds"}</span>
          <span>Closes in</span>
          <span>Expires</span>
        </div>
        {bids.map((b) => {
          const on = b === picked, net = settle(b.price);
          return (
            <div key={b.name} className={"pf-bid" + (on ? " on" : "")}>
              <button type="button" className="pkg-row pkg-pick" aria-pressed={on} onClick={() => { setWho(b.name); setCounter(null); }}>
                <b>{b.name}{b.countered && <em>best and final</em>}</b>
                <span>{usd(b.price)}</span>
                {!inbound && <span>{overUnder(b.price, live.ask)}</span>}
                <span className={inbound ? undefined : "pkg-wide"}>{overUnder(b.price, q.sumOfParts)}</span>
                <span className={net.netToYou < 0 ? "neg" : undefined}>{usd(net.netToYou)}</span>
                <span>{b.closeM !== undefined && `${b.closeM} mo`}</span>
                <span className={b.expiresM - game.month <= 1 ? "neg" : undefined}>{monthLabel(b.expiresM)}</span>
              </button>
              {on && (
                <div className="pf-bid-acts">
                  <button type="button" className="btn btn-sm btn-buy" onClick={() => setTaking(b.name)}>
                    Accept {usd(b.price)}
                  </button>
                  {!b.countered && (
                    <button type="button" className={"btn btn-sm" + (counterPx !== null ? " on" : "")} onClick={() => (counterPx === null ? start() : setCounter(null))}>
                      {counterPx === null ? "Counter…" : "Cancel counter"}
                    </button>
                  )}
                  <FirmLink name={b.name} id={b.firmId} />
                </div>
              )}
              {on && counterPx !== null && (
                <CounterBox to={b.name} their={b.price} ask={inbound ? undefined : live.ask} mid={q.sumOfParts} midName="appraised value"
                  value={counterPx} bounds={bounds} net={netWords(book)} rule="One counter per buyer. They may raise, hold or leave."
                  onChange={write} onCancel={() => setCounter(null)}
                  onSend={() => { counterPortfolioBid(counterPx, b.name); setCounter(null); }} />
              )}
            </div>
          );
        })}
        <div className="pf-bid-acts pkg-all">{trailing}</div>
      </div>
      {children({ price, book, name: counterPx !== null ? `counter of ${usd(price)}` : `${usd(price)} from ${picked.name}` })}
    </>
  );
}
