import type { Closing } from "@/ui/saleClose";
import { useState } from "react";
import { useStore } from "@/state/store";
import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { saleClosesIntoExchange, saleExchangeLadder } from "@/iface/gen/actions";
import { usd } from "@/ui/format";
import { Gloss } from "@/ui/Glossary";
import { Row } from "@/ui/panels/shared";

/** What puts the tax off after a sale (a 1031 exchange), in a sentence. Null when the sale opens none. */
export function exchangeLine(game: GameState, parcels: ParcelTable, h: Holding, price: number): string | null {
  const L = saleExchangeLadder(game, parcels, h, price);
  if (!L || !saleClosesIntoExchange(game, h, L.tax)) return null;
  return `You can put off the ${usd(L.tax)} tax by buying ${usd(L.minPrice)} of property by ${monthLabel(L.byM)}. Loans count. Buy less and part of it is due.`;
}

/** The same sentence on a desk, where there is room to name the rule. */
export function ExchangeNote({ line, className }: { line: string | null; className: string }) {
  if (!line) return null;
  return <div className={className}>{line} This is a <Gloss term="1031 exchange">1031 exchange</Gloss>, and it starts by itself.</div>;
}

/** Second beat before closing — irreversible, so ask once more in-game. */
export function SaleAcceptConfirm({
  address,
  price,
  close,
  exchangeNote,
  contract,
  onConfirm,
  onCancel,
}: {
  address: string;
  price: number;
  close: Closing;
  /** What puts the tax off, when this sale opens an exchange (exchangeLine). */
  exchangeNote?: string | null;
  /** Taking a bid off a list signs a contract; the buyer can still retrade before it closes (actions.ts acceptBid). */
  contract?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const net = close.you;
  return (
    <div className="modal-backdrop modal-layer-decision">
      <div className="modal" role="dialog" aria-modal="true">
        <div className="modal-kicker">Are you sure?</div>
        <div className="modal-title">{contract ? `Sign a contract at ${usd(price)}` : `Close at ${usd(price)}`}</div>
        <div className="modal-sub">
          {contract
            ? <>{address}. The buyer checks its numbers first. It may lower its price or withdraw. If it signs, the sale closes 2 months later.</>
            : <>{address}. This cannot be undone.</>}
        </div>
        <div className="grid">
          <Row k="Sale price" v={usd(price)} strong />
          {close.share > 0 && <Row k={close.fund < 0 ? `${close.name} pays` : `${close.name} gets`} v={usd(Math.abs(close.fund))} strong bad={close.fund < 0} />}
          <Row k={net < 0 ? (close.share >= 1 ? "Your tax" : "You pay in at closing") : contract ? "Cash to you if it closes at this price" : "Cash to you"} v={usd(Math.abs(net))} strong bad={net < 0 && close.share < 1} />
        </div>
        {exchangeNote && <div className="modal-sub">{exchangeNote}</div>}
        <div className="modal-actions">
          <button className="btn btn-buy" onClick={onConfirm}>
            {contract ? "Yes, sign the contract" : "Yes, close the sale"}
          </button>
          <button className="btn" data-esc onClick={onCancel}>Not yet</button>
        </div>
      </div>
    </div>
  );
}

/** Leaving a purchase under contract. The deposit is lost, so the button carries the amount and asks once. */
export function CancelPurchaseButton({ bbl, deposit }: { bbl: string; deposit: number }) {
  const [asking, setAsking] = useState(false);
  const address = useStore((s) => s.parcels?.[bbl]?.address) ?? "This property";
  const cancel = () => { setAsking(false); void useStore.getState().walkAway(bbl); };
  return (
    <>
      <button type="button" className="btn" onClick={deposit > 0 ? () => setAsking(true) : cancel}>
        Cancel{deposit > 0 ? `, forfeit ${usd(deposit)}` : " purchase"}
      </button>
      {asking && (
        <div className="modal-backdrop modal-layer-decision">
          <div className="modal" role="dialog" aria-modal="true">
            <div className="modal-kicker">Are you sure?</div>
            <div className="modal-title">Cancel this purchase</div>
            <div className="modal-sub">{address}. The seller keeps your {usd(deposit)} deposit. This cannot be undone.</div>
            <div className="modal-actions">
              <button className="btn btn-buy" onClick={cancel}>Yes, lose {usd(deposit)}</button>
              <button className="btn" data-esc onClick={() => setAsking(false)}>Keep the purchase</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
