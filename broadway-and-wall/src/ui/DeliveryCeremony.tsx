import { useStore } from "@/state/store";
import { usd, sf } from "@/ui/format";
import { GODOT, siteWatch } from "@/godot/bridge";

/**
 * Non-blocking delivery moment — offers to fly to the building on the map.
 * Does not stop Advance; dismiss if you are not interested.
 * Only a building among the five largest on the map by floor area, yours or
 * a rival's, queues this (see deliveryNotice).
 */
export default function DeliveryCeremony() {
  const ceremony = useStore((s) => s.deliveryCeremony);
  const dismiss = useStore((s) => s.dismissDeliveryCeremony);
  const focus = useStore((s) => s.focus);

  if (!ceremony) return null;

  const viewBuilding = () => {
    focus(ceremony.bbl, true);
    dismiss();
  };

  return (
    <div
      className="delivery-ceremony"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delivery-title"
      onClick={() => dismiss()}
    >
      <div className="delivery-stamp" onClick={(e) => e.stopPropagation()}>
        <div className="delivery-kicker">
          {ceremony.rival ? "Delivered · a competitor" : "Delivered · your building"}
        </div>
        <div className="delivery-title" id="delivery-title">{ceremony.address}</div>
        <div className="delivery-meta mono">
          {ceremony.use} · {sf(ceremony.sf)}
        </div>
        {/* YOUR OWN DELIVERY, TOLD AS A RESULT. The value is the Portfolio's
            mark, the basis is the all-in the holding now carries — land plus
            the job — and the pace is the leasing desk's. Nothing new. */}
        {!ceremony.rival && ceremony.value !== undefined && ceremony.basis !== undefined && (
          <div className="year-review-grid mono" style={{ marginTop: 12 }}>
            <span>Total cost</span><span>{usd(ceremony.basis)}</span>
            <span>Worth today</span><span>{usd(ceremony.value)}</span>
            <span>{ceremony.value >= ceremony.basis ? "Value created" : "Below cost by"}</span>
            <span className={ceremony.value >= ceremony.basis ? "pos" : "neg"}>
              <strong>{usd(Math.abs(ceremony.value - ceremony.basis))}</strong>
              {ceremony.basis > 0 ? ` · ${(ceremony.value / ceremony.basis).toFixed(2)}× cost` : ""}
            </span>
            {ceremony.letPct !== undefined && (<><span>Leased at opening</span><span>{Math.round(ceremony.letPct * 100)}%</span></>)}
            {ceremony.monthsToLet !== undefined && (ceremony.letPct ?? 0) < 0.85 && (
              <><span>Until 85% leased</span><span>{ceremony.monthsToLet === null ? "not at today's pace" : `about ${Math.max(1, Math.round(ceremony.monthsToLet))} mo at today's pace`}</span></>
            )}
          </div>
        )}
        <div className="btn-row" style={{ marginTop: 14, justifyContent: "center", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" onClick={viewBuilding}>
            Show on map
          </button>
          {GODOT && (
            <button type="button" className="btn" onClick={() => { viewBuilding(); siteWatch.start(ceremony.bbl, true); }}>
              Watch the time-lapse
            </button>
          )}
          {!ceremony.rival && (
            <button type="button" className="btn" onClick={() => { useStore.getState().openProperty(ceremony.bbl, "leasing"); dismiss(); }}>
              Find tenants
            </button>
          )}
          <button type="button" className="btn" data-esc onClick={() => dismiss()}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
