/**
 * TENANTS ON FLOORS, THE SCREENS' COPY (moved from engine/plates.ts assignTenantFloors, TS_RETIRE_PLAN.md step 5).
 * The screens stack a copy of a deed's roll and read each tenant's floorLo/floorHi off it, so this writes into the
 * tenants it is handed, as the engine's did. The building's stacks are Rust's (`stacksOf`); the rest is the same
 * deterministic packing: biggest tenant first, from the bottom of its use's stack, a tenant with floors keeps them.
 * Rust's own arm (actions/street.rs assignTenantFloors) answers the deed's roll, not a copy, so it cannot stand in.
 */
import type { ParcelRecord } from "@/data/types";
import type { Tenant } from "@/shared/engineTypes";
import { stacksOf } from "@/iface/gen/plates";

export function assignTenantFloors(rec: ParcelRecord, tenants: Tenant[]): void {
  const stacks = stacksOf(rec);
  for (const stack of stacks) {
    const mine = tenants
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => (t.use ?? stack.use) === stack.use)
      .sort((a, b) => (b.t.sf - a.t.sf) || (a.i - b.i));
    const free = Array.from({ length: stack.floors }, () => stack.plateSf);
    const floorAt = (i: number) => stack.floorLo + i;

    const occupy = (t: Tenant, from: number, to: number, take: number[]) => {
      t.floorLo = floorAt(from);
      t.floorHi = floorAt(to);
      for (let i = from; i <= to; i++) free[i] = Math.max(0, free[i] - (take[i - from] ?? 0));
    };

    for (const { t } of mine) {
      if (t.floorLo != null && t.floorHi != null) {
        for (let f = t.floorLo; f <= t.floorHi; f++) {
          const i = f - stack.floorLo;
          if (i < 0 || i >= stack.floors) continue;
          const span = t.floorHi - t.floorLo + 1;
          free[i] = Math.max(0, free[i] - t.sf / span);
        }
        continue;
      }
      let remaining = t.sf;
      let start = -1;
      const take: number[] = [];
      for (let i = 0; i < stack.floors && remaining > 0.5; i++) {
        if (free[i] <= 0.5) {
          if (start >= 0 && remaining <= 0.5) break;
          if (start >= 0 && remaining > 0.5) {
            // hole — dump the rest on the last started run's last floor
            take[take.length - 1] = (take[take.length - 1] ?? 0) + remaining;
            remaining = 0;
            break;
          }
          continue;
        }
        if (start < 0) start = i;
        const bite = Math.min(free[i], remaining);
        take.push(bite);
        remaining -= bite;
      }
      if (start < 0) {
        t.floorLo = stack.floorLo;
        t.floorHi = stack.floorLo;
        continue;
      }
      if (remaining > 0.5) take[take.length - 1] = (take[take.length - 1] ?? 0) + remaining;
      occupy(t, start, start + take.length - 1, take);
    }
  }
}

