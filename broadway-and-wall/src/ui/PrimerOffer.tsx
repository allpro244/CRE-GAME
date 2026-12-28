import { useEffect, useState } from "react";
import { useStore } from "@/state/store";

const LS = "bw-primer-offered";
/** Months a new player has it for, if they neither buy nor close it. */
const FOR_M = 3;

function rememberOffered() {
  try { localStorage.setItem(LS, "1"); } catch { /* */ }
}

/** The first hour, on the start card and at the top of the Primer. Each is a rule of the engine (MiscPages.tsx RULES). */
export const START_LINES: readonly [string, string][] = [
  ["Goal", "Grow net worth and rank, or pick one on City, Record. No end date. Running out of cash ends the game."],
  ["Buy first", "Market, For sale. A leased building with 3 yr or more left on its leases."],
  ["Check first", "Lease expirations, condition, cash flow after debt service."],
  ["Borrow", "Less than the maximum. A failed loan test is paid from your cash."],
  ["Hold cash", "For repairs and vacancy. An empty space can take a year to lease."],
];

/**
 * THE START CARD: what the goal is and what to do first (first time player 4). It offered a "primer" on NOI and
 * valuation that opened on how to lose, and nothing said buildings are bought under Market. A corner card, not a
 * modal: it never blocks play. Closed for good by its button, the first purchase, or three months.
 */
export default function PrimerOffer() {
  const phase = useStore((s) => s.phase);
  const month = useStore((s) => s.game?.month ?? 0);
  const owns = useStore((s) => Object.keys(s.game?.holdings ?? {}).length > 0);
  const watching = useStore((s) => !!s.game?.spectator);
  const map = useStore((s) => s.page === "none");
  const setPage = useStore((s) => s.setPage);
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
      <div className="primer-offer-title">Start here</div>
      <table className="tb tb-text"><tbody>
        {START_LINES.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}
      </tbody></table>
      <div className="btn-row" style={{ margin: "12px 0 0" }}>
        <button type="button" className="btn btn-primary" onClick={() => setPage("market")}>Open Market</button>
        <button type="button" className="btn" onClick={() => setPage("primer")}>Rules and terms</button>
        <button type="button" className="btn" onClick={close}>Close</button>
      </div>
    </div>
  );
}
