// THE LARGEST TENANTS IN A CLASS (owner, Dec 2026: "Is it possible to see the
// list of the largest tenants for each asset class?"). Every commercial lease
// in town, yours and the street's, summed by the firm that signed it: how much
// of the class it holds, in how many buildings, at what rent and covenant.
// A pure read of the rent rolls (holdings and econ.streetRolls), the same rolls
// the leasing and vacancy figures are read off; nothing is computed for the
// table alone.
import { useMemo, useState } from "react";
import { useStore } from "@/state/store";
import type { BuiltClass, GameState, Tenant } from "@/shared/engineTypes";
import type { ParcelRecord } from "@/data/types";
import { resolveRec } from "@/iface/gen/value";
import { INDUSTRIES, INDUSTRY_IDS } from "@/shared/industries";
import { bizIndustry } from "@/ui/econView";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

const CREDIT = ["C", "B", "A"];

export interface TenantRow { key: string; name: string; fid?: number; ind?: number; sf: number; rentYr: number; bbls: Set<string>; mine: number; credit: number }

/** Every lease of `use` in town, summed by firm (its id, else its name), largest first, with the class's leased total. */
export function largestTenants(g: GameState, parcels: Record<string, ParcelRecord>, use: BuiltClass): { rows: TenantRow[]; total: number } {
  const by = new Map<string, TenantRow>();
  let total = 0;
  const add = (t: Tenant, bbl: string, mine: boolean) => {
    const u = t.use ?? resolveRec(parcels, g, bbl)?.class;
    if (u !== use || !(t.sf > 0)) return;
    const key = t.fid !== undefined ? `f${t.fid}` : `n${t.name}`;
    let r = by.get(key);
    if (!r) by.set(key, (r = { key, name: t.name, fid: t.fid, ind: t.ind, sf: 0, rentYr: 0, bbls: new Set(), mine: 0, credit: t.credit }));
    r.sf += t.sf; r.rentYr += t.sf * (t.rentPsf ?? 0); r.bbls.add(bbl);
    if (mine) r.mine += t.sf;
    r.credit = Math.max(r.credit, t.credit);
    total += t.sf;
  };
  for (const h of Object.values(g.holdings ?? {})) for (const t of h.tenants ?? []) add(t, h.bbl, true);
  for (const [bbl, roll] of Object.entries(g.econ.streetRolls ?? {})) {
    if (g.holdings?.[bbl]) continue;
    for (const t of roll.t) add(t, bbl, false);
  }
  return { rows: [...by.values()].sort((a, b) => b.sf - a.sf), total };
}

export function LargestTenants({ use, label, n: n0 = 15 }: { use: BuiltClass; label: string; n?: number }) {
  useNativeReads();
  const [all, setAll] = useState(false);
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const { rows, total } = useMemo(() => largestTenants(game, parcels, use), [nativeReadsVersion(), game, parcels, use]);
  if (!rows.length) return null;
  const n = all ? rows.length : n0;
  return (
    <div>
      <div className="page-section" title={`Every ${label.toLowerCase()} lease in town, yours and everyone else's, added up by the firm that signed it.`}>Largest {label.toLowerCase()} tenants</div>
      <table className="tbl">
        <thead>
          <tr><th>Tenant</th><th>Industry</th><th className="num">Leased</th><th className="num">Share</th><th className="num">Buildings</th><th className="num">Rent $/sf</th><th className="num" title="How likely the firm is to keep paying: A is the safest.">Credit</th><th>Yours</th></tr>
        </thead>
        <tbody>
          {rows.slice(0, n).map((r) => {
            // the industry the lease records (the firm it was formed in), else its books
            const ind = r.ind !== undefined ? INDUSTRY_IDS[r.ind] : bizIndustry(game, r.fid);
            return (
              <tr key={r.key}>
                <td>{r.name}</td>
                <td className="dim">{ind && INDUSTRIES[ind] ? INDUSTRIES[ind].label : "—"}</td>
                <td className="num">{r.sf.toLocaleString()} sf</td>
                <td className="num">{((r.sf / Math.max(1, total)) * 100).toFixed(1)}%</td>
                <td className="num">{r.bbls.size}</td>
                <td className="num">${(r.rentYr / Math.max(1, r.sf)).toFixed(2)}</td>
                <td className="num">{CREDIT[r.credit] ?? "—"}</td>
                <td className="dim">{r.mine >= r.sf ? "yes" : r.mine > 0 ? "part" : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="hint">{rows.length.toLocaleString()} {label.toLowerCase()} tenants hold {(total / 1e6).toFixed(2)}M sf; the top {Math.min(n, rows.length)} hold {((rows.slice(0, n).reduce((a, r) => a + r.sf, 0) / Math.max(1, total)) * 100).toFixed(0)}%.
        {rows.length > n0 && <> <button type="button" className="mt-link" onClick={() => setAll(!all)}>{all ? `top ${n0}` : `all ${rows.length.toLocaleString()} →`}</button></>}</div>
    </div>
  );
}
