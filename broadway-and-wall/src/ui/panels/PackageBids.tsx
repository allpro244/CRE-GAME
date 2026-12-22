/**
 * THE BIDS ON A PACKAGE, answered where they are listed, as on a single building's Sale panel (file/Sale.tsx): every
 * bidder with its price, what it nets you and when it lapses. Pick one to accept or counter it.
 *
 * The desk (PortfolioPage, Deals) and the card that stops the screen (modals.tsx) both draw this. What they print below
 * it follows the price under study: the counter being written, else the picked bid.
 */
import { useState, type ReactNode } from "react";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import { monthLabel } from "@/shared/types";
import type { GameState, PortfolioQuote, PortfolioSettlement } from "@/shared/engineTypes";
import { portfolioSettlement } from "@/iface/gen/portfolio";
import { counterPriceBounds } from "@/ui/priceBounds";
import { overUnder } from "@/ui/advisor";
import { FirmLink } from "@/ui/FirmLink";
import { usd } from "@/ui/format";
import { CounterBox } from "@/ui/panels/file/Sale";

type Sale = NonNullable<GameState["portfolioSale"]>;

/** What a price leaves you, or the fund, once every deed has settled. */
const netWords = (b: PortfolioSettlement) =>
  b.netToYou < 0 ? `you pay in ${usd(-b.netToYou)}` : `${usd(b.netToYou)} to ${b.toFund ? "the fund" : "you"}`;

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
  return (
    <>
      <div className={"pf pkg-bids" + (inbound ? " pkg-in" : "")}>
        <div className="pkg-row pkg-cols">
          <span>Buyer</span><span>Bid</span>
          {!inbound && <span>Against your ask</span>}
          <span className={inbound ? undefined : "pkg-wide"} title="Against the buildings' appraised values, added up">Against appraisal</span>
          <span title="After selling costs, loans and tax due at closing">{book.toFund ? "Net to the fund" : "Net to you"}</span>
          <span>Answer by</span>
        </div>
        {bids.map((b) => {
          const on = b === picked, net = settle(b.price);
          return (
            <div key={b.name} className={"pf-bid" + (on ? " on" : "")}>
              <button type="button" className="pkg-row pkg-pick" aria-pressed={on} onClick={() => { setWho(b.name); setCounter(null); }}>
                <b title={b.name}>{b.name}{b.countered && <em>final price</em>}</b>
                <span>{usd(b.price)}</span>
                {!inbound && <span>{overUnder(b.price, live.ask)}</span>}
                <span className={inbound ? undefined : "pkg-wide"}>{overUnder(b.price, q.sumOfParts)}</span>
                <span className={net.netToYou < 0 ? "neg" : undefined}>{usd(net.netToYou)}</span>
                <span className={b.expiresM - game.month <= 1 ? "neg" : undefined}>{monthLabel(b.expiresM)}</span>
              </button>
              {on && (
                <div className="pf-bid-acts">
                  <button type="button" className="btn btn-sm btn-buy" onClick={() => { acceptPortfolio(b.name); onDone?.(); }}>
                    Accept {usd(b.price)} · {netWords(net)}
                  </button>
                  {!b.countered && (
                    <button type="button" className={"btn btn-sm" + (counterPx !== null ? " on" : "")} onClick={() => (counterPx === null ? start() : setCounter(null))}>
                      {counterPx === null ? "Counter…" : "Close counter"}
                    </button>
                  )}
                  <FirmLink name={b.name} id={b.firmId} />
                </div>
              )}
              {on && counterPx !== null && (
                <CounterBox to={b.name} their={b.price} ask={inbound ? undefined : live.ask} mid={q.sumOfParts} midName="appraised total"
                  value={counterPx} bounds={bounds} net={netWords(book)} rule="One counter to each buyer. They may come part of the way up, hold or leave."
                  onChange={write} onCancel={() => setCounter(null)}
                  onSend={() => { counterPortfolioBid(counterPx, b.name); setCounter(null); }} />
              )}
            </div>
          );
        })}
        <div className="pf-bid-acts pkg-all">{trailing}</div>
      </div>
      {children({ price, book, name: counterPx !== null ? `your counter of ${usd(price)}` : `${usd(price)} from ${picked.name}` })}
    </>
  );
}
