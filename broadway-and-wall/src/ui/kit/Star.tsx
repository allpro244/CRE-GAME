import { useState } from "react";
import { useStore } from "@/state/store";

/** The star beside an address in a list: on your shortlist or not. */
export function Star({ bbl }: { bbl: string }) {
  const on = useStore((s) => !!s.game?.watch?.includes(bbl));
  return (
    <button type="button" className={"mkt-star" + (on ? " on" : "")} aria-pressed={on}
      title={on ? "Remove from shortlist" : "Add to shortlist"}
      onClick={(e) => { e.stopPropagation(); useStore.getState().toggleWatch(bbl); }}
      onKeyDown={(e) => e.stopPropagation()}>{on ? "★" : "☆" /* slop-ok: the star is the shortlist button */}</button>
  );
}

/** One button that writes to every owner on your shortlist who can be asked. */
export function WriteOwners({ n }: { n: number }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="btn btn-sm" disabled={busy} onClick={async () => { setBusy(true); try { await useStore.getState().writeOwners(); } finally { setBusy(false); } }}>
      {busy ? "Sending" : `Write to ${n} owner${n === 1 ? "" : "s"}`}
    </button>
  );
}
