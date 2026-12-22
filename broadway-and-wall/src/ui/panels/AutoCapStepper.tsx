// THE AUTO-LEASE CONCESSION CAPS, AS TWO STEPPERS (owner, 2026-12-08): free
// rent and fit-out, each in months of rent per year of term, 0-2 in tenths.
// Off means net effective alone decides (engine/leasing.ts AutoCaps).
import type { AutoCaps } from "@/shared/types/engine/leasing";
import { AUTO_CAP_MAX } from "@/shared/leasing";

/** The size limits the policy offers, in sf (a menu, not a number the engine reads). */
const AUTO_SF_STEPS = [2_500, 5_000, 10_000, 25_000, 50_000];

function Stepper({ value, start, unit, title, onChange }: {
  value: number | undefined; start: number; unit: string; title: string;
  onChange: (v: number | undefined) => void;
}) {
  const step = (d: number) => {
    const v = value === undefined ? start : Math.round(Math.min(AUTO_CAP_MAX, Math.max(0, value + d)) * 10) / 10;
    onChange(v);
  };
  return (
    <span className="seg" role="group" title={title}>
      <button type="button" className="btn btn-sm" aria-label="Less" disabled={value !== undefined && value <= 0} title={value !== undefined && value <= 0 ? "Already none" : undefined} onClick={() => step(-0.1)}>−</button>
      <button type="button" className={"btn btn-sm mono" + (value !== undefined ? " btn-on" : "")}
        title={value === undefined ? "No limit: the rent after free months and fit-out decides. Click to set one." : "Click to remove this limit."}
        onClick={() => onChange(value === undefined ? start : undefined)}>
        {value === undefined ? "No limit" : `${value.toFixed(1)} ${unit}`}
      </button>
      <button type="button" className="btn btn-sm" aria-label="More" disabled={value !== undefined && value >= AUTO_CAP_MAX} title={value !== undefined && value >= AUTO_CAP_MAX ? "This is the highest limit. Click the number to remove it." : undefined} onClick={() => step(0.1)}>+</button>
    </span>
  );
}

/** Free rent: months free per year of term. */
export function FreeCapStepper({ caps, set }: { caps: AutoCaps; set: (c: AutoCaps) => void }) {
  return <Stepper value={caps.free} start={1} unit="months a year"
    title="The most free rent automatic leasing gives, for each year of the lease. 1.0 on a 5-year lease is 5 months. If a tenant asks for more, your team makes one counteroffer within the limit."
    onChange={(free) => set({ ...caps, free })} />;
}

/** Fit-out: months of the letter's rent per year of term. */
export function TiCapStepper({ caps, set }: { caps: AutoCaps; set: (c: AutoCaps) => void }) {
  return <Stepper value={caps.ti} start={0.5} unit="months' rent a year"
    title="The most fit-out money automatic leasing gives, in months of the tenant's rent for each year of the lease. At $50/sf rent for 10 years, 0.5 is $20.83/sf. If a tenant asks for more, your team makes one counteroffer within the limit."
    onChange={(ti) => set({ ...caps, ti })} />;
}

/** The size limit: auto-lease only letters under this many sf (Off is any size). */
export function SfLimitStepper({ value, set }: { value: number | undefined; set: (v: number | undefined) => void }) {
  const at = value === undefined ? -1 : AUTO_SF_STEPS.findIndex((x) => x >= value);
  const go = (i: number) => set(i < 0 ? undefined : AUTO_SF_STEPS[Math.min(AUTO_SF_STEPS.length - 1, i)]);
  return (
    <span className="seg" role="group">
      <button type="button" className="btn btn-sm" aria-label="Smaller" disabled={at === 0} title={at === 0 ? "This is the smallest limit" : undefined} onClick={() => go(at < 0 ? AUTO_SF_STEPS.length - 1 : at - 1)}>−</button>
      <button type="button" className={"btn btn-sm mono" + (value !== undefined ? " btn-on" : "")}
        onClick={() => go(value === undefined ? 2 : -1)}>
        {value === undefined ? "Any size" : `Under ${value.toLocaleString()} sf`}
      </button>
      <button type="button" className="btn btn-sm" aria-label="Larger" disabled={at < 0} title={at < 0 ? "Already any size" : undefined} onClick={() => go(at + 1 >= AUTO_SF_STEPS.length ? -1 : at + 1)}>+</button>
    </span>
  );
}
