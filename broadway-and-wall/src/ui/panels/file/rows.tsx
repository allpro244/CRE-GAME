import { useState, type ReactNode } from "react";
import { Lever } from "./Bench";

/** What the player opened stays open while they are on this building; another building's desk opens with every row shut. */
let kept = { bbl: "", open: new Set<string>() };
export type Row = (key: string, label: string, says: ReactNode, body: () => ReactNode) => ReactNode;

/**
 * A DESK'S CLOSED ROWS (owner, 2026-12-29: "make some of those collapsable"). A desk shows one answer and its buttons; the
 * rest is a row each, shut, that says its own answer in its head, so most are read without opening them.
 *   const row = useRows(bbl);   {row("limits", "Broker limits", "None", () => <Limits />)}
 * The body is drawn only while it is open.
 */
export function useRows(bbl: string): Row {
  const [, draw] = useState(0);
  if (kept.bbl !== bbl) kept = { bbl, open: new Set() };
  return (key, label, says, body) => {
    const open = kept.open.has(key);
    return (
      <Lever key={key} label={label} value={says} open={open} onToggle={() => { if (open) kept.open.delete(key); else kept.open.add(key); draw((n) => n + 1); }}>
        {open ? body() : null}
      </Lever>
    );
  };
}
