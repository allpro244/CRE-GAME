/** A JOB ON A LOT THAT IS NOT YOURS: who is building, what, how far along it is and when it opens. The lot's page and the map card both show it. */
import type { GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { jobBuilt } from "@/shared/cityJobs";
import { jobTrouble } from "@/iface/gen/jobTrouble";
import { devUseLabel, Row } from "@/ui/panels/shared";
import { floorsOf, usd } from "@/ui/format";
import { useNativeReads } from "@/state/nativeReads";

export function OthersJob({ game, bbl, dated }: { game: GameState; bbl: string; /** the map card shows the date large, over this */ dated?: boolean }) {
  useNativeReads();
  const j = (game.cityJobs ?? []).find((x) => x.bbl === bbl);
  if (!j) return null;
  const firm = game.rivals?.find((r) => r.id === j.firmId);
  const bld = !firm && j.builderId ? (game.builders ?? []).find((b) => b.id === j.builderId) : undefined;
  const trouble = jobTrouble(game, j);
  return (
    <div className="deal">
      <div className="deal-head">
        {trouble ? `Construction: ${trouble.label.toLowerCase()}` : j.orphaned ? j.shell !== undefined ? "Conversion stopped" : "Construction stopped" : `${j.shell !== undefined ? "Under conversion" : "Under construction"}${firm ?? bld ? `, ${(firm ?? bld)!.name}` : ""}`}
      </div>
      {trouble && <div className="hint bad" role="status">{trouble.why}</div>}
      <div className="grid">
        <Row k={j.shell !== undefined ? "Converting to" : "Project"} v={`${Math.round(j.sf).toLocaleString()} sf ${devUseLabel(j.use, j.mix, j.floors).toLowerCase()}, ${floorsOf(j.floors)}`} strong />
        <Row k="Progress" v={`${(jobBuilt(j, game.month) * 100).toFixed(0)}%`} />
        {(j.orphaned || !dated) && <Row k={j.orphaned ? "Status" : "Expected delivery"} v={j.orphaned ? "Developer failed" : monthLabel(j.deliverM)} bad={j.orphaned} />}
        {j.firmId && !j.orphaned && j.cost !== undefined && <Row k="Budget" v={usd(j.cost)} />}
        {bld && <Row k="Developer" v={`${bld.founder}, since ${monthLabel(bld.bornM)}, ${bld.delivered} delivered`
          + (bld.handedBack ? `, ${bld.handedBack} handed to lender` : bld.underwater ? `, ${bld.underwater} below cost` : "")}
          bad={bld.handedBack > 0} />}
        {j.merchant?.lender && !j.firmId && <Row k="Construction loan" v={`${j.merchant.lender}, ${Math.round(100 * j.merchant.loan / Math.max(1, j.merchant.basis))}% LTC`} />}
      </div>
      <div className="hint">{j.orphaned ? "Buyer funds completion." : "Not for sale until the work is done."}</div>
    </div>
  );
}
