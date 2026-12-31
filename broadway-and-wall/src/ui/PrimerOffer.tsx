import { useEffect, useState } from "react";
import { useStore } from "@/state/store";
import { usd } from "@/ui/format";

const LS = "bw-primer-offered";
/** Months a new player has it for, if they neither buy nor close it. */
const FOR_M = 3;

function rememberOffered() {
  try { localStorage.setItem(LS, "1"); } catch { /* */ }
}

/** The first hour, at the top of the Primer. Each is a rule of the engine (MiscPages.tsx RULES). */
export const START_LINES: readonly [string, string][] = [
  ["Goal", "Grow net worth and rank, or pick one on City, Record. No end date. Running out of cash ends the game."],
  ["Buy first", "Market, For sale. A leased building with 3 yr or more left on its leases."],
  ["Check first", "Lease expirations, condition, cash flow after debt service."],
  ["Borrow", "Less than the maximum. A failed loan test is paid from your cash."],
  ["Hold cash", "For repairs and vacancy. An empty space can take a year to lease."],
];

/**
 * THE START CARD: the first thing to do, and one button that does it. It held the five rows above, two clicks from
 * anything for sale and over the middle of the town; they stay in the Primer. A card at the foot of the map, not a
 * modal: it never blocks play. Closed for good by its buttons, the first purchase, or three months.
 */
export default function PrimerOffer() {
  const phase = useStore((s) => s.phase);
  const month = useStore((s) => s.game?.month ?? 0);
  const owns = useStore((s) => Object.keys(s.game?.holdings ?? {}).length > 0);
  const watching = useStore((s) => !!s.game?.spectator);
  const map = useStore((s) => s.page === "none");
  const setPage = useStore((s) => s.setPage);
  const setLens = useStore((s) => s.setLens);
  const forSale = useStore((s) => s.game?.listings.length ?? 0);
  const cash = useStore((s) => s.game?.cash ?? 0);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (phase !== "playing" || month > 0) return;
    try {
      if (localStorage.getItem(LS) === "1") return;
    } catch { /* */ }
    setShow(true);
  }, [phase, month]);

  const close = () => { rememberOffered(); setShow(false); };
  // a firm that starts with buildings keeps it too: owning one is an answer only when it was bought
  const inherited = useStore((s) => (s.game?.setup?.inherit ?? 0) > 0);
  useEffect(() => {
    if (show && (month >= FOR_M || (owns && !inherited))) close();
  }, [show, month, owns, inherited]);

  useEffect(() => {
    if (!show || !map) return;   // (over the map only: the Escape that closes a page is not for this)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show, map]);

  if (!show || watching) return null;
  return (
    <div className="primer-offer start-card" role="dialog" aria-modal="false" aria-label="Start here">
      <div>
        <div className="primer-offer-title">{owns ? "Buy a building" : "Buy your first building"}</div>
        <div className="start-card-line">{forSale} for sale. Cash {usd(cash)}</div>
      </div>
      <div className="btn-row">
        <button type="button" className="btn btn-primary" onClick={() => { setLens("listings"); close(); }}>Show for sale</button>
        <button type="button" className="btn" onClick={() => { close(); setPage("market"); }}>Market</button>
        <button type="button" className="btn" onClick={close}>Close</button>
      </div>
    </div>
  );
}
