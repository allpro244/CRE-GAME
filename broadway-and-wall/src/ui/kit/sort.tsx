import { useState } from "react";

const mark = { [-1]: "\u00a0▼", 1: "\u00a0▲" };   // slop-ok: the mark every table that sorts uses
type Val = number | string | null | undefined;
/** Sorting for a plain table: `by` orders the rows, `Th` is a heading that sorts by its column. Blanks go last either way. */
export function useSort(first: string, dir0: 1 | -1 = -1) {
  const [{ key, dir }, set] = useState<{ key: string; dir: 1 | -1 }>({ key: first, dir: dir0 });
  const by = <R,>(rows: readonly R[], get: (r: R, key: string) => Val): R[] => [...rows].sort((a, b) => {
    const x = get(a, key), y = get(b, key), noX = x === null || x === undefined, noY = y === null || y === undefined;
    if (noX || noY) return noX && noY ? 0 : noX ? 1 : -1;
    return (typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y)) * dir;
  });
  /** `text`: a column of words, A to Z on the first click; a number's first click is largest first. */
  const th = (k: string, label: React.ReactNode, text = false) => (
    <th key={k} className={(text ? "" : "n ") + "th-sort" + (key === k ? " th-sort-on" : "")}
      aria-sort={key === k ? (dir === 1 ? "ascending" : "descending") : undefined}
      onClick={() => set(key === k ? { key, dir: dir === 1 ? -1 : 1 } : { key: k, dir: text ? 1 : -1 })}>
      {label}{key === k ? mark[dir] : ""}
    </th>
  );
  return { by, th };
}
