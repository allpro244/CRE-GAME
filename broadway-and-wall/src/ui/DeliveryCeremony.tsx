import { useStore } from "@/state/store";
import { usd, sf } from "@/ui/format";
import { GODOT, siteWatch } from "@/godot/bridge";
import { Facts } from "@/ui/Facts";
import { placeName } from "@/ui/placeName";
import { devUseLabel } from "@/ui/panels/shared";
import { FrontPage } from "@/ui/FrontPage";
import { useNewLook } from "@/ui/look";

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

  const late = useNewLook();

  if (!ceremony) return null;
  if (late) return <FrontPage key={ceremony.bbl} o={ceremony} as="delivery-ceremony" close={dismiss} />;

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
          Construction complete{ceremony.rival ? ", competitor" : ""}
        </div>
        <div className="delivery-title" id="delivery-title">{placeName(ceremony.address, ceremony.bbl)}</div>
        <div className="delivery-meta">{ceremony.builder ? `${ceremony.builder}, ` : ""}{devUseLabel(ceremony.use) ?? ceremony.use}, {sf(ceremony.sf)}</div>
        {/* YOUR OWN DELIVERY. The value is the Portfolio's mark, the basis is
            the all-in the holding now carries (land plus the job). */}
        {!ceremony.rival && ceremony.value !== undefined && ceremony.basis !== undefined && (
          <Facts rows={[
            ["Total cost", usd(ceremony.basis)],
            ["Appraised value", usd(ceremony.value)],
            [ceremony.value >= ceremony.basis ? "Value over cost" : "Value under cost",
              `${usd(Math.abs(ceremony.value - ceremony.basis))}${ceremony.basis > 0 ? `, ${(ceremony.value / ceremony.basis).toFixed(2)}x` : ""}`,
              ceremony.value >= ceremony.basis ? "pos" : "neg"],
            ceremony.letPct !== undefined && ["Leased", `${Math.round(ceremony.letPct * 100)}%`],
            ceremony.monthsToLet !== undefined && (ceremony.letPct ?? 0) < 0.85
              && ["Months to 85% leased, current pace", ceremony.monthsToLet === null ? "Not reached" : Math.max(1, Math.round(ceremony.monthsToLet))],
          ]} />
        )}
        <div className="btn-row" style={{ marginTop: 16, flexWrap: "wrap" }}>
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
              Leasing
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
