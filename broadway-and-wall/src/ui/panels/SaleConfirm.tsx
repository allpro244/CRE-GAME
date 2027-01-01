import { closesIn, type Closing } from "@/ui/saleClose";
import { useState } from "react";
import { useStore } from "@/state/store";
import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { saleClosesIntoExchange, saleExchangeLadder } from "@/iface/gen/actions";
import { usd } from "@/ui/format";
import { Gloss } from "@/ui/Glossary";
import { Facts } from "@/ui/Facts";

/** What defers the tax after a sale (a 1031 exchange), with its deadline. Null when the sale opens none. */
export function exchangeLine(game: GameState, parcels: ParcelTable, h: Holding, price: number): string | null {
  const L = saleExchangeLadder(game, parcels, h, price);
  if (!L || !saleClosesIntoExchange(game, h, L.tax)) return null;
  return `1031 exchange: defers ${usd(L.tax)} of tax if you buy ${usd(L.minPrice)} of property within ${L.byM - game.month} mo of closing, debt included. Buy less and part is due.`;
}

/** The same line on a desk, with the term defined. */
export function ExchangeNote({ line, className }: { line: string | null; className: string }) {
  if (!line) return null;
  return <div className={className}><Gloss term="1031 exchange">1031 exchange</Gloss>{line.replace(/^1031 exchange/, "")}</div>;
}

/** `pricedM` for a bid: the month it was priced, if months have passed since. */
export const pricedBefore = (game: GameState, b: { read?: { m: number }; atM?: number } | undefined): number | undefined => {
  const m = b?.read?.m ?? b?.atM;
  return m !== undefined && m < game.month ? m : undefined;
};
/** How often a buyer cut its price or walked away once you had taken its bid. */
export function buyerRecord(game: GameState, firmId?: string): string {
  const r = firmId ? game.bidRecord?.[firmId] : undefined;
  if (!r) return "";
  return `You took ${r.taken} bid${r.taken === 1 ? "" : "s"} from them: ${r.cut} price cut${r.cut === 1 ? "" : "s"}, ${r.gone} withdrawn.`;
}

/** Second beat before closing — irreversible, so ask once more in-game. */
export function SaleAcceptConfirm({
  address,
  price,
  close,
  exchangeNote,
  contract,
  record,
  pricedM,
  closeM,
  buildings,
  against,
  waiting,
  onConfirm,
  onCancel,
}: {
  address: string;
  price: number;
  close: Closing;
  /** What defers the tax, when this sale opens an exchange (exchangeLine). */
  exchangeNote?: string | null;
  /** Taking a bid off a list signs a contract; the buyer can still retrade before it closes (actions.ts acceptBid). */
  contract?: boolean;
  /** How this buyer has answered when you took its bids (buyerRecord). */
  record?: string;
  /** The month it last priced the building, where that is not this one: a bid taken the month it is made is not cut (test/bid-cuts.mjs). */
  pricedM?: number;
  /** The months this buyer needs to close; none for a closing that is due. */
  closeM?: number;
  /** A package: how many buildings go at once. */
  buildings?: number;
  /** The price against the appraised value, in words. */
  against?: string;
  /** The engine still owes these figures (state/nativeReads.ts useCardWait). */
  waiting?: "soon" | "late";
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const net = close.you;
  return (
    <div className="modal-backdrop modal-layer-decision" data-waiting={waiting}>
      <div className="modal" role="dialog" aria-modal="true">
        <div className="modal-title">{contract && !buildings ? "Sign contract" : buildings ? `Sell ${buildings} buildings` : "Sell"} at {usd(price)}</div>
        <div className="modal-sub">
          {address.replace(/\.$/, "")}. {contract ? [pricedM !== undefined && `The buyer bid in ${monthLabel(pricedM)} and prices it again today: it may ask for less or withdraw.`, `If it signs, the sale ${closesIn({ closeM: closeM ?? 2 })}.`, record].filter(Boolean).join(" ") : closeM !== undefined ? `The buyer pays when the sale ${closesIn({ closeM })}.` : "This cannot be undone."}
        </div>
        <Facts rows={[
          against && ["Against appraisal", against],
          close.share > 0 && [close.fund < 0 ? `${close.name} pays` : `${close.name} gets`, <b key="f">{usd(Math.abs(close.fund))}</b>, close.fund < 0 ? "neg" : ""],
          close.tax !== undefined && ["Estimated tax", close.tax < 1 ? "None" : `${usd(close.tax)}${close.deferred ? ", deferred" : ""}`],
          [net < 0 ? (close.share >= 1 ? "Your tax" : "You pay at closing") : "Net proceeds", <b key="n">{usd(Math.abs(net))}</b>, net < 0 ? "neg" : ""]]} />
        {exchangeNote && <div className="modal-note">{exchangeNote}</div>}
        <div className="modal-actions">
          <button className="btn btn-buy" onClick={onConfirm}>
            {contract || closeM !== undefined ? "Sign contract" : "Close sale"}
          </button>
          <button className="btn" data-esc onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

/** Out of the talks with a seller or an owner, at no cost. */
export const LeaveTalks = ({ bbl, className = "btn" }: { bbl: string; className?: string }) => (
  <button type="button" className={className} onClick={() => void useStore.getState().walkAway(bbl)}>Walk away</button>
);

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
            <div className="modal-title">Cancel purchase</div>
            <div className="modal-sub">{address}. The seller keeps your {usd(deposit)} deposit. This cannot be undone.</div>
            <div className="modal-actions">
              <button className="btn btn-buy" onClick={cancel}>Forfeit {usd(deposit)}</button>
              <button className="btn" data-esc onClick={() => setAsking(false)}>Keep contract</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
