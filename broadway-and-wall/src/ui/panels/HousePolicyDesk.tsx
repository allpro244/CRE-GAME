import { useStore } from "@/state/store";
import { OPS_SERVICE, OPS_PLAN } from "@/shared/types";
import { resolveRec } from "@/iface/gen/value";
import { isCommercial } from "@/iface/gen/leasing";
import { askPctOfStance } from "@/shared/value";
import type { GameState, Holding } from "@/shared/engineTypes";
import { EXCLUSIVE_FEE, TENANT_REP_FEE } from "@/shared/leasing";
import { AskNudge } from "./AskNudge";
import { PLAN_HELP, SERVICE_HELP } from "./OpsChoices";
import { jobLets } from "./file/job";
import { useNativeReads } from "@/state/nativeReads";

const COST = `${Math.round(EXCLUSIVE_FEE * 100)}% commission on new leases, not ${Math.round(TENANT_REP_FEE * 100)}%. Renewals 2%.`;

type House = NonNullable<GameState["opsPolicy"]>;
/** A building the player set apart: its asking rent (or one use's), service or upkeep is not the policy's (dev.rs set_ops_policy). */
export const setApart = (h: Holding, p: House): boolean => {
  const ask = askPctOfStance(p.stance ?? 0);
  return [h.stance ?? 0, ...Object.values(h.stanceBy ?? {})].some((x) => askPctOfStance(x ?? 0) !== ask)
    || (h.service ?? 0) !== p.service || (h.plan ?? 1) !== p.plan;
};

/**
 * THE HOUSE POLICY, AS A BLOCK OF CONTROLS. Labels and choices only; what each
 * one does is on the hover of its label (owner's UI rule: explanations on
 * hover). Set once, it applies to every deed you close from here on and to the
 * buildings on the old standard; one set apart keeps its own unless the player
 * includes it.
 */
export function HousePolicy() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const { opsPolicy } = useStore.getState();
  const cur: House = game.opsPolicy ?? { service: 0, plan: 1, stance: 0 };
  // what is picked and not yet applied is kept while the player looks at another page
  const next = useStore((s) => s.policyDraft) ?? cur;
  const { service: svc, plan: pln } = next, stn = next.stance ?? 0;
  const pick = (v: Partial<House>) => useStore.setState({ policyDraft: { ...next, ...v } });
  // resolveRec — delivered stock lives on game.built; parcels[].class stays
  // "land" for lots you developed, which made this card undercount the book
  // and disable whole-book exclusives on a developer portfolio.
  const parcels = useStore.getState().parcels;
  const built = Object.values(game.holdings).filter((h) => {
    if (h.groundLeased || game.merged?.[h.bbl]) return false;
    const rec = parcels ? resolveRec(parcels, game, h.bbl) : null;
    return rec && rec.class !== "land" && (rec.bldgArea ?? 0) > 0;
  });
  const apart = built.filter((h) => setApart(h, cur)).length, onStandard = built.length - apart;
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
        <AskNudge small label="Asking rents" stance={stn} set={(stance) => pick({ stance })} />
      </div>
      <Seg label="Service" value={svc} set={(service) => pick({ service })}
        opts={OPS_SERVICE.map((o) => ({ k: o.key, label: o.label }))} hint={SERVICE_HELP[svc]} />
      <Seg label="Upkeep" value={pln} set={(plan) => pick({ plan })}
        opts={OPS_PLAN.map((o) => ({ k: o.key, label: o.label }))} hint={PLAN_HELP[pln]} />
      <div className="ops-choice">
        <span className="ops-choice-k" />
        <button className="btn btn-sm btn-buy" disabled={!dirty} title={dirty ? undefined : "Already in force"}
          onClick={() => opsPolicy({ service: svc, plan: pln, stance: stn })}>
          {!onStandard ? "Set standard" : `${dirty ? "Apply" : "Applied"} to ${onStandard} on standard`}
        </button>
        {apart > 0 && <button className="btn btn-sm" onClick={() => opsPolicy({ service: svc, plan: pln, stance: stn }, true)}>
          Include {apart} exception{apart === 1 ? "" : "s"}
        </button>}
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
