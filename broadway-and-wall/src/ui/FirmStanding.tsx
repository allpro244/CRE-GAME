import { useStore } from "@/state/store";
import { firmCapital, firmMilestonesHit, nextFirmMilestone } from "@/iface/gen/firmCapital";
import { playerTerms, reputationNow } from "@/iface/gen/reputation";
import { useNativeReads } from "@/state/nativeReads";

/**
 * The firm's level: its institutional record, not XP. Pillars are quantities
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
  // what investors think of you is another measure (Investors), so it is a line here and not this table's name
  const terms = playerTerms(game), rep = reputationNow(game);
  if (!terms.investor) return null;   // not answered yet
  const pct = Math.round(fc.score * 100);
  return (
    <div className="page-section">
      <div className="page-section-head">Firm level</div>
      <table className="tb">
        <tbody>
          <tr className="on"><td>{fc.label}</td><td>Level {fc.tier} of 5</td><td className="n">{pct}%</td></tr>
          <tr><td>Investor record</td><td>{terms.band}</td><td className="n">{rep.score.toFixed(1).replace("-", "−")}</td></tr>
          {fc.pillars.map((p) => (
            <tr key={p.id}><td>{p.label}</td><td>{p.detail}</td><td className="n">{Math.round(p.score * 100)}%</td></tr>
          ))}
          <tr><td>Milestones</td><td>{[hit.length > 0 ? `Last: ${hit[hit.length - 1]!.label}` : "", next ? `Next: ${next.label}` : ""].filter(Boolean).join(". ")}</td><td className="n">{fc.milestonesHit} of {fc.milestonesTotal}</td></tr>
        </tbody>
      </table>
    </div>
  );
}
