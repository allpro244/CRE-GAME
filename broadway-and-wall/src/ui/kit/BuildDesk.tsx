/**
 * THE BUILD DESK, SIMPLE (owner, Oct 2026: "simplified much more … give the
 * player control, though much simpler and refined"). Five choices and a live
 * verdict, on one page:
 *
 *   Use     what the district hosts, and a product where the lot carries one
 *   Size    one dial: storeys, at the widest footprint that height allows
 *   Tier    the four build qualities (BUILD_TIERS)
 *   Look    a form the lot takes and a facade from a short list
 *   Lender  which construction desk, each with its rate and most it lends
 *   Loan    none, half or all the construction lender offers, terms shown
 *
 * The verdict — profit, yield against the hurdle, the cheque — is the
 * engine's own (scheme.ts deskScheme → planDevelopment), and so is the
 * footer's Break ground, which reads the same scheme. The model is the
 * building itself (SchemeViewer), redrawn on every choice.
 */
import { useEffect, useMemo, useState } from "react";
import { nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import Slider from "@/ui/Slider";
import SchemeViewer from "@/ui/panels/SchemeViewer";
import { mainUse } from "@/godot/dynItems";
import { planDevelopment, takeoutHedgeCost, takeoutHedgeRequired, takeoutRead, btsTermY } from "@/iface/gen/dev";
import type { DevPlan } from "@/shared/types/engine/dev";
import { maxRetailShare, MIN_COVERAGE } from "@/shared/proforma";
import { BTS_TERM_MIN_Y, BTS_TERM_MAX_Y } from "@/shared/dev";
import { committedTotal } from "@/iface/gen/investors";
import { buildTier } from "@/iface/gen/value";
import { BUILD_TIERS, COMMERCIAL_EFFECTIVE, RECOVERY_RATE } from "@/shared/value";
import type { DevDraft, DevUse } from "@/shared/types/engine/types";
import { START_YEAR } from "@/shared/types";
import { styleOf } from "@/godot/facades";
import { SIGNATURE_FORMS, standsAs } from "@/godot/signature/signature";
import { Chip, FormChips, StepsRow, useLotForms } from "./LookPicker";
import { DesignPicker } from "./DesignPicker";
import { readWhole, wholeOf, withShops } from "@/godot/masonDesign";
import { usd, sf } from "@/ui/format";
import { devUseLabel } from "@/ui/panels/shared";
import { deskScheme, bestStarts, coverFor, offLabel, plansAt, productName, verdictTone, QUALITY_NOTE, type DeskScheme } from "./scheme";
import { monthLabel } from "@/shared/types";
import "./desks.css";
import { OwnerPays } from "@/ui/panels/FundSplit";
import { WhyButton } from "@/ui/WhyChain";
import { costWhy, landWhy } from "@/ui/whyLinks";

// the sweep is a hundred pro formas: once per lot per month
const STARTS = new Map<string, ReturnType<typeof bestStarts>>();

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="bd-row">
      <div className="bd-k">{k}</div>
      <div className="bd-v">{children}</div>
    </div>
  );
}

const pct2 = (x: number) => `${x.toFixed(2)}%`;
const ratio = (x: number) => `${x.toFixed(2)}×`;

export function BuildDesk({ bbl, commit = false }: { bbl: string; commit?: boolean }) {
  const game = useHeldGame(bbl);
  useStore((s) => s.game?.holdings[bbl]?.devDraft);
  const parcels = useStore((s) => s.parcels)!;
  const d = deskScheme(game, parcels, bbl);
  const { rec, plan, use, floors, design } = d;

  // every write pins the whole scheme, so the draft is the desk
  const set = (patch: Partial<DevDraft>) => useStore.getState().setDevDraft(bbl, {
    use, floors, cov: d.cov, spec: d.spec, ltcWant: d.ltcWant, design, product: d.product?.key, ...patch,
  });
  const setSize = (f: number) => set({ floors: f, cov: coverFor(rec, use, f) });
  const setUse = (u: DevUse) => {
    const fl = Math.max(1, floors);
    const { form: _f, formRetained: _r, formSkin: _s, stack: _st, ...look } = design;
    set({ use: u, product: undefined, floors: fl, cov: coverFor(rec, u, fl), design: look });
  };

  // EACH LENDER'S MOST ON THIS JOB (owner, Oct 2026: "add a max LTV ... for each
  // lender"): its own plan's loan-to-cost, which the job's value can hold below
  // the desk's sheet maximum. Priced only here, not in the scheme sweep.
  const [, , , , , customArgs, , specArg] = d.commitArgs;
  const lenderKey = JSON.stringify([bbl, game.month, use, floors, d.cov, specArg, customArgs, d.quotes.map((q) => q.lender)]);
  const lenderMax = useMemo(() => {
    const out: Record<string, number> = {};
    for (const q of d.quotes) {
      if (!q.open || !(q.ltcMax > 0)) continue;
      out[q.lender] = planDevelopment(game, parcels, bbl, use, floors, d.cov, "gmp", undefined, customArgs, q.lender, specArg)?.ltcMax ?? 0;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeReadsVersion(), lenderKey]);

  // the starting points: the best three schemes on the lot
  const starts = useMemo(() => {
    const k = `${game.seed}:${game.month}:${bbl}:${game.holdings[bbl]?.costBasis ?? 0}`;
    if (!STARTS.has(k)) { if (STARTS.size > 40) STARTS.clear(); STARTS.set(k, bestStarts(game, parcels, bbl)); }
    return STARTS.get(k)!;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.seed, game.month, bbl, game.holdings[bbl]?.costBasis]);

  // THE MODEL: what the engine will record at delivery
  const year = START_YEAR + Math.floor(((game.month ?? 0) + d.waitM + (plan?.months ?? 0)) / 12);
  const cls = plan ? mainUse(plan.mix) : use === "mixed" ? "office" : use;
  const shops = plan ? (plan.mix.retail ?? 0) > 0.001 : use === "retail";
  const cov = plan?.coverage ?? d.cov;
  const previewKey = JSON.stringify([bbl, use, floors, cov, design, cls, shops, year, d.spec, d.grades, d.product?.key, !!plan]);
  useEffect(() => {
    useStore.getState().setDesignPreview(plan && floors >= 1 ? { bbl, use, floors, cov, design, cls, shops, year, product: d.product?.key, spec: d.spec, grades: d.grades } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);
  useEffect(() => () => { if (!useStore.getState().designPeek) useStore.getState().setDesignPreview(null); }, []);

  // THE FORMS THIS LOT TAKES at this height (the 3D city solves them on the lot's ring)
  const forms = useLotForms(bbl, floors, cov, cls, year, !!d.product, design, (nd) => set({ design: nd }));
  const tier = buildTier(d.spec);
  const lookName = (wholeOf(readWhole(design)?.key) ?? SIGNATURE_FORMS.find((f) => design.signature && f.key === standsAs(design.signature)) ?? styleOf(design.facade))?.name;
  // the widest footprint that still carries these floors; narrower is a slimmer building
  const covMax = Math.max(MIN_COVERAGE, coverFor(rec, use, floors));
  const legalNow = [...new Set([...d.legal, use])];
  const contract = d.commitArgs[3];

  return (
    <div className="deal deal-wide build-desk">
      <Verdict d={d} />
      <div className="bd-grid">
        <div className="bd-model">
          <SchemeViewer height={260} />
          {plan && <ProForma plan={plan} hedge={d.hedge} fixed={d.takeout === "fixed"} />}
        </div>
        <div className="bd-steps">
          {starts.length > 0 && (
            <div className="bd-best">
              <div className="bd-k">Best options</div>
              <div className="bd-v">
                {starts.map((s) => {
                  const on = s.use === use && (s.product ? s.product === d.product?.key : !d.product && s.floors === floors);
                  return (
                    <Chip key={s.use + s.floors + (s.product ?? "")} on={on} title="Yield on cost / required yield"
                      onClick={() => set(s.product ? { use: s.use, product: s.product } : { use: s.use, product: undefined, floors: s.floors, cov: coverFor(rec, s.use, s.floors) })}>
                      {s.product ? productName(s.product) : `${devUseLabel(s.use)}, ${s.floors} floors`}<span className="bd-sub"> {ratio(s.hurdle)} required yield</span>
                    </Chip>
                  );
                })}
              </div>
            </div>
          )}

          <Step n={1} title="Use" sum={`${d.product ? d.product.short : devUseLabel(use)}, ${tier.label}`}>
            <Row k="Use">
              {legalNow.map((u) => (
                <Chip key={u} on={u === use} onClick={() => setUse(u)} disabled={!d.legal.includes(u) && u !== use}>{devUseLabel(u)}</Chip>
              ))}
            </Row>
            {d.bar && <div className="bd-warn">{d.bar}</div>}
            {d.prods.length > 0 && (
              <Row k="Type">
                <Chip on={!d.product} onClick={() => set({ product: undefined })}>Street building</Chip>
                {d.prods.map((p) => (
                  <Chip key={p.key} on={d.product?.key === p.key} title={p.label} onClick={() => set({ product: p.key })}>{p.short}</Chip>
                ))}
              </Row>
            )}
            <Programme d={d} set={set} />
            <Row k="Quality">
              {BUILD_TIERS.map((t) => (
                <Chip key={t.key} on={tier.key === t.key} title={QUALITY_NOTE[t.key]} onClick={() => set({ spec: t.spec })}>{t.label}</Chip>
              ))}
            </Row>
            <div className="bd-terms">{QUALITY_NOTE[tier.key]}</div>
          </Step>

          {!d.product && (
            <Step n={2} title="Size" sum={plan ? `${floors} floors, ${sf(plan.sf)}, ${Math.round(cov * 100)}% of lot` : `${floors} floors`}>
              <Row k="Floors">
                <Slider label="Floors" value={floors} min={1} max={Math.max(1, d.top)} step={1} onChange={setSize}
                  format={() => `${floors} of ${d.top} floors${plan ? `, ${sf(plan.sf)}` : ""}`} />
              </Row>
              <Row k="Footprint">
                <Slider label="Lot covered" value={Math.round(cov * 100)} min={Math.round(MIN_COVERAGE * 100)} max={Math.max(Math.round(MIN_COVERAGE * 100) + 1, Math.round(covMax * 100))} step={1}
                  disabled={covMax <= MIN_COVERAGE + 0.005} onChange={(v) => set({ cov: Math.min(covMax, v / 100) })}
                  format={(v) => `${v}% of lot${v >= Math.round(covMax * 100) ? ", max at this height" : ""}`} />
              </Row>
            </Step>
          )}

          <Step n={3} title="Design" sum={lookName ?? "Contextual"}>
            {plan && <DesignPicker scheme={{ bbl, use, floors, cov, design, cls, shops, year, product: d.product?.key, spec: d.spec, grades: d.grades }} design={design} projectUse={d.use}
              onDesign={(nd) => set({ design: nd })}
              shapeOf={!d.product && <>
                {!design.signature && <Row k="Form"><FormChips design={design} forms={forms} floors={floors} setDesign={(nd) => set({ design: nd })} /></Row>}
                <StepsRow site={{ bbl, floors, cov, year, cls }} design={design} setDesign={(nd) => set({ design: nd })} product={!!d.product} />
              </>} />}
          </Step>

          <Step n={4} title="Contract and loan" sum={plan ? (plan.commitment > 0 ? `${plan.lender}, ${Math.round(plan.ltc * 100)}% LTC at ${pct2(plan.ratePct)}` : "No loan") : ""}>
            <Row k="Contract">
              <Chip on={contract === "gmp"} title="Guaranteed Maximum Price. Contractor pays most overruns" onClick={() => set({ contract: "gmp" })}>GMP</Chip>
              <Chip on={contract === "costplus"} title="You pay overruns and price increases" onClick={() => set({ contract: "costplus" })}>Cost-plus</Chip>
              <span className="bd-terms bd-inline">{contract === "gmp" ? "Contractor pays most overruns" : "Lower price. You pay overruns and price increases"}</span>
            </Row>
            {/* THE LENDER (owner, Oct 2026: "you can't choose your lender"): every
                construction desk's terms on this job; one that will not write it says why */}
            {d.quotes.length > 0 && <Row k="Lender">
              {d.quotes.map((q) => (
                <Chip key={q.lender} on={(plan?.lender ?? d.bank) === q.lender} disabled={!q.open || !(q.ltcMax > 0)}
                  title={q.why ?? `${q.lender}: max ${Math.round((lenderMax[q.lender] ?? 0) * 100)}% LTC, ${pct2(q.ratePct)}, ${(q.points * 100).toFixed(1)} points`}
                  onClick={() => set({ bank: q.lender })}>
                  {q.lender} <span className="bd-sub">{q.open && q.ltcMax > 0 ? `${pct2(q.ratePct)}, max ${Math.round((lenderMax[q.lender] ?? 0) * 100)}% LTC` : "closed"}</span>
                </Chip>))}
            </Row>}
            {/* THE LOAN, ANY AMOUNT (owner): 0 to all the lender offers, in 5% steps of its maximum */}
            <Row k="Loan">
              <input type="range" min={0} max={1} step={0.05} value={d.ltcWant} disabled={!!plan && !(plan.ltcMax > 0)}
                onChange={(e) => set({ ltcWant: +e.target.value })} style={{ flex: 1 }} aria-label="Loan amount" />
              <span className="mono">{plan && plan.ltcMax > 0 ? `${Math.round(plan.ltcMax * d.ltcWant * 100)}% LTC` : ""}</span>
            </Row>
            {plan && <div className="bd-terms mono">{plan.commitment > 0
              ? `${plan.lender} ${usd(plan.commitment)}, ${Math.round(plan.ltc * 100)}% LTC, ${pct2(plan.ratePct)}, ${(plan.points * 100).toFixed(1)} points.`
              : plan.ltcMax > 0 ? `No loan. ${plan.lender} max ${Math.round(plan.ltcMax * 100)}% LTC at ${pct2(plan.ratePct)}.` : (plan.lenderNote ?? "No lender quoting.")}</div>}
            {/* WHY THE MOST IT WILL LEND IS WHAT IT IS (owner, Nov 2026: "why only 14% on a
                very profitable project?"): the test that sized the advance, named; the desk's reasoning on hover */}
            {plan && plan.ltcMax > 0 && plan.ltcSizedBy && plan.ltcSizedBy.test !== "cost" && <div className="hint"
              title={plan.ltcSizedBy.test === "takeout"
                ? `Underwritten ${Math.round(plan.ltcSizedBy.letShare * 100)}% leased ${plan.ltcSizedBy.afterM} mo after opening, min ${plan.ltcSizedBy.dscr.toFixed(2)}x DSCR. Pre-leasing raises it.`
                : plan.ltcSizedBy.test === "value"
                  ? `75% of as-completed appraisal ${usd(plan.ltcSizedBy.value)}.`
                  : "Sized to the signed lease."}>
              {`Max ${Math.round(plan.ltcMax * 100)}% LTC, limited by ${plan.ltcSizedBy.test === "takeout" ? "DSCR" : plan.ltcSizedBy.test === "value" ? "LTV" : "the signed lease"}.`}
            </div>}
            {/* THE REST OF THE DEBT (owner, Oct 2026: "you should be able to add a rate cap"):
                the takeout hedge, the fees and the loan the building inherits at delivery */}
            <Row k="Rate">
              {(["float", "cap", "fixed"] as const).map((k) => {
                const noLoan = !plan || !(plan.commitment > 0);
                return (
                  <Chip key={k} on={d.takeout === k} disabled={noLoan || (k === "float" && takeoutHedgeRequired(plan))}
                    title={noLoan ? "Take a loan first." : k === "float" ? (takeoutHedgeRequired(plan) ? "Lender requires a cap or lock." : "Rate floats with the market.")
                      : k === "cap" ? "Max increase 1.5 points." : "Locks the takeout loan at today's rate."}
                    onClick={() => set({ takeout: k })}>
                    {k === "float" ? "Float" : k === "cap" ? "Rate cap" : "Rate lock"}{!noLoan && <span className="bd-sub"> {k === "float" ? "$0" : usd(takeoutHedgeCost(plan, k))}</span>}
                  </Chip>);
              })}
            </Row>
            {plan && plan.commitment > 0 && (() => {
              const t = takeoutRead(game.econ, plan, d.takeout);
              const x = (v: number) => (Number.isFinite(v) ? `${v.toFixed(2)}x` : "");
              return <div className="bd-terms mono">
                {`Points ${usd(plan.pointsCost)}, interest reserve ${usd(plan.interestReserve)}. Takeout ${pct2(t.ratePct)}, DSCR ${x(t.dscr)} (${x(t.dscrStress)} at +3 points).`}
              </div>;
            })()}
          </Step>

          <Partners d={d} bbl={bbl} />
          <Details d={d} />
          {commit && plan && <div className="bd-terms">{`${usd(d.need.dayOne)} today${plan.equity - plan.equityAtClose >= 500 ? `, ${usd(plan.equity - plan.equityAtClose)} during construction` : ""}, plus ${usd(d.need.margin)} contingency.`}</div>}
          {commit && plan && <BuildSplit bbl={bbl} equity={plan.equity} />}
          {commit && <CommitButton d={d} bbl={bbl} />}
        </div>
      </div>
    </div>
  );
}

/** One numbered step of the desk: a title, what is chosen, and its choices. Open by default. */
function Step({ n, title, sum, children }: { n: number; title: string; sum: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="bd-step" open>
      <summary><span className="bd-n">{n}</span><span className="bd-t">{title}</span><span className="bd-s">{sum}</span></summary>
      <div className="bd-choices">{children}</div>
    </details>
  );
}

/** Shops at grade, or the mixed-use stack: the programme inside the building. */
function Programme({ d, set }: { d: DeskScheme; set: (p: Partial<DevDraft>) => void }) {
  const { use, floors } = d;
  if (d.product) return null;
  if (use === "office" || use === "multifamily") {
    return <Row k="Retail">
      {(["auto", "on", "off"] as const).map((k) => (
        <Chip key={k} on={d.groundRetail === k} title={k === "auto" ? "Retail where foot traffic supports it" : k === "on" ? "Always" : "Lobby only"}
          onClick={() => set({ groundRetail: k, design: withShops(d.design, k) })}>{k === "auto" ? "By location" : k === "on" ? "Ground-floor retail" : "No retail"}</Chip>))}
    </Row>;
  }
  if (use !== "mixed") return null;
  const split = d.draft.split ?? { retail: 15, office: 45, multifamily: 40 };
  const retailCap = Math.max(0, Math.floor(maxRetailShare(floors) * 100));
  const nonRetail = Math.max(1, split.office + split.multifamily);
  const officeShare = Math.round((split.office / nonRetail) * 100);
  return <>
    <Row k="Retail">
      <Slider label="Retail" value={Math.min(split.retail, retailCap)} min={0} max={Math.max(1, retailCap)} step={1}
        onChange={(v) => set({ split: { retail: v, office: split.office, multifamily: split.multifamily } })} format={(v) => `${v}% of area, max ${retailCap}%`} />
    </Row>
    <Row k="Upper floors">
      <Slider label="Office share" value={officeShare} min={0} max={100} step={5}
        onChange={(v) => set({ split: { retail: split.retail, office: v, multifamily: 100 - v } })} format={(v) => `${v}% office, ${100 - v}% apartments`} />
    </Row>
  </>;
}

/** THE ANSWER, ALWAYS IN VIEW: what it is worth over what it costs, and the cheque. */
/**
 * The developer's underwriting, line by line, under the model: the stabilised
 * year the plan is priced on. Every figure is the engine's own (proforma
 * noiLines, the plan's tax, loan and exit yield), so the table and the
 * verdict agree.
 */
export function ProForma({ plan, hedge = 0, fixed }: { plan: DevPlan; hedge?: number; fixed?: boolean }) {
  // the plan's own income is before property tax; its worth already allows for the tax
  const L = plan.noiLines;
  const tax = plan.taxYr1 ?? 0;
  const debt = plan.commitment > 0 ? plan.commitment * plan.ratePct / 100 : 0;
  const noi = plan.stabNoi - tax;
  const cf = noi - debt;
  const value = plan.exitYield > 0 ? plan.stabNoi / (plan.exitYield / 100) : 0;
  // the income it does not earn while it lets is a cost of the job too, as the engine's own profit and yield count it
  // (the rate cap or lock is paid the day work starts and is not in the plan's own total)
  const forgone = plan.leaseUpForgone ?? 0, spent = plan.basisTotal + hedge + forgone;
  const cash = plan.equity + plan.pointsCost + hedge;
  const profit = value - spent;
  const row = (label: string, v: number, opts: { sub?: string; neg?: boolean; total?: boolean; tip?: string } = {}) => (
    <tr className={opts.total ? "pf-total" : undefined} title={opts.tip}>
      <td>{label}{opts.sub && <span className="pf-sub"> {opts.sub}</span>}</td>
      <td className="mono">{opts.neg ? `(${usd(Math.abs(v))})` : usd(v)}</td>
    </tr>
  );
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const adj = L ? noi - (L.noi - tax) : 0;
  return (
    <div className="bd-proforma">
      <div className="pf-head">Stabilized year</div>
      <table className="pf-table"><tbody>
        {L ? <>
          {row("Potential rent", L.gpr, { sub: `${sf(L.rentable)} at $${(L.rentable > 0 ? L.gpr / L.rentable : 0).toFixed(2)}/sf` })}
          {row("Vacancy", L.vacancy, { neg: true, sub: `${pct(L.gpr > 0 ? L.vacancy / L.gpr : 0)}` })}
          {L.recovered > 0 && row("Recoveries", L.recovered)}
          {row("Income", L.egi, { total: true })}
          {row("OpEx", L.opex, { neg: true, sub: `$${(L.rentable > 0 ? L.opex / L.rentable : 0).toFixed(2)}/sf` })}
          {row("Management", L.mgmt, { neg: true, sub: "4% of EGI" })}
          {row("Property tax", tax, { neg: true, sub: plan.taxAbate ? `after ${Math.round(plan.taxAbate.pct * 100)}% abatement` : tax === 0 ? "paid by tenants" : undefined })}
          {Math.abs(adj) > 1 && row(plan.btsShare ? "Signed lease" : "Other changes", adj, { neg: adj < 0 })}
        </> : <tr><td colSpan={2} className="pf-sub" >No detail</td></tr>}
        {row("NOI", noi, { total: true })}
        {row("Loan interest", debt, { neg: true, sub: plan.commitment > 0 ? `${usd(plan.commitment)} at ${pct2(plan.ratePct)}` : "no loan" })}
        {row("Cash flow", cf, { total: true, neg: cf < 0 })}
      </tbody></table>
      <table className="pf-table pf-returns"><tbody>
        {row("Total cost", plan.basisTotal + hedge, { sub: hedge > 0 ? `incl. land and ${usd(hedge)} rate ${fixed ? "lock" : "cap"}` : "incl. land" })}
        {forgone > 0 && row("Lease-up rent loss", forgone)}
        {row("Equity", cash)}
        <tr><td>Yield on cost <span className="pf-sub">after property tax</span></td><td className="mono">{pct2(spent > 0 ? (noi / spent) * 100 : 0)}</td></tr>
        <tr><td>Cash on cash</td><td className="mono">{cash > 0 ? pct(cf / cash) : ""}</td></tr>
        {row("Stabilized value", value, { sub: `at a ${pct2(plan.marketCap)} cap rate` })}
        {row("Profit", profit, { total: true, neg: profit < 0 })}
      </tbody></table>
    </div>
  );
}

function Verdict({ d }: { d: DeskScheme }) {
  const p = d.plan;
  if (!p) return <div className="bd-verdict bad"><div className="bd-note">{d.none}</div></div>;
  // amber when the town would build what the merchant's margin would not (scheme.ts verdictNote)
  const tone = verdictTone(p.hurdleRatio, d.street);
  const profit = d.profit - d.hedge;
  return (
    <div className={"bd-verdict " + tone}>
      <div className="bd-cell"><div className="bd-lab">Profit</div><div className={"bd-big mono " + (profit < 0 ? "neg" : "pos")}>{profit < 0 ? "−" : ""}{usd(Math.abs(profit))}</div></div>
      <div className="bd-cell" title="Yield on cost, before property tax"><div className="bd-lab">Yield / required</div><div className="bd-mid mono">{pct2(p.yieldOnCost)} / {pct2(p.requiredYield)}</div></div>
      <div className="bd-cell" title={`Incl. ${usd(d.need.margin)} contingency`}><div className="bd-lab">Equity</div><div className="bd-mid mono">{usd(d.need.whole)}</div></div>
      <div className="bd-cell"><div className="bd-lab">Construction</div><div className="bd-mid mono">{p.months} months</div></div>
      {d.verdictNote && <div className="bd-note say">{d.verdictNote}</div>}
      {d.short > 0 && <div className="bd-note">Short {usd(d.short)}</div>}
    </div>
  );
}

/**
 * PRE-LEASE AND PARTNERS (owner, Oct 2026: "the build desk seems to be missing
 * some options hidden within the code"): a build-to-suit listing and outside
 * investors. The contract, shops and the mixed stack moved up to their steps;
 * nothing here is folded away any more (owner, Nov 2026: "make sure all
 * available options are shown").
 */
function Partners({ d, bbl }: { d: DeskScheme; bbl: string }) {
  const game = useHeldGame(bbl);
  const held = game.holdings[bbl];
  const offer = held?.btsOffer;
  const [termPick, setTermY] = useState<number | null>(null);
  const termY = termPick ?? btsTermY(offer?.termY);
  const raise = game.raises?.[bbl];
  const [use, floors, cov] = d.commitArgs;
  return (
    <Step n={5} title="Tenants and partners" sum={d.prospect ? `Built for ${d.prospect.name}` : raise ? "Raising equity" : offer ? "Marketed to tenants" : "Optional"}>
        {use === "mixed" || use === "multifamily" || d.product ? <Row k="Build-to-suit"><span className="bd-terms bd-inline">{d.product ? "Street buildings only." : "Office, retail and industrial only."}</span></Row> : <Row k="Build-to-suit">
          {d.prospect
            ? <><span className="bd-terms" style={{ paddingLeft: 0 }}>{`${d.prospect.name}: ${sf(d.prospect.sf)} at $${d.prospect.rentPsf.toFixed(2)}/sf, ${Math.round(d.prospect.termM / 12)} yr`}</span><Chip on={false} title="Builds on spec" onClick={() => useStore.getState().clearBts(bbl)}>Drop tenant</Chip></>
            : <>
              <Slider label="Lease term" value={termY} min={BTS_TERM_MIN_Y} max={BTS_TERM_MAX_Y} step={1} onChange={setTermY} format={(v) => `${v} yr`} />
              <Chip on={!!offer} title="No fee"
                onClick={() => useStore.getState().proposeBts(bbl, use, floors, cov, termY)}>{offer ? "Update listing" : "Market to tenants"}</Chip>
              {offer && <Chip on={false} onClick={() => useStore.getState().clearBts(bbl)}>Withdraw</Chip>}
            </>}
        </Row>}
        <Row k="Paid by">
          {raise
            ? <>
              <span className="bd-terms mono" style={{ paddingLeft: 0 }}>Raising {usd(committedTotal(raise))} of {usd(raise.target)}</span>
              <Chip on={false} disabled={committedTotal(raise) < raise.target / 2} title="Half the equity must be committed first" onClick={() => useStore.getState().closeRaiseNow(bbl)}>Close now</Chip>
              <Chip on={false} onClick={() => useStore.getState().cancelRaise(bbl)}>Cancel</Chip>
            </>
            // The purse follows the deed: a site the fund bought is built with
            // the fund's cash and commitments; your own site with your money.
            : <span className="bd-terms" style={{ paddingLeft: 0 }}>{!held ? "Buy the lot first." : d.purse.fund ? `Fund, ${usd(d.purse.total)} available` : "You"}</span>}
        </Row>
    </Step>
  );
}

/** One disclosure for the numbers behind the verdict. */
function Details({ d }: { d: DeskScheme }) {
  const p = d.plan;
  const game = useStore((s) => s.game);
  if (!p || !game) return null;
  const st = p.product?.site;
  // THE TWO MARKET PRICES A SCHEME IS BUILT FROM, each with its chain (whyReads.ts).
  const why: Record<string, React.ReactNode> = {
    "Building cost": <WhyButton id={costWhy(game)} lead={`Construction ${usd(p.costTotal)}, cost index ${(game.econ.costIdx ?? 1).toFixed(2)}x`} />,
    Land: <WhyButton id={landWhy(game)} />,
  };
  // WHAT THE EXIT YIELD IS MADE OF (F9): the market's cap for this building
  // plus the property tax the owner pays, so "worth" reads against the
  // Markets screen's cap (which is net of tax) and not as a harsher number.
  const ab = p.taxAbate && p.taxAbate.pct > 0 ? p.taxAbate : null;
  const levy = game.econ.taxMult ?? 1;
  const officeShare = Math.round((1 - RECOVERY_RATE.office) * 100);
  const worthWhy = `NOI after property tax at ${pct2(p.marketCap)} market cap rate. `
    + `Property tax is ${pct2(COMMERCIAL_EFFECTIVE * 100 * levy)} of value. Owner pays 100% on apartments, ${officeShare}% on office, none on retail and industrial`
    + (ab ? `. ${Math.round(ab.pct * 100)}% abatement for ${ab.years} yr` : "") + ".";
  const rows: [string, string, string?][] = [
    ["Building", `${sf(p.sf)}, ${p.floors} floors, FAR ${p.far}`],
    ["Building cost", `${usd(p.costTotal)}, $${Math.round(p.costTotal / Math.max(1, p.sf))}/sf`],
    ["Land", usd(p.landBasis)],
    ...(d.hedge > 0 ? [[d.takeout === "fixed" ? "Rate lock" : "Rate cap", usd(d.hedge)] as [string, string]] : []),
    ["Total cost", usd(p.basisTotal + d.hedge)],
    ...((p.leaseUpForgone ?? 0) > 0 ? [["Lease-up rent loss", usd(p.leaseUpForgone ?? 0)] as [string, string]] : []),
    ["Stabilized value", `${usd(d.worth)} at a ${pct2(p.marketCap)} cap rate`, worthWhy],
    ["NOI before property tax", usd(p.stabNoi)],
    ["Property tax", `${usd(p.taxYr1 ?? 0)} in year 1${ab ? ", after abatement" : ""}`],
    ["Cash today", usd(d.need.dayOne)],
    ["Contingency", usd(d.need.margin)],
    ...(d.siteDebt > 0 ? [["Land loan", usd(d.siteDebt)] as [string, string]] : []),
    ...(st ? [["Site", `${st.stalls} stalls${st.doors ? `, ${st.doors} dock doors` : ""}, ${Math.round((st.gsf / Math.max(1, d.rec.lotArea)) * 100)}% lot coverage`] as [string, string]] : []),
  ];
  return (
    <details className="bd-details" open>
      <summary>Numbers</summary>
      <table className="bd-kv"><tbody>
        {rows.map(([k, v, t]) => <tr key={k} title={t}><td>{k}{why[k] && <> {why[k]}</>}</td><td className="mono">{v}</td></tr>)}
      </tbody></table>
    </details>
  );
}

/** Who pays for the job: the lot's owner, in the shares they own it (FundSplit.tsx OwnerPays). */
export function BuildSplit({ bbl, equity }: { bbl: string; equity: number }) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  return <OwnerPays game={game} parcels={parcels} bbl={bbl} due={equity} what="lot" />;
}

/** Break ground on the scheme the desk shows (deskScheme.commitArgs). */
export function breakGround(d: DeskScheme, bbl: string) {
  const [use, floors, cov, contract, ltc, custom, lender, spec] = d.commitArgs;
  useStore.getState().develop(bbl, use, floors, cov, contract, ltc, custom, lender, spec);
}

/** The button before ground can break: files the plans, then says when the city answers. */
export function FilePlans({ bbl, plans, className }: { bbl: string; plans: ReturnType<typeof plansAt>; className?: string }) {
  return (
    <button type="button" className={`btn btn-buy ${className ?? ""}`} disabled={plans.stage === "wait"} onClick={() => void useStore.getState().filePlans(bbl)}>
      {plans.stage === "wait" ? `City answers ${monthLabel(plans.at)}` : "File plans"}
    </button>
  );
}

function CommitButton({ d, bbl }: { d: DeskScheme; bbl: string }) {
  const game = useStore((s) => s.game);
  const plans = game ? plansAt(game, bbl) : null;
  if (plans && plans.stage !== "ready" && d.plan) return <FilePlans bbl={bbl} plans={plans} className="bd-commit" />;
  return (
    <button type="button" className="btn btn-buy bd-commit" disabled={!!d.why} title={d.why ?? undefined} onClick={() => breakGround(d, bbl)}>
      {d.why ? offLabel(d, usd) : `Break ground, ${usd(d.need.dayOne)} today`}
    </button>
  );
}

/** The scheme in a few words, for a footer or a card. */
export function schemeName(d: DeskScheme): string {
  return d.product ? d.product.short : `${devUseLabel(d.use)}, ${d.floors} floor${d.floors === 1 ? "" : "s"}`;
}

