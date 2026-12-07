/**
 * THE BIG PANEL BELONGS TO THE QUESTION (owner, 2026-12-07: "when you click
 * on a tab it only affects that small box on the right"). The file is two
 * panels: the stage on the left, the levers on the right. Site, History and
 * Build already drew their own picture on the stage; Value, NOI and Debt left
 * the building there and crammed the decision into the right-hand box.
 *
 * Now a bench that has a picture of its own draws it here, through a portal,
 * so the picture and the levers share one component's state: drag the ask on
 * the stage and the cheque on the right follows; open a pay-down and the
 * stage shows the loan it leaves. Leasing, Rents and Building keep the
 * building, because there the building is the tool.
 */
import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const StageSlot = createContext<HTMLElement | null>(null);

/** Benches that draw on the stage: the file swaps the building for their slot. */
export const STAGED = new Set(["sale", "debt", "earn"]);

/** Draw `children` on the stage, under a title bar. Nothing when there is no stage (a desk, a test). */
export function OnStage({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  const el = useContext(StageSlot);
  if (!el) return null;
  return createPortal(
    <div className="pf-staged">
      <div className="pf-stage-bar"><span className="pf-stage-t">{title}</span>{right}</div>
      {children}
    </div>,
    el,
  );
}
