import { useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { OPS_SERVICE, OPS_PLAN } from "@/shared/types";
import { resolveRec } from "@/iface/gen/value";
import { isCommercial } from "@/iface/gen/leasing";
import { EXCLUSIVE_FEE, TENANT_REP_FEE } from "@/shared/leasing";
import { AskNudge } from "./AskNudge";
import { costWord, opsCostYr, PLAN_HELP, SERVICE_HELP } from "./OpsChoices";
import { jobLets } from "./file/job";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

const COST = `New leases cost ${Math.round(EXCLUSIVE_FEE * 100)}% of rent, not ${Math.round(TENANT_REP_FEE * 100)}%. No fee until one signs.`;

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
  // rents set for each use of a mixed building: the house policy leaves them, so applying it clears them one by one
  const byUse = built.filter((h) => Object.values(h.stanceBy ?? {}).some((v) => v !== stn));
  const off = built.filter((h) => (h.stance ?? 0) !== stn || byUse.includes(h) || (h.service ?? 0) !== svc || (h.plan ?? 1) !== pln).length;
  // what the change costs a year over the buildings that run differently, before the click
  const more = useMemo(() => built.reduce((a, h) => {
    const now = [h.service ?? 0, h.plan ?? 1] as const;
    const rec = parcels && (now[0] !== svc || now[1] !== pln) ? resolveRec(parcels, game, h.bbl) : null;
    return rec ? a + opsCostYr(game, rec, h, svc, pln) - opsCostYr(game, rec, h, ...now) : a;
  }, 0), [nativeReadsVersion(), game, parcels, svc, pln]);
  const commercial = built.filter((h) => {
    const rec = parcels ? resolveRec(parcels, game, h.bbl) : null;
    return rec && isCommercial(rec);
  });
  // a job with space to pre-let takes a broker too
  const jobs = Object.values(game.holdings).filter((h) => !h.groundLeased && game.developments[h.bbl]);
  const lists = [...commercial.filter((h) => !game.developments[h.bbl]), ...jobs.filter((h) => jobLets(game.developments[h.bbl]))];
  const commercialN = lists.length;
  const onHouse = lists.filter((h) => h.broker).length;
  const dirty = svc !== cur.service || pln !== cur.plan || stn !== (cur.stance ?? 0);
  const Seg = <T extends number>(
    { label, value, set, opts, hint }:
    { label: string; value: T; set: (v: T) => void; opts: { k: T; label: string; title: string }[]; hint: string },
  ) => (
    <div className="ops-choice">
      <span className="ops-choice-k has-gloss" title={hint}>{label}</span>
      <span className="seg" role="group" aria-label={label}>
        {opts.map((o) => (
          <button key={String(o.k)} type="button" className={"btn btn-sm" + (value === o.k ? " btn-on" : "")}
            aria-pressed={value === o.k} title={o.title} onClick={() => set(o.k)}>{o.label}</button>
        ))}
      </span>
    </div>
  );
  return (
    <div className="page-section">
      <div className="page-section-head"
        title="How every building you own, and every one you buy later, is run. A building that needs something else can be set apart below or on its own page.">
        House policy · {built.length} building{built.length === 1 ? "" : "s"}
      </div>
      <div className="ops-choice">
        <span className="ops-choice-k has-gloss"
          title="What you ask of new tenants, against what other landlords ask. Ask more and fewer tenants write, so space stays empty longer. Ask less and it fills sooner.">Asking rents</span>
        <AskNudge small label="Asking rents" stance={stn} set={setStn} />
      </div>
      <Seg label="Service" value={svc} set={setSvc}
        opts={OPS_SERVICE.map((o) => ({ k: o.key, label: o.label, title: SERVICE_HELP[o.key] }))}
        hint="Staff, cleaning and repairs. The cost changes next month. Tenants take about three years to notice, then it decides who renews." />
      <Seg label="Upkeep" value={pln} set={setPln}
        opts={OPS_PLAN.map((o) => ({ k: o.key, label: o.label, title: PLAN_HELP[o.key] }))}
        hint="Money set aside each month to replace worn roofs, lifts and pipes. Skipping it makes sense only if you will soon sell or knock the building down." />
      <div className="ops-choice">
        <span className="ops-choice-k" />
        <button className="btn btn-sm btn-buy" disabled={!dirty && off === 0}
          title={!built.length
            ? dirty ? "Applies to every building you buy from now on." : "This is already the policy for every building you buy."
            : off === 0
              ? dirty ? "Your buildings already run this way. Click so the ones you buy later do too." : "Every building you own already runs this way."
              : `${off} of your ${built.length} buildings run${off === 1 ? "s" : ""} differently now. This changes ${off === 1 ? "it" : "them"} and every building you buy later.`}
          onClick={() => { opsPolicy({ service: svc, plan: pln, stance: stn }); for (const h of byUse) useStore.getState().stance(h.bbl, stn); }}>
          {off > 0 ? `Apply to all ${built.length} · ${off} differ${off === 1 ? "s" : ""}` : dirty ? "Set policy" : built.length ? "✓ All buildings" : "✓ Policy set"}
        </button>
        {Math.round(more) !== 0 && <span className="ops-choice-read" title="In the first year, over all your buildings, after what the tenants pay back">{costWord(more).replace(/\. $/, "")}</span>}
      </div>
      {/* WHO WORKS THE PHONES, ALSO ONCE. An exclusive is a standing decision
          about how the book is run. Flats are skipped rather than refused —
          the engine already says a broker does not work multifamily. */}
      <div className="ops-choice">
        <span className="ops-choice-k has-gloss"
          title={`Your leasing broker tells every tenant's broker in town about your empty space, so tenants come sooner. ${COST} Renewals stay at 2%. You still answer the letters.`}>
          Leasing exclusives
        </span>
        <span className="ops-choice-read mono">{onHouse} of {commercialN}</span>
        <span className="seg">
          <button className="btn btn-sm" disabled={commercialN === 0 || onHouse === commercialN}
            title={commercialN === 0 ? "You own no office, shop or industrial building." : onHouse === commercialN ? "Every building already has a broker." : `Hires a leasing broker for ${commercialN - onHouse} more building${commercialN - onHouse === 1 ? "" : "s"}. ${COST}`}
            onClick={() => useStore.getState().brokerAll(true)}>Hire for all</button>
          <button className="btn btn-sm" disabled={onHouse === 0}
            title={onHouse === 0 ? "No building has a broker." : `Drops the broker at ${onHouse === 1 ? "one building" : `${onHouse} buildings`}. New leases go back to ${Math.round(TENANT_REP_FEE * 100)}% of rent.`}
            onClick={() => useStore.getState().brokerAll(false)}>Drop all</button>
        </span>
      </div>
    </div>
  );
}
