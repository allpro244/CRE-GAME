import { useEffect, useState } from "react";
import { useStore } from "@/state/store";

const LS = "bw-primer-offered";

function rememberOffered() {
  try { localStorage.setItem(LS, "1"); } catch { /* */ }
}

/**
 * Optional first-run literacy prompt — never blocks play.
 *
 * This used `.modal-backdrop`, so RightPanel treated it as a desk card and
 * swallowed Space / Y / N ("answer the card before advancing"). A veteran
 * who already knows NOI then could not start the clock without clicking
 * through a literacy quiz. A corner card is the offer; Advance still works.
 */
export default function PrimerOffer() {
  const phase = useStore((s) => s.phase);
  const month = useStore((s) => s.game?.month ?? 0);
  const owns = useStore((s) => Object.keys(s.game?.holdings ?? {}).length > 0);
  const setPage = useStore((s) => s.setPage);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (phase !== "playing" || month > 0) return;
    try {
      if (localStorage.getItem(LS) === "1") return;
    } catch { /* */ }
    setShow(true);
  }, [phase, month]);

  // THE OFFER RETIRES ITSELF. It sat in the corner six months and two closed
  // purchases into a playthrough, still asking whether the player was new to
  // the business. Advancing the clock or signing a deed is the answer; the
  // Primer stays one click away in the header for anyone who wants it later.
  useEffect(() => {
    if (show && (month > 0 || owns)) setShow(false);
  }, [show, month, owns]);

  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      rememberOffered();
      setShow(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);

  if (!show) return null;

  const dismiss = (openPrimer: boolean) => {
    rememberOffered();
    setShow(false);
    if (openPrimer) setPage("primer");
  };

  return (
    <div className="primer-offer" role="dialog" aria-modal="false">
      <div className="primer-offer-title">New to the business?</div>
      <div className="hint" style={{ margin: "6px 0 10px" }}>
        The Primer explains how a building earns, what it is worth and what a loan costs,
        with today&rsquo;s numbers. You can read it any time: Primer, bottom left.
      </div>
      <div className="btn-row" style={{ margin: 0 }}>
        <button type="button" className="btn btn-buy" onClick={() => dismiss(true)}>
          Open the Primer
        </button>
        <button type="button" className="btn" onClick={() => dismiss(false)}>
          I know this
        </button>
      </div>
    </div>
  );
}
