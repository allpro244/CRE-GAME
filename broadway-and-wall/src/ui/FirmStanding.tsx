import { useStore } from "@/state/store";
import { firmCapital, firmMilestonesHit, nextFirmMilestone } from "@/iface/gen/firmCapital";
import { useNativeReads } from "@/state/nativeReads";

/**
 * The firm's reputation — institutional record, not XP. Pillars are quantities
 * already earned (lender file, sales, fund, size). A readout only:
 * nothing in the economy reads it.
 */
export default function FirmStanding() {
  useNativeReads();
  const game = useStore((s) => s.game);
  if (!game) return null;
  const fc = firmCapital(game);
  const hit = firmMilestonesHit(game);
  const next = nextFirmMilestone(game);
  const pct = Math.round(fc.score * 100);
  return (
    <div className="page-section">
      <div className="page-section-head" title="How far the firm has come: its record with lenders, buildings sold well, its fund, and its size. It changes no price and no loan. What investors think of you is on Investors.">
        Firm's standing · {fc.label}
        <span className="dim mono" style={{ marginLeft: 8 }}>level {fc.tier} of 5 · {pct}% of the way to the top</span>
      </div>
      <div className="grid" style={{ margin: "8px 0" }}>
        {fc.pillars.map((p) => (
          <div key={p.id} style={{ display: "contents" }}>
            <div className="k">{p.label}</div>
            {/* left-aligned so the bars line up in one column instead of
                starting wherever each sentence's length pushed them */}
            <div className="v mono" title={p.detail} style={{ textAlign: "left" }}>
              <span style={{
                display: "inline-block", width: 100, height: 6,
                background: "rgba(43,37,26,0.12)", borderRadius: 2, verticalAlign: "middle",
                marginRight: 8,
              }}>
                <span style={{
                  display: "block", height: "100%", width: `${Math.round(p.score * 100)}%`,
                  background: "rgba(43,37,26,0.55)", borderRadius: 2,
                }} />
              </span>
              {p.detail}
            </div>
          </div>
        ))}
      </div>
      <div className="hint">
        {fc.milestonesHit} of {fc.milestonesTotal} milestones reached
        {hit.length > 0 ? ` · last: ${hit[hit.length - 1]!.label}` : ""}
        {next ? ` · next: ${next.label}` : " · all reached"}
      </div>
    </div>
  );
}
