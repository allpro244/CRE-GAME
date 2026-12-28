import { useState } from "react";
import { Menu, type MenuItem } from "./Menu";

/** A column (or a figure) the player may show or put away. `off`: not shown until picked. */
export interface Choice { id: string; label: string; off?: boolean }

/**
 * WHICH COLUMNS A TABLE SHOWS, remembered (ui-revamp/DECLUTTER.md rule 2). A table opens with at most 8; the rest are in
 * its Columns menu, and still sort and filter. Only what the player changed is kept, so a new default reaches old players.
 *   const cols = useColumns("portfolio", COLS);   cols.has("debt") && <td>…</td>;   <Menu label="Columns" items={cols.items} />
 */
export function useColumns(table: string, all: readonly Choice[]): { has: (id: string) => boolean; n: number; items: MenuItem[] } {
  const key = `bw:cols:${table}`;
  const [set, put] = useState<Record<string, boolean>>(() => {
    try { const v = JSON.parse(localStorage.getItem(key) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
  });
  const has = (id: string) => set[id] ?? !all.find((c) => c.id === id)?.off;
  const turn = (id: string) => {
    const next = { ...set, [id]: !has(id) };
    put(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage blocked */ }
  };
  return { has, n: all.filter((c) => has(c.id)).length, items: all.map((c) => ({ label: c.label, on: has(c.id), tick: true, act: () => turn(c.id) })) };
}
export function ColumnsMenu({ of, label = "Columns", quiet }: { of: { items: MenuItem[] }; label?: string; quiet?: boolean }) {
  return <Menu label={label} items={of.items} quiet={quiet} />;
}
