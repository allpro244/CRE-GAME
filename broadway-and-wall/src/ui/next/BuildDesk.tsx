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
import { useStore } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import Slider from "@/ui/Slider";
import SchemeViewer from "@/ui/panels/SchemeViewer";
import { dominantOf } from "@/engine/proforma";
import { type DevPlan, planDevelopment, takeoutHedgeCost, takeoutHedgeRequired, takeoutRead, maxRetailShare, BTS_TERM_MIN_Y, BTS_TERM_MAX_Y, btsTermY, MIN_COVERAGE } from "@/engine/dev";
import { committedTotal } from "@/engine/investors";
import { BUILD_TIERS, buildTier, COMMERCIAL_EFFECTIVE, RECOVERY_RATE } from "@/engine/value";
import { START_YEAR, type DevDraft, type DevUse } from "@/engine/types";
import { FACADE_STYLES } from "@/map/real/RealCity";
import { Chip, FormChips, LookPicker, useLotForms } from "./LookPicker";
import { usd, sf } from "@/ui/format";
import { devUseLabel } from "@/ui/panels/shared";
import { deskScheme, bestStarts, coverFor, productName, verdictTone, type DeskScheme } from "./scheme";
import "./desks.css";
import { FundSplit } from "@/ui/panels/FundSplit";
import { fundShareOf } from "@/engine/vehicles";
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
    const { form: _f, formRetained: _r, formSkin: _s, ...look } = design;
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
  }, [lenderKey]);

  // the starting points: the best three schemes on the lot
  const starts = useMemo(() => {
    const k = `${game.seed}:${game.month}:${bbl}:${game.holdings[bbl]?.costBasis ?? 0}`;
    if (!STARTS.has(k)) { if (STARTS.size > 40) STARTS.clear(); STARTS.set(k, bestStarts(game, parcels, bbl)); }
    return STARTS.get(k)!;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.seed, game.month, bbl, game.holdings[bbl]?.costBasis]);

  // THE MODEL: what the engine will record at delivery
  const year = START_YEAR + Math.floor(((game.month ?? 0) + (plan?.months ?? 0)) / 12);
  const cls = plan ? dominantOf(plan.mix) : use === "mixed" ? "office" : use;
  const shops = plan ? (plan.mix.retail ?? 0) > 0.001 : use === "retail";
  const cov = plan?.coverage ?? d.cov;
  const previewKey = JSON.stringify([bbl, use, floors, cov, design, cls, shops, year, !!plan]);
  useEffect(() => {
    useStore.getState().setDesignPreview(plan && floors >= 1 ? { bbl, use, floors, cov, design, cls, shops, year } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);
  useEffect(() => () => { if (!useStore.getState().designPeek) useStore.getState().setDesignPreview(null); }, []);

  // THE FORMS THIS LOT TAKES at this height (the 3D city solves them on the lot's ring)
  const forms = useLotForms(bbl, floors, cov, cls, year, !!d.product, design, (nd) => set({ design: nd }));
  const tier = buildTier(d.spec);
  const lookName = FACADE_STYLES.find((f) => f.key === design.facade?.split("#")[0])?.name;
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
          {plan && <ProForma plan={plan} />}
        </div>
        <div className="bd-steps">
          {starts.length > 0 && (
            <div className="bd-best">
              <div className="bd-k">Best schemes here</div>
              <div className="bd-v">
                {starts.map((s) => {
                  const on = s.use === use && (s.product ? s.product === d.product?.key : !d.product && s.floors === floors);
                  return (
                    <Chip key={s.use + s.floors + (s.product ?? "")} on={on} title="Yield over hurdle"
                      onClick={() => set(s.product ? { use: s.use, product: s.product } : { use: s.use, product: undefined, floors: s.floors, cov: coverFor(rec, s.use, s.floors) })}>
                      {s.product ? productName(s.product) : `${devUseLabel(s.use)} · ${s.floors} fl`}<span className="bd-sub"> {ratio(s.hurdle)} hurdle</span>
                    </Chip>
                  );
                })}
              </div>
            </div>
          )}

          <Step n={1} title="What to build" sum={`${d.product ? d.product.short : devUseLabel(use)} · ${tier.label}`}>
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
                <Chip key={t.key} on={tier.key === t.key} title={t.blurb} onClick={() => set({ spec: t.spec })}>{t.label}</Chip>
              ))}
            </Row>
            <div className="bd-terms">{tier.blurb}</div>
          </Step>

          {!d.product && (
            <Step n={2} title="Size and shape" sum={plan ? `${floors} fl · ${sf(plan.sf)} · ${Math.round(cov * 100)}% of lot` : `${floors} fl`}>
              <Row k="Floors">
                <Slider label="Floors" value={floors} min={1} max={Math.max(1, d.top)} step={1} onChange={setSize}
                  format={() => `${floors} of ${d.top} fl${plan ? ` · ${sf(plan.sf)}` : ""}`} />
              </Row>
              <Row k="Footprint">
                <Slider label="Lot covered" value={Math.round(cov * 100)} min={Math.round(MIN_COVERAGE * 100)} max={Math.max(Math.round(MIN_COVERAGE * 100) + 1, Math.round(covMax * 100))} step={1}
                  disabled={covMax <= MIN_COVERAGE + 0.005} onChange={(v) => set({ cov: Math.min(covMax, v / 100) })}
                  format={(v) => `${v}% of lot${v >= Math.round(covMax * 100) ? " · widest at this height" : " · slimmer"}`} />
              </Row>
              {/* THE ENVELOPE IS FULL (owner: "the sqft stops growing"): past the
                  district's FAR more floors only slim the floorplate; the way out is a FAR filing */}
              {plan && plan.far >= plan.farMax - 0.05 && <div className="bd-terms">
                FAR limit ({plan.farMax.toFixed(1)}): slimmer plates only ·{" "}
                <button type="button" className="bd-link" onClick={() => {
                  useStore.getState().openProperty(bbl, "summary");
                  window.setTimeout(() => useStore.setState({ pageJump: "Zoning variance" }), 120);
                }}>Seek more FAR</button>
              </div>}
              <Row k="Form">
                <FormChips design={design} forms={forms} floors={floors} setDesign={(nd) => set({ design: nd })} />
              </Row>
            </Step>
          )}

          <Step n={3} title="Look" sum={lookName ?? "Fits the street"}>
            <LookPicker bbl={bbl} design={design} floors={floors} cov={cov} cls={cls} shops={shops} year={year} product={!!d.product} onDesign={(nd) => set({ design: nd })} />
          </Step>

          <Step n={4} title="Contract and loan" sum={plan ? (plan.commitment > 0 ? `${plan.lender} · ${Math.round(plan.ltc * 100)}% LTC` : "All equity") : "—"}>
            <Row k="Contract">
              <Chip on={contract === "gmp"} title="Builder carries overruns" onClick={() => set({ contract: "gmp" })}>GMP</Chip>
              <Chip on={contract === "costplus"} title="Overruns are yours" onClick={() => set({ contract: "costplus" })}>Cost-plus</Chip>
              <span className="bd-terms bd-inline">{contract === "gmp" ? "Builder carries overruns" : "Cheaper · overruns are yours"}</span>
            </Row>
            {/* THE LENDER (owner, Oct 2026: "you can't choose your lender"): every
                construction desk's terms on this job; one that will not write it says why */}
            {d.quotes.length > 0 && <Row k="Lender">
              {d.quotes.map((q) => (
                <Chip key={q.lender} on={(plan?.lender ?? d.bank) === q.lender} disabled={!q.open || !(q.ltcMax > 0)}
                  title={q.why ?? `${q.lender}: lends up to ${Math.round((lenderMax[q.lender] ?? 0) * 100)}% of this job's cost (loan-to-cost) at ${pct2(q.ratePct)}, ${(q.points * 100).toFixed(1)} pts`}
                  onClick={() => set({ bank: q.lender })}>
                  {q.lender} <span className="bd-sub">{q.open && q.ltcMax > 0 ? `${pct2(q.ratePct)} · ${Math.round((lenderMax[q.lender] ?? 0) * 100)}% max` : "closed"}</span>
                </Chip>))}
            </Row>}
            {/* THE LOAN, ANY AMOUNT (owner): 0 to all the lender offers, in 5% steps of its maximum */}
            <Row k="Loan">
              <input type="range" min={0} max={1} step={0.05} value={d.ltcWant} disabled={!!plan && !(plan.ltcMax > 0)}
                onChange={(e) => set({ ltcWant: +e.target.value })} style={{ flex: 1 }} aria-label="Loan amount" />
              <span className="mono">{plan && plan.ltcMax > 0 ? `${Math.round(plan.ltcMax * d.ltcWant * 100)}% LTC` : "—"}</span>
            </Row>
            {plan && <div className="bd-terms mono">{plan.commitment > 0
              ? `${plan.lender} · ${pct2(plan.ratePct)} · ${Math.round(plan.ltc * 100)}% LTC · ${usd(plan.commitment)} · ${(plan.points * 100).toFixed(1)} pts`
              : plan.ltcMax > 0 ? `All equity · ${plan.lender} offers ${Math.round(plan.ltcMax * 100)}% at ${pct2(plan.ratePct)}` : (plan.lenderNote ?? "No lender quotes")}</div>}
            {/* WHY THE MOST IT WILL LEND IS WHAT IT IS (owner, Nov 2026: "why only 14% on a
                very profitable project?"): the test that sized the advance, named; the desk's reasoning on hover */}
            {plan && plan.ltcMax > 0 && plan.ltcSizedBy && plan.ltcSizedBy.test !== "cost" && <div className="hint"
              title={plan.ltcSizedBy.test === "takeout"
                ? `Not your balance sheet. Space in this market is letting on a ${Math.round(plan.ltcSizedBy.leaseUpM)}-month clock, so the bank expects about ${Math.round(plan.ltcSizedBy.letShare * 100)}% of the building let ${plan.ltcSizedBy.afterM} months after it opens, and lends what that rent covers ${plan.ltcSizedBy.dscr.toFixed(2)}×. A signed pre-lease raises it.`
                : plan.ltcSizedBy.test === "value"
                  ? `75% of the bank's appraisal of the finished building at today's rents (${usd(plan.ltcSizedBy.value)}), not your forecast.`
                  : "Lent against the signed lease."}>
              {`${Math.round(plan.ltcMax * 100)}% max · ${plan.ltcSizedBy.test === "takeout" ? "takeout test" : plan.ltcSizedBy.test === "value" ? "bank appraisal" : "signed lease"}`}
            </div>}
            {/* THE REST OF THE DEBT (owner, Oct 2026: "you should be able to add a rate cap"):
                the takeout hedge, the fees and the loan the building inherits at delivery */}
            <Row k="Rate">
              {(["float", "cap", "fixed"] as const).map((k) => {
                const noLoan = !plan || !(plan.commitment > 0);
                return (
                  <Chip key={k} on={d.takeout === k} disabled={noLoan || (k === "float" && takeoutHedgeRequired(plan))}
                    title={noLoan ? "Take a construction loan to choose how it converts" : k === "float" ? (takeoutHedgeRequired(plan) ? "The lender requires a cap or a lock at this loan size" : "Float at index + spread")
                      : k === "cap" ? "Rate cap: the index is capped 1.5 pts over today's until the mini-perm matures" : "Lock the takeout rate today"}
                    onClick={() => set({ takeout: k })}>
                    {k === "float" ? "Float" : k === "cap" ? "Rate cap" : "Fixed lock"}{!noLoan && <span className="bd-sub"> {k === "float" ? "$0" : usd(takeoutHedgeCost(plan, k))}</span>}
                  </Chip>);
              })}
            </Row>
            {plan && plan.commitment > 0 && (() => {
              const t = takeoutRead(game.econ, plan, d.takeout);
              const x = (v: number) => (Number.isFinite(v) ? `${v.toFixed(2)}×` : "—");
              return <div className="bd-terms mono">
                {`Fee ${usd(plan.pointsCost)} · interest reserve ${usd(plan.interestReserve)} · at delivery ${pct2(t.ratePct)}, DSCR ${x(t.dscr)} (${x(t.dscrStress)} if rates +3)`}
              </div>;
            })()}
          </Step>

          <Partners d={d} bbl={bbl} />
          <Details d={d} />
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
    return <Row k="Shops">
      {(["auto", "on", "off"] as const).map((k) => (
        <Chip key={k} on={d.groundRetail === k} title={k === "auto" ? "The street's footfall and the retail market decide" : k === "on" ? "Shops on the ground floor whatever the street says" : "A lobby and more floor for the main use"}
          onClick={() => set({ groundRetail: k })}>{k === "auto" ? "Street decides" : k === "on" ? "Ground-floor shops" : "No shops"}</Chip>))}
    </Row>;
  }
  if (use !== "mixed") return null;
  const split = d.draft.split ?? { retail: 15, office: 45, multifamily: 40 };
  const retailCap = Math.max(0, Math.floor(maxRetailShare(floors) * 100));
  const nonRetail = Math.max(1, split.office + split.multifamily);
  const officeShare = Math.round((split.office / nonRetail) * 100);
  return <>
    <Row k="Shops">
      <Slider label="Retail" value={Math.min(split.retail, retailCap)} min={0} max={Math.max(1, retailCap)} step={1}
        onChange={(v) => set({ split: { retail: v, office: split.office, multifamily: split.multifamily } })} format={(v) => `${v}% of floor area (most ${retailCap}%)`} />
    </Row>
    <Row k="Upper">
      <Slider label="Office share" value={officeShare} min={0} max={100} step={5}
        onChange={(v) => set({ split: { retail: split.retail, office: v, multifamily: 100 - v } })} format={(v) => `${v}% office · ${100 - v}% homes`} />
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
export function ProForma({ plan, range }: { plan: DevPlan; range?: import("@/engine/projection").ProjectionRange | null }) {
  const L = plan.noiLines;
  const tax = plan.taxYr1 ?? 0;
  const debt = plan.commitment > 0 ? plan.commitment * plan.ratePct / 100 : 0;
  const noi = plan.stabNoi;
  const cf = noi - debt;
  const value = plan.exitYield > 0 ? noi / (plan.exitYield / 100) : 0;
  const profit = value - plan.basisTotal;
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
      <div className="pf-head">Pro forma · stabilised year</div>
      <table className="pf-table"><tbody>
        {L ? <>
          {row("Gross potential rent", L.gpr, { sub: `${sf(L.rentable)} × $${(L.rentable > 0 ? L.gpr / L.rentable : 0).toFixed(2)}/sf at 100% occupancy` })}
          {row("Less vacancy", L.vacancy, { neg: true, sub: `${pct(L.gpr > 0 ? L.vacancy / L.gpr : 0)} · ${pct(L.gpr > 0 ? 1 - L.vacancy / L.gpr : 0)} leased`, tip: "Stabilised vacancy for this use in this market" })}
          {L.recovered > 0 && row("Plus expense recoveries", L.recovered, { sub: "tenants' share of operating costs" })}
          {row("Effective gross income", L.egi, { total: true })}
          {row("Operating expenses", L.opex, { neg: true, sub: `$${(L.rentable > 0 ? L.opex / L.rentable : 0).toFixed(2)}/sf` })}
          {row("Management", L.mgmt, { neg: true, sub: "4% of income" })}
          {row("Property tax", tax, { neg: true, sub: plan.taxAbate ? `after ${Math.round(plan.taxAbate.pct * 100)}% abatement` : undefined })}
          {Math.abs(adj) > 1 && row(plan.btsShare ? "Build-to-suit lease adjustment" : "Other adjustments", adj, { neg: adj < 0 })}
        </> : <tr><td colSpan={2} className="pf-sub">Line detail not available for a conversion.</td></tr>}
        {row("Net operating income", noi, { total: true })}
        {row("Debt service", debt, { neg: true, sub: plan.commitment > 0 ? `${usd(plan.commitment)} at ${pct2(plan.ratePct)}, interest-only` : "no loan" })}
        {row("Cash flow after debt", cf, { total: true, neg: cf < 0 })}
      </tbody></table>
      <table className="pf-table pf-returns"><tbody>
        {row("Total cost (with land)", plan.basisTotal)}
        {row("Your equity", plan.equity)}
        <tr><td>Yield on cost</td><td className="mono">{pct(plan.yieldOnCost)}</td></tr>
        <tr><td>Cash-on-cash</td><td className="mono">{plan.equity > 0 ? pct(cf / plan.equity) : "—"}</td></tr>
        {row("Value on completion", value, { sub: `at ${pct2(plan.exitYield)} exit yield` })}
        {row("Development profit", profit, { total: true, neg: profit < 0 })}
      </tbody></table>
      {range && (
        <table className="pf-table pf-returns pf-range-t"><tbody>
          <tr><td className="pf-sub">Market study</td><td className="mono pf-sub">low · study · high</td></tr>
          <tr><td>Rent</td><td className="mono">${range.rent.lo.toFixed(2)} · ${range.rent.mid.toFixed(2)} · ${range.rent.hi.toFixed(2)}/sf</td></tr>
          <tr><td>Lease-up</td><td className="mono">{Math.round(range.leaseUp.lo)} · {Math.round(range.leaseUp.mid)} · {Math.round(range.leaseUp.hi)} mo</td></tr>
          <tr><td>Exit cap</td><td className="mono">{range.cap.lo.toFixed(2)} · {range.cap.mid.toFixed(2)} · {range.cap.hi.toFixed(2)}%</td></tr>
          <tr><td>Net operating income</td><td className="mono">{usd(range.lo.noi)} · {usd(range.mid.noi)} · {usd(range.hi.noi)}</td></tr>
          <tr><td>Yield on cost</td><td className="mono">{range.lo.yoc.toFixed(2)} · {range.mid.yoc.toFixed(2)} · {range.hi.yoc.toFixed(2)}%</td></tr>
          <tr><td>Value on completion</td><td className="mono">{usd(range.lo.value)} · {usd(range.mid.value)} · {usd(range.hi.value)}</td></tr>
        </tbody></table>
      )}
    </div>
  );
}

function Verdict({ d }: { d: DeskScheme }) {
  const p = d.plan;
  if (!p) return <div className="bd-verdict bad"><div className="bd-big">—</div><div className="bd-note">{d.bar ?? "No scheme prices here"}</div></div>;
  // amber when the town would build what the merchant's margin would not (scheme.ts verdictNote)
  const tone = verdictTone(p.hurdleRatio, d.street);
  const all = p.equity + p.pointsCost + d.siteDebt;
  return (
    <div className={"bd-verdict " + tone}>
      <div className="bd-cell"><div className="bd-lab">Profit</div><div className={"bd-big mono " + (d.profit < 0 ? "neg" : "pos")}>{d.profit < 0 ? "−" : ""}{usd(Math.abs(d.profit))}</div></div>
      <div className="bd-cell"><div className="bd-lab">Yield · hurdle</div><div className="bd-mid mono">{pct2(p.yieldOnCost)} · {pct2(p.requiredYield)}</div></div>
      <div className="bd-cell"><div className="bd-lab">Equity</div><div className="bd-mid mono">{usd(all)}</div></div>
      <div className="bd-cell"><div className="bd-lab">Build</div><div className="bd-mid mono">{p.months} mo</div></div>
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
  const [termY, setTermY] = useState(() => btsTermY(offer?.termY));
  const raise = game.raises?.[bbl];
  const [use, floors, cov] = d.commitArgs;
  return (
    <Step n={5} title="Tenants and partners" sum={d.prospect ? `Anchor: ${d.prospect.name}` : raise ? "Raising" : offer ? "Listed for a tenant" : "Optional"}>
        {use === "mixed" || d.product ? <Row k="Anchor"><span className="bd-terms bd-inline">Street buildings only</span></Row> : <Row k="Anchor">
          {d.prospect
            ? <><span className="bd-terms" style={{ paddingLeft: 0 }}>{d.prospect.name}</span><Chip on={false} onClick={() => useStore.getState().clearBts(bbl)}>Back to spec</Chip></>
            : <>
              <Slider label="Lease term" value={termY} min={BTS_TERM_MIN_Y} max={BTS_TERM_MAX_Y} step={1} onChange={setTermY} format={(v) => `${v} yrs`} />
              <Chip on={!!offer} title="Lease before building"
                onClick={() => useStore.getState().proposeBts(bbl, use, floors, cov, termY)}>{offer ? "Update listing" : "List"}</Chip>
              {offer && <Chip on={false} onClick={() => useStore.getState().clearBts(bbl)}>Pull</Chip>}
            </>}
        </Row>}
        <Row k="Paid by">
          {raise
            ? <>
              <span className="bd-terms mono" style={{ paddingLeft: 0 }}>Raising {usd(committedTotal(raise))} of {usd(raise.target)}</span>
              <Chip on={false} disabled={committedTotal(raise) < raise.target / 2} title="Needs half raised" onClick={() => useStore.getState().closeRaiseNow(bbl)}>Close now</Chip>
              <Chip on={false} onClick={() => useStore.getState().cancelRaise(bbl)}>Cancel</Chip>
            </>
            // The purse follows the deed: a site the fund bought is built with
            // the fund's cash and commitments; your own site with your money.
            : <span className="bd-terms" style={{ paddingLeft: 0 }}>{!held ? "Buy the lot first — with the fund (Pay with: Fund) to build with the fund's money."
              : d.purse.fund ? `The fund — it owns this site (${usd(d.purse.total)} cash and commitments).`
              : game.fund && !game.fund.settled ? "You — this site is yours. A site bought with the fund is built with the fund."
              : "You. Raise a fund (Capital → Investors) to build with outside money."}</span>}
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
    Cost: <WhyButton id={costWhy(game)} lead={`Cost ${usd(p.costTotal)} at the town's construction index ${(game.econ.costIdx ?? 1).toFixed(2)}`} />,
    Land: <WhyButton id={landWhy(game)} />,
  };
  // WHAT THE EXIT YIELD IS MADE OF (F9): the market's cap for this building
  // plus the property tax the owner pays, so "worth" reads against the
  // Markets screen's cap (which is net of tax) and not as a harsher number.
  const ab = p.taxAbate && p.taxAbate.pct > 0 ? p.taxAbate : null;
  const levy = game.econ.taxMult ?? 1;
  const officeShare = Math.round((1 - RECOVERY_RATE.office) * 100);
  const worthWhy = `Cap: the market's for this building, ${pct2(p.marketCap)}, `
    + `as every builder in town underwrites its exit. Tax: the town's ${pct2(COMMERCIAL_EFFECTIVE * 100)} effective rate × this year's levy (${levy.toFixed(2)}) `
    + `× the share the owner pays (flats all of it, offices ${officeShare}%, triple-net shops and sheds none)`
    + (ab ? `, less the abatement (${Math.round(ab.pct * 100)}% off for ${ab.years} years, priced into the yield)` : "")
    + `. Worth = NOI before tax ÷ (cap + tax) = NOI after tax ÷ cap.`;
  const rows: [string, string, string?][] = [
    ["Building", `${sf(p.sf)} · ${p.floors} fl · FAR ${p.far} of ${p.farMax.toFixed(1)}`],
    ["Cost", `${usd(p.costTotal)} · $${Math.round(p.costTotal / Math.max(1, p.sf))}/sf`],
    ["Land", usd(p.landBasis)],
    ["All in", usd(p.basisTotal)],
    ...((p.leaseUpForgone ?? 0) > 0 ? [["Rent lost letting", usd(p.leaseUpForgone ?? 0)] as [string, string]] : []),
    ["Worth", `${usd(d.worth)} · ${pct2(p.marketCap)} cap + ${pct2(p.taxLoadPct)} tax = ${pct2(p.exitYield)}`, worthWhy],
    ["NOI before tax", usd(p.stabNoi)],
    ["Property tax", ab
      ? `${usd(p.taxYr1 ?? 0)} yr 1, abated · ${pct2(p.taxLoadPct)} in the yield`
      : `${usd(p.taxYr1 ?? 0)} yr 1 · ${pct2(p.taxLoadPct)} of value`],
    ["At close", usd(d.need.dayOne)],
    ["Cushion", usd(d.need.margin)],
    ...(d.siteDebt > 0 ? [["Land loan", usd(d.siteDebt)] as [string, string]] : []),
    ...(st ? [["Site", `${st.stalls} stalls${st.doors ? ` · ${st.doors} doors` : ""} · ${Math.round((st.gsf / Math.max(1, d.rec.lotArea)) * 100)}% built`] as [string, string]] : []),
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

/**
 * THE SPLIT ON A JOB (coinvest). On a lot the sponsor owns alone, the fund's
 * share set here is the vehicle buying that share of the site at the mark
 * before the groundbreak (store.develop → jv.ts fundTakesSiteShare); on a lot
 * the fund already owns or co-owns, the deed's share is the job's.
 */
export function BuildSplit({ bbl, equity }: { bbl: string; equity: number }) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const h = game.holdings[bbl];
  const share = fundShareOf(game, h);
  if (share > 0) {
    const fp = Math.round(share * 100);
    return <div className="hint">Fund {fp}% · You {100 - fp}% — the deed's split; every equity draw and overrun call splits the same way.</div>;
  }
  if (h?.jv || game.syndications?.[bbl]) return null;
  return <FundSplit game={game} parcels={parcels} equity={equity} what="job" />;
}

/** Break ground on the scheme the desk shows (deskScheme.commitArgs). */
export function breakGround(d: DeskScheme, bbl: string) {
  const [use, floors, cov, contract, ltc, custom, lender, spec] = d.commitArgs;
  useStore.getState().develop(bbl, use, floors, cov, contract, ltc, custom, lender, spec);
}

function CommitButton({ d, bbl }: { d: DeskScheme; bbl: string }) {
  const all = d.plan ? d.plan.equity + d.plan.pointsCost + d.siteDebt : 0;
  return (
    <button type="button" className="btn btn-buy bd-commit" disabled={!!d.why} title={d.why ?? undefined} onClick={() => breakGround(d, bbl)}>
      {d.why ?? `Break ground · ${usd(all)}`}
    </button>
  );
}

/** The scheme in a few words, for a footer or a card. */
export function schemeName(d: DeskScheme): string {
  return d.product ? d.product.short : `${devUseLabel(d.use)} · ${d.floors} fl`;
}

