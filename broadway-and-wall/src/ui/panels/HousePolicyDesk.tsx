import { useState } from "react";
import { useStore } from "@/state/store";
import { OPS_SERVICE, OPS_PLAN } from "@/shared/types";
import { resolveRec } from "@/iface/gen/value";
import { isCommercial } from "@/iface/gen/leasing";
import { EXCLUSIVE_FEE, TENANT_REP_FEE } from "@/shared/leasing";
import { AskNudge } from "./AskNudge";
import { PLAN_HELP, SERVICE_HELP } from "./OpsChoices";
import { jobLets } from "./file/job";
import { useNativeReads } from "@/state/nativeReads";

const COST = `${Math.round(EXCLUSIVE_FEE * 100)}% commission on new leases, not ${Math.round(TENANT_REP_FEE * 100)}%. Renewals 2%.`;

/**
 * THE HOUSE POLICY, AS A BLOCK OF CONTROLS. Labels and choices only; what each
 * one does is on the hover of its label (owner's UI rule: explanations on
 * hover). Set once, it applies to every deed you close from here on and to the
 * book you already own; a building set apart on its own card keeps its
 * override.
 */
export function HousePolicy() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const { opsPolicy } = useStore.getState();
  const cur = game.opsPolicy ?? { service: 0 as const, plan: 1 as const, stance: 0 as const };
  const [svc, setSvc] = useState<-1 | 0 | 1>(cur.service);
  const [pln, setPln] = useState<0 | 1>(cur.plan);
  const [stn, setStn] = useState<number>(cur.stance ?? 0);
  // resolveRec — delivered stock lives on game.built; parcels[].class stays
  // "land" for lots you developed, which made this card undercount the book
  // and disable whole-book exclusives on a developer portfolio.
  const parcels = useStore.getState().parcels;
  const built = Object.values(game.holdings).filter((h) => {
    if (h.groundLeased || game.merged?.[h.bbl]) return false;
    const rec = parcels ? resolveRec(parcels, game, h.bbl) : null;
    return rec && rec.class !== "land" && (rec.bldgArea ?? 0) > 0;
  });
  const off = built.filter((h) => (h.stance ?? 0) !== stn || (h.service ?? 0) !== svc || (h.plan ?? 1) !== pln).length;
  const commercial = built.filter((h) => {
    const rec = parcels ? resolveRec(parcels, game, h.bbl) : null;
    return rec && isCommercial(rec);
  });
  // a job with space to pre-let takes a broker too
  const jobs = Object.values(game.holdings).filter((h) => !h.groundLeased && game.developments[h.bbl]);
  const lists = [...commercial.filter((h) => !game.developments[h.bbl]), ...jobs.filter((h) => jobLets(game.developments[h.bbl]))];
  const commercialN = lists.length, building = lists.filter((h) => game.developments[h.bbl]).length;
  const onHouse = lists.filter((h) => h.broker).length;
  const dirty = svc !== cur.service || pln !== cur.plan || stn !== (cur.stance ?? 0);
  const Seg = <T extends number>(
    { label, value, set, opts, hint }:
    { label: string; value: T; set: (v: T) => void; opts: { k: T; label: string }[]; hint?: string },
  ) => (
    <div className="ops-choice">
      <span className="ops-choice-k">{label}</span>
      <span className="seg" role="group" aria-label={label}>
        {opts.map((o) => (
          <button key={String(o.k)} type="button" className={"btn btn-sm" + (value === o.k ? " btn-on" : "")}
            aria-pressed={value === o.k} onClick={() => set(o.k)}>{o.label}</button>
        ))}
      </span>
      {hint && <span className="ops-choice-read">{hint}</span>}
    </div>
  );
  return (
    <div className="page-section">
      <div className="page-section-head">
        Operating standards
      </div>
      <div className="ops-choice">
        <span className="ops-choice-k has-gloss">Asking rents</span>
        <AskNudge small label="Asking rents" stance={stn} set={setStn} />
      </div>
      <Seg label="Service" value={svc} set={setSvc}
        opts={OPS_SERVICE.map((o) => ({ k: o.key, label: o.label }))} hint={SERVICE_HELP[svc]} />
      <Seg label="Upkeep" value={pln} set={setPln}
        opts={OPS_PLAN.map((o) => ({ k: o.key, label: o.label }))} hint={PLAN_HELP[pln]} />
      <div className="ops-choice">
        <span className="ops-choice-k" />
        <button className="btn btn-sm btn-buy" disabled={!dirty && off === 0}
          title={off > 0 || dirty ? undefined : "Already in force"}
          onClick={() => opsPolicy({ service: svc, plan: pln, stance: stn })}>
          {off > 0 ? `Apply to all ${built.length}, ${off} differ${off === 1 ? "s" : ""}` : dirty ? "Set standard" : built.length ? "Applied to all" : "Set"}
        </button>
      </div>
      {/* WHO WORKS THE PHONES, ALSO ONCE. An exclusive is a standing decision
          about how the book is run. Flats are skipped rather than refused —
          the engine already says a broker does not work multifamily. */}
      <div className="ops-choice">
        <span className="ops-choice-k has-gloss">
          Leasing brokers
        </span>
        <span className="ops-choice-read mono">{onHouse} of {commercialN}{building > 0 ? `, ${building} under construction` : ""}{game.brokerAll ? ", hired again when space empties" : ""}. {COST}</span>
        <span className="seg">
          <button className="btn btn-sm" disabled={!!game.brokerAll && onHouse === commercialN}
            title={game.brokerAll && onHouse === commercialN ? "Hired for all" : undefined}
            onClick={() => useStore.getState().brokerAll(true)}>Hire for all</button>
          <button className="btn btn-sm" disabled={onHouse === 0 && !game.brokerAll}
            title={onHouse === 0 && !game.brokerAll ? "None has a broker" : undefined}
            onClick={() => useStore.getState().brokerAll(false)}>Drop all</button>
        </span>
      </div>
    </div>
  );
}
